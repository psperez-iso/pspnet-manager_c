import type { ChangeLogEntry, ChangeLogRetention, Id } from '../domain/types';

/** Devuelve los IDs a podar según la política. No borra nada: la UI debe confirmar y ofrecer exportar antes. */
export function selectChangeLogToPrune(entries: ChangeLogEntry[], policy: ChangeLogRetention, now: Date): Id[] {
  const sorted = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const prune = new Set<Id>();
  if (policy.maxAgeDays !== undefined) {
    const limit = now.getTime() - policy.maxAgeDays * 86_400_000;
    for (const e of sorted) if (Date.parse(e.createdAt) < limit) prune.add(e.id);
  }
  if (policy.maxEntries !== undefined && sorted.length > policy.maxEntries) {
    for (const e of sorted.slice(0, sorted.length - policy.maxEntries)) prune.add(e.id);
  }
  return [...prune];
}
