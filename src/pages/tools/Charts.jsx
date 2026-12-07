import React, { useMemo, useState } from 'react';
import { Activity, ArrowUpDown, CandlestickChart, Crosshair, Gauge, Layers, Radio, SlidersHorizontal } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { pct } from '../../lib/format';
import { DigitBars, FeedBadge, Panel, PriceChart, Segmented, StatTile } from '../../components/ui';
import { MarketWatch, OpenPositions, TickTape, TradeTicket } from '../../components/TradingWidgets';

export default function Charts() {
  const trading = useTrading();
  const { ticks, currentMarket, stats, signals, config, setConfig, symbols, currentSymbol, setCurrentSymbol } = trading;
  const [mode, setMode] = useState('line');
  const [range, setRange] = useState('90');

  const values = ticks.slice(-Number(range)).map((t) => Number(t.quote));
  const high = values.length ? Math.max(...values) : 0;
  const low = values.length ? Math.min(...values) : 0;
  const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const volatility = useMemo(() => {
    if (values.length < 2) return 0;
    const returns = values.slice(1).map((v, i) => (v - values[i]) / values[i]);
    const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    return Math.sqrt(returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / returns.length) * 100;
  }, [values]);

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><CandlestickChart size={19} /> Charts &amp; market depth</h1>
          <p>Switch markets, inspect tick structure, digit pressure and the ranked signal families without leaving the chart.</p>
        </div>
        <div className="actions"><FeedBadge mode={trading.feedMode} /><span className="badge badge-primary">{stats.sample} ticks in sample</span></div>
      </header>

      <div className="stat-grid">
        <StatTile label="Last quote" value={Number(ticks.at(-1)?.quote || 0).toFixed(currentMarket.pip === 0.01 ? 2 : currentMarket.pip === 0.001 ? 3 : 4)} sub={currentMarket.name} icon={Radio} />
        <StatTile label="Window high" value={high.toFixed(currentMarket.pip === 0.01 ? 2 : 4)} tone="rise" sub={`${range}-tick view`} icon={ArrowUpDown} />
        <StatTile label="Window low" value={low.toFixed(currentMarket.pip === 0.01 ? 2 : 4)} tone="fall" sub={`Average ${avg.toFixed(3)}`} icon={Gauge} />
        <StatTile label="Tick volatility" value={`${volatility.toFixed(4)}%`} sub={`Rise bias ${pct(stats.riseRatio)}`} icon={Activity} />
      </div>

      <div className="tool-layout">
        <div className="tool-main">
          <section className="chart-panel">
            <div className="chart-top">
              <div className="chart-market">
                <span className="icon"><Layers size={15} /></span>
                <div>
                  <strong>{currentMarket.name}</strong>
                  <span>{currentMarket.symbol} · {ticks.length} stored ticks</span>
                </div>
              </div>
              <div className="chart-toolbar">
                <select className="select select-sm" value={currentSymbol} onChange={(e) => setCurrentSymbol(e.target.value)} aria-label="Market">
                  {symbols.map((m) => <option key={m.symbol} value={m.symbol}>{m.short} — {m.name}</option>)}
                </select>
                <select className="select select-sm" value={range} onChange={(e) => setRange(e.target.value)} aria-label="Tick range">
                  <option value="45">45 ticks</option>
                  <option value="90">90 ticks</option>
                  <option value="140">140 ticks</option>
                </select>
                <Segmented ariaLabel="Chart type" value={mode} onChange={setMode} options={[{ value: 'line', label: 'Line' }, { value: 'candles', label: 'Candles' }]} />
              </div>
            </div>
            <div className="chart-canvas">
              <PriceChart ticks={ticks.slice(-Number(range))} mode={mode} candles={mode === 'candles'} accent={currentMarket.color} height={340} />
            </div>
            <div className="chart-strip">
              <span>Rise <strong className="rise">{pct(stats.riseRatio)}</strong></span>
              <span>Fall <strong className="fall">{pct(1 - stats.riseRatio)}</strong></span>
              <span>Even <strong className="info">{pct(stats.evenRatio)}</strong></span>
              <span>Up streak <strong className="mono">{stats.streaks.up}</strong></span>
              <span>Down streak <strong className="mono">{stats.streaks.down}</strong></span>
              <span>Same digit <strong className="mono">{stats.streaks.sameDigit}</strong></span>
            </div>
          </section>

          <Panel
            title="Digit distribution"
            subtitle="Percentage of the current lookback window ending in each digit."
            icon={Activity}
            actions={
              <label className="flex items-center gap-2 text-xs muted">
                <SlidersHorizontal size={13} />
                Lookback
                <select className="select select-sm" value={config.lookback} onChange={(e) => setConfig({ lookback: Number(e.target.value) })}>
                  {[10, 20, 30, 50, 100, 180].map((n) => <option key={n} value={n}>{n} ticks</option>)}
                </select>
              </label>
            }
          >
            <DigitBars stats={stats} />
            <div className="digit-foot">
              <span>Last digit <strong className="info">{stats.lastDigit}</strong></span>
              <span>Even <strong>{pct(stats.evenRatio)}</strong></span>
              <span>Odd <strong>{pct(1 - stats.evenRatio)}</strong></span>
              <span>Sample <strong className="mono">{stats.sample}</strong></span>
            </div>
          </Panel>

          <div className="grid-2">
            <Panel title="Signal ranking" icon={Crosshair} subtitle="Edge relative to your threshold.">
              <div className="signal-list">
                {signals.families.map((family, index) => (
                  <div className="signal-row" key={family.family}>
                    <span className="rank">{index + 1}</span>
                    <div className="body">
                      <strong>{family.label}</strong>
                      <span>{family.pick} · {family.edge.toFixed(1)}%</span>
                    </div>
                    <span className={`edge ${family.edge >= 55 ? 'rise' : ''}`}>{family.edge.toFixed(0)}%</span>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel title="Recent ticks" icon={Radio} subtitle="Newest first. Digits use the market pip scale.">
              <TickTape rows={10} />
            </Panel>
          </div>

          <OpenPositions />
        </div>

        <aside className="tool-side">
          <TradeTicket />
          <MarketWatch title="Switch market" />
        </aside>
      </div>
    </div>
  );
}
