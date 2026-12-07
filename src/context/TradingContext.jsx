import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { VOLATILITY_MARKETS, marketBySymbol, lastDigit } from '../lib/format';

const TradingContext = createContext(null);

const DERIV_WS = 'wss://ws.derivws.com/websockets/v3?app_id=1089';
const DEFAULT_CONFIG = {
  stake: 10,
  durationTicks: 5,
  lookback: 20,
  threshold: 0.6,
  useMartingale: true,
  multiplier: 2,
  maxStake: 40,
  stopLoss: 5,
  takeProfit: 5,
  bulkCount: 1,
  marketMode: 'risefall',
  overBarrier: 2,
  underBarrier: 8,
  matchDigit: 5,
  smartMode: false,
  growthRate: 0.03,
  soundEnabled: false,
};

function decimalsFor(pip) {
  if (pip === 0.01) return 2;
  if (pip === 0.001) return 3;
  return 4;
}

function initialMap() {
  const map = {};
  for (const m of VOLATILITY_MARKETS) {
    const base = m.symbol.startsWith('1HZ') ? 500 + Number(m.short.replace(/\D/g, '')) * 7 : 900 + Number(m.short.replace(/\D/g, '')) * 11;
    const ticks = [];
    let price = base;
    for (let i = 0; i < 180; i += 1) {
      price *= 1 + (Math.random() - 0.5) * 0.0012;
      ticks.push({ quote: Number(price.toFixed(decimalsFor(m.pip))), epoch: Math.floor(Date.now() / 1000) - (180 - i) });
    }
    map[m.symbol] = ticks;
  }
  return map;
}

export function computeStats(ticks, pip, config) {
  const empty = {
    digitPct: Array(10).fill(0.1),
    lastDigit: null,
    riseRatio: 0.5,
    evenRatio: 0.5,
    streaks: { up: 0, down: 0, sameDigit: 0 },
    momentum: 0,
    sample: 0,
  };
  if (!ticks?.length) return empty;
  const lookback = Math.max(5, Math.min(240, Number(config.lookback) || 20));
  const windowTicks = ticks.slice(-lookback);
  const counts = Array(10).fill(0);
  const digits = windowTicks.map((t) => lastDigit(t.quote, pip));
  for (const d of digits) counts[d] += 1;
  const n = Math.max(1, digits.length);
  const digitPct = counts.map((c) => c / n);

  const moves = [];
  for (let i = 1; i < windowTicks.length; i += 1) {
    const diff = Number(windowTicks[i].quote) - Number(windowTicks[i - 1].quote);
    if (diff !== 0) moves.push(Math.sign(diff));
  }
  const ups = moves.filter((m) => m > 0).length;
  const downs = moves.filter((m) => m < 0).length;
  const riseRatio = moves.length ? ups / moves.length : 0.5;

  let upStreak = 0;
  for (let i = moves.length - 1; i >= 0 && moves[i] > 0; i -= 1) upStreak += 1;
  let downStreak = 0;
  for (let i = moves.length - 1; i >= 0 && moves[i] < 0; i -= 1) downStreak += 1;
  const last = digits[digits.length - 1];
  let sameDigit = 0;
  for (let i = digits.length - 1; i >= 0 && digits[i] === last; i -= 1) sameDigit += 1;

  const first = Number(windowTicks[0].quote);
  const lastQuote = Number(windowTicks[windowTicks.length - 1].quote);
  return {
    digitPct,
    lastDigit: last,
    riseRatio,
    evenRatio: digitPct.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0),
    streaks: { up: upStreak, down: downStreak, sameDigit },
    momentum: first ? (lastQuote - first) / first : 0,
    sample: windowTicks.length,
    digits,
    lastQuote,
  };
}

export function buildSignals(stats, config) {
  const p = Math.round((stats.riseRatio ?? 0.5) * 1000) / 10;
  const signal = { up: p, down: Math.round((100 - p) * 10) / 10, sell: Math.round((100 - p) * 10) / 10 };
  const overCandidates = [];
  for (let b = 0; b <= 8; b += 1) {
    const prob = stats.digitPct.slice(b + 1).reduce((a, v) => a + v, 0);
    overCandidates.push({ barrier: b, prob, type: 'DIGITOVER', label: `Over ${b}` });
  }
  for (let b = 1; b <= 9; b += 1) {
    const prob = stats.digitPct.slice(0, b).reduce((a, v) => a + v, 0);
    overCandidates.push({ barrier: b, prob, type: 'DIGITUNDER', label: `Under ${b}` });
  }
  overCandidates.sort((a, b) => b.prob - a.prob);
  const overBest = overCandidates[0] || { barrier: 2, prob: 0.5, type: 'DIGITOVER', label: 'Over 2' };

  const matchProb = stats.digitPct[Math.round(config.matchDigit)] || 0;
  const differsProb = 1 - matchProb;
  const evenProb = stats.evenRatio;
  const oddProb = 1 - evenProb;
  const directionDominant = p >= 50 ? 'Rise' : 'Fall';
  const overDominant = overBest.prob >= 0.5 ? overBest.label : (overBest.type === 'DIGITOVER' ? `Under ${overBest.barrier}` : `Over ${overBest.barrier}`);
  const matchDominant = differsProb >= matchProb ? `Differs ${Math.round(config.matchDigit)}` : `Matches ${Math.round(config.matchDigit)}`;
  const parityDominant = evenProb >= oddProb ? 'Even' : 'Odd';

  const families = [
    {
      family: 'risefall', label: 'Rise / Fall', pick: directionDominant,
      type: p >= 50 ? 'CALL' : 'PUT', barrier: null,
      edge: Math.max(p, 100 - p), alt: p >= 50 ? 'Fall' : 'Rise', altEdge: Math.min(p, 100 - p),
    },
    {
      family: 'overunder', label: 'Over / Under', pick: overBest.label,
      type: overBest.type, barrier: overBest.barrier,
      edge: Math.round(overBest.prob * 1000) / 10, alt: overDominant, altEdge: Math.round((1 - overBest.prob) * 1000) / 10,
    },
    {
      family: 'matchesdiffers', label: 'Matches / Differs', pick: matchDominant,
      type: differsProb >= matchProb ? 'DIGITDIFF' : 'DIGITMATCH', barrier: Math.round(config.matchDigit),
      edge: Math.round(Math.max(matchProb, differsProb) * 1000) / 10,
      alt: differsProb >= matchProb ? `Matches ${Math.round(config.matchDigit)}` : `Differs ${Math.round(config.matchDigit)}`,
      altEdge: Math.round(Math.min(matchProb, differsProb) * 1000) / 10,
    },
    {
      family: 'evenodd', label: 'Even / Odd', pick: parityDominant,
      type: evenProb >= oddProb ? 'DIGITEVEN' : 'DIGITODD', barrier: null,
      edge: Math.round(Math.max(evenProb, oddProb) * 1000) / 10,
      alt: evenProb >= oddProb ? 'Odd' : 'Even',
      altEdge: Math.round(Math.min(evenProb, oddProb) * 1000) / 10,
    },
  ];
  families.sort((a, b) => b.edge - a.edge);
  return { signal, families, best: families[0], overBest, overRatio: Math.round(overBest.prob * 1000) / 10 };
}

export function TradingProvider({ children }) {
  const auth = useAuth();
  const toast = useToast();
  const [currentSymbol, setCurrentSymbolState] = useState(() => localStorage.getItem('dfp_symbol') || 'R_100');
  const [tickMap, setTickMap] = useState(initialMap);
  const [feedMode, setFeedMode] = useState('connecting');
  const [trades, setTrades] = useState([]);
  const [strategies, setStrategies] = useState([]);
  const [config, setConfigState] = useState(() => {
    try { return { ...DEFAULT_CONFIG, ...(JSON.parse(localStorage.getItem('dfp_config') || '{}')) }; } catch { return DEFAULT_CONFIG; }
  });
  const [lastSettlement, setLastSettlement] = useState(null);
  const [settlements, setSettlements] = useState([]);
  const [sessionStart] = useState(() => new Date().toISOString());
  const [loadingData, setLoadingData] = useState(true);
  const [soundEnabled, setSoundEnabledState] = useState(() => localStorage.getItem('dfp_sound') === '1');

  const tickMapRef = useRef(tickMap);
  const openMeta = useRef(new Map());
  const settling = useRef(new Set());
  const gotLiveTick = useRef(false);
  const simTimer = useRef(null);
  const wsRef = useRef(null);
  const tradesRef = useRef([]);
  const audioRef = useRef(null);

  useEffect(() => { tradesRef.current = trades; }, [trades]);
  useEffect(() => { tickMapRef.current = tickMap; }, [tickMap]);

  const current = marketBySymbol(currentSymbol);
  const ticks = tickMap[currentSymbol] || [];

  const stats = useMemo(() => computeStats(ticks, current.pip, config), [ticks, current.pip, config.lookback]);
  const signals = useMemo(() => buildSignals(stats, config), [stats, config.matchDigit]);

  const setCurrentSymbol = useCallback((symbol) => {
    if (!symbol) return;
    setCurrentSymbolState(symbol);
    try { localStorage.setItem('dfp_symbol', symbol); } catch { /* ignore */ }
  }, []);

  const setConfig = useCallback((patch) => {
    setConfigState((prev) => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem('dfp_config', JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const setSoundEnabled = useCallback((value) => {
    setSoundEnabledState(value);
    try { localStorage.setItem('dfp_sound', value ? '1' : '0'); } catch { /* ignore */ }
  }, []);

  const beep = useCallback((freq = 660, duration = 0.08, type = 'sine') => {
    try {
      if (!audioRef.current) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        audioRef.current = new Ctx();
      }
      const ctx = audioRef.current;
      if (ctx.state === 'suspended') ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration + 0.02);
    } catch { /* audio optional */ }
  }, []);

  const applyWallet = useCallback((wallet) => {
    if (wallet) auth.updateWallet(wallet);
  }, [auth]);

  const loadTrades = useCallback(async () => {
    try {
      const data = await api.get('/trades?limit=200');
      setTrades(data.trades || []);
      for (const t of data.trades || []) {
        if (t.status === 'open' && !openMeta.current.has(t.id)) openMeta.current.set(t.id, { count: 0 });
      }
    } catch { /* silent */ }
  }, []);

  const loadStrategies = useCallback(async () => {
    try {
      const data = await api.get('/strategies');
      setStrategies(data.strategies || []);
    } catch { /* silent */ }
  }, []);

  useEffect(() => {
    Promise.all([loadTrades(), loadStrategies(), auth.refresh()]).finally(() => setLoadingData(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const settleAt = useCallback(async (trade, body, options = {}) => {
    if (!trade || settling.current.has(trade.id) || trade.status !== 'open') return null;
    settling.current.add(trade.id);
    try {
      const data = await api.post(`/trades/${trade.id}/settle`, body);
      const updated = data.trade;
      setTrades((list) => list.map((t) => (t.id === updated.id ? updated : t)));
      applyWallet(data.wallet);
      openMeta.current.delete(trade.id);
      const event = { ...updated, symbol_name: updated.symbol_name || marketBySymbol(updated.symbol).name };
      setLastSettlement(event);
      setSettlements((list) => [event, ...list].slice(0, 100));
      if (!options.silent) {
        if (updated.status === 'won') {
          toast.success(`${event.symbol_name} settled +$${Number(updated.profit).toFixed(2)}`, 'Trade won');
          if (soundEnabled) beep(784, 0.09);
        } else {
          toast.error(`${event.symbol_name} settled -$${Math.abs(Number(updated.profit)).toFixed(2)}`, 'Trade lost');
          if (soundEnabled) beep(220, 0.12, 'triangle');
        }
      }
      return updated;
    } catch (err) {
      toast.error(err.message, 'Settlement failed');
      return null;
    } finally {
      settling.current.delete(trade.id);
    }
  }, [applyWallet, beep, soundEnabled, toast]);

  const placeTrade = useCallback(async (payload, options = {}) => {
    const symbol = payload.symbol || currentSymbol;
    const m = marketBySymbol(symbol);
    const body = {
      ...payload,
      symbol,
      symbol_name: payload.symbol_name || m.name,
      entry_spot: payload.entry_spot ?? tickMapRef.current[symbol]?.at(-1)?.quote ?? null,
    };
    try {
      const data = await api.post('/trades', body);
      setTrades((list) => [data.trade, ...list]);
      applyWallet(data.wallet);
      openMeta.current.set(data.trade.id, { count: 0 });
      if (!options.silent) {
        toast.info(`${m.name} · ${data.trade.contract_type} · $${Number(data.trade.stake).toFixed(2)}`, 'Paper order opened');
      }
      return data.trade;
    } catch (err) {
      if (!options.silent) toast.error(err.message, 'Order rejected');
      throw err;
    }
  }, [applyWallet, currentSymbol, toast]);

  const placeBulk = useCallback(async (items, options = {}) => {
    const enriched = (items || []).map((item) => {
      const symbol = item.symbol || currentSymbol;
      const market = marketBySymbol(symbol);
      return {
        ...item,
        symbol,
        symbol_name: item.symbol_name || market.name,
        entry_spot: item.entry_spot ?? tickMapRef.current[symbol]?.at(-1)?.quote ?? null,
      };
    });
    try {
      const data = await api.post('/trades/bulk', { trades: enriched });
      if (data.trades?.length) {
        setTrades((list) => [...data.trades, ...list]);
        for (const t of data.trades) openMeta.current.set(t.id, { count: 0 });
      }
      applyWallet(data.wallet);
      if (!options.silent) {
        if (data.errors?.length) toast.warning(`${data.trades.length} opened, ${data.errors.length} rejected.`, 'Bulk order');
        else toast.success(`${data.trades.length} paper positions opened.`, 'Bulk order');
      }
      return data;
    } catch (err) {
      if (!options.silent) toast.error(err.message, 'Bulk order failed');
      throw err;
    }
  }, [applyWallet, currentSymbol, toast]);

  // Deriv public feed with reconnect and honest simulated fallback.
  useEffect(() => {
    let closed = false;
    let attempts = 0;
    let reconnectTimer = null;

    const simulateTick = () => {
      setTickMap((prev) => {
        const next = { ...prev };
        for (const m of VOLATILITY_MARKETS) {
          const arr = next[m.symbol] || [];
          const last = arr.at(-1);
          const drift = (Math.random() - 0.5) * 0.0014;
          const quote = Number(((last?.quote || 1000) * (1 + drift)).toFixed(decimalsFor(m.pip)));
          next[m.symbol] = [...arr.slice(-299), { quote, epoch: Math.floor(Date.now() / 1000), sim: true }];
        }
        return next;
      });
      setFeedMode((mode) => (mode === 'live' ? mode : 'sim'));
    };

    const startSim = () => {
      if (simTimer.current || closed) return;
      setFeedMode((mode) => (mode === 'live' ? mode : 'sim'));
      simTimer.current = window.setInterval(simulateTick, 950);
    };

    const stopSim = () => {
      if (simTimer.current) {
        window.clearInterval(simTimer.current);
        simTimer.current = null;
      }
    };

    const pushTick = (symbol, quote, epoch) => {
      if (!symbol || !Number.isFinite(Number(quote))) return;
      gotLiveTick.current = true;
      if (feedMode !== 'live') setFeedMode('live');
      stopSim();
      setTickMap((prev) => {
        const arr = prev[symbol] || [];
        if (arr.at(-1)?.epoch === epoch && arr.at(-1)?.quote === Number(quote)) return prev;
        return { ...prev, [symbol]: [...arr.slice(-299), { quote: Number(quote), epoch: epoch || Math.floor(Date.now() / 1000) }] };
      });
    };

    const connect = () => {
      if (closed) return;
      let ws;
      try {
        ws = new WebSocket(DERIV_WS);
      } catch {
        startSim();
        return;
      }
      wsRef.current = ws;
      let opened = false;
      ws.onopen = () => {
        opened = true;
        attempts = 0;
        try {
          ws.send(JSON.stringify({ active_symbols: 'brief', product_type: 'basic' }));
          for (const m of VOLATILITY_MARKETS) {
            ws.send(JSON.stringify({ ticks_history: m.symbol, count: 180, end: 'latest', style: 'ticks', subscribe: 1 }));
          }
        } catch { /* ignore */ }
      };
      ws.onmessage = (event) => {
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if (data.error) return;
        if (data.msg_type === 'history' && data.history) {
          const symbol = data.echo_req?.ticks_history;
          const prices = data.history.prices || [];
          const times = data.history.times || [];
          if (symbol && prices.length) {
            gotLiveTick.current = true;
            setFeedMode('live');
            stopSim();
            setTickMap((prev) => ({
              ...prev,
              [symbol]: prices.map((p, i) => ({ quote: Number(p), epoch: times[i] || Math.floor(Date.now() / 1000) })).slice(-300),
            }));
          }
        } else if (data.msg_type === 'tick' && data.tick) {
          pushTick(data.tick.symbol, data.tick.quote, data.tick.epoch);
        }
      };
      ws.onerror = () => {
        try { ws.close(); } catch { /* ignore */ }
      };
      ws.onclose = () => {
        if (closed) return;
        attempts += 1;
        if (gotLiveTick.current && attempts <= 2) {
          reconnectTimer = window.setTimeout(connect, 1200);
        } else if (attempts <= 4) {
          reconnectTimer = window.setTimeout(connect, 1500 * attempts);
        } else {
          startSim();
        }
      };
      window.setTimeout(() => {
        if (!opened && !gotLiveTick.current) startSim();
      }, 3500);
    };

    connect();
    const watchdog = window.setTimeout(() => {
      if (!gotLiveTick.current) startSim();
    }, 6000);

    return () => {
      closed = true;
      window.clearTimeout(watchdog);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      stopSim();
      try { wsRef.current?.close(); } catch { /* ignore */ }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Settle any open trade when its symbol receives enough new ticks.
  useEffect(() => {
    const open = trades.filter((t) => t.status === 'open');
    if (!open.length) return;
    for (const trade of open) {
      if (trade.contract_type === 'AVIATOR' || settling.current.has(trade.id)) continue;
      const arr = tickMap[trade.symbol];
      const last = arr?.at(-1);
      if (!last) continue;
      const meta = openMeta.current.get(trade.id) || { count: 0, lastEpoch: last.epoch };
      if (meta.lastEpoch === last.epoch) continue;
      meta.count += 1;
      meta.lastEpoch = last.epoch;
      openMeta.current.set(trade.id, meta);
      if (meta.count >= (trade.duration_ticks || 5)) {
        const pip = marketBySymbol(trade.symbol).pip;
        settleAt(trade, { exit_spot: last.quote, exit_digit: lastDigit(last.quote, pip), multiplier: last.quote }, { silent: trade.source?.startsWith('bot') || trade.source?.startsWith('copy') });
      }
    }
  }, [tickMap, trades, settleAt]);

  const sessionPnl = useMemo(() => trades
    .filter((t) => t.status !== 'open' && t.settled_at && t.settled_at >= sessionStart)
    .reduce((sum, t) => sum + Number(t.profit || 0), 0), [trades, sessionStart]);

  const walletBalance = auth.wallet?.balance ?? 0;
  const openTrades = useMemo(() => trades.filter((t) => t.status === 'open'), [trades]);

  const saveStrategy = useCallback(async (id, name, cfg) => {
    const data = id ? await api.put(`/strategies/${id}`, { name, config: cfg }) : await api.post('/strategies', { name, config: cfg });
    setStrategies((list) => {
      const next = list.filter((s) => s.id !== data.strategy.id);
      return [data.strategy, ...next];
    });
    return data.strategy;
  }, []);

  const deleteStrategy = useCallback(async (id) => {
    await api.del(`/strategies/${id}`);
    setStrategies((list) => list.filter((s) => s.id !== id));
  }, []);

  const resetBalance = useCallback(async () => {
    try {
      const data = await api.post('/wallet/reset');
      applyWallet(data.wallet);
      toast.success('Paper balance reset to $10,000.', 'Workspace reset');
      return data.wallet;
    } catch (err) {
      toast.error(err.message, 'Reset failed');
      return null;
    }
  }, [applyWallet, toast]);

  const value = useMemo(() => ({
    currentSymbol, currentMarket: current, setCurrentSymbol,
    symbols: VOLATILITY_MARKETS, tickMap, ticks, feedMode,
    stats, signals, config, setConfig,
    soundEnabled, setSoundEnabled,
    wallet: auth.wallet, walletBalance,
    trades, openTrades, sessionPnl, lastSettlement, settlements,
    placeTrade, placeBulk, settleAt,
    strategies, saveStrategy, deleteStrategy, loadStrategies,
    resetBalance, loadingData,
    reloadTrades: loadTrades,
  }), [
    currentSymbol, current, setCurrentSymbol, tickMap, ticks, feedMode, stats, signals, config, setConfig,
    soundEnabled, setSoundEnabled, auth.wallet, walletBalance, trades, openTrades, sessionPnl,
    lastSettlement, settlements, placeTrade, placeBulk, settleAt, strategies, saveStrategy,
    deleteStrategy, loadStrategies, resetBalance, loadingData, loadTrades,
  ]);

  return <TradingContext.Provider value={value}>{children}</TradingContext.Provider>;
}

export function useTrading() {
  const ctx = useContext(TradingContext);
  if (!ctx) throw new Error('useTrading must be used inside TradingProvider');
  return ctx;
}
