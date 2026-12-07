import React, { useCallback } from 'react';
import { Bot, Gauge, GitBranch, Layers, Radar, ShieldCheck, Sparkles, TrendingDown, TrendingUp, Waves } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { bestOverUnder } from '../../lib/strategies';
import { usd } from '../../lib/format';
import { BotCard } from '../../components/BotCard';
import { Panel, RiskNote, StatTile } from '../../components/ui';
import { TradeTable } from '../../components/TradingWidgets';

function thresholdFields(config, update) {
  return (
    <label className="field">
      <span className="label">Signal threshold — {Math.round(Number(config.threshold) * 100)}%</span>
      <input
        className="input"
        type="range"
        min="50"
        max="95"
        step="1"
        value={Math.round(Number(config.threshold) * 100)}
        onChange={(e) => update({ threshold: Number(e.target.value) / 100 })}
      />
    </label>
  );
}

export default function TradingBots() {
  const { trades, openTrades, sessionPnl } = useTrading();

  const momentumDecide = useCallback(({ stats, config, stake }) => {
    const threshold = Number(config.threshold);
    if (stats.riseRatio >= threshold) return { contract_type: 'CALL', prediction: 'rise', stake };
    if (1 - stats.riseRatio >= threshold) return { contract_type: 'PUT', prediction: 'fall', stake };
    return null;
  }, []);

  const reversalDecide = useCallback(({ stats, config, stake }) => {
    const streak = Number(config.streakTrigger || 3);
    if (stats.streaks.up >= streak) return { contract_type: 'PUT', prediction: 'fall', stake };
    if (stats.streaks.down >= streak) return { contract_type: 'CALL', prediction: 'rise', stake };
    return null;
  }, []);

  const overUnderDecide = useCallback(({ stats, config, stake }) => {
    const best = bestOverUnder(stats);
    if (best.prob < Number(config.threshold)) return null;
    return {
      contract_type: best.type,
      barrier: best.barrier,
      prediction: String(best.barrier),
      stake,
    };
  }, []);

  const parityDecide = useCallback(({ stats, config, stake }) => {
    const threshold = Number(config.threshold);
    if (stats.evenRatio >= threshold) return { contract_type: 'DIGITEVEN', prediction: 'even', stake };
    if (1 - stats.evenRatio >= threshold) return { contract_type: 'DIGITODD', prediction: 'odd', stake };
    return null;
  }, []);

  const botTrades = trades.filter((t) => ['bot-momentum', 'bot-reversal', 'bot-overunder', 'bot-parity'].includes(t.source));
  const settled = botTrades.filter((t) => t.status !== 'open');
  const wins = settled.filter((t) => t.status === 'won' || t.status === 'sold').length;

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Bot size={19} /> Trading bots</h1>
          <p>Four independent paper engines share the live market sample but keep separate stakes, martingale ladders, P/L and logs.</p>
        </div>
        <div className="actions"><span className="badge badge-live"><i className="dot" /> engines ready</span></div>
      </header>

      <div className="stat-grid">
        <StatTile label="Bot settlements" value={settled.length} sub={`${botTrades.length} total bot orders`} icon={Layers} />
        <StatTile label="Bot win rate" value={`${settled.length ? Math.round((wins / settled.length) * 100) : 0}%`} tone={wins ? 'rise' : ''} sub={`${wins} profitable`} icon={Gauge} />
        <StatTile label="Session P/L" value={usd(sessionPnl)} tone={sessionPnl >= 0 ? 'rise' : 'fall'} sub="All engines combined" icon={Waves} />
        <StatTile label="Open positions" value={openTrades.length} sub="One position per engine" icon={ShieldCheck} />
      </div>

      <RiskNote>
        Each engine can hold one open position at a time. Stake sizing starts from the base stake and doubles only after that
        engine&apos;s own loss, up to its max-stake ceiling. Take-profit and stop-loss are evaluated on settled P/L only.
      </RiskNote>

      <div className="bot-grid">
        <BotCard
          id="bot-momentum"
          name="Momentum Rider"
          description="Follows the dominant rise/fall bias when the recent move ratio crosses your threshold."
          icon={TrendingUp}
          accent="#00c786"
          tag="Rise / Fall"
          initialConfig={{ stake: 10, threshold: 0.58, durationTicks: 5 }}
          decide={momentumDecide}
          renderFields={thresholdFields}
        />

        <BotCard
          id="bot-reversal"
          name="Reversal Sniper"
          description="Waits for a run of consecutive moves, then takes the opposite side on the next tick."
          icon={GitBranch}
          accent="#00c5ec"
          tag="Contrarian"
          initialConfig={{ stake: 5, durationTicks: 3, threshold: 0.6, stopLoss: 8 }}
          decide={reversalDecide}
          renderFields={(config, update) => (
            <label className="field">
              <span className="label">Streak trigger — {config.streakTrigger || 3} ticks</span>
              <input className="input" type="range" min="2" max="7" step="1" value={config.streakTrigger || 3} onChange={(e) => update({ streakTrigger: Number(e.target.value) })} />
            </label>
          )}
        />

        <BotCard
          id="bot-overunder"
          name="Over / Under Engine"
          description="Scans every barrier from Over 0–8 and Under 1–9, then trades the strongest digit probability above your gate."
          icon={Radar}
          accent="#8575ff"
          tag="Digits"
          initialConfig={{ stake: 10, threshold: 0.8, durationTicks: 1, stopLoss: 12, takeProfit: 15 }}
          decide={overUnderDecide}
          renderFields={thresholdFields}
        />

        <BotCard
          id="bot-parity"
          name="Parity Guard"
          description="Trades even or odd only when the parity split in the lookback sample clears your confidence gate."
          icon={ShieldCheck}
          accent="#f1b200"
          tag="Even / Odd"
          initialConfig={{ stake: 5, threshold: 0.56, durationTicks: 1, useMartingale: false }}
          decide={parityDecide}
          renderFields={thresholdFields}
        />
      </div>

      <Panel title="Bot settlement feed" subtitle="Every settled engine order, newest first." icon={Sparkles}>
        <TradeTable trades={botTrades.filter((t) => t.status !== 'open')} limit={15} showSource />
      </Panel>
    </div>
  );
}
