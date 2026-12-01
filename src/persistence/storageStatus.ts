export type StorageLevel = 'desconocido' | 'ok' | 'aviso' | 'critico';

export function classifyStorage(
  usage: number | undefined,
  quota: number | undefined,
  thresholds: { warn: number; critical: number } = { warn: 0.7, critical: 0.9 },
): { level: StorageLevel; ratio?: number } {
  if (usage === undefined || quota === undefined || quota <= 0) return { level: 'desconocido' };
  const ratio = usage / quota;
  const level: StorageLevel = ratio >= thresholds.critical ? 'critico' : ratio >= thresholds.warn ? 'aviso' : 'ok';
  return { level, ratio };
}

export function formatBytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = n; let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
