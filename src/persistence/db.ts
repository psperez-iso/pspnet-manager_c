import Dexie from 'dexie';
import type { EntityTable } from 'dexie';
import type { TableEntityMap } from '../domain/types';

export type PspDb = Dexie & { [K in keyof TableEntityMap]: EntityTable<TableEntityMap[K], 'id'> };

export const DB_NAME = 'pspnet-manager';
export const SAFETY_DB_NAME = 'pspnet-manager-safety';

/**
 * Esquema Dexie v1 (14 tablas). Las migraciones futuras serán SOLO aditivas: nueva `version(n)`
 * con `.upgrade()` no destructivo; nunca se eliminan tablas ni datos al actualizar.
 */
export function createDb(name: string = DB_NAME): PspDb {
  const db = new Dexie(name) as PspDb;
  db.version(1).stores({
    installations: 'id, name, kind',
    devices: 'id, installationId, hostDeviceId, groupId',
    interfaces: 'id, deviceId',
    ipAddresses: 'id, deviceId, interfaceId, address, networkId',
    networks: 'id, installationId',
    connections: 'id, installationId',
    groups: 'id, installationId, parentId',
    diagrams: 'id, installationId',
    diagramNodes: 'id, diagramId, &[diagramId+ref.kind+ref.id]',
    validationVersions: 'id, installationId, diagramId',
    changeLog: 'id, createdAt',
    importTemplates: 'id',
    fieldDefinitions: 'id',
    settings: 'id',
  });
  return db;
}

/** Base separada para la copia interna de seguridad previa a una restauración (adicional, no sustituta). */
export interface SafetyCopy { id: string; savedAt: string; json: string }
export function createSafetyDb(name: string = SAFETY_DB_NAME) {
  const db = new Dexie(name) as Dexie & { copies: Dexie.Table<SafetyCopy, string> };
  db.version(1).stores({ copies: 'id' });
  return db;
}
