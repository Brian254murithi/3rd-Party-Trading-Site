import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, KeyRound, LogOut, RefreshCcw, ShieldCheck, Trash2, UserRound, Wallet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTrading } from '../context/TradingContext';
import { useToast } from '../context/ToastContext';
import { usd } from '../lib/format';
import { Modal, RiskNote, Spinner, Toggle } from './ui';

function formatTimestamp(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

const STATUS_LABELS = {
  active: 'authorized',
  expired: 'expired',
  revoked: 'revoked',
  insufficient_scope: 'scope missing',
};

function providerLabel(provider) {
  if (provider === 'oauth2') return 'OAuth 2.0 + PKCE';
  if (provider === 'pat') return 'Personal Access Token';
  return 'Legacy API token';
}

export default function AccountModal({ open, onClose }) {
  const auth = useAuth();
  const trading = useTrading();
  const toast = useToast();
  const navigate = useNavigate();
  const [token, setToken] = useState('');
  const [appId, setAppId] = useState('');
  const [busy, setBusy] = useState('');
  const [showToken, setShowToken] = useState(false);

  const connect = async (event) => {
    event.preventDefault();
    setBusy('connect');
    try {
      const payload = await auth.connectDeriv(token.trim(), appId.trim());
      setToken('');
      setAppId('');
      setShowToken(false);
      toast.success(payload.notice || 'Deriv account connected.', 'Connection verified');
    } catch (err) {
      toast.error(err.message, 'Deriv connection failed');
    } finally {
      setBusy('');
    }
  };

  const refresh = async () => {
    setBusy('refresh');
    try {
      await auth.refreshDeriv();
      toast.success('Deriv account snapshot refreshed.', 'Connection verified');
    } catch (err) {
      toast.error(err.message, 'Refresh failed');
    } finally {
      setBusy('');
    }
  };

  const switchAccount = async (loginid) => {
    if (!loginid || loginid === auth.deriv?.loginid) return;
    setBusy(`account:${loginid}`);
    try {
      await auth.selectDerivAccount(loginid);
      toast.success(`Now viewing ${loginid}.`, 'Deriv account switched');
    } catch (err) {
      toast.error(err.message, 'Could not switch Deriv account');
    } finally {
      setBusy('');
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Disconnect and delete the stored Deriv token from this profile?')) return;
    setBusy('disconnect');
    try {
      const result = await auth.disconnectDeriv();
      toast.info(
        result?.remote_revoked
          ? 'Deriv provider access was revoked and the local token was deleted.'
          : 'The local Deriv token was deleted. You can also revoke app access in your Deriv account settings.',
        'Disconnected',
      );
    } catch (err) {
      toast.error(err.message, 'Disconnect failed');
    } finally {
      setBusy('');
    }
  };

  const reset = async () => {
    if (!window.confirm('Reset your paper wallet to $10,000? This does not delete trade history.')) return;
    setBusy('reset');
    try {
      await trading.resetBalance();
    } finally {
      setBusy('');
    }
  };

  const logout = async () => {
    await auth.logout();
    onClose();
    navigate('/', { replace: true });
  };

  const derivStatus = auth.deriv?.status || 'active';
  const derivHealthy = derivStatus === 'active';
  const statusLabel = STATUS_LABELS[derivStatus] || derivStatus;
  const liveStatus = auth.derivLive?.status || 'idle';
  const liveLabel = liveStatus === 'live'
    ? 'live'
    : liveStatus === 'connecting'
      ? 'connecting'
      : liveStatus === 'reconnecting'
        ? 'reconnecting'
        : liveStatus === 'error' || liveStatus === 'unavailable'
          ? 'sync paused'
          : liveStatus;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Account & workspace"
      subtitle="Profile, Deriv authorization and paper-wallet controls."
      icon={UserRound}
      maxWidth={560}
      footer={<button type="button" className="btn btn-outline" onClick={onClose}>Close</button>}
    >
      <div className="account-modal">
        <div className="account-identity">
          <span className="avatar" style={{ width: '2.5rem', height: '2.5rem', fontSize: '.9rem' }}>{(auth.user?.name || 'U').slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>{auth.user?.name}</strong>
            <span className="muted">{auth.user?.email}</span>
            <div className="flex items-center gap-1 mt-1">
              <span className={`badge ${auth.isAdmin ? 'badge-primary' : ''}`}>{auth.user?.role}</span>
              <span className="badge badge-live">{auth.user?.status}</span>
            </div>
          </div>
        </div>

        <div className="account-grid">
          <div><span>Paper balance</span><strong className="mono">{usd(trading.walletBalance)}</strong></div>
          <div><span>Open positions</span><strong className="mono">{trading.openTrades.length}</strong></div>
          <div><span>Strategies saved</span><strong className="mono">{trading.strategies.length}</strong></div>
          <div><span>Session P/L</span><strong className={`mono ${trading.sessionPnl >= 0 ? 'rise' : 'fall'}`}>{usd(trading.sessionPnl)}</strong></div>
        </div>

        <section className="account-section">
          <div className="flex items-center justify-between">
            <h3><ShieldCheck size={14} /> Deriv account</h3>
            {auth.deriv ? (
              <div className="flex items-center gap-1 flex-wrap justify-end">
                <span className={`badge ${derivHealthy ? 'badge-live' : derivStatus === 'insufficient_scope' ? 'badge-sim' : 'badge-fall'}`}>
                  <i className="dot" /> {statusLabel}
                </span>
                {derivHealthy && (
                  <span className={`badge ${liveStatus === 'live' ? 'badge-live' : liveStatus === 'error' ? 'badge-fall' : 'badge-sim'}`}>
                    <i className="dot" /> {liveLabel}
                  </span>
                )}
              </div>
            ) : <span className="badge">not connected</span>}
          </div>
          {auth.deriv ? (
            <>
              <div className="deriv-card">
                <div><span>Login</span><strong className="mono">{auth.deriv.loginid}</strong></div>
                <div><span>Currency</span><strong className="mono">{auth.deriv.currency}</strong></div>
                <div><span>Account</span><strong>{auth.deriv.is_virtual ? 'Demo' : 'Real'}</strong></div>
                <div><span>{liveStatus === 'live' ? 'Live Deriv balance' : 'Last verified balance'}</span><strong className="mono">{Number(auth.deriv.balance).toFixed(2)}</strong></div>
                <div><span>Method</span><strong>{providerLabel(auth.deriv.provider)}</strong></div>
                <div><span>{liveStatus === 'live' ? 'Last sync' : 'Last verified'}</span><strong>{formatTimestamp(auth.deriv.last_verified_at)}</strong></div>
                {auth.deriv.provider === 'oauth2' && (
                  <div><span>Token expiry</span><strong>{formatTimestamp(auth.deriv.expires_at)}</strong></div>
                )}
                {auth.deriv.scopes?.length > 0 && (
                  <div><span>Scopes</span><strong className="mono">{auth.deriv.scopes.join(' ')}</strong></div>
                )}
              </div>

              {auth.deriv.accounts?.length > 0 && (
                <div className="deriv-accounts">
                  <span className="label">Authorized Deriv accounts (read-only)</span>
                  {auth.deriv.accounts.map((account) => (
                    <button
                      key={account.loginid}
                      type="button"
                      className={account.loginid === auth.deriv.loginid ? 'active' : ''}
                      onClick={() => switchAccount(account.loginid)}
                      disabled={!!busy}
                      aria-pressed={account.loginid === auth.deriv.loginid}
                    >
                      <span>
                        <strong className="mono">{account.loginid}</strong>
                        <small>{account.is_virtual ? 'Demo' : 'Real'} · {account.account_type || account.status}</small>
                      </span>
                      {busy === `account:${account.loginid}`
                        ? <Spinner size={13} />
                        : <strong className="mono">{Number(account.balance).toFixed(2)} {account.currency}</strong>}
                    </button>
                  ))}
                </div>
              )}

              {!derivHealthy && (
                <RiskNote>
                  Deriv authorization is {statusLabel}. Balances shown are the last verified snapshot; reconnect to resume live updates.
                </RiskNote>
              )}
              {derivHealthy && auth.derivLive?.error && (
                <RiskNote>
                  {auth.derivLive.error}{' '}
                  <button type="button" className="deriv-inline-action" onClick={auth.reconnectDerivStream}>Retry live sync</button>
                </RiskNote>
              )}

              <div className="flex gap-2 mt-2 flex-wrap">
                <button type="button" className="btn btn-sm btn-outline" onClick={refresh} disabled={!!busy || !derivHealthy}>
                  {busy === 'refresh' ? <Spinner size={12} /> : <RefreshCcw size={12} />} Refresh
                </button>
                {!derivHealthy && auth.derivOAuth?.configured && (
                  <button type="button" className="btn btn-sm btn-primary" onClick={auth.startDerivOAuth} disabled={!!busy}>
                    <ShieldCheck size={12} /> Reconnect
                  </button>
                )}
                <button type="button" className="btn btn-sm btn-ghost" onClick={disconnect} disabled={!!busy}>
                  {busy === 'disconnect' ? <Spinner size={12} /> : <Trash2 size={12} />} Disconnect
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="hint mt-1">
                Link Deriv with OAuth 2.0 + PKCE to see demo and real account balances. The workspace never
                receives your Deriv password, exchanges the authorization code on the server, and keeps provider
                tokens encrypted at rest. Order execution remains paper-only.
              </p>

              {auth.derivOAuth?.configured ? (
                <button type="button" className="btn btn-sm btn-primary mt-2" onClick={auth.startDerivOAuth} disabled={!!busy}>
                  <ShieldCheck size={12} /> Connect with Deriv
                </button>
              ) : (
                <RiskNote>
                  Deriv OAuth is not configured on this server. Add <span className="mono">DERIV_OAUTH_CLIENT_ID</span>,
                  <span className="mono"> DERIV_OAUTH_CLIENT_SECRET</span> and the matching redirect URI, then restart.
                </RiskNote>
              )}

              {!showToken && (
                <button type="button" className="btn btn-sm btn-ghost mt-2" onClick={() => setShowToken(true)}>
                  <KeyRound size={12} /> Advanced: connect an existing API token
                </button>
              )}

              {showToken && (
                <form onSubmit={connect} className="oauth-advanced flex flex-col gap-2 mt-2">
                  <span className="hint">
                    Recovery option only. Legacy tokens use the WebSocket API; a <code>pat_...</code> token uses the REST API and needs the App ID that issued it.
                  </span>
                  <input className="input mono" type="password" minLength={8} required value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste Deriv API token or pat_..." autoComplete="off" />
                  {token.trim().startsWith('pat_') && (
                    <input className="input mono" value={appId} onChange={(e) => setAppId(e.target.value)} placeholder="Deriv App ID that issued this PAT" autoComplete="off" />
                  )}
                  <div className="flex gap-2">
                    <button type="submit" className="btn btn-sm btn-outline" disabled={busy === 'connect'}>{busy === 'connect' ? <Spinner size={12} /> : <KeyRound size={12} />} Authorize</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowToken(false)}>Cancel</button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>

        <section className="account-section">
          <h3><Activity size={14} /> Preferences</h3>
          <Toggle
            id="account-sound"
            checked={trading.soundEnabled}
            onChange={trading.setSoundEnabled}
            label="Settlement sound alerts"
          />
          <div className="flex gap-2 mt-2 flex-wrap">
            <button type="button" className="btn btn-sm btn-outline" onClick={reset} disabled={!!busy || trading.openTrades.length > 0}>
              {busy === 'reset' ? <Spinner size={12} /> : <Wallet size={12} />} Reset paper balance
            </button>
            {auth.isAdmin && (
              <button type="button" className="btn btn-sm btn-outline" onClick={() => { onClose(); navigate('/admin'); }}>
                <ShieldCheck size={12} /> Admin console
              </button>
            )}
          </div>
          {trading.openTrades.length > 0 && <p className="hint mt-1">Close or let open positions settle before resetting the wallet.</p>}
        </section>

        <RiskNote tone="info">
          Live execution is disabled by the server (<span className="mono">LIVE_TRADING_ENABLED=false</span>).
          All orders in this workspace are simulated.
        </RiskNote>

        <button type="button" className="btn btn-danger btn-block" onClick={logout}><LogOut size={14} /> Sign out</button>
      </div>
    </Modal>
  );
}
