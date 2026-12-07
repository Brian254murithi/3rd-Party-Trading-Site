import React, { useMemo, useState } from 'react';
import { Activity, BarChart3, BriefcaseBusiness, CircleDot, Crosshair, Gauge, LineChart, Radio, ShieldCheck, Timer, Zap } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { pct } from '../../lib/format';
import { FeedBadge, Panel, PriceChart, RiskNote, Segmented, StatTile } from '../../components/ui';
import { DigitPanel, MarketWatch, OpenPositions, RecentTrades, TickTape, TradeTicket } from '../../components/TradingWidgets';

const TICKET_TYPES = [
  { value: 'CALL', label: 'Rise / Fall', hint: 'Directional binary' },
  { value: 'DIGITOVER', label: 'Over / Under', hint: 'Digit barrier' },
  { value: 'DIGITMATCH', label: 'Matches / Differs', hint: 'Exact digit' },
  { value: 'DIGITEVEN', label: 'Even / Odd', hint: 'Parity' },
];

export default function DTrader() {
  const { currentMarket, currentSymbol, ticks, stats, trades, openTrades, feedMode, signals } = useTrading();
  const [ticketType, setTicketType] = useState('CALL');
  const [chartMode, setChartMode] = useState('line');

  const dtraderTrades = useMemo(() => trades.filter((t) => String(t.source).startsWith('dtrader')), [trades]);
  const settled = dtraderTrades.filter((t) => t.status !== 'open');
  const wins = settled.filter((t) => t.status === 'won' || t.status === 'sold').length;
  const last = ticks.at(-1)?.quote;
  const prev = ticks.at(-2)?.quote;
  const move = last && prev ? (Number(last) - Number(prev)) / Number(prev) : 0;

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Crosshair size={19} /> DTrader</h1>
          <p>The manual desk. Switch contract families, set a barrier and horizon, and settle against the shared paper ledger and live tick feed.</p>
        </div>
        <div className="actions">
          <FeedBadge mode={feedMode} />
          <span className="badge badge-primary">{openTrades.length} open</span>
        </div>
      </header>

      <div className="stat-grid">
        <StatTile label="Selected market" value={currentMarket.short} sub={currentMarket.name} icon={Radio} />
        <StatTile label="Last quote" value={last ? Number(last).toFixed(currentMarket.pip === 0.01 ? 2 : 4) : '—'} tone={move >= 0 ? 'rise' : 'fall'} sub={`${move >= 0 ? '+' : ''}${(move * 100).toFixed(3)}% last tick`} icon={move >= 0 ? LineChart : BarChart3} />
        <StatTile label="DTrader orders" value={dtraderTrades.length} sub={`${settled.length} settled`} icon={BriefcaseBusiness} />
        <StatTile label="DTrader win rate" value={`${settled.length ? Math.round((wins / settled.length) * 100) : 0}%`} tone={wins ? 'rise' : ''} sub="Manual orders only" icon={Gauge} />
      </div>

      <div className="dtrader-layout">
        <div className="dtrader-main">
          <section className="chart-panel">
            <div className="chart-top">
              <div className="chart-market">
                <span className="icon"><LineChart size={15} /></span>
                <div><strong>{currentMarket.name}</strong><span>{currentMarket.symbol} · {currentMarket.pip === 0.01 ? '2' : currentMarket.pip === 0.001 ? '3' : '4'} decimal places</span></div>
              </div>
              <Segmented ariaLabel="Chart style" value={chartMode} onChange={setChartMode} options={[{ value: 'line', label: 'Line' }, { value: 'candles', label: 'Candles' }]} />
            </div>
            <div className="chart-canvas"><PriceChart ticks={ticks} mode={chartMode} candles={chartMode === 'candles'} accent="#00c5ec" height={320} /></div>
            <div className="chart-strip">
              <span>Rise <strong className="rise">{pct(stats.riseRatio)}</strong></span>
              <span>Last digit <strong className="mono">{stats.lastDigit ?? '—'}</strong></span>
              <span>Momentum <strong className={stats.momentum >= 0 ? 'rise' : 'fall'}>{(stats.momentum * 100).toFixed(3)}%</strong></span>
              <span>Best family <strong>{signals.best.label}</strong></span>
              <span>Sample <strong className="mono">{stats.sample}</strong></span>
            </div>
          </section>

          <div className="dcontract-row">
            {TICKET_TYPES.map((type) => (
              <button type="button" key={type.value} className={`dcontract-card ${ticketType === type.value ? 'active' : ''}`} onClick={() => setTicketType(type.value)}>
                {type.value === 'CALL' ? <LineChart size={16} /> : type.value === 'DIGITEVEN' ? <CircleDot size={16} /> : <Zap size={16} />}
                <span><strong>{type.label}</strong><small>{type.hint}</small></span>
              </button>
            ))}
          </div>

          <div className="grid-2">
            <OpenPositions compact />
            <Panel title="Contract guide" icon={ShieldCheck} subtitle="How each family settles.">
              <div className="guide-list">
                <div><strong>Rise / Fall</strong><span>Win when the exit spot is above (Rise) or below (Fall) the entry spot.</span></div>
                <div><strong>Over / Under</strong><span>Win when the last digit is above or below the selected barrier.</span></div>
                <div><strong>Matches / Differs</strong><span>Win when the exit digit exactly matches or differs from the barrier.</span></div>
                <div><strong>Even / Odd</strong><span>Win when the exit digit is divisible by two, or not.</span></div>
              </div>
              <RiskNote tone="info">
                Settlement uses the public Deriv tick feed when available. Payouts are a fixed paper model, not live contract quotes.
              </RiskNote>
            </Panel>
          </div>

          <RecentTrades limit={10} />
        </div>

        <aside className="dtrader-side">
          <TradeTicket key={ticketType} defaultType={ticketType} source="dtrader" compact />
          <Panel title="Market pulse" icon={Activity} actions={<span className="badge">{currentSymbol}</span>}>
            <div className="mini-stat-list">
              <div><span>Rise pressure</span><strong className={stats.riseRatio >= 0.5 ? 'rise mono' : 'fall mono'}>{pct(stats.riseRatio)}</strong></div>
              <div><span>Even share</span><strong className="mono">{pct(stats.evenRatio)}</strong></div>
              <div><span>Same-digit streak</span><strong className="mono">{stats.streaks.sameDigit}</strong></div>
              <div><span>Up streak</span><strong className="mono">{stats.streaks.up}</strong></div>
            </div>
          </Panel>
          <DigitPanel />
          <Panel title="Latest ticks" icon={Timer}><TickTape rows={8} /></Panel>
          <MarketWatch limit={6} title="Quick switch" />
        </aside>
      </div>
    </div>
  );
}
