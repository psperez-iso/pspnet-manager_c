import { test } from 'vitest';
import assert from 'node:assert/strict';
import { sampleData } from './helpers/fixtures';
import { MemoryStore } from './helpers/memoryStore';
import { canonicalJson } from '../src/domain/canonicalJson';
import { checkReferences } from '../src/domain/references';
import { buildBackup, serializeBackup, backupFileName, CURRENT_FORMAT_VERSION } from '../src/persistence/backup/format';
import type { BackupFile } from '../src/persistence/backup/format';
import { validateBackupText } from '../src/persistence/backup/validate';
import { restoreReplaceAll } from '../src/persistence/backup/restore';
import { migrateBackup } from '../src/persistence/backup/migrate';
import { dataChecksum } from '../src/persistence/backup/format';
import { selectChangeLogToPrune } from '../src/persistence/retention';
import { classifyStorage } from '../src/persistence/storageStatus';

const mk = async () => serializeBackup(await buildBackup(sampleData(), { appVersion: '0.1.0', now: new Date('2026-02-02T08:00:00Z') }));

test('los datos de ejemplo son referencialmente válidos y los nombres repetidos conviven', () => {
  const d = sampleData();
  assert.deepEqual(checkReferences(d).filter((i) => i.severity === 'error'), []);
  assert.equal(d.devices.filter((x) => x.name === 'SWITCH').length, 2);
});

test('canonicalJson ignora el orden de claves y omite undefined', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: undefined, c: 2 } }), canonicalJson({ a: { c: 2 }, b: 1 }));
  assert.throws(() => canonicalJson({ x: Infinity }));
});

test('ida y vuelta exacta: posiciones, enlaces, viewport e historial se conservan', async () => {
  const original = sampleData();
  const v = await validateBackupText(await mk());
  assert.ok(v.ok);
  assert.equal(canonicalJson(v.file.data), canonicalJson(original));
  assert.equal(v.file.data.diagramNodes[0]?.x, 120.5);
  assert.equal(v.file.data.diagrams[0]?.viewport.zoom, 0.8);
  assert.equal(v.summary.counts.connections, 2);
});

test('rechaza: no JSON, otro formato, versión futura, versión inválida', async () => {
  assert.equal((await validateBackupText('{no json')).ok, false);
  const f = JSON.parse(await mk()) as BackupFile;
  const code = async (m: (x: Record<string, unknown>) => void) => {
    const c = JSON.parse(JSON.stringify(f)); m(c);
    const r = await validateBackupText(JSON.stringify(c));
    return r.ok ? 'OK' : r.errors[0]?.code;
  };
  assert.equal(await code((c) => { c['format'] = 'otra-cosa'; }), 'NOT_PSPNET_BACKUP');
  assert.equal(await code((c) => { c['formatVersion'] = CURRENT_FORMAT_VERSION + 1; }), 'NEWER_FORMAT');
  assert.equal(await code((c) => { c['formatVersion'] = 'x'; }), 'BAD_FORMAT_VERSION');
  assert.equal(await code((c) => { delete c['manifest']; }), 'MANIFEST_INVALID');
});

test('JSON manipulado: cambiar un dato sin recalcular checksum → CHECKSUM_MISMATCH', async () => {
  const c = JSON.parse(await mk());
  c.data.devices[0].name = 'MANIPULADO';
  const r = await validateBackupText(JSON.stringify(c));
  assert.ok(!r.ok && r.errors[0]?.code === 'CHECKSUM_MISMATCH');
});

test('manipulación con checksum recalculado pero referencias rotas → REFERENCE_ERRORS', async () => {
  const c = JSON.parse(await mk());
  c.data.ipAddresses[0].deviceId = 'no-existe';
  c.manifest.checksum.value = await dataChecksum(c.data);
  const r = await validateBackupText(JSON.stringify(c));
  assert.ok(!r.ok && r.errors[0]?.code === 'REFERENCE_ERRORS');
  assert.ok(!r.ok && r.errors[0]?.detail?.some((i) => i.code === 'IP_DEVICE_MISSING'));
});

test('recuentos del manifiesto incorrectos → COUNT_MISMATCH', async () => {
  const c = JSON.parse(await mk());
  c.manifest.counts.devices = 99;
  const r = await validateBackupText(JSON.stringify(c));
  assert.ok(!r.ok && r.errors[0]?.code === 'COUNT_MISMATCH');
});

test('invariantes: enlace físico a segmento, ciclo anfitrión y VM con interfaz física', () => {
  const d = sampleData();
  d.connections[1]!.kind = 'fisica';
  d.devices.find((x) => x.id === 'dev-srv')!.hostDeviceId = 'dev-vm';
  d.interfaces.find((x) => x.id === 'if-vm-1')!.kind = 'fisica';
  const codes = checkReferences(d).map((i) => i.code);
  assert.ok(codes.includes('PHYSICAL_LINK_TO_NETWORK'));
  assert.ok(codes.includes('DEVICE_HOST_CYCLE'));
  assert.ok(codes.includes('VM_PHYSICAL_INTERFACE'));
});

test('migración: cadena explícita v1→v2→v3 y fallo si falta un eslabón', async () => {
  const f = await buildBackup(sampleData(), { appVersion: '0.1.0' });
  const bump = (n: number) => (x: BackupFile): BackupFile => ({ ...x, formatVersion: n });
  const out = await migrateBackup(f, 3, { 1: bump(2), 2: bump(3) });
  assert.equal(out.formatVersion, 3);
  await assert.rejects(() => migrateBackup(f, 3, { 1: bump(2) }), /No hay migrador/);
  await assert.rejects(() => migrateBackup(f, 2, { 1: (x) => x }), /no actualizó/);
});

const deps = (store: MemoryStore, delivered = true) => ({
  store, appVersion: '0.1.0', deliverPreBackup: async () => delivered,
});

test('restauración correcta reemplaza todo y verifica', async () => {
  const store = new MemoryStore();
  const r = await restoreReplaceAll(deps(store), { text: await mk(), confirmReplaceAll: true });
  assert.ok(r.ok);
  assert.equal(canonicalJson(store.data), canonicalJson(sampleData()));
});

test('sin confirmación explícita no se escribe nada', async () => {
  const store = new MemoryStore();
  const r = await restoreReplaceAll(deps(store), { text: await mk(), confirmReplaceAll: false });
  assert.ok(!r.ok && r.stage === 'confirmacion');
  assert.equal(store.writes, 0);
});

test('sin copia previa descargada no se escribe nada (la copia interna no la sustituye)', async () => {
  const store = new MemoryStore(sampleData());
  let internal = 0;
  const r = await restoreReplaceAll(
    { ...deps(store, false), saveInternalSafetyCopy: async () => { internal++; } },
    { text: await mk(), confirmReplaceAll: true },
  );
  assert.ok(!r.ok && r.stage === 'copia_previa');
  assert.equal(store.writes, 0);
  assert.equal(internal, 0);
});

test('backup inválido no modifica los datos existentes', async () => {
  const store = new MemoryStore(sampleData());
  const before = canonicalJson(store.data);
  const c = JSON.parse(await mk()); c.data.devices[0].name = 'X';
  const r = await restoreReplaceAll(deps(store), { text: JSON.stringify(c), confirmReplaceAll: true });
  assert.ok(!r.ok && r.stage === 'validacion');
  assert.equal(store.writes, 0);
  assert.equal(canonicalJson(store.data), before);
});

test('fallo de escritura conserva los datos anteriores', async () => {
  const store = new MemoryStore(sampleData());
  const before = canonicalJson(store.data);
  store.failNextWrite = true;
  const empty = serializeBackup(await buildBackup(sampleData(), { appVersion: '0.1.0' }));
  const r = await restoreReplaceAll(deps(store), { text: empty, confirmReplaceAll: true });
  assert.ok(!r.ok && r.stage === 'escritura');
  assert.equal(canonicalJson(store.data), before);
});

test('verificación posterior detecta escritura corrupta y revierte', async () => {
  const prev = sampleData(); prev.installations[0]!.name = 'Anterior';
  const store = new MemoryStore(prev);
  const before = canonicalJson(store.data);
  store.corruptNextWrite = true;
  const r = await restoreReplaceAll(deps(store), { text: await mk(), confirmReplaceAll: true });
  assert.ok(!r.ok && r.stage === 'verificacion' && r.rolledBack === true);
  assert.equal(canonicalJson(store.data), before);
});

test('nombre de archivo de backup', () => {
  assert.equal(backupFileName(new Date(2026, 10, 30, 9, 5)), 'PSPnet_Backup_2026-11-30_09-05.json');
});

test('retención del historial: por antigüedad y por número, sin borrar', () => {
  const mkE = (i: number, iso: string) => ({ id: `l${i}`, createdAt: iso, updatedAt: iso, op: 'editar' as const, entityType: 'device', summary: 's' });
  const entries = [mkE(1, '2025-01-01T00:00:00Z'), mkE(2, '2026-11-01T00:00:00Z'), mkE(3, '2026-11-20T00:00:00Z'), mkE(4, '2026-11-25T00:00:00Z')];
  const now = new Date('2026-11-30T00:00:00Z');
  assert.deepEqual(selectChangeLogToPrune(entries, { maxAgeDays: 90 }, now), ['l1']);
  assert.deepEqual(selectChangeLogToPrune(entries, { maxEntries: 2 }, now).sort(), ['l1', 'l2']);
  assert.deepEqual(selectChangeLogToPrune(entries, {}, now), []);
});

test('aviso de espacio: umbrales configurables y desconocido sin datos', () => {
  assert.equal(classifyStorage(50, 100).level, 'ok');
  assert.equal(classifyStorage(75, 100).level, 'aviso');
  assert.equal(classifyStorage(95, 100).level, 'critico');
  assert.equal(classifyStorage(60, 100, { warn: 0.5, critical: 0.8 }).level, 'aviso');
  assert.equal(classifyStorage(undefined, 100).level, 'desconocido');
});

test('el checksum no depende del orden de las filas (IndexedDB devuelve por clave primaria)', async () => {
  const a = sampleData();
  const b = sampleData();
  b.devices.reverse(); b.interfaces.reverse(); b.diagramNodes.reverse();
  assert.equal(await dataChecksum(a), await dataChecksum(b));
  b.devices[0]!.name = 'otro';
  assert.notEqual(await dataChecksum(a), await dataChecksum(b));
});
