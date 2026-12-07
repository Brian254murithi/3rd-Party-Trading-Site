import React, { useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRight, CheckCircle2, Clock3, Landmark, RefreshCcw,
  ShieldCheck, Sparkles, Wallet, Wifi, WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { RiskNote, Spinner } from './ui';

function money(value, currency = 'USD') {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  const code = String(currency || 'USD').toUpperCase();
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${code}`;
  }
}

function timestamp(value) {
  if (!value) return 'Not synced yet';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not synced yet' : date.toLocaleString();
}

function providerLabel(provider) {
  if (provider === 'oauth2') return 'OAuth 2.0 + PKCE';
  if (provider === 'pat') return 'Personal Access Token';
  return 'Legacy API token';
}

function statusMeta(deriv, live) {
  if (!deriv) return { label: 'Not connected', tone: 'muted', Icon: WifiOff };
  if (deriv.status === 'revoked') return { label: 'Authorization revoked', tone: 'error', Icon: AlertTriangle };
  if (deriv.status === 'expired') return { label: 'Authorization expired', tone: 'error', Icon: AlertTriangle };
  if (deriv.status === 'insufficient_scope') return { label: 'Permissions missing', tone: 'warning', Icon: AlertTriangle };

  const status = live?.status || 'connecting';
  if (status === 'live') return { label: 'Live', tone: 'live', Icon: Wifi };
  if (status === 'reconnecting') return { label: 'Reconnecting', tone: 'warning', Icon: WifiOff };
  if (status === 'error' || status === 'unavailable') return { label: 'Sync unavailable', tone: 'error', Icon: AlertTriangle };
  if (status === 'expired' || status === 'revoked') return { label: 'Reconnect required', tone: 'error', Icon: AlertTriangle };
  return { label: 'Connecting', tone: 'connecting', Icon: Wifi };
}

function AccountGroup({ label, accounts, selectedLoginid, busy, onSelect }) {
  if (!accounts.length) return null;
  return (
    <div className="deriv-account-group">
      <div className="deriv-account-group-head">
        <span>{label}</span>
        <small>{accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}</small>
      </div>
      <div className="deriv-account-grid">
        {accounts.map((account) => {
          const selected = account.loginid === selectedLoginid || account.selected;
          const demo = !!account.is_virtual;
          return (
            <button
              key={account.loginid}
              type="button"
              className={`deriv-account-card ${selected ? 'is-selected' : ''}`}
              aria-pressed={selected}
              disabled={busy}
              onClick={() => onSelect(account.loginid)}
            >
              <span className={`deriv-account-mark ${demo ? 'demo' : 'real'}`} aria-hidden="true">
                {demo ? <Sparkles size={15} /> : <Landmark size={15} />}
              </span>
              <span className="deriv-account-copy">
                <strong>{account.loginid}</strong>
                <small>{demo ? 'Demo account' : 'Real account'} · {account.currency || '—'}</small>
              </span>
              <span className="deriv-account-balance">
                {busy && selected ? <Spinner size={14} /> : money(account.balance, account.currency)}
              </span>
              {selected && <span className="deriv-account-viewing"><CheckCircle2 size={11} /> Viewing</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function DerivAccountCard({ onManage }) {
  const auth = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState('');

  const deriv = auth.deriv;
  const live = auth.derivLive || {};
  const meta = statusMeta(deriv, live);
  const StatusIcon = meta.Icon;
  const accounts = deriv?.accounts || [];
  const demoAccounts = useMemo(() => accounts.filter((account) => account.is_virtual), [accounts]);
  const realAccounts = useMemo(() => accounts.filter((account) => !account.is_virtual), [accounts]);
  const selected = useMemo(
    () => accounts.find((account) => account.loginid === deriv?.loginid) || {
      loginid: deriv?.loginid,
      balance: deriv?.balance,
      currency: deriv?.currency,
      is_virtual: deriv?.is_virtual,
    },
    [accounts, deriv],
  );

  const selectAccount = async (loginid) => {
    if (!loginid || loginid === deriv?.loginid || busy) return;
    setBusy(loginid);
    try {
      await auth.selectDerivAccount(loginid);
      toast.success(`Now viewing ${loginid}.`, 'Deriv account switched');
    } catch (err) {
      toast.error(err.message, 'Could not switch Deriv account');
    } finally {
      setBusy('');
    }
  };

  const refresh = async () => {
    setBusy('refresh');
    try {
      await auth.refreshDeriv();
      toast.success('Account details were verified with Deriv.', 'Connection verified');
    } catch (err) {
      toast.error(err.message, 'Could not refresh Deriv account');
    } finally {
      setBusy('');
    }
  };

  if (auth.derivOAuth.loading) {
    return (
      <section className="deriv-dashboard deriv-dashboard-empty">
        <Spinner size={20} />
        <p>Checking Deriv connection options…</p>
      </section>
    );
  }

  if (!deriv) {
    return (
      <section className="deriv-dashboard deriv-dashboard-empty">
        <div className="deriv-empty-mark" aria-hidden="true"><Wallet size={22} /></div>
        <div className="deriv-empty-copy">
          <span className="deriv-eyebrow">Deriv account</span>
          <h2>Connect your Deriv account</h2>
          <p>
            Authorize with Deriv OAuth to view your demo and real account balances here.
            No password is shared with this workspace and trading remains paper-only.
          </p>
          <div className="deriv-empty-actions">
            {auth.derivOAuth.configured ? (
              <button type="button" className="btn btn-sm btn-primary" onClick={auth.startDerivOAuth}>
                <ShieldCheck size={13} /> Connect with Deriv <ArrowRight size={12} />
              </button>
            ) : (
              <span className="deriv-config-note">
                <AlertTriangle size={13} /> OAuth is not configured on this server yet.
              </span>
            )}
            <button type="button" className="btn btn-sm btn-outline" onClick={onManage}>
              Connection settings
            </button>
          </div>
          <div className="deriv-trust-row">
            <span><ShieldCheck size={12} /> OAuth 2.0 + PKCE</span>
            <span><Wifi size={12} /> Server-side token exchange</span>
            <span><Landmark size={12} /> Read-only balance access</span>
          </div>
        </div>
      </section>
    );
  }

  const selectedIsDemo = !!selected.is_virtual;
  const syncLabel = live.status === 'live' ? 'Live from Deriv' : 'Last verified balance';
  const hasLiveError = ['error', 'unavailable', 'expired', 'revoked'].includes(live.status) || ['expired', 'revoked', 'insufficient_scope'].includes(deriv.status);

  return (
    <section className="deriv-dashboard" aria-label="Deriv account dashboard">
      <header className="deriv-dashboard-head">
        <div className="deriv-dashboard-title">
          <span className="deriv-mark" aria-hidden="true"><ShieldCheck size={15} /></span>
          <div>
            <h2>Deriv accounts</h2>
            <p>{accounts.length} authorized · {providerLabel(deriv.provider)}</p>
          </div>
        </div>
        <div className="deriv-dashboard-actions">
          <span className={`deriv-live-badge ${meta.tone}`}>
            <StatusIcon size={12} /> {meta.label}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={refresh}
            disabled={busy === 'refresh'}
            aria-label="Refresh Deriv account details"
          >
            {busy === 'refresh' ? <Spinner size={13} /> : <RefreshCcw size={13} />} Verify
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onManage}>Manage</button>
        </div>
      </header>

      <div className="deriv-overview-grid">
        <div className="deriv-balance-hero">
          <span className="deriv-balance-type">
            {selectedIsDemo ? <Sparkles size={12} /> : <Landmark size={12} />}
            {selectedIsDemo ? 'Demo account' : 'Real account'}
          </span>
          <strong>{money(selected.balance, selected.currency)}</strong>
          <span className="deriv-account-id">{selected.loginid || '—'} · {selected.currency || '—'}</span>
          <span className={`deriv-sync-label ${live.status === 'live' ? 'live' : ''}`}>
            <i aria-hidden="true" /> {syncLabel}
          </span>
        </div>
        <div className="deriv-meta-grid">
          <div>
            <span>Account identifier</span>
            <strong>{selected.loginid || '—'}</strong>
          </div>
          <div>
            <span>Account type</span>
            <strong>{selectedIsDemo ? 'Demo' : 'Real'}</strong>
          </div>
          <div>
            <span>Currency</span>
            <strong>{selected.currency || '—'}</strong>
          </div>
          <div>
            <span>Connection</span>
            <strong>{providerLabel(deriv.provider)}</strong>
          </div>
        </div>
      </div>

      {hasLiveError && (
        <RiskNote tone="warning">
          <span>{live.error || 'Live balance updates are paused.'} </span>
          {['expired', 'revoked', 'insufficient_scope'].includes(deriv.status) ? (
            auth.derivOAuth.configured && deriv.provider === 'oauth2'
              ? <button type="button" className="deriv-inline-action" onClick={auth.startDerivOAuth}>Reconnect with Deriv</button>
              : <button type="button" className="deriv-inline-action" onClick={onManage}>Manage connection</button>
          ) : (
            <button type="button" className="deriv-inline-action" onClick={auth.reconnectDerivStream}>Retry live sync</button>
          )}
        </RiskNote>
      )}

      <div className="deriv-groups">
        <AccountGroup
          label="Demo accounts"
          accounts={demoAccounts}
          selectedLoginid={deriv.loginid}
          busy={!!busy}
          onSelect={selectAccount}
        />
        <AccountGroup
          label="Real accounts"
          accounts={realAccounts}
          selectedLoginid={deriv.loginid}
          busy={!!busy}
          onSelect={selectAccount}
        />
        {!accounts.length && (
          <div className="deriv-empty-accounts">
            Deriv did not return any authorized Options accounts. Verify the connection to refresh the account list.
          </div>
        )}
      </div>

      <footer className="deriv-dashboard-foot">
        <span><Clock3 size={12} /> Last sync: {timestamp(deriv.last_verified_at)}</span>
        <span><ShieldCheck size={12} /> Read-only balance access · order execution stays in paper mode</span>
      </footer>
    </section>
  );
}
