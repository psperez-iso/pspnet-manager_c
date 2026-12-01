import { checkReferences } from '../../domain/references';
import { validateRows } from '../../domain/schemas';
import type { Issue } from '../../domain/references';
import type { TableName } from '../../domain/types';
import { TABLE_NAMES } from '../../domain/types';
import { BACKUP_FORMAT, CURRENT_FORMAT_VERSION, countRows, dataChecksum } from './format';
import type { BackupFile } from './format';
import { MigrationError, migrateBackup } from './migrate';
import type { Migrator } from './migrate';

export type BackupErrorCode =
  | 'FILE_TOO_LARGE' | 'NOT_JSON' | 'NOT_PSPNET_BACKUP' | 'BAD_FORMAT_VERSION'
  | 'NEWER_FORMAT' | 'NO_MIGRATION_PATH' | 'MIGRATION_FAILED' | 'MANIFEST_INVALID'
  | 'CHECKSUM_MISMATCH' | 'COUNT_MISMATCH' | 'STRUCTURE_INVALID' | 'REFERENCE_ERRORS';

export interface BackupProblem { code: BackupErrorCode; message: string; detail?: Issue[] }

export type ValidationResult =
  | { ok: false; errors: BackupProblem[] }
  | {
      ok: true;
      file: BackupFile; // ya migrado a la versión actual
      migratedFrom?: number;
      warnings: Issue[];
      summary: { exportedAt: string; appVersion: string; formatVersion: number; counts: Record<TableName, number> };
    };

export interface ValidateOptions {
  maxChars?: number;
  registry?: Record<number, Migrator>;
  targetVersion?: number;
}

const fail = (code: BackupErrorCode, message: string, detail?: Issue[]): ValidationResult =>
  ({ ok: false, errors: [{ code, message, ...(detail ? { detail } : {}) }] });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Valida un backup SIN tocar ningún almacén. Orden: tamaño → JSON → envoltura → versión →
 * manifiesto → checksum → recuentos → estructura → migración → referencias.
 * Validación campo a campo con Zod tras migrar.
 */
export async function validateBackupText(text: string, opts: ValidateOptions = {}): Promise<ValidationResult> {
  const max = opts.maxChars ?? 250_000_000;
  const target = opts.targetVersion ?? CURRENT_FORMAT_VERSION;
  if (text.length > max) return fail('FILE_TOO_LARGE', 'El archivo supera el tamaño máximo admitido.');

  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return fail('NOT_JSON', 'El archivo no es JSON válido.'); }

  if (!isObj(raw) || raw['format'] !== BACKUP_FORMAT) return fail('NOT_PSPNET_BACKUP', 'El archivo no es una copia de PSPnet Manager.');
  const v = raw['formatVersion'];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return fail('BAD_FORMAT_VERSION', 'Versión de formato no válida.');
  if (v > target) return fail('NEWER_FORMAT', `La copia usa el formato ${v}, más nuevo que el soportado (${target}). Actualice la aplicación.`);

  const manifest = raw['manifest'];
  const data = raw['data'];
  if (!isObj(manifest) || !isObj(manifest['counts']) || !isObj(manifest['checksum']) ||
      manifest['checksum']['algorithm'] !== 'SHA-256' || typeof manifest['checksum']['value'] !== 'string' ||
      typeof raw['exportedAt'] !== 'string' || typeof raw['appVersion'] !== 'string' || !isObj(data)) {
    return fail('MANIFEST_INVALID', 'Falta el manifiesto o tiene un formato incorrecto.');
  }

  // Estructura mínima: cada tabla (si existe) es una lista de objetos con id de texto.
  for (const t of TABLE_NAMES) {
    const rows = data[t];
    if (rows === undefined) continue;
    if (!Array.isArray(rows) || rows.some((r) => !isObj(r) || typeof r['id'] !== 'string' || r['id'] === '')) {
      return fail('STRUCTURE_INVALID', `La tabla «${t}» tiene una estructura no válida.`);
    }
  }
  const full = { ...Object.fromEntries(TABLE_NAMES.map((t) => [t, []])), ...data } as unknown as BackupFile['data'];

  // Integridad del contenido tal como fue exportado (antes de migrar).
  if ((await dataChecksum(full)) !== manifest['checksum']['value']) {
    return fail('CHECKSUM_MISMATCH', 'La suma de comprobación no coincide: el archivo está corrupto o fue modificado.');
  }
  const counts = countRows(full);
  const declared = manifest['counts'] as Record<string, unknown>;
  const bad = TABLE_NAMES.filter((t) => declared[t] !== counts[t]);
  if (bad.length > 0) return fail('COUNT_MISMATCH', `Los recuentos del manifiesto no coinciden en: ${bad.join(', ')}.`);

  let file: BackupFile = {
    format: BACKUP_FORMAT, formatVersion: v, appVersion: raw['appVersion'], exportedAt: raw['exportedAt'],
    manifest: manifest as unknown as BackupFile['manifest'], data: full,
  };
  const migratedFrom = v < target ? v : undefined;
  try {
    file = await migrateBackup(file, target, opts.registry);
  } catch (e) {
    if (e instanceof MigrationError) return fail(e.code, e.message);
    throw e;
  }

  const bad2 = validateRows(file.data as unknown as Record<string, unknown[]>);
  if (bad2.length > 0) {
    const first = bad2[0]!;
    return fail('STRUCTURE_INVALID', `${bad2.length} problema(s) de estructura; el primero en «${first.table}» (${first.id}), campo «${first.path}»: ${first.message}.`);
  }

  const issues = checkReferences(file.data);
  const errors = issues.filter((i) => i.severity === 'error');
  if (errors.length > 0) return fail('REFERENCE_ERRORS', `${errors.length} error(es) de integridad referencial.`, errors);

  return {
    ok: true, file, ...(migratedFrom !== undefined ? { migratedFrom } : {}),
    warnings: issues.filter((i) => i.severity === 'warning'),
    summary: { exportedAt: file.exportedAt, appVersion: file.appVersion, formatVersion: file.formatVersion, counts: countRows(file.data) },
  };
}
