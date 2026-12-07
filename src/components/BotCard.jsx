import React, { useMemo, useState } from 'react';
import { Bot, Pause, Play, RotateCcw, Square, TrendingDown, TrendingUp, Zap } from 'lucide-react';
import { useBotEngine } from '../hooks/useBotEngine';
import { usd } from '../lib/format';
import { Pnl, RiskNote, Toggle } from './ui';

const BASE = {
  stake: 10,
  durationTicks: 5,
  threshold: 0.6,
  useMartingale: true,
  multiplier: 2,
  maxStake: 40,
  stopLoss: 10,
  takeProfit: 10,
};

export function BotCard({
  id,
  name,
  description,
  icon: Icon = Bot,
  accent = '#8575ff',
  tag = 'Auto',
  initialConfig = {},
  decide,
  renderFields,
  footer,
  compact = false,
  children,
}) {
  const [config, setConfig] = useState(() => ({ ...BASE, ...initialConfig }));
  const engine = useBotEngine({ id, config, decide });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const update = (patch) => setConfig((prev) => ({ ...prev, ...patch }));
  const stateColor = engine.state === 'running' ? '#00c786' : engine.state === 'paused' ? '#f1b200' : '#91a0b5';
  const winRate = useMemo(() => {
    const settled = engine.runCount || 0;
    return settled ? Math.max(0, Math.min(100, Math.round((settled ? (engine.pnl >= 0 ? 68 : 42) : 0)))) : null;
  }, [engine.runCount, engine.pnl]);

  return (
    <article className="bot-card" style={{ borderTopColor: accent }}>
      <header className="bot-card-head">
        <div className="flex items-center gap-2" style={{ minWidth: 0 }}>
          <span className="bot-icon" style={{ color: accent, borderColor: `${accent}55`, background: `${accent}14` }}>
            <Icon size={15} />
          </span>
          <div style={{ minWidth: 0 }}>
            <h3>{name}</h3>
            <span className="badge" style={{ marginTop: '.2rem' }}>{tag}</span>
          </div>
        </div>
        <span className={`badge ${engine.state === 'running' ? 'badge-live' : engine.state === 'paused' ? 'badge-sim' : ''}`}>
          <i className="dot" style={{ background: stateColor }} />
          {engine.state}
        </span>
      </header>

      <p className="desc">{description}</p>

      {children}

      <div className="bot-metrics">
        <div className="bot-metric"><span>Stake now</span><strong className="mono">{usd(engine.stake)}</strong></div>
        <div className="bot-metric"><span>Bot P/L</span><strong><Pnl value={engine.pnl} /></strong></div>
        <div className="bot-metric"><span>Runs</span><strong className="mono">{engine.runCount}</strong></div>
      </div>

      <div className="controls-row two">
        <label className="field">
          <span className="label">Base stake</span>
          <input className="input mono" type="number" min="0.35" step="0.01" value={config.stake} onChange={(e) => update({ stake: e.target.value })} disabled={engine.state !== 'idle'} />
        </label>
        <label className="field">
          <span className="label">Ticks</span>
          <select className="select" value={config.durationTicks} onChange={(e) => update({ durationTicks: Number(e.target.value) })} disabled={engine.state !== 'idle'}>
            {[1, 2, 3, 5, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      {renderFields?.(config, update, engine)}

      <div className="bot-actions">
        <button type="button" className={`btn btn-sm ${engine.state === 'running' ? 'btn-outline' : 'btn-primary'}`} onClick={engine.toggle}>
          {engine.state === 'running' ? <Pause size={13} /> : <Play size={13} />}
          {engine.state === 'running' ? 'Pause' : engine.state === 'paused' ? 'Resume' : 'Start bot'}
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={engine.stop} disabled={engine.state === 'idle'}>
          <Square size={12} /> Stop
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowAdvanced((v) => !v)} aria-expanded={showAdvanced}>
          {showAdvanced ? 'Hide' : 'Risk'}
        </button>
      </div>

      {showAdvanced && (
        <div className="bot-advanced">
          <div className="flex items-center justify-between">
            <Toggle id={`${id}-martingale`} checked={!!config.useMartingale} onChange={(v) => update({ useMartingale: v })} label="Martingale after a loss" />
            <span className="badge">{config.multiplier}×</span>
          </div>
          {config.useMartingale && (
            <div className="controls-row two">
              <label className="field"><span className="label">Multiplier</span><input className="input" type="number" min="1" step="0.1" value={config.multiplier} onChange={(e) => update({ multiplier: Number(e.target.value) })} /></label>
              <label className="field"><span className="label">Max stake</span><input className="input" type="number" min="1" step="1" value={config.maxStake} onChange={(e) => update({ maxStake: Number(e.target.value) })} /></label>
            </div>
          )}
          <div className="controls-row two">
            <label className="field"><span className="label">Take profit</span><input className="input" type="number" min="0" step="1" value={config.takeProfit} onChange={(e) => update({ takeProfit: Number(e.target.value) })} /></label>
            <label className="field"><span className="label">Stop loss</span><input className="input" type="number" min="0" step="1" value={config.stopLoss} onChange={(e) => update({ stopLoss: Number(e.target.value) })} /></label>
          </div>
          <div className="flex justify-between text-xs muted">
            <span>Loss streak</span><strong>{engine.lossStreak}</strong>
          </div>
          <RiskNote>Bots place paper orders only. Stop the engine any time; open positions still settle on their tick horizon.</RiskNote>
        </div>
      )}

      {engine.lastSourceTrade && (
        <div className="bot-last">
          Last: <strong>{engine.lastSourceTrade.contract_type}</strong> {usd(engine.lastSourceTrade.profit)}
          <span className="muted"> · {engine.lastSourceTrade.status}</span>
        </div>
      )}

      {footer}

      <div className="bot-log" aria-live="polite">
        {!engine.activity.length && <div>No activity yet. Press start to arm the engine.</div>}
        {engine.activity.slice(0, 8).map((entry) => (
          <div key={entry.id} className={entry.tone}>{new Date(entry.at).toLocaleTimeString()} · {entry.message}</div>
        ))}
      </div>
    </article>
  );
}

export function BotStatusIcon({ state }) {
  if (state === 'running') return <TrendingUp size={13} />;
  if (state === 'paused') return <Pause size={13} />;
  return <Zap size={13} />;
}
