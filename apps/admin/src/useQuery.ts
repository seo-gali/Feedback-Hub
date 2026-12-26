import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from './api';

export function useQuery<T>(path: string | null, scope: unknown = '', revision: unknown = 0) {
  const [state, setState] = useState<{ scope: unknown; path?: string; data?: T; error: string; loading: boolean }>({ scope, error: '', loading: Boolean(path) });
  const [reloads, setReloads] = useState(0);
  const epoch = useRef(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController(), started = ++epoch.current;
    const settle = (next: { data?: T; error: string }) => {
      if (controller.signal.aborted) return;
      setState((previous) => started === epoch.current || previous.path !== path ? { ...(previous.scope === scope && { path: previous.path, data: previous.data }), ...(next.error ? {} : { path }), ...next, scope, loading: false } : { ...previous, loading: false });
    };
    setState((previous) => ({ ...(previous.scope === scope && { path: previous.path, data: previous.data }), scope, error: '', loading: true }));
    api<T>(path, { signal: controller.signal }).then((data) => settle({ data, error: '' }), (reason) => settle({ error: errorMessage(reason) }));
    return () => controller.abort();
  }, [path, scope, revision, reloads]);
  const mutate = useCallback((change: (data: T) => T) => {
    epoch.current++;
    setState((previous) => previous.data === undefined ? previous : { ...previous, data: change(previous.data) });
  }, []);
  const reload = useCallback(() => setReloads((value) => value + 1), []);
  const current = path !== null && state.scope === scope;
  return { data: current ? state.data : undefined, error: current ? state.error : '', loading: Boolean(path) && (!current || state.loading), mutate, reload };
}
