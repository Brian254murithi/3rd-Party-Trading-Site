import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity, ArrowLeft, BarChart3, ClipboardList, Coins, Copy, FileClock, Gauge,
  LayoutDashboard, Menu, RefreshCcw, Search, ShieldCheck, SlidersHorizontal, Users, Wallet, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { timeAgo, usd } from '../lib/format';
import { Brand, Modal, Panel, Spinner } from '../components/ui';

const SECTIONS = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'users', label: 'Users', icon: Users },
  { key: 'trades', label: 'Trades', icon: Activity },
  { key: 'strategies', label: 'Strategies', icon: SlidersHorizontal },
  { key: 'follows', label: 'Copy follows', icon: Copy },
  { key: 'audit', label: 'Audit log', icon: FileClock },
];

const SECTION_COPY = {
  overview: ['Platform overview', 'Account, wallet, trade and strategy activity across the workspace.'],
  users: ['User administration', 'Search accounts, change roles and status, and adjust paper balances.'],
  trades: ['Trade ledger', 'The newest paper orders across every account.'],
  strategies: ['Saved strategies', 'Builder and engine configurations persisted by accounts.'],
  follows: ['Copy allocations', 'Saved copy-trading allocations and their active state.'],
  audit: ['Audit log', 'Security-relevant actions recorded by the API.'],
};

export default function AdminPage() {
  const { section } = useParams();
  const navigate = useNavigate();
  const auth = useAuth();
  const toast = useToast();
  const active = SECTIONS.some((item) => item.key === section) ? section : 'overview';
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');
  const [walletUser, setWalletUser] = useState(null);
  const [walletMode, setWalletMode] = useState('delta');
  const [walletAmount, setWalletAmount] = useState('100');
  const [walletBusy, setWalletBusy] = useState(false);

  useEffect(() => {
    if (section && !SECTIONS.some((item) => item.key === section)) navigate('/admin', { replace: true });
  }, [section, navigate]);

  useEffect(() => {
    document.title = `${SECTION_COPY[active][0]} · Admin · DigitFlow Pro`;
    return () => { document.title = 'DigitFlow Pro'; };
  }, [active]);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      if (active === 'overview') {
        const [stats, trades] = await Promise.all([
          api.get('/admin/stats'),
          api.get('/admin/trades?limit=8'),
        ]);
        setData({ stats: stats.stats, trades: trades.trades });
      } else if (active === 'users') {
        setData(await api.get(`/admin/users?q=${encodeURIComponent(search)}&page=${page}`));
      } else if (active === 'trades') {
        setData(await api.get('/admin/trades?limit=100'));
      } else if (active === 'strategies') {
        setData(await api.get('/admin/strategies'));
      } else if (active === 'follows') {
        setData(await api.get('/admin/follows'));
      } else if (active === 'audit') {
        setData(await api.get('/admin/audit'));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPage(1);
    setSearch('');
    setQuery('');
  }, [active]);

  useEffect(() => { load(); }, [active, page, search]); // eslint-disable-line react-hooks/exhaustive-deps

  const [title, subtitle] = SECTION_COPY[active];

  const updateUser = async (user, patch) => {
    setBusy(user.id);
    try {
      await api.patch(`/admin/users/${user.id}`, patch);
      setData((current) => ({
        ...current,
        users: current.users.map((row) => (row.id === user.id ? { ...row, ...patch } : row)),
      }));
      toast.success('User record updated.', 'Admin');
    } catch (err) {
      toast.error(err.message, 'Update failed');
    } finally {
      setBusy('');
    }
  };

  const openWallet = (user) => {
    setWalletUser(user);
    setWalletMode('delta');
    setWalletAmount('100');
  };

  const submitWallet = async () => {
    if (!walletUser) return;
    const amount = Number(walletAmount);
    if (!Number.isFinite(amount)) {
      toast.warning('Enter a valid number.', 'Invalid amount');
      return;
    }
    setWalletBusy(true);
    try {
      const payload = await api.post(`/admin/users/${walletUser.id}/wallet`, walletMode === 'set' ? { set: amount } : { delta: amount });
      setData((current) => ({
        ...current,
        users: current.users.map((row) => (row.id === walletUser.id ? { ...row, balance: payload.wallet.balance } : row)),
      }));
      toast.success(`New paper balance: ${usd(payload.wallet.balance)}.`, 'Wallet updated');
      setWalletUser(null);
    } catch (err) {
      toast.error(err.message, 'Wallet update failed');
    } finally {
      setWalletBusy(false);
    }
  };

  const signOut = async () => {
    await auth.logout();
    navigate('/', { replace: true });
  };

  const maxSignup = useMemo(() => {
    if (active !== 'overview' || !data?.stats?.signups?.length) return 1;
    return Math.max(1, ...data.stats.signups.map((row) => row.count));
  }, [active, data]);

  const maxTradeDay = useMemo(() => {
    if (active !== 'overview' || !data?.stats?.trade_days?.length) return 1;
    return Math.max(1, ...data.stats.trade_days.map((row) => row.volume));
  }, [active, data]);

  return (
    <div className="admin-page">
      {sidebarOpen && <div className="admin-overlay" onClick={() => setSidebarOpen(false)} role="presentation" />}
      <aside className={`admin-sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="admin-sidebar-head">
          <Link to="/admin" className="brand"><Brand sub="Admin console" /></Link>
          <button type="button" className="icon-btn admin-close" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"><X size={15} /></button>
        </div>
        <div className="admin-nav">
          {SECTIONS.map((item) => (
            <button key={item.key} type="button" className={active === item.key ? 'active' : ''} onClick={() => { navigate(`/admin/${item.key}`); setSidebarOpen(false); }}>
              <item.icon size={14} /> {item.label}
            </button>
          ))}
        </div>
        <div className="admin-sidebar-foot">
          <div className="admin-identity">
            <span className="avatar">{auth.user?.name?.slice(0, 1).toUpperCase()}</span>
            <div><strong>{auth.user?.name}</strong><span>{auth.user?.email}</span></div>
          </div>
          <Link to="/app" className="btn btn-sm btn-outline btn-block"><ArrowLeft size={12} /> Back to desk</Link>
          <button type="button" className="btn btn-sm btn-ghost btn-block" onClick={signOut}>Sign out</button>
        </div>
      </aside>

      <main className="admin-main">
        <div className="admin-top">
          <div className="flex items-center gap-2">
            <button type="button" className="icon-btn admin-mobile-toggle" onClick={() => setSidebarOpen(true)} aria-label="Open admin navigation"><Menu size={16} /></button>
            <div>
              <h1>{title}</h1>
              <p>{subtitle}</p>
            </div>
          </div>
          <div className="admin-top-actions">
            <span className="badge badge-primary"><ShieldCheck size={11} /> administrator</span>
            <button type="button" className="btn btn-sm btn-outline" onClick={load} disabled={loading}><RefreshCcw size={12} /> Refresh</button>
          </div>
        </div>

        {error && (
          <div className="admin-error">
            <strong>Could not load this view</strong>
            <span>{error}</span>
            <button type="button" className="btn btn-sm btn-outline" onClick={load}>Retry</button>
          </div>
        )}

        {loading && !data ? (
          <div className="admin-loading"><Spinner size={20} /> Loading admin data…</div>
        ) : (
          <>
            {active === 'overview' && data && (
              <>
                <div className="admin-kpis">
                  <div className="admin-kpi"><span>Accounts</span><strong>{data.stats.users}</strong><small>{data.stats.active_users} active</small></div>
                  <div className="admin-kpi"><span>Paper volume</span><strong>{usd(data.stats.volume)}</strong><small>{data.stats.trades} orders · {data.stats.open_trades} open</small></div>
                  <div className="admin-kpi"><span>Settled P/L</span><strong className={data.stats.pnl >= 0 ? 'rise' : 'fall'}>{usd(data.stats.pnl)}</strong><small>Across all accounts</small></div>
                  <div className="admin-kpi"><span>Wallet float</span><strong>{usd(data.stats.total_balance)}</strong><small>{data.stats.strategies} strategies · {data.stats.follows} follows</small></div>
                </div>

                <div className="admin-grid">
                  <Panel title="Recent orders" icon={Activity} subtitle="Newest paper orders across the platform." actions={<button type="button" className="link-btn" onClick={() => navigate('/admin/trades')}>View all</button>}>
                    <div className="table-wrap">
                      <table className="data-table admin-table">
                        <thead><tr><th>User</th><th>Market</th><th>Type</th><th>Stake</th><th>Status</th><th>P/L</th><th>When</th></tr></thead>
                        <tbody>
                          {!data.trades.length && <tr><td colSpan={7} className="muted">No trades yet.</td></tr>}
                          {data.trades.map((trade) => (
                            <tr key={trade.id}>
                              <td>{trade.email}</td>
                              <td>{trade.symbol}</td>
                              <td className="mono">{trade.contract_type}{trade.barrier != null ? ` ${trade.barrier}` : ''}</td>
                              <td className="mono">{usd(trade.stake)}</td>
                              <td><span className={`status ${trade.status}`}>{trade.status}</span></td>
                              <td className={Number(trade.profit) >= 0 ? 'rise mono' : 'fall mono'}>{trade.status === 'open' ? '—' : usd(trade.profit)}</td>
                              <td className="muted">{timeAgo(trade.created_at)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Panel>

                  <div className="admin-side-panels">
                    <Panel title="Signups" icon={Users} subtitle="Last 14 recorded days.">
                      {!data.stats.signups.length ? <div className="muted text-xs">No signup data.</div> : data.stats.signups.map((row) => (
                        <div className="admin-bar-row" key={row.day}>
                          <span>{row.day.slice(5)}</span>
                          <div className="admin-bar"><i style={{ width: `${Math.max(4, (row.count / maxSignup) * 100)}%` }} /></div>
                          <strong>{row.count}</strong>
                        </div>
                      ))}
                    </Panel>
                    <Panel title="Trade volume" icon={BarChart3} subtitle="Stake volume by recent day.">
                      {!data.stats.trade_days.length ? <div className="muted text-xs">No trade data.</div> : data.stats.trade_days.map((row) => (
                        <div className="admin-bar-row" key={row.day}>
                          <span>{row.day.slice(5)}</span>
                          <div className="admin-bar volume"><i style={{ width: `${Math.max(4, (Number(row.volume) / maxTradeDay) * 100)}%` }} /></div>
                          <strong>{usd(row.volume)}</strong>
                        </div>
                      ))}
                    </Panel>
                  </div>
                </div>

                <div className="admin-quick-grid">
                  {SECTIONS.filter((s) => s.key !== 'overview').map((item) => (
                    <button type="button" className="admin-quick" key={item.key} onClick={() => navigate(`/admin/${item.key}`)}>
                      <item.icon size={16} />
                      <span><strong>{item.label}</strong><small>Open management view</small></span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {active === 'users' && data && (
              <Panel title="Accounts" icon={Users} subtitle={`${data.total} user${data.total === 1 ? '' : 's'} matching the current filter.`} actions={<span className="badge">page {data.page} / {data.pages}</span>}>
                <div className="admin-toolbar">
                  <form className="admin-search" onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(query.trim()); }}>
                    <Search size={13} />
                    <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or email" />
                    <button type="submit" className="btn btn-sm btn-outline">Search</button>
                    {search && <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setSearch(''); setQuery(''); setPage(1); }}>Clear</button>}
                  </form>
                </div>
                <div className="table-wrap">
                  <table className="data-table admin-table">
                    <thead><tr><th>User</th><th>Role</th><th>Status</th><th>Balance</th><th>Trades</th><th>Strategies</th><th>Joined</th><th>Last login</th><th>Actions</th></tr></thead>
                    <tbody>
                      {!data.users.length && <tr><td colSpan={9} className="muted">No users match this search.</td></tr>}
                      {data.users.map((user) => (
                        <tr key={user.id}>
                          <td><strong>{user.name}</strong><div className="muted text-xs">{user.email}</div></td>
                          <td>
                            <select className="select select-sm" value={user.role} disabled={busy === user.id || user.id === auth.user?.id} onChange={(e) => updateUser(user, { role: e.target.value })} aria-label={`Role for ${user.name}`}>
                              <option value="user">user</option>
                              <option value="admin">admin</option>
                            </select>
                          </td>
                          <td>
                            <select className="select select-sm" value={user.status} disabled={busy === user.id || user.id === auth.user?.id} onChange={(e) => updateUser(user, { status: e.target.value })} aria-label={`Status for ${user.name}`}>
                              <option value="active">active</option>
                              <option value="suspended">suspended</option>
                            </select>
                          </td>
                          <td className="mono">{usd(user.balance)}</td>
                          <td className="mono">{user.trade_count}</td>
                          <td className="mono">{user.strategy_count}</td>
                          <td className="muted">{new Date(user.created_at).toLocaleDateString()}</td>
                          <td className="muted">{user.last_login_at ? timeAgo(user.last_login_at) : 'never'}</td>
                          <td><button type="button" className="btn btn-sm btn-outline" onClick={() => openWallet(user)}><Wallet size={11} /> Balance</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="admin-pagination">
                  <button type="button" className="btn btn-sm btn-outline" disabled={data.page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button>
                  <span className="muted">Page {data.page} of {data.pages}</span>
                  <button type="button" className="btn btn-sm btn-outline" disabled={data.page >= data.pages || loading} onClick={() => setPage((p) => p + 1)}>Next</button>
                </div>
              </Panel>
            )}

            {active === 'trades' && data && (
              <Panel title="All trades" icon={Activity} subtitle="Newest 100 paper orders, all accounts." actions={<span className="badge">{data.trades.length} rows</span>}>
                <div className="table-wrap">
                  <table className="data-table admin-table">
                    <thead><tr><th>User</th><th>Market</th><th>Type</th><th>Barrier</th><th>Stake</th><th>Entry</th><th>Exit</th><th>Status</th><th>P/L</th><th>Source</th><th>Opened</th></tr></thead>
                    <tbody>
                      {!data.trades.length && <tr><td colSpan={11} className="muted">No trades recorded.</td></tr>}
                      {data.trades.map((trade) => (
                        <tr key={trade.id}>
                          <td>{trade.email}</td>
                          <td>{trade.symbol}</td>
                          <td className="mono">{trade.contract_type}</td>
                          <td className="mono">{trade.barrier ?? '—'}</td>
                          <td className="mono">{usd(trade.stake)}</td>
                          <td className="mono">{trade.entry_spot != null ? Number(trade.entry_spot).toFixed(4) : '—'}</td>
                          <td className="mono">{trade.exit_spot != null ? Number(trade.exit_spot).toFixed(4) : trade.exit_digit ?? '—'}</td>
                          <td><span className={`status ${trade.status}`}>{trade.status}</span></td>
                          <td className={Number(trade.profit) >= 0 ? 'rise mono' : 'fall mono'}>{trade.status === 'open' ? '—' : usd(trade.profit)}</td>
                          <td className="muted">{trade.source}</td>
                          <td className="muted">{new Date(trade.created_at).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}

            {active === 'strategies' && data && (
              <Panel title="Strategy inventory" icon={SlidersHorizontal} subtitle="Saved configurations, newest first." actions={<span className="badge">{data.strategies.length} strategies</span>}>
                <div className="table-wrap">
                  <table className="data-table admin-table">
                    <thead><tr><th>Name</th><th>Owner</th><th>Type</th><th>Blocks</th><th>Updated</th><th>Created</th></tr></thead>
                    <tbody>
                      {!data.strategies.length && <tr><td colSpan={6} className="muted">No strategies saved yet.</td></tr>}
                      {data.strategies.map((strategy) => (
                        <tr key={strategy.id}>
                          <td><strong>{strategy.name}</strong></td>
                          <td>{strategy.email}</td>
                          <td>{strategy.config?.nodes?.length ? 'Builder' : 'Engine preset'}</td>
                          <td className="mono">{strategy.config?.nodes?.length || 0}</td>
                          <td className="muted">{timeAgo(strategy.updated_at)}</td>
                          <td className="muted">{new Date(strategy.created_at).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}

            {active === 'follows' && data && (
              <Panel title="Copy allocations" icon={Copy} subtitle="Who is following which seeded desk." actions={<span className="badge">{data.follows.length} allocations</span>}>
                <div className="table-wrap">
                  <table className="data-table admin-table">
                    <thead><tr><th>User</th><th>Desk</th><th>Allocation</th><th>State</th><th>Created</th></tr></thead>
                    <tbody>
                      {!data.follows.length && <tr><td colSpan={5} className="muted">No copy allocations yet.</td></tr>}
                      {data.follows.map((follow) => (
                        <tr key={follow.id}>
                          <td>{follow.email}</td>
                          <td>{follow.trader_name}</td>
                          <td className="mono">{usd(follow.allocation)}</td>
                          <td><span className={`status ${follow.active ? 'active' : 'suspended'}`}>{follow.active ? 'active' : 'paused'}</span></td>
                          <td className="muted">{timeAgo(follow.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}

            {active === 'audit' && data && (
              <Panel title="Audit entries" icon={FileClock} subtitle="Newest 100 security-relevant actions." actions={<span className="badge">{data.logs.length} entries</span>}>
                <div className="table-wrap">
                  <table className="data-table admin-table">
                    <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Metadata</th><th>IP</th></tr></thead>
                    <tbody>
                      {!data.logs.length && <tr><td colSpan={5} className="muted">No audit entries yet.</td></tr>}
                      {data.logs.map((log) => (
                        <tr key={log.id}>
                          <td className="muted">{new Date(log.created_at).toLocaleString()}</td>
                          <td>{log.email || 'system'}</td>
                          <td className="mono">{log.action}</td>
                          <td><code className="audit-meta">{log.meta ? JSON.stringify(log.meta) : '—'}</code></td>
                          <td className="muted mono">{log.ip || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}
          </>
        )}
      </main>

      <Modal
        open={!!walletUser}
        onClose={() => setWalletUser(null)}
        title="Adjust paper balance"
        subtitle={walletUser ? `${walletUser.name} · current ${usd(walletUser.balance)}` : ''}
        icon={Coins}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setWalletUser(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={submitWallet} disabled={walletBusy}>{walletBusy ? <Spinner size={14} /> : <Wallet size={14} />} Apply adjustment</button>
          </>
        }
      >
        {walletUser && (
          <div className="flex flex-col gap-3">
            <div className="order-summary">
              <div><span>Current balance</span><strong className="mono">{usd(walletUser.balance)}</strong></div>
              <div><span>Account</span><strong>{walletUser.email}</strong></div>
            </div>
            <label className="field">
              <span className="label">Operation</span>
              <select className="select" value={walletMode} onChange={(e) => setWalletMode(e.target.value)}>
                <option value="delta">Add or subtract (delta)</option>
                <option value="set">Set exact balance</option>
              </select>
            </label>
            <label className="field">
              <span className="label">Amount (USD)</span>
              <input className="input mono" type="number" step="0.01" value={walletAmount} onChange={(e) => setWalletAmount(e.target.value)} autoFocus />
              <span className="hint">{walletMode === 'delta' ? 'Use a negative number to deduct. Final balance cannot go below zero.' : 'Set the wallet to this exact paper balance.'}</span>
            </label>
            <div className="hint">Admin adjustments are written to the audit log.</div>
          </div>
        )}
      </Modal>
    </div>
  );
}
