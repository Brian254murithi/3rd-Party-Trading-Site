import React, { useCallback, useMemo } from 'react';
import { Activity, AlertTriangle, ArrowUpRight, Calculator, CircleDot, Gauge, ShieldCheck, Target } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { pct, usd } from '../../lib/format';
import { BotCard } from '../../components/BotCard';
import { DigitBars, Panel, RiskNote, StatTile } from '../../components/ui';
import { DigitPanel, RecentTrades } from '../../components/TradingWidgets';

export default function OverZeroBot() {
  const { stats, currentMarket, trades, walletBalance } = useTrading();
  const zero = stats.digitPct[0] || 0;
  const overZero = 1 - zero;
  const p0 = stats.digitPct[0] || 0;

  const decide = useCallback(({ stats: liveStats, config, stake }) => {
    const probability = 1 - (liveStats.digitPct[0] || 0);
    if (probability < Number(config.threshold)) return null;
    return { contract_type: 'DIGITOVER', barrier: 0, prediction: '0', stake };
  }, []);

  const overTrades = useMemo(() => trades.filter((t) => t.source === 'bot-over-zero'), [trades]);
  const settled = overTrades.filter((t) => t.status !== 'open');
  const wins = settled.filter((t) => t.status === 'won').length;
  const ev = overZero * 0.95 - (1 - overZero);

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><CircleDot size={19} /> Over 0 bot</h1>
          <p>A dedicated digit engine that only buys Over 0 when the recent sample shows few zero endings. One-tick horizon, one position at a time.</p>
        </div>
        <div className="actions"><span className="badge badge-primary">{currentMarket.short}</span><span className="badge badge-live"><i className="dot" /> {stats.sample} tick sample</span></div>
      </header>

      <div className="stat-grid">
        <StatTile label="P(digit 0)" value={pct(zero)} tone={zero <= 0.1 ? 'rise' : 'fall'} sub="Lower is better for Over 0" icon={Target} />
        <StatTile label="P(Over 0)" value={pct(overZero)} tone={overZero >= 0.9 ? 'rise' : ''} sub="Digits 1 through 9" icon={Gauge} />
        <StatTile label="Model EV / $1" value={usd(ev)} tone={ev >= 0 ? 'rise' : 'fall'} sub="Using the fixed paper payout rate" icon={Calculator} />
        <StatTile label="Over-0 orders" value={overTrades.length} sub={`${wins} wins / ${settled.length} settled`} icon={Activity} />
      </div>

      <div className="tool-layout">
        <div className="tool-main">
          <BotCard
            id="bot-over-zero"
            name="Over 0 Sentinel"
            description="Waits for P(Over 0) to clear your confidence gate, then opens a one-tick DIGITOVER 0 paper position."
            icon={ShieldCheck}
            accent="#00c786"
            tag="Dedicated · Over 0"
            initialConfig={{ stake: 5, threshold: 0.9, durationTicks: 1, useMartingale: false, takeProfit: 15, stopLoss: 10 }}
            decide={decide}
            renderFields={(config, update) => (
              <label className="field">
                <span className="label">P(Over 0) gate — {Math.round(Number(config.threshold) * 100)}%</span>
                <input className="input" type="range" min="70" max="99" value={Math.round(Number(config.threshold) * 100)} onChange={(e) => update({ threshold: Number(e.target.value) / 100 })} />
                <span className="hint">Current reading: {pct(overZero)}. The bot will only enter when this clears the gate.</span>
              </label>
            )}
          />

          <Panel title="Digit distribution" subtitle={`${currentMarket.name} · sample of ${stats.sample} ticks`} icon={Activity} actions={<span className="badge badge-primary">last digit {stats.lastDigit ?? '—'}</span>}>
            <DigitBars stats={stats} />
            <div className="digit-foot">
              <span>Zero endings <strong className={zero <= 0.1 ? 'rise' : 'fall'}>{pct(zero)}</strong></span>
              <span>Non-zero <strong className="rise">{pct(overZero)}</strong></span>
              <span>Sample <strong className="mono">{stats.sample}</strong></span>
            </div>
          </Panel>

          <RecentTrades limit={10} />
        </div>

        <aside className="tool-side">
          <Panel title="How this engine decides" icon={AlertTriangle} subtitle="Transparent rules, no hidden model.">
            <ol className="explain-list">
              <li><strong>Count zero endings.</strong> The lookback window is converted into ten digit frequencies.</li>
              <li><strong>Compute P(Over 0).</strong> That is 1 minus the digit-0 frequency.</li>
              <li><strong>Compare to your gate.</strong> If P(Over 0) is below the gate, the engine waits.</li>
              <li><strong>Open one position.</strong> A one-tick Over 0 order is placed and settles on the next tick.</li>
            </ol>
            <RiskNote>
              The payout used by this recreation is a fixed paper model (95%). Real Deriv Over 0 contracts
              pay far less. Do not read the model EV as a live trading edge.
            </RiskNote>
          </Panel>
          <DigitPanel />
          <Panel title="Session wallet" icon={ShieldCheck}>
            <div className="big-number mono">{usd(walletBalance)}</div>
            <p className="hint">All Over 0 results settle against the same paper wallet.</p>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
