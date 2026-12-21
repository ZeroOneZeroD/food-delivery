import { useCallback, useEffect, useRef, useState } from 'react';

const KEY = 'chakula_token';
export const getToken = () => localStorage.getItem(KEY);
export const setToken = (t) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY));

let authFailHandler = () => {};
export const setAuthFailHandler = (fn) => (authFailHandler = fn);

export async function api(method, path, body) {
  const token = getToken();
  const res = await fetch('/api' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) authFailHandler();
    const err = new Error(data?.error || 'Request failed. Check your connection and try again.');
    err.status = res.status;
    throw err;
  }
  return data;
}

export function money(cents) {
  const whole = cents % 100 === 0;
  return (
    'KES ' +
    (cents / 100).toLocaleString('en-KE', {
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    })
  );
}

export function when(sqlite) {
  const d = new Date(sqlite.replace(' ', 'T') + 'Z');
  return d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Loads data, and reloads whenever the server announces an order change. */
export function useLive(load) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const loadRef = useRef(load);
  loadRef.current = load;

  const refresh = useCallback(async () => {
    try {
      setData(await loadRef.current());
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    refresh();
    const token = getToken();
    if (!token) return undefined;
    const es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
    es.onmessage = () => refresh();
    return () => es.close();
  }, [refresh]);

  return { data, error, refresh };
}
