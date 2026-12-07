import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';

const AuthContext = createContext(null);

const IDLE_LIVE = { status: 'idle', error: null, retryInMs: null, lastEventAt: null };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [deriv, setDeriv] = useState(null);
  const [derivLive, setDerivLive] = useState(IDLE_LIVE);
  const [loading, setLoading] = useState(true);
  const [derivOAuth, setDerivOAuth] = useState({ configured: false, loading: true });
  const [derivStreamNonce, setDerivStreamNonce] = useState(0);
  const streamRef = useRef(null);

  const applyPayload = useCallback((payload) => {
    setUser(payload?.user || null);
    setWallet(payload?.wallet || null);
    setDeriv(payload?.deriv || null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const payload = await api.get('/auth/me');
      applyPayload(payload);
      return payload;
    } catch (err) {
      if (err.status === 401) {
        setUser(null);
        setWallet(null);
        setDeriv(null);
      }
      return null;
    }
  }, [applyPayload]);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  useEffect(() => {
    let active = true;
    api.get('/deriv/oauth/status')
      .then((status) => {
        if (active) setDerivOAuth({ ...status, loading: false });
      })
      .catch(() => {
        if (active) setDerivOAuth({ configured: false, loading: false, error: true });
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    streamRef.current?.close();
    streamRef.current = null;

    if (!user || !deriv?.loginid) {
      setDerivLive(IDLE_LIVE);
      return undefined;
    }
    if (deriv.status !== 'active' || deriv.expired) {
      setDerivLive({
        status: deriv.status === 'revoked' ? 'revoked' : deriv.status === 'expired' ? 'expired' : 'unavailable',
        error: deriv.status === 'revoked'
          ? 'Deriv authorization was revoked. Reconnect your account.'
          : deriv.status === 'expired'
            ? 'Deriv authorization expired. Reconnect your account.'
            : 'This Deriv connection cannot receive live balance updates.',
        retryInMs: null,
        lastEventAt: null,
      });
      return undefined;
    }
    if (typeof EventSource === 'undefined') {
      setDerivLive({ status: 'unavailable', error: 'This browser does not support live balance updates.', retryInMs: null, lastEventAt: null });
      return undefined;
    }

    setDerivLive({ status: 'connecting', error: null, retryInMs: null, lastEventAt: null });
    const source = new EventSource(`/api/deriv/stream?loginid=${encodeURIComponent(deriv.loginid)}`);
    streamRef.current = source;

    const parse = (event) => {
      try { return JSON.parse(event.data); } catch { return null; }
    };

    const onStatus = (event) => {
      const data = parse(event);
      if (!data) return;
      const nextStatus = data.status === 'disconnected' ? 'reconnecting' : data.status;
      setDerivLive((current) => ({
        ...current,
        status: nextStatus || current.status,
        error: data.error || null,
        retryInMs: Number.isFinite(data.retry_in_ms) ? data.retry_in_ms : null,
        lastEventAt: Date.now(),
      }));
    };

    const onSnapshot = (event) => {
      const data = parse(event);
      if (!data?.connection) return;
      setDeriv((current) => {
        if (!current || current.loginid !== data.connection.loginid) return data.connection;
        return { ...current, ...data.connection };
      });
    };

    const onBalance = (event) => {
      const data = parse(event);
      if (!data || typeof data.loginid !== 'string' || !Number.isFinite(Number(data.balance))) return;
      const balance = Number(data.balance);
      setDeriv((current) => {
        if (!current) return current;
        const selected = current.loginid === data.loginid;
        const accounts = (current.accounts || []).map((account) => (
          account.loginid === data.loginid
            ? { ...account, balance, currency: data.currency || account.currency }
            : account
        ));
        return {
          ...current,
          ...(selected ? { balance, currency: data.currency || current.currency } : {}),
          accounts,
          last_verified_at: data.synced_at || current.last_verified_at,
          updated_at: data.synced_at || current.updated_at,
        };
      });
      setDerivLive((current) => ({ ...current, status: 'live', error: null, retryInMs: null, lastEventAt: Date.now() }));
    };

    const onStreamError = (event) => {
      const data = parse(event);
      setDerivLive((current) => ({
        ...current,
        status: 'error',
        error: data?.message || 'Live balance updates are unavailable.',
        retryInMs: null,
        lastEventAt: Date.now(),
      }));
      if (data?.fatal) {
        source.close();
        if (streamRef.current === source) streamRef.current = null;
      }
    };

    source.addEventListener('snapshot', onSnapshot);
    source.addEventListener('status', onStatus);
    source.addEventListener('balance', onBalance);
    source.addEventListener('stream-error', onStreamError);
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) {
        setDerivLive((current) => ({ ...current, status: 'error', error: 'Live balance updates stopped. Refresh the page to reconnect.' }));
      } else {
        setDerivLive((current) => ({ ...current, status: 'reconnecting', error: 'Reconnecting to the Deriv balance stream…' }));
      }
    };

    return () => {
      source.close();
      if (streamRef.current === source) streamRef.current = null;
    };
  }, [user?.id, deriv?.loginid, deriv?.status, deriv?.expired, derivStreamNonce]);

  const login = useCallback(async (email, password) => {
    const payload = await api.post('/auth/login', { email, password });
    applyPayload(payload);
    return payload;
  }, [applyPayload]);

  const register = useCallback(async (name, email, password) => {
    const payload = await api.post('/auth/register', { name, email, password });
    applyPayload(payload);
    return payload;
  }, [applyPayload]);

  const demo = useCallback(async () => {
    const payload = await api.post('/auth/demo');
    applyPayload(payload);
    return payload;
  }, [applyPayload]);

  const derivLogin = useCallback(async (token, appId = '') => {
    const payload = await api.post('/auth/deriv', { token, appId });
    applyPayload(payload);
    return payload;
  }, [applyPayload]);

  const startDerivOAuth = useCallback(() => {
    window.location.assign('/api/deriv/oauth/start');
  }, []);

  const completeDerivOAuth = useCallback(async (code, state) => {
    const payload = await api.post('/deriv/oauth/callback', { code, state });
    applyPayload(payload);
    return payload;
  }, [applyPayload]);

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* ignore */ }
    setUser(null);
    setWallet(null);
    setDeriv(null);
  }, []);

  const connectDeriv = useCallback(async (token, appId = '') => {
    const payload = await api.post('/deriv/connect', { token, appId });
    setDeriv(payload.connection);
    return payload;
  }, []);

  const refreshDeriv = useCallback(async () => {
    const payload = await api.post('/deriv/refresh');
    setDeriv(payload.connection);
    return payload;
  }, []);

  const selectDerivAccount = useCallback(async (loginid) => {
    const payload = await api.post('/deriv/account', { loginid });
    setDeriv(payload.connection);
    return payload;
  }, []);

  const reconnectDerivStream = useCallback(() => {
    setDerivStreamNonce((value) => value + 1);
  }, []);

  const disconnectDeriv = useCallback(async () => {
    const payload = await api.del('/deriv/connect');
    setDeriv(null);
    return payload;
  }, []);

  const updateWallet = useCallback((next) => {
    if (next) setWallet(next);
  }, []);

  const value = useMemo(() => ({
    user, wallet, deriv, derivLive, derivOAuth, loading,
    isAuthenticated: !!user,
    isAdmin: user?.role === 'admin',
    login, register, demo, derivLogin, startDerivOAuth, completeDerivOAuth, logout, refresh,
    connectDeriv, refreshDeriv, selectDerivAccount, reconnectDerivStream, disconnectDeriv, updateWallet, setWallet,
  }), [user, wallet, deriv, derivLive, derivOAuth, loading, login, register, demo, derivLogin, startDerivOAuth, completeDerivOAuth, logout, refresh, connectDeriv, refreshDeriv, selectDerivAccount, reconnectDerivStream, disconnectDeriv, updateWallet]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
