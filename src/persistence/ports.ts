import type { BackupData } from '../domain/types';

/**
 * Puerto de almacenamiento. El adaptador Dexie implementará replaceAll con UNA transacción
 * de lectura/escritura sobre todas las tablas: o se aplica todo o no se aplica nada.
 */
export interface TransactionalStore {
  readAll(): Promise<BackupData>;
  replaceAll(data: BackupData): Promise<void>;
}
