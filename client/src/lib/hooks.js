import { useState, useEffect, useCallback } from 'react';

/** State kept in a Web Storage area ('local' | 'session'); never throws (private mode, quota, bad JSON). */
const areaOf = (area) => (area === 'local' ? localStorage : sessionStorage);

function useStoredState(area, key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = areaOf(area).getItem(key);
      return raw !== null ? JSON.parse(raw) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      areaOf(area).setItem(key, JSON.stringify(value));
    } catch { /* ignore */ }
  }, [area, key, value]);
  return [value, setValue];
}

/** localStorage-backed state: survives closing the browser (stack, language, saved items). */
export function useLocalStorage(key, initial) {
  return useStoredState('local', key, initial);
}

/**
 * sessionStorage-backed state: page state (filters, selected node, map view, last answer) that
 * survives switching tabs and reloading, and resets when the browser tab is closed.
 */
export function useSessionState(key, initial) {
  return useStoredState('session', key, initial);
}

/** Generic async loader: { data, loading, error, reload }. */
export function useAsync(fn, deps) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn()
      .then((data) => !cancelled && setState({ data, loading: false, error: null }))
      .catch((error) => !cancelled && setState({ data: null, loading: false, error }));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => load(), [load]);
  return { ...state, reload: load };
}

/** Browser tab title while a page is shown; the previous title comes back on leave. */
export function usePageTitle(title) {
  useEffect(() => {
    if (!title) return undefined;
    const prev = document.title;
    document.title = title;
    return () => { document.title = prev; };
  }, [title]);
}
