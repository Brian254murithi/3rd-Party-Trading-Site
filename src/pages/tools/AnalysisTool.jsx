import React, { useMemo, useState } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, Calculator, Download, LineChart, Radar, Sigma, TrendingUp } from 'lucide-react';
import { useTrading, computeStats, buildSignals } from '../../context/TradingContext';
import { lastDigit, pct, timeAgo } from '../../lib/format';
import { DigitBars, Panel, PriceChart, Segmented, StatTile } from '../../components/ui';
import { MarketWatch, TickTape } from '../../components/TradingWidgets';

export default function AnalysisTool() {
  const { ticks, stats, currentMarket, config, setConfig, symbols, tickMap, signals } = useTrading();
  const [mode, setMode] = useState('line');

  const values = ticks.slice(-Number(config.lookback || 20)).map((t) => Number(t.quote));
  const high = values.length ? Math.max(...values) : 0;
  const low = values.length ? Math.min(...values) : 0;
  const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const std = useMemo(() => {
    if (values.length < 2) return 0;
    return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
  }, [values, mean]);
  const typicalRange = Math.abs(high - low);

  const marketRows = useMemo(() => symbols.map((market) => {
    const s = computeStats(tickMap[market.symbol] || [], market.pip, config);
    const sig = buildSignals(s, config);
    return { market, stats: s, best: sig.best };
  }), [symbols, tickMap, config]);

  const lastTick = ticks.at(-1);
  const last20 = ticks.slice(-20);

  const downloadCsv = () => {
    const rows = [['epoch', 'iso_time', 'symbol', 'quote', 'digit']];
    for (const tick of ticks.slice(-200)) {
      rows.push([
        tick.epoch,
        new Date((tick.epoch || 0) * 1000).toISOString(),
        currentMarket.symbol,
        tick.quote,
        lastDigit(tick.quote, currentMarket.pip),
      ]);
    }
    const csv = rows.map((row) => row.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${currentMarket.symbol}-ticks.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><LineChart size={19} /> Analysis tool</h1>
          <p>Inspect the distribution, dispersion and directional structure behind the signal. Download the raw tick sample for your own research.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn btn-sm btn-outline" onClick={downloadCsv}><Download size={13} /> Export CSV</button>
          <span className="badge badge-primary">{ticks.length} ticks cached</span>
        </div>
      </header>

      <div className="stat-grid">
        <StatTile label="Sample mean" value={mean.toFixed(4)} sub={`${values.length} tick lookback`} icon={Sigma} />
        <StatTile label="Std deviation" value={std.toFixed(5)} sub={`Range ${typicalRange.toFixed(4)}`} icon={Activity} />
        <StatTile label="Rise ratio" value={pct(stats.riseRatio)} tone={stats.riseRatio >= 0.5 ? 'rise' : 'fall'} sub={`${stats.streaks.up} up / ${stats.streaks.down} down streak`} icon={stats.riseRatio >= 0.5 ? ArrowUpRight : ArrowDownRight} />
        <StatTile label="Best measured edge" value={`${signals.best.edge.toFixed(1)}%`} tone="rise" sub={`${signals.best.label} · ${signals.best.pick}`} icon={TrendingUp} />
      </div>

      <div className="tool-layout">
        <div className="tool-main">
          <section className="chart-panel">
            <div className="chart-top">
              <div className="chart-market">
                <span className="icon"><LineChart size={15} /></span>
                <div><strong>{currentMarket.name}</strong><span>Last tick {lastTick ? timeAgo(new Date((lastTick.epoch || 0) * 1000).toISOString()) : 'waiting'}</span></div>
              </div>
              <div className="chart-toolbar">
                <label className="flex items-center gap-2 text-xs muted">
                  Lookback
                  <select className="select select-sm" value={config.lookback} onChange={(e) => setConfig({ lookback: Number(e.target.value) })}>
                    {[10, 20, 30, 50, 100, 180].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <Segmented ariaLabel="Analysis chart" value={mode} onChange={setMode} options={[{ value: 'line', label: 'Line' }, { value: 'candles', label: 'Candles' }]} />
              </div>
            </div>
            <div className="chart-canvas"><PriceChart ticks={ticks} mode={mode} candles={mode === 'candles'} accent="#8575ff" height={330} /></div>
            <div className="chart-strip">
              <span>High <strong className="rise">{high.toFixed(4)}</strong></span>
              <span>Low <strong className="fall">{low.toFixed(4)}</strong></span>
              <span>Momentum <strong className={stats.momentum >= 0 ? 'rise' : 'fall'}>{(stats.momentum * 100).toFixed(3)}%</strong></span>
              <span>Same digit <strong className="mono">{stats.streaks.sameDigit}</strong></span>
              <span>Sample <strong className="mono">{stats.sample}</strong></span>
            </div>
          </section>

          <Panel title="Digit distribution" subtitle={`${currentMarket.name} · lookback ${config.lookback} ticks`} icon={Radar}>
            <DigitBars stats={stats} />
            <div className="digit-foot">
              <span>Last digit <strong className="info">{stats.lastDigit ?? '—'}</strong></span>
              <span>Even <strong>{pct(stats.evenRatio)}</strong></span>
              <span>Odd <strong>{pct(1 - stats.evenRatio)}</strong></span>
              <span>Zero endings <strong className={stats.digitPct[0] <= 0.1 ? 'rise' : 'fall'}>{pct(stats.digitPct[0])}</strong></span>
            </div>
          </Panel>

          <Panel title="Cross-market comparison" subtitle="The same statistic across every volatility market." icon={Calculator}>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Market</th><th>Rise</th><th>Even</th><th>P(0)</th><th>Last</th><th>Best family</th><th>Edge</th></tr></thead>
                <tbody>
                  {marketRows.map((row) => (
                    <tr key={row.market.symbol}>
                      <td><strong>{row.market.short}</strong> <span className="muted">{row.market.symbol}</span></td>
                      <td className={row.stats.riseRatio >= 0.5 ? 'rise' : 'fall'}>{pct(row.stats.riseRatio)}</td>
                      <td>{pct(row.stats.evenRatio)}</td>
                      <td className="mono">{pct(row.stats.digitPct[0])}</td>
                      <td className="mono">{row.stats.lastDigit ?? '—'}</td>
                      <td>{row.best.label} · {row.best.pick}</td>
                      <td className="mono">{row.best.edge.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <div className="grid-2">
            <Panel title="Recent tick tape" icon={Activity} subtitle="Newest first."><TickTape rows={14} /></Panel>
            <Panel title="Last 20 digits" icon={Sigma} subtitle="Sequence from oldest to newest.">
              <div className="digit-sequence">
                {last20.map((tick, index) => (
                  <span key={`${tick.epoch}-${index}`} className={`digit-chip ${lastDigit(tick.quote, currentMarket.pip) % 2 === 0 ? 'even' : 'odd'}`}>
                    {lastDigit(tick.quote, currentMarket.pip)}
                  </span>
                ))}
              </div>
              <div className="divider" />
              <div className="mini-stat-list">
                <div><span>Window first</span><strong className="mono">{last20[0] ? Number(last20[0].quote).toFixed(currentMarket.pip === 0.01 ? 2 : 4) : '—'}</strong></div>
                <div><span>Window last</span><strong className="mono">{last20.at(-1) ? Number(last20.at(-1).quote).toFixed(currentMarket.pip === 0.01 ? 2 : 4) : '—'}</strong></div>
                <div><span>Zero count</span><strong className="mono">{last20.filter((t) => lastDigit(t.quote, currentMarket.pip) === 0).length}</strong></div>
              </div>
            </Panel>
          </div>
        </div>

        <aside className="tool-side">
          <Panel title="Signal families" icon={Radar} subtitle="Measured on the current lookback.">
            <div className="signal-list">
              {signals.families.map((family, index) => (
                <div className="signal-row" key={family.family}>
                  <span className="rank">{index + 1}</span>
                  <div className="body"><strong>{family.label}</strong><span>{family.pick} · alt {family.alt}</span><div className="meter mt-1"><i style={{ width: `${family.edge}%` }} /></div></div>
                  <span className={`edge ${family.edge >= 55 ? 'rise' : ''}`}>{family.edge.toFixed(0)}%</span>
                </div>
              ))}
            </div>
          </Panel>
          <MarketWatch title="Market selector" />
        </aside>
      </div>
    </div>
  );
}
