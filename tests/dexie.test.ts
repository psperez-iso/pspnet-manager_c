import { test, expect } from 'vitest';
import Dexie from 'dexie';
import { createDb, createSafetyDb } from '../src/persistence/db';
import { DexieStore } from '../src/persistence/dexieStore';
import { Repo } from '../src/persistence/repo';
import { buildBackup, serializeBackup, canonicalData } from '../src/persistence/backup/format';
import { restoreReplaceAll } from '../src/persistence/backup/restore';
import { sampleData } from './helpers/fixtures';

let n = 0;
const fresh = () => createDb(`test-db-${++n}-${Math.random().toString(36).slice(2)}`);
const mk = async () => serializeBackup(await buildBackup(sampleData(), { appVersion: '0.1.0' }));

test('replaceAll + readAll: ida y vuelta exacta sobre IndexedDB (fake-indexeddb)', async () => {
  const store = new DexieStore(fresh());
  await store.replaceAll(sampleData());
  expect(canonicalData(await store.readAll())).toBe(canonicalData(sampleData()));
});

test('replaceAll es atómico: un fallo a mitad de escritura conserva los datos anteriores', async () => {
  const store = new DexieStore(fresh());
  const before = sampleData();
  await store.replaceAll(before);
  // Datos que violan el índice único [diagramId+ref.kind+ref.id] DESPUÉS de haber vaciado y escrito otras tablas.
  const bad = sampleData();
  bad.installations[0]!.name = 'NO DEBE PERSISTIR';
  bad.diagramNodes.push({ ...bad.diagramNodes[0]!, id: 'dn-dup' });
  await expect(store.replaceAll(bad)).rejects.toBeTruthy();
  expect(canonicalData(await store.readAll())).toBe(canonicalData(before));
});

test('restauración extremo a extremo con Dexie: reemplaza, verifica y entrega copia previa', async () => {
  const db = fresh();
  const store = new DexieStore(db);
  const prev = sampleData(); prev.installations[0]!.name = 'Anterior';
  await store.replaceAll(prev);
  let delivered = '';
  const safety = createSafetyDb(`safety-${++n}`);
  const r = await restoreReplaceAll({
    store, appVersion: '0.1.0',
    deliverPreBackup: async (f) => { delivered = serializeBackup(f); return true; },
    saveInternalSafetyCopy: async (f) => { await safety.copies.put({ id: 'last', savedAt: f.exportedAt, json: serializeBackup(f) }); },
  }, { text: await mk(), confirmReplaceAll: true });
  expect(r.ok).toBe(true);
  expect(canonicalData(await store.readAll())).toBe(canonicalData(sampleData()));
  expect(JSON.parse(delivered).data.installations[0].name).toBe('Anterior');
  expect((await safety.copies.get('last'))?.json).toBe(delivered);
});

test('restauración con fallo real de Dexie: datos anteriores intactos y etapa «escritura»', async () => {
  const store = new DexieStore(fresh());
  const prev = sampleData(); prev.installations[0]!.name = 'Anterior';
  await store.replaceAll(prev);
  // Backup válido para la validación (checksum correcto) pero rechazado por el índice único de la BD.
  const dup = sampleData();
  dup.diagramNodes.push({ ...dup.diagramNodes[0]!, id: 'dn-dup' });
  const text = serializeBackup(await buildBackup(dup, { appVersion: '0.1.0' }));
  const r = await restoreReplaceAll({ store, appVersion: '0.1.0', deliverPreBackup: async () => true }, { text, confirmReplaceAll: true });
  expect(!r.ok && r.stage).toBe('escritura');
  expect(canonicalData(await store.readAll())).toBe(canonicalData(prev));
});

test('backup inválido (JSON manipulado) no toca IndexedDB', async () => {
  const store = new DexieStore(fresh());
  const prev = sampleData();
  await store.replaceAll(prev);
  const c = JSON.parse(await mk()); c.data.devices[0].name = 'MANIPULADO';
  const r = await restoreReplaceAll({ store, appVersion: '0.1.0', deliverPreBackup: async () => true }, { text: JSON.stringify(c), confirmReplaceAll: true });
  expect(!r.ok && r.stage).toBe('validacion');
  expect(canonicalData(await store.readAll())).toBe(canonicalData(prev));
});

test('Zod: campo desconocido o tipo incorrecto con checksum válido → STRUCTURE_INVALID', async () => {
  const { validateBackupText } = await import('../src/persistence/backup/validate');
  const d = sampleData();
  (d.devices[0] as unknown as Record<string, unknown>)['campoInventado'] = 1;
  (d.installations[0] as unknown as Record<string, unknown>)['kind'] = 'nuclear';
  const text = serializeBackup(await buildBackup(d, { appVersion: '0.1.0' }));
  const v = await validateBackupText(text);
  expect(!v.ok && v.errors[0]?.code).toBe('STRUCTURE_INVALID');
});

test('repositorio: alta, recarga (nueva conexión a la misma BD), cascada y changeLog', async () => {
  const name = `persist-${++n}`;
  const repo = new Repo(createDb(name));
  const inst = await repo.createInstallation({ name: '  Parque Persistente ', kind: 'fotovoltaica', location: 'Sevilla' });
  expect(inst.name).toBe('Parque Persistente');
  await expect(repo.createInstallation({ name: '   ', kind: 'otro' })).rejects.toThrow();

  // «Cerrar y abrir»: otra instancia de Dexie sobre la misma base.
  repo.db.close();
  const again = new Repo(createDb(name));
  expect((await again.listInstallations()).map((i) => i.name)).toEqual(['Parque Persistente']);

  // Cascada: se carga el ejemplo y se borra su instalación.
  await new DexieStore(again.db).replaceAll(sampleData());
  const impact = await again.deleteImpact('inst-1');
  expect(impact).toMatchObject({ devices: 4, interfaces: 4, ipAddresses: 3, connections: 2, diagrams: 1 });
  await again.deleteInstallation('inst-1');
  const c = await again.counts();
  expect([c['devices'], c['interfaces'], c['ipAddresses'], c['connections'], c['diagramNodes'], c['groups'], c['networks']]).toEqual([0, 0, 0, 0, 0, 0, 0]);
  expect((await again.listChangeLog()).some((e) => e.op === 'eliminar')).toBe(true);
  expect(await again.listInstallations()).toEqual([]);
});

test('migración Dexie aditiva: subir de versión conserva los datos y añade tabla', async () => {
  const name = `migr-${++n}`;
  const v1 = createDb(name);
  await new DexieStore(v1).replaceAll(sampleData());
  v1.close();
  const v2 = new Dexie(name);
  v2.version(1).stores({
    installations: 'id, name, kind', devices: 'id, installationId, hostDeviceId, groupId', interfaces: 'id, deviceId',
    ipAddresses: 'id, deviceId, interfaceId, address, networkId', networks: 'id, installationId', connections: 'id, installationId',
    groups: 'id, installationId, parentId', diagrams: 'id, installationId', diagramNodes: 'id, diagramId, &[diagramId+ref.kind+ref.id]',
    validationVersions: 'id, installationId, diagramId', changeLog: 'id, createdAt', importTemplates: 'id', fieldDefinitions: 'id', settings: 'id',
  });
  v2.version(2).stores({ nuevaTabla: 'id' });
  await v2.open();
  expect(await v2.table('devices').count()).toBe(4);
  expect(await v2.table('diagramNodes').count()).toBe(3);
  expect(v2.tables.map((t) => t.name)).toContain('nuevaTabla');
  v2.close();
});

test('ajustes por defecto: se crean una vez y no se sobrescriben', async () => {
  const repo = new Repo(fresh());
  const a = await repo.ensureSettings();
  await repo.updateSettings({ theme: 'oscuro' });
  const b = await repo.ensureSettings();
  expect(a.networkColorRules.map((r) => r.cidr)).toEqual(['192.168.0.0/16', '10.205.0.0/16', '10.61.0.0/16']);
  expect(b.theme).toBe('oscuro');
});
