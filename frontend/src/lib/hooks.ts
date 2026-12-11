import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

/** Fetch + optional polling. `deps` change -> refetch. */
/** `alwaysPoll`: keep polling when Auto Refresh is off (the signal chime must not depend on it). */
export function useApi<T>(fn: () => Promise<T>, deps: unknown[] = [], pollMs?: number, alwaysPoll = false) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const { autoRefresh, tick } = useRefresh();

  const load = useCallback(async () => {
    try {
      const d = await fnRef.current();
      setData(d);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  useEffect(() => {
    if (!pollMs || !(autoRefresh || alwaysPoll)) return;
    const id = setInterval(load, pollMs);
    return () => clearInterval(id);
  }, [pollMs, autoRefresh, alwaysPoll, load]);

  return { data, error, loading, reload: load, setData };
}

/** App-wide auto-refresh switch + a "tick" to force reloads (e.g. after SCAN NOW). */
export const RefreshContext = createContext<{ autoRefresh: boolean; setAutoRefresh: (v: boolean) => void; tick: number; bump: () => void }>({
  autoRefresh: true,
  setAutoRefresh: () => {},
  tick: 0,
  bump: () => {},
});
export const useRefresh = () => useContext(RefreshContext);

/** Filters passed in the URL by the chat's "open full ↗" link (#16); read once at mount, works without a router. */
export function urlFilters(keys: string[]): Record<string, string> {
  const q = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  return Object.fromEntries(keys.flatMap((k) => (q.get(k) ? [[k, q.get(k)!]] : [])));
}
