import React, { useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, Copy, Pause, Play, RefreshCcw, ShieldCheck, Sparkles, TrendingUp, UserPlus, Users, Wallet, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useTrading } from '../../context/TradingContext';
import { useToast } from '../../context/ToastContext';
import { marketBySymbol, pct, timeAgo, usd } from '../../lib/format';
import { EmptyState, Modal, Panel, RiskNote, Spinner, StatTile, Sparkline } from '../../components/ui';

function strategyTrade(strategy) {
  const text = String(strategy || '').toLowerCase();
  if (text.includes('over')) {
    const match = text.match(/over\s*(\d)/);
    return { contract_type: 'DIGITOVER', barrier: match ? Number(match[1]) : 2, prediction: match?.[1] || '2' };
  }
  if (text.includes('differs')) return { contract_type: 'DIGITDIFF', barrier: 5, prediction: '5' };
  if (text.includes('even')) return { contract_type: 'DIGITEVEN', prediction: 'even' };
  if (text.includes('odd')) return { contract_type: 'DIGITODD', prediction: 'odd' };
  if (text.includes('fall')) return { contract_type: 'PUT', prediction: 'fall' };
  return { contract_type: 'CALL', prediction: 'rise' };
}

export default function CopyTrading() {
  const { placeTrade, openTrades, trades } = useTrading();
  const toast = useToast();
  const [traders, setTraders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [allocation, setAllocation] = useState(50);
  const [busy, setBusy] = useState('');
  const [autoCopy, setAutoCopy] = useState(false);
  const timers = useRef({});

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.get('/copy');
      setTraders(data.traders || []);
    } catch (err) {
      toast.error(err.message, 'Could not load copy desks');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const followed = traders.filter((t) => t.following);
  const active = followed.filter((t) => t.active);
  const totalAllocation = active.reduce((sum, t) => sum + Number(t.allocation || 0), 0);

  const openFollow = (trader) => {
    setSelected(trader);
    setAllocation(trader.following ? trader.allocation : 50);
  };

  const follow = async () => {
    if (!selected) return;
    setBusy(selected.id);
    try {
      await api.post(`/copy/${selected.id}/follow`, { allocation: Number(allocation) });
      toast.success(`Following ${selected.name} with ${usd(allocation)} per copied paper trade.`, 'Copy allocation saved');
      setSelected(null);
      await load();
    } catch (err) {
      toast.error(err.message, 'Could not follow desk');
    } finally {
      setBusy('');
    }
  };

  const toggleActive = async (trader) => {
    setBusy(trader.id);
    try {
      await api.post(`/copy/${trader.id}/pause`, { active: !trader.active });
      setTraders((list) => list.map((t) => (t.id === trader.id ? { ...t, active: !t.active } : t)));
      toast.info(`${trader.name} ${trader.active ? 'paused' : 'resumed'}.`, 'Copy engine');
    } catch (err) {
      toast.error(err.message, 'Could not update copy state');
    } finally {
      setBusy('');
    }
  };

  const unfollow = async (trader) => {
    if (!window.confirm(`Stop copying ${trader.name} and remove the saved allocation?`)) return;
    setBusy(trader.id);
    try {
      await api.del(`/copy/${trader.id}/follow`);
      setTraders((list) => list.map((t) => (t.id === trader.id ? { ...t, following: false, active: false, allocation: 0 } : t)));
      toast.info(`${trader.name} removed from your copy list.`, 'Unfollowed');
    } catch (err) {
      toast.error(err.message, 'Could not unfollow desk');
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    if (!autoCopy) return undefined;
    const interval = window.setInterval(async () => {
      for (const trader of active) {
        const source = `copy_${trader.id}`;
        const hasOpen = openTrades.some((t) => t.source === source && t.status === 'open');
        const last = timers.current[source] || 0;
        if (hasOpen || Date.now() - last < 25_000) continue;
        timers.current[source] = Date.now();
        const symbol = trader.markets?.[0] || 'R_100';
        try {
          await placeTrade({
            ...strategyTrade(trader.strategy),
            symbol,
            stake: Number(trader.allocation),
            duration_ticks: 5,
            source,
          }, { silent: true });
        } catch (err) {
          toast.error(`${trader.name}: ${err.message}`, 'Copy execution failed');
        }
      }
    }, 12_000);
    return () => window.clearInterval(interval);
  }, [autoCopy, active, openTrades, placeTrade, toast]);

  const copyOrders = trades.filter((t) => String(t.source).startsWith('copy_'));

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Copy size={19} /> Copy trading</h1>
          <p>Compare seeded strategy desks, save an allocation and optionally let the paper copy engine mirror their style while this page is open.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn btn-sm btn-outline" onClick={load}><RefreshCcw size={13} /> Refresh</button>
          <button type="button" className={`btn btn-sm ${autoCopy ? 'btn-danger' : 'btn-primary'}`} onClick={() => setAutoCopy((v) => !v)} disabled={!active.length}>
            {autoCopy ? <Pause size={13} /> : <Play size={13} />} {autoCopy ? 'Stop copy engine' : 'Start copy engine'}
          </button>
        </div>
      </header>

      <RiskNote tone="warning">
        These are seeded demonstration profiles, not verified live third-party traders. Their return figures are sample data.
        Following persists an allocation and the optional engine places paper orders only.
      </RiskNote>

      <div className="stat-grid">
        <StatTile label="Desks followed" value={followed.length} sub={`${active.length} active`} icon={Users} />
        <StatTile label="Active allocation" value={usd(totalAllocation)} sub="Per copied paper trade" icon={Wallet} />
        <StatTile label="Copy orders" value={copyOrders.length} sub={`${copyOrders.filter((t) => t.status === 'open').length} open`} icon={Activity} />
        <StatTile label="Auto-copy engine" value={autoCopy ? 'Running' : 'Paused'} tone={autoCopy ? 'rise' : ''} sub={autoCopy ? 'While this page stays open' : 'Manual mode'} icon={autoCopy ? Play : Pause} />
      </div>

      <Panel
        title="Strategy desks"
        subtitle="Allocation is the paper stake used per copied trade."
        icon={Sparkles}
        actions={<span className="badge badge-primary">{traders.length} sample desks</span>}
      >
        {loading ? (
          <div className="route-inline-load"><Spinner size={18} /> Loading copy desks…</div>
        ) : !traders.length ? (
          <EmptyState icon={Users} title="No copy desks available">Seed the database or refresh the API.</EmptyState>
        ) : (
          <div className="copy-grid">
            {traders.map((trader) => (
              <article className="copy-card" key={trader.id}>
                <div className="copy-head">
                  <span className="copy-avatar" style={{ background: trader.accent }}>{trader.name.slice(0, 1)}</span>
                  <div className="grow">
                    <h3>{trader.name}</h3>
                    <span>@{trader.handle} · {trader.risk} risk</span>
                  </div>
                  {trader.following && <span className={`badge ${trader.active ? 'badge-live' : 'badge-sim'}`}>{trader.active ? 'active' : 'paused'}</span>}
                </div>
                <p className="desc">{trader.strategy}</p>
                <div className="copy-stats">
                  <div><span>Win rate</span><strong>{trader.win_rate}%</strong></div>
                  <div><span>Return</span><strong className="rise">{trader.total_return}%</strong></div>
                  <div><span>Followers</span><strong>{trader.followers}</strong></div>
                </div>
                <div className="copy-chart">
                  <Sparkline values={trader.sparkline} color={trader.accent} height={40} />
                  <div className="copy-markets">{trader.markets.map((s) => <span className="badge" key={s}>{marketBySymbol(s).short}</span>)}</div>
                </div>
                {trader.following && (
                  <div className="copy-allocation">
                    <span>Allocation</span><strong className="mono">{usd(trader.allocation)}</strong>
                    <span className="muted">per trade</span>
                  </div>
                )}
                <div className="copy-foot">
                  {trader.following ? (
                    <>
                      <button type="button" className="btn btn-sm btn-outline" onClick={() => toggleActive(trader)} disabled={busy === trader.id}>
                        {trader.active ? <Pause size={12} /> : <Play size={12} />} {trader.active ? 'Pause' : 'Resume'}
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => openFollow(trader)}><ShieldCheck size={12} /> Edit</button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => unfollow(trader)} disabled={busy === trader.id}><X size={12} /> Unfollow</button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => openFollow(trader)} disabled={busy === trader.id}><UserPlus size={12} /> Copy this desk</button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Copied paper orders" icon={Activity} subtitle="Orders placed by the optional copy engine or manually allocated follows.">
        {!copyOrders.length ? <EmptyState icon={Copy} title="No copied orders yet">Start an allocation and the copy engine to see paper positions.</EmptyState> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Time</th><th>Desk</th><th>Market</th><th>Contract</th><th>Stake</th><th>Status</th><th>P/L</th></tr></thead>
              <tbody>
                {copyOrders.slice(0, 20).map((trade) => {
                  const source = String(trade.source).replace('copy_', '');
                  const trader = traders.find((t) => t.id === source);
                  return (
                    <tr key={trade.id}>
                      <td className="muted">{timeAgo(trade.settled_at || trade.created_at)}</td>
                      <td>{trader?.name || source}</td>
                      <td>{marketBySymbol(trade.symbol).short}</td>
                      <td className="mono">{trade.contract_type}{trade.barrier != null ? ` ${trade.barrier}` : ''}</td>
                      <td className="mono">{usd(trade.stake)}</td>
                      <td><span className={`badge ${trade.status === 'won' ? 'badge-live' : trade.status === 'lost' ? 'badge-fall' : ''}`}>{trade.status}</span></td>
                      <td className={Number(trade.profit) >= 0 ? 'rise mono' : 'fall mono'}>{usd(trade.profit)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.following ? 'Edit copy allocation' : 'Copy this desk'}
        subtitle={selected ? `${selected.name} · ${selected.risk} risk · ${selected.strategy}` : ''}
        icon={UserPlus}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setSelected(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={follow} disabled={busy === selected?.id}>{busy === selected?.id ? <Spinner size={14} /> : <UserPlus size={14} />} {selected?.following ? 'Save allocation' : 'Start copying'}</button>
          </>
        }
      >
        {selected && (
          <div className="flex flex-col gap-3">
            <div className="copy-head">
              <span className="copy-avatar" style={{ background: selected.accent }}>{selected.name.slice(0, 1)}</span>
              <div><h3>{selected.name}</h3><span>@{selected.handle}</span></div>
            </div>
            <div className="copy-stats">
              <div><span>Win rate</span><strong>{selected.win_rate}%</strong></div>
              <div><span>Return</span><strong className="rise">{selected.total_return}%</strong></div>
              <div><span>Followers</span><strong>{selected.followers}</strong></div>
            </div>
            <label className="field">
              <span className="label">Paper allocation per copied trade (USD)</span>
              <input className="input mono" type="number" min="10" max="1000" step="1" value={allocation} onChange={(e) => setAllocation(e.target.value)} />
              <span className="hint">Server accepts 10–1000 USD. This is the stake used each time the desk fires.</span>
            </label>
            <label className="field">
              <span className="label">Allocation presets</span>
              <div className="quick-amounts">
                {[10, 25, 50, 100].map((amount) => <button type="button" key={amount} onClick={() => setAllocation(amount)}>{amount}</button>)}
              </div>
            </label>
            <RiskNote>
              The copy engine reads the desk&apos;s strategy label and mirrors the contract family. It does not receive
              live orders from these demonstration profiles, so copied results are simulated.
            </RiskNote>
          </div>
        )}
      </Modal>
    </div>
  );
}
