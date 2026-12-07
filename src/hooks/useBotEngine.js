import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { useToast } from '../context/ToastContext';

/**
 * Shared paper-trading bot runner.
 * Handles tick gating, one open position at a time, martingale sizing,
 * take-profit / stop-loss, and a human readable activity log.
 */
export function useBotEngine({ id, config, decide, oneAtATime = true, autoStart = false }) {
  const { ticks, stats, signals, placeTrade, openTrades, settlements, feedMode, currentSymbol } = useTrading();
  const toast = useToast();
  const [state, setState] = useState(autoStart ? 'running' : 'idle');
  const [stake, setStake] = useState(() => Math.max(0.35, Number(config.stake) || 1));
  const [activity, setActivity] = useState([]);
  const [startedAt, setStartedAt] = useState(() => (autoStart ? new Date().toISOString() : null));
  const [openCount, setOpenCount] = useState(0);
  const lastHandled = useRef(null);
  const busy = useRef(false);
  const configRef = useRef(config);
  const decideRef = useRef(decide);
  const stateRef = useRef(state);
  const stakeRef = useRef(stake);
  const startedRef = useRef(startedAt);

  useEffect(() => { configRef.current = config; }, [config]);
  useEffect(() => { decideRef.current = decide; }, [decide]);
  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { stakeRef.current = stake; }, [stake]);
  useEffect(() => { startedRef.current = startedAt; }, [startedAt]);

  const pushLog = useCallback((message, tone = 'info') => {
    setActivity((list) => [{ id: Math.random().toString(36).slice(2), at: new Date().toISOString(), message, tone }, ...list].slice(0, 30));
  }, []);

  const sourceSettlements = useMemo(() => settlements.filter((s) => s.source === id), [settlements, id]);
  const pnl = useMemo(() => sourceSettlements
    .filter((s) => !startedAt || (s.settled_at && s.settled_at >= startedAt))
    .reduce((sum, s) => sum + Number(s.profit || 0), 0), [sourceSettlements, startedAt]);

  const lastSourceTrade = sourceSettlements[0] || null;
  const lossStreak = useMemo(() => {
    let n = 0;
    for (const s of sourceSettlements) {
      if (!startedAt || (s.settled_at && s.settled_at >= startedAt)) {
        if (s.status === 'lost') n += 1;
        else break;
      }
    }
    return n;
  }, [sourceSettlements, startedAt]);

  const start = useCallback(() => {
    setState('running');
    const ts = new Date().toISOString();
    setStartedAt(ts);
    startedRef.current = ts;
    setStake(Math.max(0.35, Number(configRef.current.stake) || 1));
    pushLog('Engine started — waiting for a qualifying signal.', 'success');
  }, [pushLog]);

  const pause = useCallback(() => {
    setState('paused');
    pushLog('Engine paused. Open positions continue to settle.', 'warn');
  }, [pushLog]);

  const resume = useCallback(() => {
    setState('running');
    pushLog('Engine resumed.', 'success');
  }, [pushLog]);

  const stop = useCallback(() => {
    setState('idle');
    pushLog('Engine stopped.', 'warn');
  }, [pushLog]);

  const toggle = useCallback(() => {
    if (stateRef.current === 'running') pause();
    else if (stateRef.current === 'paused') resume();
    else start();
  }, [pause, resume, start]);

  // TP / SL enforcement.
  useEffect(() => {
    if (state !== 'running') return;
    const tp = Number(config.takeProfit || 0);
    const sl = Number(config.stopLoss || 0);
    if (tp > 0 && pnl >= tp) {
      setState('idle');
      pushLog(`Take profit hit at +$${pnl.toFixed(2)}. Engine stopped.`, 'success');
      toast.success(`Take profit hit at +$${pnl.toFixed(2)}. Bot stopped.`, 'Target reached');
    } else if (sl > 0 && pnl <= -sl) {
      setState('idle');
      pushLog(`Stop loss hit at -$${Math.abs(pnl).toFixed(2)}. Engine stopped.`, 'error');
      toast.error(`Stop loss hit at -$${Math.abs(pnl).toFixed(2)}. Bot stopped.`, 'Loss limit');
    }
  }, [pnl, state, config.takeProfit, config.stopLoss, pushLog, toast]);

  // Martingale sizing reacts to this bot's own settled trades.
  useEffect(() => {
    if (!lastSourceTrade) return;
    if (startedAt && lastSourceTrade.settled_at && lastSourceTrade.settled_at < startedAt) return;
    if (lastSourceTrade.status === 'won') {
      setStake(Math.max(0.35, Number(configRef.current.stake) || 1));
    } else if (configRef.current.useMartingale) {
      setStake((prev) => Math.min(Number(configRef.current.maxStake) || 40, Math.max(0.35, Number((prev * (Number(configRef.current.multiplier) || 2)).toFixed(2)))));
    } else {
      setStake(Math.max(0.35, Number(configRef.current.stake) || 1));
    }
  }, [lastSourceTrade, startedAt]);

  // Decide once per fresh tick.
  useEffect(() => {
    if (state !== 'running') return;
    const last = ticks.at(-1);
    if (!last) return;
    const key = `${currentSymbol}:${last.epoch}:${last.quote}`;
    if (lastHandled.current === key) return;
    lastHandled.current = key;
    if (busy.current) return;
    if (oneAtATime && openTrades.some((t) => t.source === id && t.status === 'open')) return;

    const cfg = configRef.current;
    const decision = decideRef.current({
      stats, signals, config: cfg, stake: stakeRef.current, lossStreak,
      lastSettlement: lastSourceTrade, ticks, currentSymbol, feedMode,
    });
    if (!decision) return;

    busy.current = true;
    setOpenCount((n) => n + 1);
    placeTrade({
      ...decision,
      stake: Number(Math.max(0.35, decision.stake || stakeRef.current).toFixed(2)),
      duration_ticks: Math.max(1, Math.min(10, Number(decision.duration_ticks || cfg.durationTicks || 5))),
      source: id,
      strategy_id: decision.strategy_id || null,
    }, { silent: true })
      .then((trade) => {
        pushLog(`Opened ${trade.contract_type}${trade.barrier != null ? ` ${trade.barrier}` : ''} · $${Number(trade.stake).toFixed(2)} on ${trade.symbol_name || trade.symbol}.`, 'info');
      })
      .catch((err) => {
        pushLog(err.message, 'error');
        setState('idle');
      })
      .finally(() => {
        busy.current = false;
        setOpenCount((n) => Math.max(0, n - 1));
      });
  }, [ticks, state, currentSymbol, signals, stats, id, oneAtATime, openTrades, placeTrade, pushLog, lossStreak, lastSourceTrade, feedMode]);

  return {
    state, setState, stake, setStake, pnl, activity, startedAt,
    start, pause, resume, stop, toggle, lastSourceTrade, lossStreak, openCount,
    runCount: sourceSettlements.filter((s) => !startedAt || (s.settled_at && s.settled_at >= startedAt)).length,
  };
}
