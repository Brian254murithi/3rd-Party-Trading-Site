import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, ArrowUpRight, Flame, History, Plane, ShieldCheck, Timer, TrendingUp, Wallet, Zap } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { useToast } from '../../context/ToastContext';
import { usd } from '../../lib/format';
import { Panel, RiskNote, Spinner, StatTile } from '../../components/ui';

const WAIT_MS = 6500;
const CRASH_HOLD_MS = 4200;
const GROWTH_MS = 5600;

function generateCrash() {
  // 3% house edge, minimum 1.01. P(crash >= m) ≈ 0.97 / m.
  const u = Math.random();
  return Math.max(1.01, Number((0.97 / Math.max(0.0001, 1 - u)).toFixed(2)));
}

function fmt(value) {
  return `${Number(value || 0).toFixed(2)}×`;
}

export default function Aviator() {
  const { settleAt, placeTrade, walletBalance, config, trades, openTrades, loadingData } = useTrading();
  const toast = useToast();
  const [phase, setPhase] = useState('waiting');
  const [endsAt, setEndsAt] = useState(() => Date.now() + WAIT_MS);
  const [countdown, setCountdown] = useState(Math.ceil(WAIT_MS / 1000));
  const [multiplier, setMultiplier] = useState(1);
  const [crash, setCrash] = useState(null);
  const [trail, setTrail] = useState([]);
  const [history, setHistory] = useState(() => [1.24, 2.71, 1.08, 5.42, 1.91, 1.02, 3.16, 1.47, 2.03, 1.11]);
  const [stake, setStake] = useState(() => Math.min(50, Math.max(1, Number(config.stake) || 5)));
  const [autoCashout, setAutoCashout] = useState('2.00');
  const [currentBet, setCurrentBet] = useState(null);
  const [placing, setPlacing] = useState(false);
  const [cashing, setCashing] = useState(false);
  const [round, setRound] = useState(1);
  const [lastResult, setLastResult] = useState(null);

  const betRef = useRef(null);
  const crashRef = useRef(null);
  const multiplierRef = useRef(1);
  const settleRef = useRef(settleAt);

  useEffect(() => { settleRef.current = settleAt; }, [settleAt]);
  useEffect(() => { multiplierRef.current = multiplier; }, [multiplier]);

  const autoTarget = useMemo(() => {
    const n = Number(autoCashout);
    return Number.isFinite(n) && n >= 1.01 && n <= 100 ? Number(n.toFixed(2)) : null;
  }, [autoCashout]);

  // Countdown between rounds.
  useEffect(() => {
    if (phase !== 'waiting') return undefined;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, endsAt - Date.now());
      setCountdown(Math.max(1, Math.ceil(remaining / 1000)));
      if (remaining <= 0) {
        const point = generateCrash();
        crashRef.current = point;
        setCrash(point);
        setMultiplier(1);
        setTrail([{ t: 0, m: 1 }]);
        setPhase('flying');
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [phase, endsAt]);

  // Flight loop. The curve grows exponentially until it reaches the hidden crash point.
  useEffect(() => {
    if (phase !== 'flying') return undefined;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - started;
      const point = crashRef.current;
      const next = Math.exp(elapsed / GROWTH_MS);
      if (next >= point) {
        setMultiplier(point);
        setPhase('crashed');
        setHistory((list) => [point, ...list].slice(0, 32));
        const open = betRef.current;
        if (open) {
          betRef.current = null;
          setCurrentBet(null);
          settleRef.current(open, { crash: point, multiplier: point }, { silent: true }).then((updated) => {
            setLastResult({ type: 'crash', multiplier: point, profit: updated?.profit ?? -open.stake });
            toast.error(`Crashed at ${fmt(point)}. Loss ${usd(open.stake)}.`, 'Round crashed');
          });
        }
        return;
      }
      setMultiplier(next);
      setTrail((list) => [...list.slice(-100), { t: elapsed, m: next }]);
      const open = betRef.current;
      if (open && open.autoTarget && next >= open.autoTarget) {
        betRef.current = null;
        setCurrentBet(null);
        settleRef.current(open, { cashout: open.autoTarget, crash: point }, { silent: true }).then((updated) => {
          setLastResult({ type: 'auto', multiplier: open.autoTarget, profit: updated?.profit ?? 0 });
          toast.success(`Auto cash-out at ${fmt(open.autoTarget)} · +${usd(updated?.profit ?? 0)}`, 'Cashed out');
        });
      }
    }, 70);
    return () => window.clearInterval(timer);
  }, [phase, toast]);

  // Hold the crash frame, then reset for the next round.
  useEffect(() => {
    if (phase !== 'crashed') return undefined;
    const timer = window.setTimeout(() => {
      setPhase('waiting');
      setCrash(null);
      setMultiplier(1);
      setTrail([]);
      setEndsAt(Date.now() + WAIT_MS);
      setCountdown(Math.ceil(WAIT_MS / 1000));
      setRound((r) => r + 1);
    }, CRASH_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Leaving the page while a position is live cashes it at the last observed multiplier.
  useEffect(() => () => {
    const open = betRef.current;
    if (!open) return;
    betRef.current = null;
    const observed = Math.max(1.01, Number(multiplierRef.current.toFixed(2)));
    const point = Math.max(observed, Number(crashRef.current || observed));
    settleRef.current(open, { cashout: observed, crash: point }, { silent: true });
  }, []);

  const placeBet = async () => {
    if (phase !== 'waiting' || betRef.current) return;
    const value = Number(stake);
    if (!Number.isFinite(value) || value < 0.35 || value > 1000) {
      toast.warning('Stake must be between 0.35 and 1000 USD.', 'Invalid stake');
      return;
    }
    if (value > Number(walletBalance)) {
      toast.error('Stake exceeds your paper balance.', 'Order blocked');
      return;
    }
    if (autoCashout.trim() && !autoTarget) {
      toast.warning('Auto cash-out must be between 1.01 and 100.00.', 'Invalid target');
      return;
    }
    setPlacing(true);
    try {
      const trade = await placeTrade({
        contract_type: 'AVIATOR',
        barrier: autoTarget || 100,
        prediction: autoTarget ? `auto ${autoTarget}` : 'manual',
        stake: value,
        duration_ticks: 1,
        source: 'aviator',
      }, { silent: true });
      const record = { ...trade, autoTarget: autoTarget || null };
      betRef.current = record;
      setCurrentBet(record);
      setLastResult(null);
      toast.info(`Bet placed · ${usd(value)}${autoTarget ? ` · auto ${fmt(autoTarget)}` : ' · manual cash-out'}.`, 'Next round');
    } catch (err) {
      toast.error(err.message, 'Bet rejected');
    } finally {
      setPlacing(false);
    }
  };

  const cashOut = async () => {
    const open = betRef.current;
    if (!open || phase !== 'flying' || cashing) return;
    const target = Number(Math.min(multiplierRef.current, crashRef.current || multiplierRef.current).toFixed(2));
    betRef.current = null;
    setCurrentBet(null);
    setCashing(true);
    const result = await settleRef.current(open, { cashout: target, crash: crashRef.current }, { silent: true });
    setCashing(false);
    if (result) {
      setLastResult({ type: 'manual', multiplier: target, profit: result.profit });
      if (result.status === 'sold' || result.status === 'won') toast.success(`Cashed out at ${fmt(target)} · +${usd(result.profit)}`, 'Position sold');
      else toast.error(`Cashed out too late at ${fmt(target)}. Loss ${usd(open.stake)}.`, 'Position closed');
    }
  };

  const path = useMemo(() => {
    if (!trail.length) return '';
    return trail.map((point, index) => {
      const x = Math.min(760, (point.t / 11500) * 760);
      const y = 300 - Math.min(286, Math.log(point.m) * 128);
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${Math.max(14, y).toFixed(1)}`;
    }).join(' ');
  }, [trail]);

  const area = path ? `${path} L${Math.min(760, (trail.at(-1).t / 11500) * 760).toFixed(1)},300 L0,300 Z` : '';
  const aviatorOrders = trades.filter((t) => t.contract_type === 'AVIATOR');
  const settledAviator = aviatorOrders.filter((t) => t.status !== 'open');
  const wins = settledAviator.filter((t) => t.status === 'sold' || t.status === 'won').length;
  const openOther = openTrades.filter((t) => t.contract_type !== 'AVIATOR').length;

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Plane size={19} /> Aviator</h1>
          <p>A local crash-round simulation. The multiplier rises until it crashes; cash out before that happens. Every bet is paper-only.</p>
        </div>
        <div className="actions">
          <span className={`badge ${phase === 'flying' ? 'badge-live' : phase === 'crashed' ? 'badge-fall' : 'badge-sim'}`}>
            <i className="dot" /> {phase === 'flying' ? 'in flight' : phase === 'crashed' ? 'crashed' : `round ${round} · waiting`}
          </span>
        </div>
      </header>

      <RiskNote tone="warning">
        This is not connected to Deriv&apos;s real Aviator product and there is no live crash feed. Crash points are generated
        locally with a 3% house edge and settled by the paper API. The animation is illustrative, not a real-money game.
      </RiskNote>

      <div className="stat-grid">
        <StatTile label="Paper balance" value={usd(walletBalance)} sub="Shared desk wallet" icon={Wallet} />
        <StatTile label="Aviator rounds" value={aviatorOrders.length} sub={`${settledAviator.length} settled · ${wins} cashed out`} icon={History} />
        <StatTile label="Open Aviator bet" value={currentBet ? usd(currentBet.stake) : '—'} tone={currentBet ? 'rise' : ''} sub={currentBet?.autoTarget ? `Auto ${fmt(currentBet.autoTarget)}` : currentBet ? 'Manual cash-out' : 'Ready for next round'} icon={Activity} />
        <StatTile label="Last result" value={lastResult ? fmt(lastResult.multiplier) : '—'} tone={lastResult?.profit >= 0 ? 'rise' : lastResult ? 'fall' : ''} sub={lastResult ? `${lastResult.profit >= 0 ? '+' : ''}${usd(lastResult.profit)}` : 'No position yet'} icon={TrendingUp} />
      </div>

      <div className="tool-layout">
        <div className="tool-main">
          <section className={`aviator-stage ${phase}`} aria-label="Aviator game stage">
            <div className="aviator-sky" aria-hidden="true">
              <span className="star" /><span className="star" /><span className="star" /><span className="star" /><span className="star" />
            </div>
            <div className="aviator-topline">
              <span className="aviator-round">Round #{round}</span>
              <div className="aviator-history">
                {history.slice(0, 9).map((value, index) => (
                  <span key={`${value}-${index}`} className={value >= 2 ? 'high' : value >= 1.5 ? 'mid' : 'low'}>{Number(value).toFixed(2)}×</span>
                ))}
              </div>
            </div>

            <div className="aviator-multiplier">
              <span className="aviator-label">{phase === 'crashed' ? 'FLEW AWAY AT' : phase === 'flying' ? 'CURRENT MULTIPLIER' : 'NEXT ROUND IN'}</span>
              <strong className={phase === 'crashed' ? 'crashed' : phase === 'flying' ? 'flying' : ''}>
                {phase === 'waiting' ? `${countdown}s` : fmt(phase === 'crashed' ? crash : multiplier)}
              </strong>
              {phase === 'crashed' && <span className="aviator-sub">The plane has flown away</span>}
              {phase === 'waiting' && <span className="aviator-sub">Place a paper bet before takeoff</span>}
              {phase === 'flying' && currentBet && <span className="aviator-sub">Position live · {usd(currentBet.stake)} at risk</span>}
              {phase === 'flying' && !currentBet && <span className="aviator-sub">No position this round</span>}
            </div>

            <div className="aviator-graph">
              <svg viewBox="0 0 760 300" preserveAspectRatio="none" role="img" aria-label={`Multiplier curve at ${fmt(multiplier)}`}>
                <defs>
                  <linearGradient id="aviator-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f94047" stopOpacity="0.38" />
                    <stop offset="100%" stopColor="#f94047" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {[0.25, 0.5, 0.75].map((p) => (
                  <line key={p} x1="0" y1={300 * p} x2="760" y2={300 * p} stroke="rgba(231,239,251,.07)" strokeWidth="1" />
                ))}
                {area && <path d={area} fill="url(#aviator-fill)" />}
                {path && <path d={path} fill="none" stroke="#f94047" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinecap="round" />}
                {path && <circle cx={Math.min(760, (trail.at(-1).t / 11500) * 760)} cy={Math.max(14, 300 - Math.min(286, Math.log(trail.at(-1).m) * 128))} r="6" fill="#fff" stroke="#f94047" strokeWidth="3" />}
              </svg>
              {!path && <div className="aviator-graph-empty"><Plane size={26} /><span>Aircraft waiting on the runway</span></div>}
              {phase === 'crashed' && <div className="aviator-crash-stamp">CRASHED</div>}
            </div>

            <div className="aviator-controls">
              <div className="aviator-controls-stake">
                <label className="field">
                  <span className="label">Bet amount (USD)</span>
                  <input className="input mono" type="number" min="0.35" max="1000" step="0.5" value={stake} onChange={(e) => setStake(e.target.value)} disabled={phase !== 'waiting' || !!currentBet} />
                </label>
                <div className="quick-amounts">
                  {[1, 5, 10, 25, 50].map((amount) => <button type="button" key={amount} onClick={() => setStake(amount)} disabled={phase !== 'waiting' || !!currentBet}>{amount}</button>)}
                </div>
              </div>
              <div className="aviator-controls-auto">
                <label className="field">
                  <span className="label">Auto cash-out (blank = manual)</span>
                  <input className="input mono" type="number" min="1.01" max="100" step="0.01" value={autoCashout} onChange={(e) => setAutoCashout(e.target.value)} placeholder="manual" disabled={phase !== 'waiting' || !!currentBet} />
                </label>
                <div className="quick-amounts">
                  {[1.5, 2, 3, 5, 10].map((amount) => <button type="button" key={amount} onClick={() => setAutoCashout(amount.toFixed(2))} disabled={phase !== 'waiting' || !!currentBet}>{amount}×</button>)}
                </div>
              </div>
              {phase === 'flying' && currentBet ? (
                <button type="button" className="btn btn-lg aviator-cashout" onClick={cashOut} disabled={cashing}>
                  {cashing ? <Spinner size={17} /> : <Zap size={17} />} Cash out at {fmt(multiplier)}
                </button>
              ) : (
                <button type="button" className="btn btn-lg btn-primary aviator-bet" onClick={placeBet} disabled={phase !== 'waiting' || !!currentBet || placing}>
                  {placing ? <Spinner size={17} /> : <Plane size={17} />} {phase === 'waiting' ? (currentBet ? 'Bet placed' : 'Place paper bet') : 'Waiting for next round'}
                </button>
              )}
            </div>
          </section>

          <div className="grid-2">
            <Panel title="Aviator history" icon={Activity} subtitle="Crash multipliers generated this session.">
              <div className="aviator-history-grid">
                {!history.length && <span className="muted">No completed rounds yet.</span>}
                {history.map((value, index) => (
                  <span key={`${value}-${index}`} className={`aviator-history-chip ${value >= 10 ? 'violet' : value >= 2 ? 'high' : value >= 1.5 ? 'mid' : 'low'}`}>{Number(value).toFixed(2)}×</span>
                ))}
              </div>
            </Panel>
            <Panel title="Round rules" icon={ShieldCheck} subtitle="Deterministic settlement through the paper ledger.">
              <ol className="explain-list">
                <li>Bets open before takeoff at the face value of your stake.</li>
                <li>Cash out manually at the live multiplier, or set an auto target.</li>
                <li>If the round crashes first, the position loses its entire stake.</li>
                <li>Leaving mid-flight cashes out at the last observed multiplier.</li>
              </ol>
              {openOther > 0 && <div className="hint mt-2">{openOther} non-Aviator open position{openOther === 1 ? '' : 's'} will keep settling on their own tick horizon.</div>}
            </Panel>
          </div>

          <Panel title="Aviator settlements" icon={History} subtitle="The ledger records sold positions separately from crashed losses.">
            {!aviatorOrders.length ? (
              <div className="empty-inline"><Plane size={18} /> No Aviator bets yet. Place one when the next round is waiting.</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Opened</th><th>Stake</th><th>Target</th><th>Exit</th><th>Status</th><th className="text-right">P/L</th></tr></thead>
                  <tbody>
                    {aviatorOrders.slice(0, 14).map((trade) => (
                      <tr key={trade.id}>
                        <td className="muted">{new Date(trade.created_at).toLocaleTimeString()}</td>
                        <td className="mono">{usd(trade.stake)}</td>
                        <td className="mono">{trade.prediction?.startsWith('auto') ? `${Number(trade.barrier).toFixed(2)}×` : 'manual'}</td>
                        <td className="mono">{trade.exit_spot != null ? `${Number(trade.exit_spot).toFixed(2)}×` : '—'}</td>
                        <td><span className={`badge ${trade.status === 'sold' || trade.status === 'won' ? 'badge-live' : trade.status === 'lost' ? 'badge-fall' : 'badge-primary'}`}>{trade.status}</span></td>
                        <td className={`text-right mono ${Number(trade.profit) >= 0 ? 'rise' : 'fall'}`}>{trade.status === 'open' ? '—' : `${Number(trade.profit) >= 0 ? '+' : ''}${usd(trade.profit)}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <aside className="tool-side">
          <Panel title="Live position" icon={Zap} subtitle={phase === 'flying' ? 'Cash out before the crash.' : 'Betting opens between rounds.'}>
            {!currentBet ? (
              <div className="aviator-empty-position">
                <Plane size={26} />
                <strong>No open Aviator position</strong>
                <span>Place a bet during the countdown. Bets are locked once the plane takes off.</span>
              </div>
            ) : (
              <div className="order-summary">
                <div><span>Stake</span><strong className="mono">{usd(currentBet.stake)}</strong></div>
                <div><span>Mode</span><strong>{currentBet.autoTarget ? 'Auto cash-out' : 'Manual'}</strong></div>
                <div><span>Auto target</span><strong className="mono">{currentBet.autoTarget ? fmt(currentBet.autoTarget) : '—'}</strong></div>
                <div className="total"><span>Current multiplier</span><span className="mono">{fmt(multiplier)}</span></div>
                <div><span>Unrealised</span><strong className={multiplier >= 1 ? 'rise mono' : 'fall mono'}>{usd(Number(currentBet.stake) * (multiplier - 1))}</strong></div>
              </div>
            )}
            {phase === 'flying' && currentBet && (
              <button type="button" className="btn btn-primary btn-block mt-3" onClick={cashOut} disabled={cashing}>
                {cashing ? <Spinner size={14} /> : <Zap size={14} />} Cash out {fmt(multiplier)}
              </button>
            )}
          </Panel>

          <Panel title="Session summary" icon={Wallet}>
            <div className="mini-stat-list">
              <div><span>Total Aviator orders</span><strong className="mono">{aviatorOrders.length}</strong></div>
              <div><span>Cash-outs</span><strong className="mono rise">{wins}</strong></div>
              <div><span>Crashes</span><strong className="mono fall">{settledAviator.filter((t) => t.status === 'lost').length}</strong></div>
              <div><span>Net Aviator P/L</span><strong className={`mono ${settledAviator.reduce((s, t) => s + Number(t.profit || 0), 0) >= 0 ? 'rise' : 'fall'}`}>{usd(settledAviator.reduce((s, t) => s + Number(t.profit || 0), 0))}</strong></div>
            </div>
            {loadingData && <div className="route-inline-load"><Spinner size={14} /> Syncing trades…</div>}
          </Panel>

          <Panel title="Why the house wins" icon={AlertTriangle} subtitle="The maths behind the simulation.">
            <p className="hint">
              Each round draws a crash point from a distribution with a 3% house edge. Most rounds end below 1.5×, while rare
              rounds run very high. A fixed auto target does not change the underlying distribution; it only removes the
              decision from the moment.
            </p>
            <div className="mini-stat-list">
              <div><span>House edge</span><strong className="mono">3.00%</strong></div>
              <div><span>Minimum crash</span><strong className="mono">1.01×</strong></div>
              <div><span>Auto target range</span><strong className="mono">1.01–100×</strong></div>
            </div>
            <RiskNote>
              Crash games are negative expected value. This page exists to reproduce the reference product safely; it does
              not offer real-money play and the multiplier animation is not a live market.
            </RiskNote>
          </Panel>

          <Panel title="Recent round multipliers" icon={Timer}>
            <div className="aviator-mini-history">
              {history.slice(0, 12).map((value, index) => (
                <div key={`${value}-mini-${index}`}><span className={value >= 2 ? 'rise' : 'fall'}>{Number(value).toFixed(2)}×</span><small>{value >= 2 ? 'high' : 'low'}</small></div>
              ))}
            </div>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
