import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, ArrowRight, BarChart3, Gauge, LayoutDashboard, Radar, Radio, Sparkles,
  TrendingUp, Wallet,
} from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { useAuth } from '../../context/AuthContext';
import { pct, usd } from '../../lib/format';
import { DigitBars, FeedBadge, Panel, PriceChart, Segmented, StatTile } from '../../components/ui';
import {
  DigitPanel, MarketWatch, OpenPositions, RecentTrades, SessionPnlCard, TradeTicket,
} from '../../components/TradingWidgets';
import DerivAccountCard from '../../components/DerivAccountCard';

export default function Overview({ onManage }) {
  const trading = useTrading();
  const auth = useAuth();
  const navigate = useNavigate();
  const [chartMode, setChartMode] = useState('line');
  const { stats, signals, currentMarket, ticks, trades, sessionPnl } = trading;

  const closed = useMemo(() => trades.filter((t) => t.status !== 'open'), [trades]);
  const wins = closed.filter((t) => t.status === 'won' || t.status === 'sold').length;
  const winRate = closed.length ? Math.round((wins / closed.length) * 100) : 0;
  const volume = trades.reduce((sum, t) => sum + Number(t.stake || 0), 0);
  const last = ticks.at(-1)?.quote;
  const first = ticks.slice(-40)[0]?.quote;
  const move = last && first ? ((Number(last) - Number(first)) / Number(first)) * 100 : 0;

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><LayoutDashboard size={19} /> Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, {auth.user?.name?.split(' ')[0] || 'trader'}</h1>
          <p>Your paper desk is armed. Market data is {trading.feedMode === 'live' ? 'streaming live from Deriv' : 'running in clearly-labeled simulation mode'} and every order is simulated.</p>
        </div>
        <div className="actions">
          <FeedBadge mode={trading.feedMode} />
          <button type="button" className="btn btn-sm btn-outline" onClick={() => navigate('/app/analysis')}><BarChart3 size={13} /> Deep analysis</button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/app/trading-bots')}><Sparkles size={13} /> Automate</button>
        </div>
      </header>

      <DerivAccountCard onManage={onManage} />

      <SessionPnlCard />

      <div className="stat-grid">
        <StatTile label="Paper balance" value={usd(trading.walletBalance)} sub="Resettable to $10,000" icon={Wallet} />
        <StatTile label="Session P/L" value={usd(sessionPnl)} tone={sessionPnl >= 0 ? 'rise' : 'fall'} sub={`${closed.length} settled trades`} icon={Activity} />
        <StatTile label="Win rate" value={`${winRate}%`} tone={winRate >= 50 ? 'rise' : ''} sub={`${wins} wins / ${closed.length} closed`} icon={TrendingUp} />
        <StatTile label="Traded volume" value={usd(volume)} sub={`${trading.openTrades.length} positions open`} icon={Gauge} />
      </div>

      <div className="tool-layout">
        <div className="tool-main">
          <section className="chart-panel">
            <div className="chart-top">
              <div className="chart-market">
                <span className="icon"><Radio size={15} /></span>
                <div>
                  <strong>{currentMarket.name}</strong>
                  <span><i className="dot" style={{ background: currentMarket.color }} /> {currentMarket.symbol} · {stats.sample} ticks analysed</span>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Segmented ariaLabel="Chart style" value={chartMode} onChange={setChartMode} options={[{ value: 'line', label: 'Line' }, { value: 'candles', label: 'Candles' }]} />
                <div className="chart-price">
                  <strong>{last != null ? Number(last).toFixed(currentMarket.pip === 0.01 ? 2 : currentMarket.pip === 0.001 ? 3 : 4) : '—'}</strong>
                  <span className={move >= 0 ? 'rise' : 'fall'}>{move >= 0 ? '+' : ''}{move.toFixed(3)}% / 40 ticks</span>
                </div>
              </div>
            </div>
            <div className="chart-canvas">
              <PriceChart ticks={ticks} mode={chartMode} candles={chartMode === 'candles'} accent={currentMarket.color} height={300} />
            </div>
            <div className="chart-strip">
              <span>Rise pressure <strong className="rise">{pct(stats.riseRatio)}</strong></span>
              <span>Even ratio <strong className="info">{pct(stats.evenRatio)}</strong></span>
              <span>Momentum <strong className={stats.momentum >= 0 ? 'rise' : 'fall'}>{(stats.momentum * 100).toFixed(3)}%</strong></span>
              <span>Last digit <strong className="mono">{stats.lastDigit ?? '—'}</strong></span>
              <span>Sample <strong className="mono">{stats.sample}</strong></span>
            </div>
          </section>

          <Panel
            title="Ranked edge across contract families"
            subtitle="Scores use the same lookback sample and your configured threshold."
            icon={Radar}
            actions={<button type="button" className="btn btn-sm btn-ghost" onClick={() => navigate('/app/auto-signal')}>All signals <ArrowRight size={12} /></button>}
          >
            <div className="signal-list">
              {signals.families.map((family, index) => (
                <div className="signal-row" key={family.family}>
                  <span className="rank">{index + 1}</span>
                  <div className="body">
                    <strong>{family.label} — {family.pick}</strong>
                    <span>{family.type}{family.barrier != null ? ` barrier ${family.barrier}` : ''} · alt {family.alt}</span>
                    <div className="meter mt-1"><i style={{ width: `${Math.min(100, family.edge)}%` }} /></div>
                  </div>
                  <span className={`edge ${family.edge >= 55 ? 'rise' : ''}`}>{family.edge.toFixed(1)}%</span>
                </div>
              ))}
            </div>
          </Panel>

          <OpenPositions />
          <RecentTrades limit={8} />
        </div>

        <aside className="tool-side">
          <TradeTicket />
          <DigitPanel />
          <MarketWatch />
        </aside>
      </div>
    </div>
  );
}
