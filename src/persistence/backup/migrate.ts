import { buildBackup, CURRENT_FORMAT_VERSION } from './format';
import type { BackupFile } from './format';

/** Convierte un backup de la versión N a la N+1. Debe ser pura y no mutar la entrada. */
export type Migrator = (file: BackupFile) => BackupFile;

/** Registro de migradores explícitos. Vacío mientras solo exista formatVersion 1. */
export const MIGRATORS: Record<number, Migrator> = {};

export class MigrationError extends Error {
  constructor(public code: 'NO_MIGRATION_PATH' | 'MIGRATION_FAILED', message: string) {
    super(message);
  }
}

export async function migrateBackup(
  file: BackupFile,
  target: number = CURRENT_FORMAT_VERSION,
  registry: Record<number, Migrator> = MIGRATORS,
): Promise<BackupFile> {
  let current = file;
  while (current.formatVersion < target) {
    const from = current.formatVersion;
    const step = registry[from];
    if (!step) throw new MigrationError('NO_MIGRATION_PATH', `No hay migrador de la versión ${from} a ${from + 1}`);
    let next: BackupFile;
    try {
      next = step(structuredClone(current));
    } catch (e) {
      throw new MigrationError('MIGRATION_FAILED', `Fallo migrando de ${from} a ${from + 1}: ${(e as Error).message}`);
    }
    if (next.formatVersion !== from + 1) {
      throw new MigrationError('MIGRATION_FAILED', `El migrador ${from}→${from + 1} no actualizó formatVersion`);
    }
    current = next;
  }
  // El manifiesto se regenera tras migrar, para que describa los datos ya migrados.
  const rebuilt = await buildBackup(current.data, { appVersion: current.appVersion, now: new Date(current.exportedAt) });
  return { ...rebuilt, formatVersion: current.formatVersion };
}
