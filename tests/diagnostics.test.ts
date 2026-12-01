import { test, expect } from 'vitest';
import { analyze, checkIp } from '../src/domain/diagnostics';
import { sampleData } from './helpers/fixtures';
import type { IpAddress, Network } from '../src/domain/types';

const T = '2026-01-01T10:00:00.000Z';
const net: Network = { id: 'n', createdAt: T, updatedAt: T, name: 'RED', cidr: '10.250.1.0/28', vlanId: 11, hidden: false };
const mkIp = (o: Partial<IpAddress>): IpAddress => ({ id: 'i', createdAt: T, updatedAt: T, deviceId: 'dev-sw1', role: 'local', address: '10.250.1.8', prefix: 28, hidden: false, custom: {}, ...o });
const codes = (ip: IpAddress, n?: Network) => checkIp(ip, n).map((f) => f.code);

test('IP coherente: sin avisos', () => expect(codes(mkIp({ gateway: '10.250.1.1', vlanId: 11 }), net)).toEqual([]));
test('IP fuera de la red, red/broadcast y prefijo o VLAN distintos', () => {
  expect(codes(mkIp({ address: '10.250.2.8' }), net)).toContain('IP_FUERA_DE_RED');
  expect(codes(mkIp({ address: '10.250.1.0' }), net)).toContain('IP_ES_RED_O_BROADCAST');
  expect(codes(mkIp({ address: '10.250.1.15' }), net)).toContain('IP_ES_RED_O_BROADCAST');
  expect(codes(mkIp({ prefix: 24 }), net)).toContain('PREFIJO_DISTINTO_DE_RED');
  expect(codes(mkIp({ vlanId: 99 }), net)).toContain('VLAN_DISTINTA_DE_RED');
});
test('gateway: fuera de subred, igual a la IP, broadcast e inválido', () => {
  expect(codes(mkIp({ gateway: '10.250.9.1' }), net)).toContain('GATEWAY_FUERA_DE_SUBRED');
  expect(codes(mkIp({ gateway: '10.250.1.8' }), net)).toContain('GATEWAY_ES_LA_PROPIA_IP');
  expect(codes(mkIp({ gateway: '10.250.1.15' }), net)).toContain('GATEWAY_FUERA_DE_SUBRED');
  expect(codes(mkIp({ gateway: 'xx' }), net)).toContain('GATEWAY_INVALIDO');
});
test('IP sin red ni prefijo avisa; NAT/corporativa sin red no', () => {
  expect(codes(mkIp({ prefix: undefined }))).toContain('IP_SIN_RED_CON_PREFIJO');
  expect(codes(mkIp({ prefix: undefined, role: 'nat_corporativa' }))).toEqual([]);
});
test('datos de ejemplo: la IP NAT sin interfaz no genera aviso; interfaz sin IP sí', () => {
  const f = analyze(sampleData());
  expect(f.some((x) => x.recordId === 'ip-2')).toBe(false);
  expect(f.filter((x) => x.code === 'INTERFAZ_SIN_IP').map((x) => x.recordId).sort()).toEqual(['if-srv-1', 'if-srv-v']);
});
test('duplicados: misma red e instalación avisa; otra instalación no', () => {
  const d = sampleData();
  d.ipAddresses.push({ ...mkIp({ id: 'ip-dup', deviceId: 'dev-sw2', address: '10.250.1.8', networkId: 'net-1' }) });
  d.ipAddresses[0]!.networkId = 'net-1';
  const dup = analyze(d).filter((x) => x.code === 'IP_DUPLICADA');
  expect(dup.map((x) => x.recordId).sort()).toEqual(['ip-1', 'ip-dup']);
  d.installations.push({ id: 'inst-2', createdAt: T, updatedAt: T, name: 'Otro', kind: 'otro', custom: {} });
  d.devices.push({ id: 'dev-x', createdAt: T, updatedAt: T, installationId: 'inst-2', name: 'X', type: 'SW', hidden: false, custom: {} });
  d.ipAddresses.push(mkIp({ id: 'ip-otra', deviceId: 'dev-x', address: '10.250.1.8', networkId: 'net-1' }));
  expect(analyze(d).filter((x) => x.code === 'IP_DUPLICADA').length).toBe(2);
  expect(analyze(d, 'inst-2').filter((x) => x.code === 'IP_DUPLICADA').length).toBe(0);
});

test('rendimiento: 1000 dispositivos y 3000 IP se analizan en bastante menos de un segundo', () => {
  const d = sampleData();
  for (let i = 0; i < 1000; i++) {
    const id = `bulk-${i}`;
    d.devices.push({ id, createdAt: T, updatedAt: T, installationId: 'inst-1', name: `D${i}`, type: 'SW', hidden: false, custom: {} });
    for (let k = 0; k < 3; k++) d.ipAddresses.push(mkIp({ id: `${id}-ip${k}`, deviceId: id, address: `10.${k}.${(i >> 8) & 255}.${i & 255}`, prefix: 16 }));
  }
  const t0 = performance.now();
  const f = analyze(d);
  expect(performance.now() - t0).toBeLessThan(1000);
  expect(f.length).toBeGreaterThan(0);
});
