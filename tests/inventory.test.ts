import { describe, test, expect, beforeEach } from 'vitest';
import { createDb } from '../src/persistence/db';
import type { PspDb } from '../src/persistence/db';
import { DexieStore } from '../src/persistence/dexieStore';
import { Repo } from '../src/persistence/repo';
import { Inventory, InUseError, NeedsDecisionError, ValidationError } from '../src/persistence/inventory';
import { buildBackup, serializeBackup, canonicalData } from '../src/persistence/backup/format';
import { validateBackupText } from '../src/persistence/backup/validate';
import { restoreReplaceAll } from '../src/persistence/backup/restore';
import { suggestNetworks } from '../src/domain/suggest';
import { sampleData } from './helpers/fixtures';

let n = 0;
let db: PspDb; let inv: Inventory; let repo: Repo; let instId: string;
beforeEach(async () => {
  db = createDb(`inv-${++n}-${Math.random().toString(36).slice(2)}`);
  inv = new Inventory(db); repo = new Repo(db);
  instId = (await repo.createInstallation({ name: 'Parque A', kind: 'eolico' })).id;
});
const dev = (name: string, extra: Record<string, unknown> = {}) => inv.createDevice({ installationId: instId, name, type: 'SW', ...extra });

describe('dispositivos', () => {
  test('nombres repetidos permitidos; IDs distintos; campos opcionales vacíos no se guardan', async () => {
    const a = await dev('SWITCH', { vendor: '  ', serial: '' });
    const b = await dev('SWITCH');
    expect(a.id).not.toBe(b.id);
    expect(a).not.toHaveProperty('vendor');
    expect((await inv.snapshot()).devices.filter((d) => d.name === 'SWITCH')).toHaveLength(2);
  });
  test('validaciones: nombre/tipo obligatorios, instalación y anfitrión válidos', async () => {
    await expect(dev('  ')).rejects.toBeInstanceOf(ValidationError);
    await expect(inv.createDevice({ installationId: instId, name: 'x', type: ' ' })).rejects.toThrow(/tipo/);
    await expect(inv.createDevice({ installationId: 'no', name: 'x', type: 'SW' })).rejects.toThrow(/instalación/);
    await expect(dev('vm', { hostDeviceId: 'no' })).rejects.toThrow(/anfitrión/);
    const other = (await repo.createInstallation({ name: 'Parque B', kind: 'bess' })).id;
    const foreign = await inv.createDevice({ installationId: other, name: 'H', type: 'Server' });
    await expect(dev('vm', { hostDeviceId: foreign.id })).rejects.toThrow(/misma instalación/);
  });
  test('VM vinculada al servidor; un ciclo anfitrión→VM se rechaza', async () => {
    const srv = await dev('SRV');
    const vm = await dev('VM1', { hostDeviceId: srv.id });
    expect(vm.hostDeviceId).toBe(srv.id);
    await expect(inv.updateDevice(srv.id, { name: 'SRV', type: 'Server', hostDeviceId: vm.id })).rejects.toThrow(/sí mismo/);
    await expect(inv.updateDevice(srv.id, { name: 'SRV', type: 'Server', hostDeviceId: srv.id })).rejects.toThrow(/sí mismo/);
  });
  test('editar conserva id/createdAt y la instalación; ocultar no borra', async () => {
    const d = await dev('A');
    const e = await inv.updateDevice(d.id, { name: 'A2', type: 'Router', vendor: 'Acme', custom: { rack: 'R2' } });
    expect([e.id, e.createdAt, e.installationId]).toEqual([d.id, d.createdAt, instId]);
    expect(e.custom).toEqual({ rack: 'R2' });
    await inv.setDeviceHidden(d.id, true);
    expect((await inv.snapshot()).devices.find((x) => x.id === d.id)?.hidden).toBe(true);
  });
  test('un fallo no deja historial ni datos a medias', async () => {
    const before = (await repo.listChangeLog()).length;
    await expect(dev('')).rejects.toBeTruthy();
    expect((await repo.listChangeLog()).length).toBe(before);
  });
});

describe('borrado de servidor con VMs: se pregunta siempre', () => {
  async function setup() {
    const srv = await dev('SRV');
    const vm = await dev('VM', { hostDeviceId: srv.id });
    const vm2 = await dev('VM-anidada', { hostDeviceId: vm.id });
    const itf = await inv.createInterface({ deviceId: vm.id, name: 'vNIC', kind: 'virtual' });
    await inv.createIp({ deviceId: vm.id, interfaceId: itf.id, role: 'local', address: '10.0.0.5', mask: '/24' });
    await inv.createIp({ deviceId: srv.id, role: 'nat_corporativa', address: '10.9.9.9' });
    return { srv, vm, vm2 };
  }
  test('sin decisión → NeedsDecisionError y no se borra nada', async () => {
    const { srv } = await setup();
    await expect(inv.deleteDevice(srv.id)).rejects.toBeInstanceOf(NeedsDecisionError);
    expect((await inv.snapshot()).devices).toHaveLength(3);
  });
  test('impacto: VMs directas, anidadas y totales en cascada', async () => {
    const { srv } = await setup();
    const imp = await inv.deviceDeleteImpact(srv.id);
    expect(imp.directVms).toHaveLength(1);
    expect(imp.allVms).toHaveLength(2);
    expect(imp.cascade).toMatchObject({ devices: 3, interfaces: 1, ipAddresses: 2 });
    expect(imp.own).toMatchObject({ interfaces: 0, ipAddresses: 1 });
  });
  test('desvincular: el servidor se borra, la VM sobrevive como dispositivo independiente con sus datos', async () => {
    const { srv, vm, vm2 } = await setup();
    await inv.deleteDevice(srv.id, 'desvincular');
    const s = await inv.snapshot();
    expect(s.devices.map((d) => d.id).sort()).toEqual([vm.id, vm2.id].sort());
    expect(s.devices.find((d) => d.id === vm.id)).not.toHaveProperty('hostDeviceId');
    expect(s.devices.find((d) => d.id === vm2.id)?.hostDeviceId).toBe(vm.id);
    expect(s.interfaces).toHaveLength(1);
    expect(s.ipAddresses.map((i) => i.address)).toEqual(['10.0.0.5']);
  });
  test('cascada: se borran servidor, VMs anidadas, interfaces e IP', async () => {
    const { srv } = await setup();
    await inv.deleteDevice(srv.id, 'cascada');
    const s = await inv.snapshot();
    expect([s.devices.length, s.interfaces.length, s.ipAddresses.length]).toEqual([0, 0, 0]);
    expect((await repo.listChangeLog()).some((e) => e.op === 'eliminar' && e.summary.includes('cascada'))).toBe(true);
  });
  test('borrar un dispositivo sin VMs no pregunta y limpia enlaces y nodos que lo referencian', async () => {
    await new DexieStore(db).replaceAll(sampleData());
    await inv.deleteDevice('dev-sw1');
    const s = await inv.snapshot();
    expect(s.connections.map((c) => c.id)).toEqual([]);   // con-1 y con-2 usaban dev-sw1
    expect(s.diagramNodes.map((x) => x.id).sort()).toEqual(['dn-2', 'dn-3']);
    expect(s.ipAddresses.map((i) => i.id)).toEqual(['ip-3']);
  });
});

describe('interfaces', () => {
  test('alta con etiqueta de puerto, física/virtual; nombre obligatorio', async () => {
    const d = await dev('SW');
    const i = await inv.createInterface({ deviceId: d.id, name: 'Gi0/1', kind: 'fisica', portLabel: 'ETH1' });
    expect(i).toMatchObject({ kind: 'fisica', portLabel: 'ETH1' });
    await expect(inv.createInterface({ deviceId: d.id, name: ' ', kind: 'fisica' })).rejects.toBeInstanceOf(ValidationError);
    await expect(inv.createInterface({ deviceId: 'no', name: 'x', kind: 'fisica' })).rejects.toBeInstanceOf(ValidationError);
  });
  test('borrar con IP: pregunta; desvincular conserva la IP; borrar la elimina', async () => {
    const d = await dev('SW');
    const i1 = await inv.createInterface({ deviceId: d.id, name: 'a', kind: 'fisica' });
    const i2 = await inv.createInterface({ deviceId: d.id, name: 'b', kind: 'fisica' });
    const ip1 = await inv.createIp({ deviceId: d.id, interfaceId: i1.id, role: 'local', address: '10.0.0.1', mask: '24' });
    await inv.createIp({ deviceId: d.id, interfaceId: i2.id, role: 'local', address: '10.0.0.2', mask: '24' });
    await expect(inv.deleteInterface(i1.id)).rejects.toBeInstanceOf(NeedsDecisionError);
    await inv.deleteInterface(i1.id, 'desvincular');
    let s = await inv.snapshot();
    expect(s.ipAddresses.find((x) => x.id === ip1.id)).not.toHaveProperty('interfaceId');
    await inv.deleteInterface(i2.id, 'borrar');
    s = await inv.snapshot();
    expect(s.ipAddresses.map((x) => x.address)).toEqual(['10.0.0.1']);
  });
  test('una interfaz usada por un enlace no se puede borrar', async () => {
    await new DexieStore(db).replaceAll(sampleData());
    await expect(inv.deleteInterface('if-sw1-1')).rejects.toBeInstanceOf(InUseError);
    expect((await inv.snapshot()).interfaces).toHaveLength(4);
  });
});

describe('direcciones IP', () => {
  test('máscaras en cualquier formato se guardan como prefijo canónico y la IP se normaliza', async () => {
    const d = await dev('SW');
    for (const mask of ['/28', '28', '255.255.255.240', '\u00a0255.255.255.240 ']) {
      const ip = await inv.createIp({ deviceId: d.id, role: 'local', address: '\u00a010.250.1.8 ', mask });
      expect([ip.address, ip.prefix]).toEqual(['10.250.1.8', 28]);
    }
  });
  test('rechaza IP, máscara, gateway, VLAN, interfaz o red inválidos', async () => {
    const d = await dev('SW'); const d2 = await dev('SW2');
    const other = await inv.createInterface({ deviceId: d2.id, name: 'x', kind: 'fisica' });
    const base = { deviceId: d.id, role: 'local' as const, address: '10.0.0.1' };
    const field = async (p: object) => inv.createIp({ ...base, ...p }).then(() => 'ok', (e: ValidationError) => e.field);
    expect(await field({ address: '10.0.0' })).toBe('address');
    expect(await field({ address: 'fe80::1' })).toBe('address');
    expect(await field({ mask: '255.0.255.0' })).toBe('mask');
    expect(await field({ mask: '/40' })).toBe('mask');
    expect(await field({ gateway: '999.1.1.1' })).toBe('gateway');
    expect(await field({ vlanId: 5000 })).toBe('vlanId');
    expect(await field({ interfaceId: other.id })).toBe('interfaceId');
    expect(await field({ interfaceId: 'no' })).toBe('interfaceId');
    expect(await field({ networkId: 'no' })).toBe('networkId');
    expect((await inv.snapshot()).ipAddresses).toHaveLength(0);
  });
  test('IP NAT/corporativa sin interfaz; varias IP en una misma interfaz; duplicadas se permiten', async () => {
    const d = await dev('SW');
    const i = await inv.createInterface({ deviceId: d.id, name: 'a', kind: 'fisica' });
    const nat = await inv.createIp({ deviceId: d.id, role: 'nat_corporativa', address: '10.205.1.1', destiny: 'EXP' });
    expect(nat).not.toHaveProperty('interfaceId');
    await inv.createIp({ deviceId: d.id, interfaceId: i.id, role: 'local', address: '10.0.0.1', mask: '24' });
    await inv.createIp({ deviceId: d.id, interfaceId: i.id, role: 'adicional', address: '10.0.0.2', mask: '24' });
    await inv.createIp({ deviceId: d.id, interfaceId: i.id, role: 'adicional', address: '10.0.0.2', mask: '24' });
    expect((await inv.snapshot()).ipAddresses).toHaveLength(4);
  });
  test('editar y borrar', async () => {
    const d = await dev('SW');
    const ip = await inv.createIp({ deviceId: d.id, role: 'local', address: '10.0.0.1', mask: '24', gateway: '10.0.0.254', notes: 'n' });
    const e = await inv.updateIp(ip.id, { role: 'gestion', address: '10.0.0.7' });
    expect(e).toMatchObject({ id: ip.id, role: 'gestion', address: '10.0.0.7' });
    expect(e).not.toHaveProperty('gateway');
    await inv.deleteIp(ip.id);
    expect((await inv.snapshot()).ipAddresses).toHaveLength(0);
  });
  test('la red de otra instalación no se puede asociar', async () => {
    const other = (await repo.createInstallation({ name: 'B', kind: 'otro' })).id;
    const net = await inv.createNetwork({ installationId: other, name: 'R', cidr: '10.0.0.0/24' });
    const d = await dev('SW');
    await expect(inv.createIp({ deviceId: d.id, role: 'local', address: '10.0.0.1', networkId: net.id })).rejects.toThrow(/otra instalación/);
  });
});

describe('redes y VLAN', () => {
  test('CIDR estricto, normalizado; color #RRGGBB; VLAN 0–4095', async () => {
    const net = await inv.createNetwork({ installationId: instId, name: 'VLAN_A', cidr: ' 10.250.1.0/28 ', vlanId: 11, color: '#22c55e' });
    expect(net.cidr).toBe('10.250.1.0/28');
    const f = (p: object) => inv.createNetwork({ name: 'x', cidr: '10.0.0.0/24', ...p }).then(() => 'ok', (e: ValidationError) => e.field);
    expect(await f({ cidr: '10.250.1.8/28' })).toBe('cidr');
    expect(await f({ cidr: '10.0.0.0' })).toBe('cidr');
    expect(await f({ color: 'verde' })).toBe('color');
    expect(await f({ vlanId: -1 })).toBe('vlanId');
    expect(await f({ name: ' ' })).toBe('name');
    expect(await f({})).toBe('ok'); // red global
  });
  test('sugerencia de red: la más específica; empate = ambigua; solo redes de la instalación o globales', async () => {
    const g = await inv.createNetwork({ name: 'G', cidr: '10.0.0.0/8' });
    const a = await inv.createNetwork({ installationId: instId, name: 'A', cidr: '10.1.0.0/16' });
    const a2 = await inv.createNetwork({ installationId: instId, name: 'A2', cidr: '10.1.0.0/16' });
    const other = (await repo.createInstallation({ name: 'B', kind: 'otro' })).id;
    const b = await inv.createNetwork({ installationId: other, name: 'B', cidr: '10.1.1.0/24' });
    const nets = (await inv.snapshot()).networks;
    expect(suggestNetworks('10.2.2.2', nets, instId).map((x) => x.id)).toEqual([g.id]);
    expect(suggestNetworks('10.1.1.1', nets, instId).map((x) => x.id).sort()).toEqual([a.id, a2.id].sort());
    expect(suggestNetworks('10.1.1.1', nets, other).map((x) => x.id)).toEqual([b.id]);
    expect(suggestNetworks('192.168.0.1', nets, instId)).toEqual([]);
    expect(suggestNetworks('basura', nets, instId)).toEqual([]);
    expect((await inv.snapshot()).ipAddresses).toHaveLength(0); // nunca asocia por sí sola
  });
  test('borrar red con IP: pregunta; confirmar desvincula las IP, que se conservan', async () => {
    const net = await inv.createNetwork({ installationId: instId, name: 'R', cidr: '10.0.0.0/24' });
    const d = await dev('SW');
    await inv.createIp({ deviceId: d.id, role: 'local', address: '10.0.0.1', mask: '24', networkId: net.id });
    await expect(inv.deleteNetwork(net.id)).rejects.toBeInstanceOf(NeedsDecisionError);
    await inv.deleteNetwork(net.id, true);
    const s = await inv.snapshot();
    expect(s.networks).toHaveLength(0);
    expect(s.ipAddresses[0]).not.toHaveProperty('networkId');
  });
  test('una red usada por enlaces o esquemas no se borra', async () => {
    await new DexieStore(db).replaceAll(sampleData());
    await expect(inv.deleteNetwork('net-1', true)).rejects.toBeInstanceOf(InUseError);
  });
});

describe('campos personalizados', () => {
  test('alta, clave única por entidad, formato de clave y borrado que conserva valores', async () => {
    const f = await inv.createFieldDefinition({ entityType: 'device', key: 'armario', label: 'Armario', valueType: 'texto' });
    await expect(inv.createFieldDefinition({ entityType: 'device', key: 'armario', label: 'X', valueType: 'texto' })).rejects.toThrow(/Ya existe/);
    await inv.createFieldDefinition({ entityType: 'interface', key: 'armario', label: 'Armario', valueType: 'texto' });
    await expect(inv.createFieldDefinition({ entityType: 'device', key: 'Mal Clave', label: 'X', valueType: 'texto' })).rejects.toThrow(/clave/);
    const d = await dev('SW', { custom: { armario: 'A3' } });
    await inv.deleteFieldDefinition(f.id);
    expect((await inv.snapshot()).devices.find((x) => x.id === d.id)?.custom).toEqual({ armario: 'A3' });
  });
});

test('todo lo creado por la Fase 2 supera la validación Zod del backup y se restaura idéntico', async () => {
  const srv = await dev('SRV', { vendor: 'Acme', serial: 'SN1', location: 'Sala', notes: 'n', custom: { rack: 'R1' } });
  const vm = await dev('VM', { hostDeviceId: srv.id });
  const net = await inv.createNetwork({ installationId: instId, name: 'R', cidr: '10.250.1.0/28', vlanId: 11, color: '#22c55e', notes: 'x' });
  const itf = await inv.createInterface({ deviceId: srv.id, name: 'eno1', kind: 'fisica', portLabel: 'ETH1', notes: 'n' });
  await inv.createIp({ deviceId: srv.id, interfaceId: itf.id, role: 'local', address: '10.250.1.8', mask: '/28', gateway: '10.250.1.1', networkId: net.id, vlanId: 11, notes: 'n' });
  await inv.createIp({ deviceId: vm.id, role: 'nat_corporativa', address: '10.205.0.9', destiny: 'EXP' });
  await inv.createFieldDefinition({ entityType: 'device', key: 'rack', label: 'Rack', valueType: 'texto' });

  const store = new DexieStore(db);
  const original = await store.readAll();
  const text = serializeBackup(await buildBackup(original, { appVersion: 'test' }));
  const v = await validateBackupText(text);
  expect(v.ok, v.ok ? '' : JSON.stringify(v.errors)).toBe(true);

  const db2 = createDb(`inv-restore-${Math.random().toString(36).slice(2)}`);
  const r = await restoreReplaceAll({ store: new DexieStore(db2), appVersion: 'test', deliverPreBackup: async () => true }, { text, confirmReplaceAll: true });
  expect(r.ok).toBe(true);
  expect(canonicalData(await new DexieStore(db2).readAll())).toBe(canonicalData(original));
});
