import type { TransactionalStore } from '../../src/persistence/ports';
import type { BackupData } from '../../src/domain/types';
import { emptyData } from '../../src/domain/types';

/**
 * Almacén en memoria para probar la lógica del motor de restauración.
 * Simula atomicidad por contrato (copia y sustitución). La atomicidad REAL de IndexedDB
 * se prueba con el adaptador Dexie + fake-indexeddb cuando haya dependencias instaladas.
 */
export class MemoryStore implements TransactionalStore {
  data: BackupData;
  writes = 0;
  failNextWrite = false;
  corruptNextWrite = false;
  constructor(initial: BackupData = emptyData()) { this.data = structuredClone(initial); }
  async readAll() { return structuredClone(this.data); }
  async replaceAll(next: BackupData) {
    this.writes++;
    if (this.failNextWrite) { this.failNextWrite = false; throw new Error('fallo simulado'); }
    const copy = structuredClone(next);
    if (this.corruptNextWrite) { this.corruptNextWrite = false; copy.devices.pop(); }
    this.data = copy;
  }
}
