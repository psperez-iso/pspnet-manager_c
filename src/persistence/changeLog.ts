import type { PspDb } from './db';
import type { ChangeLogEntry, ChangeOp } from '../domain/types';

/** Añade una entrada al historial. Llamar SIEMPRE dentro de la misma transacción que la escritura. */
export function logChange(db: PspDb, op: ChangeOp, entityType: string, summary: string, entityId?: string): Promise<unknown> {
  const t = new Date().toISOString();
  const e: ChangeLogEntry = { id: globalThis.crypto.randomUUID(), createdAt: t, updatedAt: t, op, entityType, summary, ...(entityId ? { entityId } : {}) };
  return db.changeLog.add(e);
}
