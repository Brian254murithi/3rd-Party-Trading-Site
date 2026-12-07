import React, { useMemo, useState } from 'react';
import { Activity, ArrowRight, Crosshair, Radar, Radio, RefreshCcw, Send, Sparkles, Target, Zap } from 'lucide-react';
import { useTrading, computeStats, buildSignals } from '../../context/TradingContext';
import { useToast } from '../../context/ToastContext';
import { marketBySymbol, pct, usd } from '../../lib/format';
import { FeedBadge, Panel, RiskNote, StatTile } from '../../components/ui';
import { RecentTrades } from '../../components/TradingWidgets';

const FAMILY_LABEL = {
  risefall: 'Rise / Fall',
  overunder: 'Over / Under',
  matchesdiffers: 'Matches / Differs',
  evenodd: 'Even / Odd',
};

function bestTrade(signal) {
  if (!signal) return null;
  let contract = signal.type;
  let barrier = signal.barrier;
  let prediction = signal.type === 'CALL' ? 'rise' : signal.type === 'PUT' ? 'fall' : signal.type.includes('EVEN') ? 'even' : signal.type.includes('ODD') ? 'odd' : barrier != null ? String(barrier) : null;
  if (signal.family === 'overunder' && signal.type === 'DIGITOVER') prediction = String(barrier);
  if (signal.family === 'overunder' && signal.type === 'DIGITUNDER') prediction = String(barrier);
  return { contract_type: contract, barrier, prediction };
}

export default function AutoSignal() {
  const { symbols, tickMap, config, setConfig, walletBalance, trades, placeTrade, feedMode } = useTrading();
  const toast = useToast();
  const [busyId, setBusyId] = useState('');
  const [placing, setPlacing] = useState(false);

  const rows = useMemo(() => symbols.map((market) => {
    const ticks = tickMap[market.symbol] || [];
    const stats = computeStats(ticks, market.pip, config);
    const signals = buildSignals(stats, config);
    const last = ticks.at(-1)?.quote;
    const previous = ticks.slice(-20)[0]?.quote;
    return {
      market,
      stats,
      signals,
      best: signals.best,
      last,
      move: last && previous ? (Number(last) - Number(previous)) / Number(previous) : 0,
    };
  }).sort((a, b) => b.best.edge - a.best.edge), [symbols, tickMap, config]);

  const gate = Number(config.threshold) * 100;
  const above = rows.filter((r) => r.best.edge >= gate);
  const top = rows[0];

  const execute = async (row) => {
    if (!row) return;
    if (Number(config.stake) > Number(walletBalance)) {
      toast.error('Configured stake exceeds the paper balance.', 'Order blocked');
      return;
    }
    const payload = bestTrade(row.best);
    if (!payload) return;
    setBusyId(row.market.symbol);
    try {
      await placeTrade({
        ...payload,
        symbol: row.market.symbol,
        stake: Number(config.stake),
        duration_ticks: 5,
        source: 'auto-signal',
      });
      toast.success(`${row.market.short} ${payload.contract_type}${payload.barrier != null ? ` ${payload.barrier}` : ''} opened at ${usd(config.stake)}.`, 'Signal executed');
    } catch (err) {
      toast.error(err.message, 'Order rejected');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Radar size={19} /> Auto Signal</h1>
          <p>One ranked board for every volatility market. Scores update with each tick and use the same gate, lookback and payout model as the rest of the desk.</p>
        </div>
        <div className="actions">
          <FeedBadge mode={feedMode} />
          <button type="button" className="btn btn-sm btn-outline" onClick={() => window.location.reload()}><RefreshCcw size={13} /> Re-sync</button>
        </div>
      </header>

      <div className="stat-grid">
        <StatTile label="Markets above gate" value={`${above.length}/${rows.length}`} tone={above.length ? 'rise' : ''} sub={`Gate ${gate.toFixed(0)}%`} icon={Target} />
        <StatTile label="Top edge" value={`${top?.best?.edge?.toFixed(1) || 0}%`} tone="rise" sub={top ? `${top.market.short} · ${FAMILY_LABEL[top.best.family]}` : 'Waiting for ticks'} icon={Zap} />
        <StatTile label="Configured stake" value={usd(config.stake)} sub={`Balance ${usd(walletBalance)}`} icon={Crosshair} />
        <StatTile label="Auto-signal orders" value={trades.filter((t) => t.source === 'auto-signal').length} sub="Placed from this board" icon={Activity} />
      </div>

      <Panel
        title="Signal board"
        subtitle="Sorted by the strongest measured edge. Execute turns the best family into a five-tick paper order."
        icon={Radar}
        actions={
          <label className="flex items-center gap-2 text-xs muted">
            Gate
            <select className="select select-sm" value={Math.round(config.threshold * 100)} onChange={(e) => setConfig({ threshold: Number(e.target.value) / 100 })}>
              {[55, 60, 65, 70, 75, 80, 85, 90, 95].map((n) => <option key={n} value={n}>{n}%</option>)}
            </select>
          </label>
        }
      >
        <div className="signal-board">
          {rows.map((row, index) => {
            const passing = row.best.edge >= gate;
            return (
              <article className="signal-card" key={row.market.symbol}>
                <div className="signal-card-head">
                  <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                  <div className="grow">
                    <strong>{row.market.short} <span className="muted">· {row.market.symbol}</span></strong>
                    <span className={row.move >= 0 ? 'rise' : 'fall'}>{row.move >= 0 ? '+' : ''}{(row.move * 100).toFixed(3)}% <em>· {Number(row.last || 0).toFixed(2)}</em></span>
                  </div>
                  <span className={`edge ${passing ? 'rise' : 'muted'}`}>{row.best.edge.toFixed(1)}%</span>
                </div>
                <div className="signal-card-body">
                  <div><span>Family</span><strong>{FAMILY_LABEL[row.best.family]}</strong></div>
                  <div><span>Pick</span><strong>{row.best.pick}</strong></div>
                  <div><span>Rise bias</span><strong className={row.stats.riseRatio >= 0.5 ? 'rise' : 'fall'}>{pct(row.stats.riseRatio)}</strong></div>
                  <div><span>Last digit</span><strong className="mono">{row.stats.lastDigit ?? '—'}</strong></div>
                </div>
                <div className="meter"><i style={{ width: `${Math.min(100, row.best.edge)}%` }} /></div>
                <button type="button" className={`btn btn-sm ${passing ? 'btn-primary' : 'btn-outline'}`} onClick={() => execute(row)} disabled={busyId === row.market.symbol || placing}>
                  {busyId === row.market.symbol ? 'Opening…' : <Send size={12} />}
                  {busyId === row.market.symbol ? '' : passing ? 'Execute best edge' : 'Execute anyway'}
                </button>
              </article>
            );
          })}
        </div>
        <RiskNote>
          An edge above your gate is a statistic, not a promise. Executing anyway will place the best available family
          even when it does not clear the configured threshold.
        </RiskNote>
      </Panel>

      <RecentTrades limit={10} />
    </div>
  );
}
