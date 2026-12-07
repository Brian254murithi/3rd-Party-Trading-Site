import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, BrainCircuit, Play, Send, Sparkles, Square, Wand2, Zap } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { useToast } from '../../context/ToastContext';
import { useBotEngine } from '../../hooks/useBotEngine';
import { parseStrategyText, overUnderProbability } from '../../lib/strategies';
import { usd } from '../../lib/format';
import { Panel, RiskNote, Spinner } from '../../components/ui';

const INITIAL = {
  primaryType: 'DIGITOVER',
  barrier: 2,
  marketMode: 'overunder',
  stake: 2,
  useMartingale: false,
  multiplier: 2,
  takeProfit: 10,
  stopLoss: 10,
  threshold: 0.8,
  durationTicks: 3,
};

const SUGGESTIONS = [
  'Over 2 with stake 2, take profit 10, stop loss 8',
  'Trade differs 5, stake 1, martingale 2',
  'Even only, stake 3, confidence 60',
  'Fall when the trend is down, stake 5, TP 15 SL 10',
];

function planFromPrompt(text) {
  const parsed = parseStrategyText(text);
  const primary = parsed.primary || { type: 'DIGITOVER', barrier: 2 };
  const thresholdMatch = text.match(/(?:confidence|threshold|gate)\s*(?:of|is|=)?\s*(\d{2,3})\s*%?/i);
  const tp = text.match(/(?:tp|take profit)\s*(?:of|is|=)?\s*\$?(\d+(?:\.\d+)?)/i);
  const sl = text.match(/(?:sl|stop loss)\s*(?:of|is|=)?\s*\$?(\d+(?:\.\d+)?)/i);
  const duration = text.match(/(\d+)\s*(?:ticks?|tick horizon)/i);
  const isDigit = String(primary.type).startsWith('DIGIT');
  const threshold = thresholdMatch ? Math.max(0.5, Math.min(0.99, Number(thresholdMatch[1]) / 100)) : isDigit ? 0.8 : 0.6;
  return {
    ...INITIAL,
    primaryType: primary.type,
    barrier: primary.barrier ?? 2,
    marketMode: parsed.marketMode,
    stake: Math.max(0.35, Number(parsed.stake) || 2),
    useMartingale: Number(parsed.martingale) > 1,
    multiplier: Math.max(1, Number(parsed.martingale) || 2),
    takeProfit: tp ? Number(tp[1]) : 10,
    stopLoss: sl ? Number(sl[1]) : 10,
    threshold,
    durationTicks: duration ? Math.max(1, Math.min(10, Number(duration[1]))) : isDigit ? 1 : 3,
    parsed,
  };
}

function describe(plan) {
  const type = plan.primaryType === 'CALL' ? 'Rise' :
    plan.primaryType === 'PUT' ? 'Fall' :
      plan.primaryType === 'DIGITEVEN' ? 'Even' :
        plan.primaryType === 'DIGITODD' ? 'Odd' :
          `${plan.primaryType.replace('DIGIT', 'Digit ')} ${plan.primaryType === 'DIGITEVEN' || plan.primaryType === 'DIGITODD' ? '' : plan.barrier}`.trim();
  return [
    `Contract: ${type}`,
    `Stake: ${usd(plan.stake)}`,
    `Entry gate: ${Math.round(plan.threshold * 100)}%`,
    `Horizon: ${plan.durationTicks} tick${plan.durationTicks === 1 ? '' : 's'}`,
    `Martingale: ${plan.useMartingale ? `${plan.multiplier}× after a loss` : 'off'}`,
    `Take profit: ${usd(plan.takeProfit)} · Stop loss: ${usd(plan.stopLoss)}`,
  ];
}

export default function AskAI() {
  const trading = useTrading();
  const toast = useToast();
  const [input, setInput] = useState('');
  const [plan, setPlan] = useState(() => ({ ...INITIAL, parsed: null }));
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'I am a local rule-based strategy copilot — not a hosted language model. Describe a plan in plain English and I will parse the contract, stake, martingale, gate and risk limits. Nothing is sent to a third party.',
    },
  ]);
  const logRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const decide = useCallback(({ stats, config, stake }) => {
    const threshold = Number(config.threshold);
    const type = config.primaryType;
    const barrier = Number(config.barrier);
    if (type === 'CALL') return stats.riseRatio >= threshold ? { contract_type: 'CALL', prediction: 'rise', stake } : null;
    if (type === 'PUT') return 1 - stats.riseRatio >= threshold ? { contract_type: 'PUT', prediction: 'fall', stake } : null;
    if (type === 'DIGITEVEN') return stats.evenRatio >= threshold ? { contract_type: 'DIGITEVEN', prediction: 'even', stake } : null;
    if (type === 'DIGITODD') return 1 - stats.evenRatio >= threshold ? { contract_type: 'DIGITODD', prediction: 'odd', stake } : null;
    if (type === 'DIGITOVER') {
      const p = overUnderProbability(stats, barrier, 'over');
      return p >= threshold ? { contract_type: 'DIGITOVER', barrier, prediction: String(barrier), stake } : null;
    }
    if (type === 'DIGITUNDER') {
      const p = overUnderProbability(stats, barrier, 'under');
      return p >= threshold ? { contract_type: 'DIGITUNDER', barrier, prediction: String(barrier), stake } : null;
    }
    const p = stats.digitPct[barrier] || 0;
    if (type === 'DIGITDIFF' && 1 - p >= threshold) return { contract_type: 'DIGITDIFF', barrier, prediction: String(barrier), stake };
    if (type === 'DIGITMATCH' && p >= threshold) return { contract_type: 'DIGITMATCH', barrier, prediction: String(barrier), stake };
    return null;
  }, []);

  const engine = useBotEngine({ id: 'ask-ai', config: plan, decide });

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages]);

  const push = (role, text) => setMessages((list) => [...list, { id: Math.random().toString(36).slice(2), role, text }]);
  const num = (value) => Number(value) || 0;

  const gateValue = () => {
    const { stats } = trading;
    if (plan.primaryType === 'CALL') return stats.riseRatio;
    if (plan.primaryType === 'PUT') return 1 - stats.riseRatio;
    if (plan.primaryType === 'DIGITEVEN') return stats.evenRatio;
    if (plan.primaryType === 'DIGITODD') return 1 - stats.evenRatio;
    if (plan.primaryType === 'DIGITOVER') return overUnderProbability(stats, Number(plan.barrier), 'over');
    if (plan.primaryType === 'DIGITUNDER') return overUnderProbability(stats, Number(plan.barrier), 'under');
    if (plan.primaryType === 'DIGITDIFF') return 1 - (stats.digitPct[Number(plan.barrier)] || 0);
    return stats.digitPct[Number(plan.barrier)] || 0;
  };

  const send = (event) => {
    event?.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput('');
    push('user', text);
    setBusy(true);
    window.setTimeout(() => {
      const lower = text.toLowerCase();
      if (/\bstop\b|\bhalt\b/.test(lower)) {
        engine.stop();
        push('assistant', 'Engine stopped. Any open paper position will still settle on its tick horizon.');
        setBusy(false);
        return;
      }
      if (/\bstart\b|\brun\b|\barm\b/.test(lower)) {
        if (engine.state === 'idle') engine.start();
        else if (engine.state === 'paused') engine.resume();
        push('assistant', 'Plan armed. The engine will enter only when the live gate is satisfied, one position at a time.');
        setBusy(false);
        return;
      }
      const next = planFromPrompt(text);
      setPlan(next);
      const gate = gateValueFor(next, trading.stats);
      push('assistant', `Parsed as ${next.primaryType.replace('DIGIT', 'Digit ')}${next.primaryType.startsWith('DIGIT') && !['DIGITEVEN', 'DIGITODD'].includes(next.primaryType) ? ` ${next.barrier}` : ''}.\n\n${describe(next).join('\n')}\n\nCurrent gate reading: ${(gate * 100).toFixed(1)}% (${gate >= next.threshold ? 'ready' : 'waiting'}). Use “Arm plan” to run it or “Place one order” to execute now.`);
      setBusy(false);
    }, 420);
  };

  const startPlan = () => {
    if (engine.state === 'running') {
      engine.pause();
      toast.info('Plan paused.', 'Copilot');
      return;
    }
    if (engine.state === 'paused') engine.resume();
    else engine.start();
    toast.success('Plan armed for paper execution.', 'Copilot');
  };

  const placeOnce = async () => {
    const gate = gateValue();
    if (gate < Number(plan.threshold)) {
      toast.warning(`Current gate ${(gate * 100).toFixed(1)}% is below ${Math.round(Number(plan.threshold) * 100)}%. The plan would wait.`, 'No entry');
      return;
    }
    try {
      await trading.placeTrade({
        contract_type: plan.primaryType,
        barrier: plan.primaryType.startsWith('DIGIT') && !['DIGITEVEN', 'DIGITODD'].includes(plan.primaryType) ? Number(plan.barrier) : undefined,
        prediction: plan.primaryType === 'CALL' ? 'rise' : plan.primaryType === 'PUT' ? 'fall' : plan.primaryType === 'DIGITEVEN' ? 'even' : plan.primaryType === 'DIGITODD' ? 'odd' : String(plan.barrier),
        stake: Number(plan.stake),
        duration_ticks: Number(plan.durationTicks),
        source: 'ask-ai-manual',
      });
      push('assistant', `One paper ${plan.primaryType} order placed at ${usd(plan.stake)}. It will settle on the next ${plan.durationTicks} tick(s).`);
    } catch (err) {
      toast.error(err.message, 'Order rejected');
    }
  };

  const market = trading.currentMarket;

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><BrainCircuit size={19} /> Ask AI to Trade</h1>
          <p>A local natural-language parser turns a plain-English plan into the same audited paper engine. No external model call is made.</p>
        </div>
        <div className="actions"><span className="badge badge-ai"><Sparkles size={11} /> rule-based copilot</span></div>
      </header>

      <div className="tool-layout">
        <div className="tool-main">
          <section className="panel chat-panel">
            <div className="panel-head">
              <div>
                <div className="panel-title"><Bot size={15} /> Strategy copilot</div>
                <p className="panel-sub">Market {market.name} · {trading.stats.sample} tick sample</p>
              </div>
              <span className={`badge ${engine.state === 'running' ? 'badge-live' : ''}`}><i className="dot" /> {engine.state}</span>
            </div>
            <div className="chat-log" ref={logRef}>
              {messages.map((message) => (
                <div key={message.id} className={`chat-msg ${message.role}`}>
                  {message.text}
                </div>
              ))}
              {busy && <div className="chat-msg assistant"><Spinner size={12} /> Parsing plan…</div>}
            </div>
            <div className="chat-suggestions">
              {SUGGESTIONS.map((s) => <button type="button" key={s} onClick={() => setInput(s)}>{s}</button>)}
            </div>
            <form className="chat-input" onSubmit={send}>
              <input className="input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Describe a paper strategy or type start / stop…" aria-label="Describe a strategy" />
              <button type="submit" className="btn btn-primary" disabled={busy || !input.trim()}><Send size={14} /></button>
            </form>
          </section>

          <Panel title="Parsed execution plan" icon={Wand2} subtitle="Everything the engine will use is visible here.">
            <div className="parsed-plan">
              {describe(plan).map((line) => <div key={line}><CheckLine /> {line}</div>)}
            </div>
            <div className="order-summary mt-3">
              <div><span>Current gate reading</span><strong className={(gateValue() >= Number(plan.threshold) ? 'rise' : 'waiting') + ' mono'}>{(gateValue() * 100).toFixed(1)}%</strong></div>
              <div><span>Gate required</span><strong className="mono">{Math.round(Number(plan.threshold) * 100)}%</strong></div>
              <div><span>Engine P/L</span><strong className={engine.pnl >= 0 ? 'rise mono' : 'fall mono'}>{usd(engine.pnl)}</strong></div>
              <div className="total"><span>Base stake</span><span>{usd(plan.stake)}</span></div>
            </div>
            <div className="flex gap-2 flex-wrap mt-3">
              <button type="button" className="btn btn-primary" onClick={startPlan}><Play size={14} /> {engine.state === 'running' ? 'Pause plan' : engine.state === 'paused' ? 'Resume plan' : 'Arm plan'}</button>
              <button type="button" className="btn btn-outline" onClick={placeOnce}><Zap size={14} /> Place one order</button>
              <button type="button" className="btn btn-ghost" onClick={engine.stop} disabled={engine.state === 'idle'}><Square size={13} /> Stop</button>
            </div>
            <div className="bot-log mt-3">
              {!engine.activity.length && <div>No engine activity yet.</div>}
              {engine.activity.slice(0, 8).map((entry) => <div key={entry.id} className={entry.tone}>{new Date(entry.at).toLocaleTimeString()} · {entry.message}</div>)}
            </div>
          </Panel>
        </div>

        <aside className="tool-side">
          <Panel title="Supported grammar" icon={Sparkles} subtitle="Examples the parser understands.">
            <div className="grammar-list">
              <code>over 2 stake 5 martingale 2</code>
              <code>under 8, confidence 85%, 1 tick</code>
              <code>differs 5, stake 1, TP 10 SL 6</code>
              <code>matches 3, martingale 1.5</code>
              <code>even / odd, stop loss 12</code>
              <code>rise / fall when momentum is strong</code>
            </div>
            <RiskNote>
              The parser recognizes numbers and contract keywords. It does not understand arbitrary financial advice,
              and it will not invent a strategy when no supported keyword is present.
            </RiskNote>
          </Panel>
          <Panel title="Engine audit" icon={Bot} actions={<span className="badge">{engine.runCount} runs</span>}>
            <div className="mini-stat-list">
              <div><span>State</span><strong>{engine.state}</strong></div>
              <div><span>Stake now</span><strong className="mono">{usd(engine.stake)}</strong></div>
              <div><span>Open positions</span><strong className="mono">{trading.openTrades.length}</strong></div>
              <div><span>Last result</span><strong>{engine.lastSourceTrade ? `${engine.lastSourceTrade.status} ${usd(engine.lastSourceTrade.profit)}` : '—'}</strong></div>
            </div>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function gateValueFor(plan, stats) {
  if (plan.primaryType === 'CALL') return stats.riseRatio;
  if (plan.primaryType === 'PUT') return 1 - stats.riseRatio;
  if (plan.primaryType === 'DIGITEVEN') return stats.evenRatio;
  if (plan.primaryType === 'DIGITODD') return 1 - stats.evenRatio;
  if (plan.primaryType === 'DIGITOVER') return overUnderProbability(stats, Number(plan.barrier), 'over');
  if (plan.primaryType === 'DIGITUNDER') return overUnderProbability(stats, Number(plan.barrier), 'under');
  if (plan.primaryType === 'DIGITDIFF') return 1 - (stats.digitPct[Number(plan.barrier)] || 0);
  return stats.digitPct[Number(plan.barrier)] || 0;
}

function CheckLine() {
  return <span className="check-line" aria-hidden="true">✓</span>;
}
