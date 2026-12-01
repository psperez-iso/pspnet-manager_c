import { createDb, createSafetyDb } from '../persistence/db';
import { DexieStore } from '../persistence/dexieStore';
import { Repo } from '../persistence/repo';
import { Inventory } from '../persistence/inventory';

export const APP_VERSION = __APP_VERSION__;
export const db = createDb();
export const safetyDb = createSafetyDb();
export const repo = new Repo(db);
export const store = new DexieStore(db);
export const inventory = new Inventory(db);

/** Descarga un texto como archivo. No hay red: es un Blob local. */
export function downloadText(fileName: string, text: string, mime = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
