import type { PspDb } from './db';
import type { TransactionalStore } from './ports';
import type { BackupData } from '../domain/types';
import { TABLE_NAMES, emptyData } from '../domain/types';

/** Adaptador Dexie: replaceAll es UNA transacción rw sobre las 14 tablas (todo o nada). */
export class DexieStore implements TransactionalStore {
  constructor(private readonly db: PspDb) {}

  async readAll(): Promise<BackupData> {
    return this.db.transaction('r', this.db.tables, async () => {
      const out = emptyData() as unknown as Record<string, unknown[]>;
      for (const t of TABLE_NAMES) out[t] = await this.db.table(t).toArray();
      return out as unknown as BackupData;
    });
  }

  async replaceAll(data: BackupData): Promise<void> {
    await this.db.transaction('rw', this.db.tables, async () => {
      for (const t of TABLE_NAMES) await this.db.table(t).clear();
      for (const t of TABLE_NAMES) if (data[t].length > 0) await this.db.table(t).bulkAdd(data[t]);
    });
  }
}
