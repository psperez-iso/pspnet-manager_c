import { useCallback, useEffect, useState } from 'react';

/** Carga asíncrona simple con recarga manual. La UI solo llama a repositorios, nunca a Dexie. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const reload = useCallback(() => { fn().then(setData).catch((e: Error) => setError(e.message)); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}
