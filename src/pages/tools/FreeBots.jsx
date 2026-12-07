import React, { useCallback } from 'react';
import { BadgeCheck, Bot, Gift, Lock, ShieldCheck, Sparkles, TrendingDown, TrendingUp, Zap } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { bestOverUnder } from '../../lib/strategies';
import { usd } from '../../lib/format';
import { BotCard } from '../../components/BotCard';
import { Panel, RiskNote, StatTile } from '../../components/ui';
import { TradeTable } from '../../components/TradingWidgets';

export default function FreeBots() {
  const { trades, openTrades, sessionPnl } = useTrading();

  const freeRise = useCallback(({ stats, stake }) => (stats.riseRatio >= 0.55 ? { contract_type: 'CALL', prediction: 'rise', stake } : null), []);
  const freeFall = useCallback(({ stats, stake }) => (1 - stats.riseRatio >= 0.55 ? { contract_type: 'PUT', prediction: 'fall', stake } : null), []);
  const freeDigit = useCallback(({ stats, stake }) => {
    const best = bestOverUnder(stats);
    if (best.prob < 0.8) return null;
    return { contract_type: best.type, barrier: best.barrier, prediction: String(best.barrier), stake };
  }, []);
  const freeParity = useCallback(({ stats, stake }) => {
    if (stats.evenRatio >= 0.56) return { contract_type: 'DIGITEVEN', prediction: 'even', stake };
    if (1 - stats.evenRatio >= 0.56) return { contract_type: 'DIGITODD', prediction: 'odd', stake };
    return null;
  }, []);

  const freeTrades = trades.filter((t) => String(t.source).startsWith('free-'));
  const settled = freeTrades.filter((t) => t.status !== 'open');
  const wins = settled.filter((t) => t.status === 'won' || t.status === 'sold').length;

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Gift size={19} /> Free bots</h1>
          <p>Ready-made paper engines with fixed conservative gates. No builder, no saved strategy — press start and watch the evidence.</p>
        </div>
        <div className="actions"><span className="badge badge-primary"><BadgeCheck size={11} /> included</span></div>
      </header>

      <div className="stat-grid">
        <StatTile label="Free-bot orders" value={freeTrades.length} sub={`${settled.length} settled`} icon={Zap} />
        <StatTile label="Free-bot wins" value={wins} tone="rise" sub={`${settled.length ? Math.round((wins / settled.length) * 100) : 0}% win rate`} icon={TrendingUp} />
        <StatTile label="Session P/L" value={usd(sessionPnl)} tone={sessionPnl >= 0 ? 'rise' : 'fall'} sub="Shared paper wallet" icon={Sparkles} />
        <StatTile label="Open positions" value={openTrades.length} sub="All engines" icon={ShieldCheck} />
      </div>

      <div className="bot-grid">
        <BotCard
          id="free-rise"
          name="Free Rise Pulse"
          description="A simple long-only momentum bot. It buys Rise when the recent sample leans upward by at least 55%."
          icon={TrendingUp}
          accent="#00c786"
          tag="Free · Rise"
          initialConfig={{ stake: 2, durationTicks: 5, useMartingale: false, takeProfit: 6, stopLoss: 6 }}
          decide={freeRise}
        />
        <BotCard
          id="free-fall"
          name="Free Fall Drift"
          description="The mirror image: a short-only engine that takes Fall when downward moves dominate the lookback."
          icon={TrendingDown}
          accent="#f94047"
          tag="Free · Fall"
          initialConfig={{ stake: 2, durationTicks: 5, useMartingale: false, takeProfit: 6, stopLoss: 6 }}
          decide={freeFall}
        />
        <BotCard
          id="free-digit"
          name="Free Digit Door"
          description="Finds the best Over or Under barrier and only enters when its measured probability reaches 80%."
          icon={Lock}
          accent="#8575ff"
          tag="Free · Digits"
          initialConfig={{ stake: 2, durationTicks: 1, useMartingale: false, takeProfit: 8, stopLoss: 8 }}
          decide={freeDigit}
        />
        <BotCard
          id="free-parity"
          name="Free Parity Tick"
          description="Trades Even or Odd on a one-tick horizon when one side of the parity split reaches 56%."
          icon={Bot}
          accent="#f1b200"
          tag="Free · Parity"
          initialConfig={{ stake: 1, durationTicks: 1, useMartingale: false, takeProfit: 5, stopLoss: 5 }}
          decide={freeParity}
        />
      </div>

      <Panel title="Free-bot settlement feed" icon={Sparkles} subtitle="Paper results only. Short samples are noisy by design.">
        <TradeTable trades={settled} limit={12} />
      </Panel>

      <RiskNote tone="info">
        Free bots are demonstrations of the shared engine, not signals sold as guaranteed performance. Raise the stake only after
        you have reviewed a meaningful sample and your own risk limits.
      </RiskNote>
    </div>
  );
}
