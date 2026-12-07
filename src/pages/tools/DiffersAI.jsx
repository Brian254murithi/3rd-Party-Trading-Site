import React, { useCallback, useMemo } from 'react';
import { Activity, BrainCircuit, Crosshair, Radar, ScanLine, Sparkles, Target } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { pct, usd } from '../../lib/format';
import { BotCard } from '../../components/BotCard';
import { DigitBars, Panel, RiskNote, StatTile } from '../../components/ui';
import { RecentTrades } from '../../components/TradingWidgets';

export default function DiffersAI() {
  const { stats, currentMarket, trades } = useTrading();
  const digits = stats.digitPct || Array(10).fill(0.1);
  const coldest = digits.indexOf(Math.min(...digits));
  const hottest = digits.indexOf(Math.max(...digits));
  const differsProb = 1 - (digits[5] || 0);
  const ev = differsProb * 0.16 - (1 - differsProb);

  const decide = useCallback(({ stats: liveStats, config, stake }) => {
    const barrier = Math.round(Number(config.barrier));
    const match = liveStats.digitPct[barrier] || 0;
    if (1 - match >= Number(config.threshold)) {
      return { contract_type: 'DIGITDIFF', barrier, prediction: String(barrier), stake };
    }
    if (match >= Number(config.threshold)) {
      return { contract_type: 'DIGITMATCH', barrier, prediction: String(barrier), stake };
    }
    return null;
  }, []);

  const differsTrades = useMemo(() => trades.filter((t) => t.source === 'bot-differs-ai'), [trades]);
  const settled = differsTrades.filter((t) => t.status !== 'open');
  const wins = settled.filter((t) => t.status === 'won').length;

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><BrainCircuit size={19} /> Differs AI</h1>
          <p>Local digit-frequency analytics — not a hosted language model. The panel ranks every digit and can trade Differs or Matches when the probability clears your gate.</p>
        </div>
        <div className="actions"><span className="badge badge-ai"><Sparkles size={11} /> local analytics</span></div>
      </header>

      <div className="stat-grid">
        <StatTile label="Coldest digit" value={`d${coldest}`} tone="rise" sub={`${pct(digits[coldest])} of sample`} icon={Crosshair} />
        <StatTile label="Hottest digit" value={`d${hottest}`} tone="fall" sub={`${pct(digits[hottest])} of sample`} icon={Target} />
        <StatTile label="P(Differs 5)" value={pct(differsProb)} sub="Selected reference barrier" icon={Radar} />
        <StatTile label="Model EV / $1" value={usd(ev)} tone={ev >= 0 ? 'rise' : 'fall'} sub="Fixed paper payout 16%" icon={Activity} />
      </div>

      <div className="tool-layout">
        <div className="tool-main">
          <BotCard
            id="bot-differs-ai"
            name="Differs Intelligence"
            description="Scans the selected digit's frequency, then opens Differs when it is rare enough — or Matches when it is dominant enough."
            icon={ScanLine}
            accent="#8575ff"
            tag="Dedicated · Differs"
            initialConfig={{ stake: 2, threshold: 0.9, barrier: 5, durationTicks: 1, useMartingale: false, takeProfit: 12, stopLoss: 8 }}
            decide={decide}
            renderFields={(config, update) => (
              <>
                <label className="field">
                  <span className="label">Barrier digit</span>
                  <select className="select mono" value={config.barrier} onChange={(e) => update({ barrier: Number(e.target.value) })}>
                    {Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>{i} — {pct(digits[i])} frequency</option>)}
                  </select>
                </label>
                <button type="button" className="btn btn-sm btn-outline" onClick={() => update({ barrier: coldest })}>
                  <Crosshair size={12} /> Use coldest digit (d{coldest})
                </button>
                <label className="field">
                  <span className="label">Gate — {Math.round(Number(config.threshold) * 100)}%</span>
                  <input className="input" type="range" min="70" max="99" value={Math.round(Number(config.threshold) * 100)} onChange={(e) => update({ threshold: Number(e.target.value) / 100 })} />
                </label>
              </>
            )}
          />

          <Panel title="Digit frequency matrix" subtitle="Probability mass assigned to each ending digit by the current sample." icon={BrainCircuit} actions={<span className="badge badge-primary">cold d{coldest}</span>}>
            <DigitBars stats={stats} />
            <div className="scan-grid mt-3">
              {digits.map((value, digit) => (
                <div key={digit} className={`scan-digit ${digit === coldest ? 'cold' : digit === hottest ? 'hot' : ''}`}>
                  <span className="mono">d{digit}</span>
                  <strong className="mono">{pct(value)}</strong>
                  <div className="meter"><i style={{ width: `${Math.min(100, value * 500)}%` }} /></div>
                </div>
              ))}
            </div>
            <div className="digit-foot">
              <span>Rise bias <strong className="rise">{pct(stats.riseRatio)}</strong></span>
              <span>Even <strong className="info">{pct(stats.evenRatio)}</strong></span>
              <span>Last <strong className="mono">{stats.lastDigit ?? '—'}</strong></span>
              <span>Sample <strong className="mono">{stats.sample}</strong></span>
            </div>
          </Panel>

          <RecentTrades limit={8} />
        </div>

        <aside className="tool-side">
          <Panel title="Read this before running" icon={Radar} subtitle="What “AI” means in this build">
            <p className="hint">
              There is no external model call and no account data leaves the server for inference. The page uses
              deterministic frequency statistics from the shared tick sample. It is labelled AI because that is the
              reference product name; the implementation is transparent arithmetic.
            </p>
            <div className="divider" />
            <ol className="explain-list">
              <li><strong>Build frequencies</strong> from the lookback window.</li>
              <li><strong>Rank digits</strong> from coldest to hottest.</li>
              <li><strong>Select a barrier</strong> manually or take the coldest digit.</li>
              <li><strong>Gate the entry</strong> against the configured probability.</li>
            </ol>
          </Panel>
          <Panel title="Dedicated engine statistics" icon={Activity}>
            <div className="mini-stat-list">
              <div><span>Differs orders</span><strong className="mono">{differsTrades.length}</strong></div>
              <div><span>Wins</span><strong className="mono rise">{wins}</strong></div>
              <div><span>Settled</span><strong className="mono">{settled.length}</strong></div>
              <div><span>Win rate</span><strong className="mono">{settled.length ? `${Math.round((wins / settled.length) * 100)}%` : '—'}</strong></div>
            </div>
          </Panel>
          <RiskNote>
            The platform payout table is a simulation, not a live quote. Differs contracts typically pay a small
            profit relative to stake, so a high hit rate is not automatically profitable.
          </RiskNote>
        </aside>
      </div>
    </div>
  );
}
