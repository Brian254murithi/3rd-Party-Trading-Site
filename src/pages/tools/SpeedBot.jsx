import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Gauge, Radio, Rocket, Timer, Zap } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { bestOverUnder } from '../../lib/strategies';
import { pct, timeAgo } from '../../lib/format';
import { BotCard } from '../../components/BotCard';
import { FeedBadge, Panel, PriceChart, RiskNote, Segmented, StatTile } from '../../components/ui';
import { TickTape, TradeTable } from '../../components/TradingWidgets';

const SPEED_MARKETS = ['1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V'];

export default function SpeedBot() {
  const { currentSymbol, setCurrentSymbol, currentMarket, stats, ticks, tickMap, trades, feedMode } = useTrading();
  const [marketWatch, setMarketWatch] = useState('1HZ100V');

  useEffect(() => {
    if (!SPEED_MARKETS.includes(marketWatch)) setMarketWatch('1HZ100V');
  }, [marketWatch]);

  const decide = useCallback(({ stats: liveStats, config, stake }) => {
    const best = bestOverUnder(liveStats);
    if (best.prob < Number(config.threshold)) return null;
    return { contract_type: best.type, barrier: best.barrier, prediction: String(best.barrier), stake };
  }, []);

  const speedTrades = useMemo(() => trades.filter((t) => t.source === 'bot-speed'), [trades]);
  const settled = speedTrades.filter((t) => t.status !== 'open');
  const wins = settled.filter((t) => t.status === 'won').length;
  const age = ticks.at(-1)?.epoch ? Date.now() / 1000 - ticks.at(-1).epoch : null;

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Rocket size={19} /> SpeedBot</h1>
          <p>A one-tick engine tuned for the 1-second volatility indices. Choose a fast market, set a digit gate and let it scalp the next tick.</p>
        </div>
        <div className="actions"><FeedBadge mode={feedMode} /><span className="badge badge-primary">1 tick horizon</span></div>
      </header>

      <div className="stat-grid">
        <StatTile label="Selected market" value={currentMarket.short} sub={currentMarket.name} icon={Radio} />
        <StatTile label="Tick age" value={age != null ? `${Math.max(0, age).toFixed(1)}s` : '—'} tone={age != null && age < 2 ? 'rise' : ''} sub={`${ticks.length} stored ticks`} icon={Timer} />
        <StatTile label="Speed orders" value={speedTrades.length} sub={`${settled.length} settled`} icon={Zap} />
        <StatTile label="Speed win rate" value={`${settled.length ? Math.round((wins / settled.length) * 100) : 0}%`} tone={wins ? 'rise' : ''} sub="Source bot-speed" icon={Gauge} />
      </div>

      <div className="tool-layout">
        <div className="tool-main">
          <section className="chart-panel">
            <div className="chart-top">
              <div className="chart-market">
                <span className="icon"><Zap size={15} /></span>
                <div><strong>{currentMarket.name}</strong><span>One-second volatility · last quote {Number(ticks.at(-1)?.quote || 0).toFixed(2)}</span></div>
              </div>
              <Segmented ariaLabel="Speed market" value={currentSymbol} onChange={setCurrentSymbol} options={SPEED_MARKETS.map((s) => ({ value: s, label: s.replace('1HZ', '') + ' 1s' }))} />
            </div>
            <div className="chart-canvas"><PriceChart ticks={ticks} accent="#f1b200" height={300} /></div>
            <div className="chart-strip">
              <span>Rise <strong className="rise">{pct(stats.riseRatio)}</strong></span>
              <span>Last digit <strong className="mono">{stats.lastDigit ?? '—'}</strong></span>
              <span>Same digit streak <strong className="mono">{stats.streaks.sameDigit}</strong></span>
              <span>Sample <strong className="mono">{stats.sample}</strong></span>
            </div>
          </section>

          <BotCard
            id="bot-speed"
            name="SpeedBot Tick Scalper"
            description="One-tick Over/Under engine for 1s indices. It enters only when the best barrier probability clears your gate."
            icon={Rocket}
            accent="#f1b200"
            tag="Dedicated · Speed"
            initialConfig={{ stake: 1, threshold: 0.88, durationTicks: 1, useMartingale: false, takeProfit: 10, stopLoss: 6 }}
            decide={decide}
            renderFields={(config, update) => (
              <label className="field">
                <span className="label">Probability gate — {Math.round(Number(config.threshold) * 100)}%</span>
                <input className="input" type="range" min="70" max="99" value={Math.round(Number(config.threshold) * 100)} onChange={(e) => update({ threshold: Number(e.target.value) / 100 })} />
                <span className="hint">Current best digit edge: {pct(stats.digitPct.slice(1).reduce((a, b) => a + b, 0))} for Over 0.</span>
              </label>
            )}
          />

          <Panel title="Speed settlement feed" icon={Activity} subtitle="Newest first. Every trade is a one-tick paper order.">
            <TradeTable trades={settled} limit={12} showSource={false} />
          </Panel>
        </div>

        <aside className="tool-side">
          <Panel title="Fast-market pulse" icon={Radio} subtitle="1-second indices from the shared feed.">
            <div className="speed-list">
              {SPEED_MARKETS.map((symbol) => {
                const arr = tickMap[symbol] || [];
                const last = arr.at(-1);
                const prev = arr.at(-2);
                const delta = last && prev ? Number(last.quote) - Number(prev.quote) : 0;
                return (
                  <button type="button" key={symbol} className={`speed-row ${currentSymbol === symbol ? 'active' : ''}`} onClick={() => setCurrentSymbol(symbol)}>
                    <span><strong>{symbol}</strong><small>{last ? timeAgo(new Date((last.epoch || 0) * 1000).toISOString()) : 'waiting'}</small></span>
                    <span className="text-right"><strong className="mono">{last ? Number(last.quote).toFixed(2) : '—'}</strong><small className={delta >= 0 ? 'rise' : 'fall'}>{delta >= 0 ? '+' : ''}{delta.toFixed(2)}</small></span>
                  </button>
                );
              })}
            </div>
          </Panel>
          <Panel title="Latest ticks" icon={Activity}><TickTape rows={10} /></Panel>
          <RiskNote>
            One-tick horizons are extremely sensitive to connection quality. If the feed falls back to simulation,
            the header badge changes to <strong>Simulated</strong> and results become illustrative only.
          </RiskNote>
        </aside>
      </div>
    </div>
  );
}
