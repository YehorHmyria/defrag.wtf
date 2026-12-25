import { useCallback, useEffect, useRef, useState } from 'react';
import { getMe, saveAccount, signOut as apiSignOut, deleteAccount } from './api';

const KEY = 'defrag_account';
const START = { mode: undefined, user: null };

/** The last known state, so a signed-in reader's page does not jump on load and works offline. The email is not kept. */
const kept = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || START; } catch { return START; }
};
const keep = ({ mode, user }) => {
  try { localStorage.setItem(KEY, JSON.stringify({ mode, user: user && { ...user, email: '' } })); } catch { /* storage blocked */ }
};

/**
 * mode: undefined (not known yet) | false (this server has no accounts) | 'live' | 'demo'.
 * save() shows the change at once and sends it; when the server refuses, the saved state comes back.
 */
export function useAccount() {
  const [state, setState] = useState(kept);
  const [error, setError] = useState(null);
  const [ready, setReady] = useState(false);
  const last = useRef(0); // only the answer to the newest change counts
  useEffect(() => keep(state), [state]);

  const refresh = useCallback(() => {
    const n = ++last.current;
    return getMe()
      .then(({ accounts, user }) => { if (n === last.current) setState({ mode: accounts, user }); })
      .catch(() => { /* offline: the last known state stays */ })
      .finally(() => setReady(true));
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const setUser = useCallback((user) => { last.current++; setError(null); setState((s) => ({ ...s, user })); }, []);
  const save = useCallback(async (fields) => {
    const n = ++last.current;
    setError(null);
    setState((s) => (s.user ? { ...s, user: { ...s.user, ...fields } } : s));
    try {
      const { user } = await saveAccount(fields);
      if (n === last.current) setState((s) => ({ ...s, user }));
    } catch {
      setError('save');
      refresh();
    }
  }, [refresh]);
  const signOut = useCallback(async () => { await apiSignOut(); setUser(null); }, [setUser]);
  const remove = useCallback(async () => { await deleteAccount(); setUser(null); }, [setUser]);

  return { ...state, ready, error, setUser, save, signOut, remove };
}
