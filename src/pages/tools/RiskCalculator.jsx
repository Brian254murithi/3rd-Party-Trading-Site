import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calculator, ChartNoAxesCombined, Gauge, Play, ShieldCheck, Sigma, Wallet } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { pct, usd } from '../../lib/format';
import { Panel, RiskNote, StatTile } from '../../components/ui';

function mulberry32(seed) {
  let a = seed;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simulate({ balance, stake, winRate, payout, trades, runs = 2000, seed = 42 }) {
  const random = mulberry32(seed);
  let ruined = 0;
  let targetHit = 0;
  let totalEnd = 0;
  let totalDrawdown = 0;
  let worstDrawdown = 0;
  let maxLossStreak = 0;

  for (let run = 0; run < runs; run += 1) {
    let equity = balance;
    let peak = balance;
    let maxDd = 0;
    let lossStreak = 0;
    let active = true;
    for (let i = 0; i < trades && active; i += 1) {
      if (equity < stake) {
        ruined += 1;
        active = false;
        break;
      }
      if (random() < winRate) {
        equity += stake * payout;
        lossStreak = 0;
      } else {
        equity -= stake;
        lossStreak += 1;
        maxLossStreak = Math.max(maxLossStreak, lossStreak);
      }
      peak = Math.max(peak, equity);
      const dd = peak > 0 ? (peak - equity) / peak : 0;
      maxDd = Math.max(maxDd, dd);
    }
    if (active) {
      if (equity >= balance * 2) targetHit += 1;
      totalEnd += equity;
      totalDrawdown += maxDd;
      worstDrawdown = Math.max(worstDrawdown, maxDd);
    }
  }

  return {
    ruin: ruined / runs,
    double: targetHit / runs,
    averageEnd: totalEnd / Math.max(1, runs - ruined),
    averageDrawdown: totalDrawdown / Math.max(1, runs - ruined),
    worstDrawdown,
    maxLossStreak,
    runs,
  };
}

export default function RiskCalculator() {
  const trading = useTrading();
  const [balance, setBalance] = useState(() => Math.max(100, Math.round(trading.walletBalance || 10000)));
  const [riskPct, setRiskPct] = useState(1);
  const [payoutPct, setPayoutPct] = useState(95);
  const [winRatePct, setWinRatePct] = useState(55);
  const [trades, setTrades] = useState(200);
  const [stakeMode, setStakeMode] = useState('risk');
  const [result, setResult] = useState(null);

  const riskAmount = Number(balance) * (Number(riskPct) / 100);
  const stake = stakeMode === 'risk' ? riskAmount : Number(trading.config.stake || 1);
  const winRate = Number(winRatePct) / 100;
  const payout = Number(payoutPct) / 100;
  const breakeven = 1 / (1 + payout);
  const evPerTrade = winRate * stake * payout - (1 - winRate) * stake;
  const evPer100 = evPerTrade * 100;
  const expectedEnd = Number(balance) + evPerTrade * Number(trades);

  const scenarios = useMemo(() => [40, 45, 50, 55, 60, 65].map((rate) => {
    const wr = rate / 100;
    return { rate, ev: wr * stake * payout - (1 - wr) * stake };
  }), [stake, payout]);

  const run = () => setResult(simulate({
    balance: Number(balance),
    stake: Number(stake),
    winRate,
    payout,
    trades: Number(trades),
    runs: 2000,
  }));

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Calculator size={19} /> Risk calculator</h1>
          <p>Model position size, break-even win rate, expected value and a 2,000-path ruin simulation before you arm an engine.</p>
        </div>
        <div className="actions"><span className="badge badge-primary">deterministic simulation</span></div>
      </header>

      <div className="stat-grid">
        <StatTile label="Risk per trade" value={usd(riskAmount)} tone={riskAmount <= Number(balance) * 0.02 ? 'rise' : 'fall'} sub={`${riskPct}% of paper balance`} icon={ShieldCheck} />
        <StatTile label="Break-even win rate" value={pct(breakeven)} sub={`At ${payoutPct}% payout`} icon={Gauge} />
        <StatTile label="Expected value" value={usd(evPerTrade)} tone={evPerTrade >= 0 ? 'rise' : 'fall'} sub={`${usd(evPer100)} per 100 trades`} icon={Sigma} />
        <StatTile label="Expected balance" value={usd(expectedEnd)} tone={expectedEnd >= Number(balance) ? 'rise' : 'fall'} sub={`After ${trades} trades`} icon={ChartNoAxesCombined} />
      </div>

      <div className="tool-layout">
        <div className="tool-main">
          <Panel title="Assumptions" icon={Calculator} subtitle="Changing any input recalculates the deterministic metrics immediately.">
            <div className="risk-form">
              <label className="field"><span className="label">Starting balance</span><input className="input mono" type="number" min="10" step="10" value={balance} onChange={(e) => setBalance(Number(e.target.value))} /></label>
              <label className="field"><span className="label">Risk per trade (%)</span><input className="input mono" type="number" min="0.1" max="20" step="0.1" value={riskPct} onChange={(e) => setRiskPct(Number(e.target.value))} /></label>
              <label className="field"><span className="label">Payout (%)</span><input className="input mono" type="number" min="1" max="1000" step="1" value={payoutPct} onChange={(e) => setPayoutPct(Number(e.target.value))} /><span className="hint">95 means a win returns 95% of stake in profit.</span></label>
              <label className="field"><span className="label">Historical win rate (%)</span><input className="input mono" type="number" min="1" max="99" step="1" value={winRatePct} onChange={(e) => setWinRatePct(Number(e.target.value))} /></label>
              <label className="field"><span className="label">Trades in horizon</span><input className="input mono" type="number" min="10" max="5000" step="10" value={trades} onChange={(e) => setTrades(Number(e.target.value))} /></label>
              <label className="field"><span className="label">Stake source</span><select className="select" value={stakeMode} onChange={(e) => setStakeMode(e.target.value)}><option value="risk">Risk amount ({usd(riskAmount)})</option><option value="current">Current bot stake ({usd(trading.config.stake)})</option></select></label>
            </div>
            <div className="risk-actions">
              <button type="button" className="btn btn-primary" onClick={run}><Play size={14} /> Run 2,000-path simulation</button>
              <span className="hint">Seeded Monte Carlo · fixed stake · bankruptcy when equity &lt; stake</span>
            </div>
          </Panel>

          {result && (
            <Panel title="Simulation result" icon={Gauge} subtitle={`${result.runs.toLocaleString()} independent paths · ${trades} trades each`}>
              <div className="stat-grid">
                <StatTile label="Risk of ruin" value={pct(result.ruin)} tone={result.ruin < 0.05 ? 'rise' : 'fall'} sub="Equity below stake" />
                <StatTile label="Chance to double" value={pct(result.double)} tone="rise" sub="Before the horizon ends" />
                <StatTile label="Average ending equity" value={usd(result.averageEnd)} tone={result.averageEnd >= Number(balance) ? 'rise' : 'fall'} sub="Surviving paths only" />
                <StatTile label="Worst drawdown" value={pct(result.worstDrawdown)} tone="fall" sub={`Average ${pct(result.averageDrawdown)}`} />
              </div>
              <div className="divider" />
              <div className="flex justify-between text-sm">
                <span>Longest simulated losing streak</span>
                <strong className="mono">{result.maxLossStreak} trades</strong>
              </div>
            </Panel>
          )}

          <Panel title="Win-rate sensitivity" icon={Sigma} subtitle={`At ${usd(stake)} stake and ${payoutPct}% payout.`}>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Win rate</th><th>EV per trade</th><th>EV / 100 trades</th><th>Verdict</th></tr></thead>
                <tbody>
                  {scenarios.map((row) => (
                    <tr key={row.rate}>
                      <td className="mono">{row.rate}%</td>
                      <td className={row.ev >= 0 ? 'rise mono' : 'fall mono'}>{usd(row.ev)}</td>
                      <td className={row.ev >= 0 ? 'rise mono' : 'fall mono'}>{usd(row.ev * 100)}</td>
                      <td><span className={`badge ${row.ev >= 0 ? 'badge-live' : 'badge-fall'}`}>{row.ev >= 0 ? 'positive model' : 'negative model'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <RiskNote>
            This calculator is an arithmetic model, not investment advice. It assumes independent trades, a fixed stake and
            no fees/slippage. Real outcomes cluster, streaks are longer than intuition suggests, and the payout table in this
            recreation is simulated rather than a live Deriv quote.
          </RiskNote>
        </div>

        <aside className="tool-side">
          <Panel title="Position-size guidance" icon={Wallet}>
            <div className="risk-gauge">
              <div className="risk-gauge-head"><span>Risk of one loss</span><strong className={riskPct <= 1 ? 'rise' : riskPct <= 3 ? 'warning' : 'fall'}>{riskPct}%</strong></div>
              <div className="risk-gauge-track"><i style={{ width: `${Math.min(100, Number(riskPct) * 12)}%`, background: riskPct <= 1 ? 'var(--rise)' : riskPct <= 3 ? 'var(--warning)' : 'var(--fall)' }} /></div>
              <p className="hint mt-2">Many desks cap a single idea at 0.5–2% of equity. The reference app does not impose a limit; this calculator is here to make the choice explicit.</p>
            </div>
            <div className="mini-stat-list">
              <div><span>Starting balance</span><strong className="mono">{usd(balance)}</strong></div>
              <div><span>Stake used</span><strong className="mono">{usd(stake)}</strong></div>
              <div><span>Losses to ruin</span><strong className="mono">{stake > 0 ? Math.floor(Number(balance) / Number(stake)) : '—'}</strong></div>
              <div><span>Break-even</span><strong className="mono">{pct(breakeven)}</strong></div>
            </div>
          </Panel>
          <Panel title="How the simulation works" icon={AlertTriangle}>
            <ol className="explain-list">
              <li>Each path starts at your balance.</li>
              <li>A seeded RNG resolves each trade against the win rate.</li>
              <li>Wins add stake × payout; losses subtract stake.</li>
              <li>A path ends when equity can no longer cover the stake.</li>
              <li>Drawdown is measured from each path&apos;s running peak.</li>
            </ol>
          </Panel>
          <Panel title="Quick check" icon={Gauge}>
            <div className="order-summary">
              <div><span>Payout</span><strong className="mono">{payoutPct}%</strong></div>
              <div><span>Model win rate</span><strong className="mono">{winRatePct}%</strong></div>
              <div><span>Edge over break-even</span><strong className={winRate >= breakeven ? 'rise mono' : 'fall mono'}>{(winRate * 100 - breakeven * 100).toFixed(2)} pts</strong></div>
              <div className="total"><span>EV / trade</span><span className={evPerTrade >= 0 ? 'rise' : 'fall'}>{usd(evPerTrade)}</span></div>
            </div>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
