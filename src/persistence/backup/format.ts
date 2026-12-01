import { canonicalJson } from '../../domain/canonicalJson';
import { sha256Hex } from '../../domain/checksum';
import type { BackupData, TableName } from '../../domain/types';
import { TABLE_NAMES, emptyData } from '../../domain/types';

export const BACKUP_FORMAT = 'pspnet-manager-backup';
export const CURRENT_FORMAT_VERSION = 1;

export interface BackupManifest {
  counts: Record<TableName, number>;
  checksum: { algorithm: 'SHA-256'; scope: 'data'; value: string };
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  manifest: BackupManifest;
  data: BackupData;
}

/** Garantiza que todas las tablas existen (vacías si faltan). */
export function normalizeData(partial: Partial<BackupData>): BackupData {
  const out = emptyData();
  for (const t of TABLE_NAMES) (out as Record<TableName, unknown[]>)[t] = [...(partial[t] ?? [])];
  return out;
}

export function countRows(data: BackupData): Record<TableName, number> {
  const counts = {} as Record<TableName, number>;
  for (const t of TABLE_NAMES) counts[t] = data[t].length;
  return counts;
}

/**
 * Forma canónica de los datos: cada tabla ordenada por id. IndexedDB devuelve las filas por clave
 * primaria, no por orden de inserción; el contenido (no el orden) es lo que se compara y se firma.
 */
export function canonicalData(data: BackupData): string {
  const sorted = {} as Record<string, unknown[]>;
  for (const t of TABLE_NAMES) sorted[t] = [...(data[t] ?? [])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return canonicalJson(sorted);
}

export async function dataChecksum(data: BackupData): Promise<string> {
  return sha256Hex(canonicalData(data));
}

export async function buildBackup(
  data: BackupData,
  meta: { appVersion: string; now?: Date },
): Promise<BackupFile> {
  const normalized = normalizeData(data);
  return {
    format: BACKUP_FORMAT,
    formatVersion: CURRENT_FORMAT_VERSION,
    appVersion: meta.appVersion,
    exportedAt: (meta.now ?? new Date()).toISOString(),
    manifest: {
      counts: countRows(normalized),
      checksum: { algorithm: 'SHA-256', scope: 'data', value: await dataChecksum(normalized) },
    },
    data: normalized,
  };
}

export function serializeBackup(file: BackupFile): string {
  return JSON.stringify(file, null, 2);
}

/** PSPnet_Backup_YYYY-MM-DD_HH-mm.json (hora local). */
export function backupFileName(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `PSPnet_Backup_${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}-${p(now.getMinutes())}.json`;
}
