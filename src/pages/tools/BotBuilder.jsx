import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown, ArrowUp, Bot, Braces, Code2, Download, Gauge, Layers, Play, Plus,
  Radio, Save, ShieldCheck, SlidersHorizontal, Square, Target, Trash2, Wand2, Zap,
} from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { useToast } from '../../context/ToastContext';
import { useBotEngine } from '../../hooks/useBotEngine';
import { bestOverUnder } from '../../lib/strategies';
import { usd } from '../../lib/format';
import { EmptyState, Panel, RiskNote, Spinner, Toggle } from '../../components/ui';

const PALETTE = [
  { type: 'market', label: 'Market filter', icon: Radio, hint: 'Choose the instrument.' },
  { type: 'signal', label: 'Signal gate', icon: Gauge, hint: 'Require a probability threshold.' },
  { type: 'execution', label: 'Execution', icon: Zap, hint: 'Pick the contract family.' },
  { type: 'risk', label: 'Risk guard', icon: ShieldCheck, hint: 'Set stake and martingale ceiling.' },
  { type: 'limits', label: 'TP / SL', icon: Target, hint: 'Stop the bot at a target.' },
];

const DEFAULTS = {
  market: { symbol: 'R_100' },
  signal: { threshold: 0.8, lookback: 20 },
  execution: { mode: 'overunder', barrier: 2, durationTicks: 1 },
  risk: { stake: 5, useMartingale: false, multiplier: 2, maxStake: 20 },
  limits: { takeProfit: 10, stopLoss: 10 },
};

let counter = 0;
function makeNode(type, config = {}) {
  counter += 1;
  return { id: `${type}-${Date.now()}-${counter}`, type, enabled: true, config: { ...DEFAULTS[type], ...config } };
}

const INITIAL_NODES = [
  makeNode('market', { symbol: 'R_100' }),
  makeNode('signal', { threshold: 0.8, lookback: 20 }),
  makeNode('execution', { mode: 'overunder', barrier: 2, durationTicks: 1 }),
  makeNode('risk', { stake: 5, useMartingale: false }),
  makeNode('limits', { takeProfit: 10, stopLoss: 10 }),
];

function summarise(node) {
  const c = node.config || {};
  if (node.type === 'market') return c.symbol;
  if (node.type === 'signal') return `edge ≥ ${Math.round(Number(c.threshold || 0) * 100)}%`;
  if (node.type === 'execution') {
    const mode = c.mode === 'overunder' ? `Over/Under ${c.barrier}` : c.mode === 'matchesdiffers' ? `Matches/Differs ${c.barrier}` : c.mode === 'evenodd' ? 'Even/Odd' : 'Rise/Fall';
    return `${mode} · ${c.durationTicks} tick`;
  }
  if (node.type === 'risk') return `${usd(c.stake)} · martingale ${c.useMartingale ? `${c.multiplier}×` : 'off'}`;
  if (node.type === 'limits') return `TP ${usd(c.takeProfit)} · SL ${usd(c.stopLoss)}`;
  return '';
}

export default function BotBuilder() {
  const { strategies, saveStrategy, deleteStrategy, setCurrentSymbol, currentMarket, walletBalance } = useTrading();
  const toast = useToast();
  const [nodes, setNodes] = useState(INITIAL_NODES);
  const [selectedId, setSelectedId] = useState(INITIAL_NODES[0].id);
  const [name, setName] = useState('My builder strategy');
  const [saving, setSaving] = useState(false);

  const selected = nodes.find((n) => n.id === selectedId) || nodes[0];
  const enabled = (type) => nodes.find((n) => n.type === type && n.enabled);

  const plan = useMemo(() => {
    const market = enabled('market')?.config || DEFAULTS.market;
    const signal = enabled('signal')?.config || { threshold: 0.9 };
    const execution = enabled('execution')?.config || { mode: 'risefall', durationTicks: 5 };
    const risk = enabled('risk')?.config || DEFAULTS.risk;
    const limits = enabled('limits')?.config || DEFAULTS.limits;
    return {
      symbol: market.symbol,
      threshold: Number(signal.threshold),
      lookback: Number(signal.lookback),
      marketMode: execution.mode,
      barrier: Number(execution.barrier),
      durationTicks: Number(execution.durationTicks),
      stake: Number(risk.stake),
      useMartingale: !!risk.useMartingale,
      multiplier: Number(risk.multiplier),
      maxStake: Number(risk.maxStake),
      takeProfit: Number(limits.takeProfit),
      stopLoss: Number(limits.stopLoss),
    };
  }, [nodes]);

  useEffect(() => {
    if (plan.symbol && plan.symbol !== currentMarket.symbol) setCurrentSymbol(plan.symbol);
  }, [plan.symbol, currentMarket.symbol, setCurrentSymbol]);

  const decide = useCallback(({ stats, config, stake }) => {
    const threshold = Number(config.threshold);
    const mode = config.marketMode;
    if (mode === 'risefall') {
      if (stats.riseRatio >= threshold) return { contract_type: 'CALL', prediction: 'rise', stake };
      if (1 - stats.riseRatio >= threshold) return { contract_type: 'PUT', prediction: 'fall', stake };
      return null;
    }
    if (mode === 'evenodd') {
      if (stats.evenRatio >= threshold) return { contract_type: 'DIGITEVEN', prediction: 'even', stake };
      if (1 - stats.evenRatio >= threshold) return { contract_type: 'DIGITODD', prediction: 'odd', stake };
      return null;
    }
    if (mode === 'matchesdiffers') {
      const p = stats.digitPct[Number(config.barrier)] || 0;
      if (1 - p >= threshold) return { contract_type: 'DIGITDIFF', barrier: Number(config.barrier), prediction: String(config.barrier), stake };
      if (p >= threshold) return { contract_type: 'DIGITMATCH', barrier: Number(config.barrier), prediction: String(config.barrier), stake };
      return null;
    }
    const best = bestOverUnder(stats);
    if (best.prob < threshold) return null;
    return { contract_type: best.type, barrier: best.barrier, prediction: String(best.barrier), stake };
  }, []);

  const engine = useBotEngine({ id: 'builder', config: plan, decide });

  const addNode = (type) => {
    const node = makeNode(type, type === 'market' ? { symbol: plan.symbol } : undefined);
    setNodes((list) => [...list, node]);
    setSelectedId(node.id);
    toast.info(`${PALETTE.find((p) => p.type === type)?.label} block added.`, 'Builder');
  };

  const updateNode = (id, patch) => setNodes((list) => list.map((node) => (node.id === id ? { ...node, ...patch } : node)));
  const updateConfig = (id, patch) => setNodes((list) => list.map((node) => (node.id === id ? { ...node, config: { ...node.config, ...patch } } : node)));
  const removeNode = (id) => {
    setNodes((list) => list.filter((node) => node.id !== id));
    if (selectedId === id) setSelectedId(nodes.find((n) => n.id !== id)?.id || '');
  };
  const moveNode = (id, direction) => {
    setNodes((list) => {
      const index = list.findIndex((n) => n.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const xml = useMemo(() => {
    const lines = [`<strategy name="${escapeXml(name)}">`];
    for (const node of nodes) {
      lines.push(`  <block type="${node.type}" enabled="${node.enabled}">`);
      for (const [key, value] of Object.entries(node.config)) lines.push(`    <${key}>${escapeXml(String(value))}</${key}>`);
      lines.push('  </block>');
    }
    lines.push('</strategy>');
    return lines.join('\n');
  }, [nodes, name]);

  const save = async () => {
    if (name.trim().length < 2) {
      toast.warning('Give the strategy a name with at least 2 characters.', 'Cannot save');
      return;
    }
    setSaving(true);
    try {
      await saveStrategy(null, name.trim(), { nodes, plan, xml });
      toast.success('Strategy saved to your workspace.', 'Saved');
    } catch (err) {
      toast.error(err.message, 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const load = (strategy) => {
    const saved = strategy.config?.nodes;
    if (!Array.isArray(saved) || !saved.length) {
      toast.warning('This saved strategy does not contain builder blocks.', 'Nothing to load');
      return;
    }
    setNodes(saved);
    setName(strategy.name);
    setSelectedId(saved[0].id);
    toast.info(`Loaded “${strategy.name}”.`, 'Strategy loaded');
  };

  const removeSaved = async (strategy) => {
    if (!window.confirm(`Delete saved strategy “${strategy.name}”?`)) return;
    try {
      await deleteStrategy(strategy.id);
      toast.info('Saved strategy deleted.', 'Removed');
    } catch (err) {
      toast.error(err.message, 'Delete failed');
    }
  };

  const copyXml = async () => {
    try {
      await navigator.clipboard.writeText(xml);
      toast.success('Strategy XML copied to the clipboard.', 'Copied');
    } catch {
      toast.warning('Clipboard is unavailable in this browser. Use Download instead.', 'Copy failed');
    }
  };

  const downloadXml = () => {
    const blob = new Blob([xml], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'digitflow-strategy'}.xml`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('XML file downloaded.', 'Export complete');
  };

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Braces size={19} /> Bot builder</h1>
          <p>Compose a paper strategy from signal, execution and risk blocks. The generated plan feeds the same audited bot engine.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn btn-sm btn-outline" onClick={copyXml}><Code2 size={13} /> Copy XML</button>
          <button type="button" className="btn btn-sm btn-outline" onClick={downloadXml}><Download size={13} /> Download</button>
          <button type="button" className="btn btn-sm btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner size={13} /> : <Save size={13} />} Save strategy</button>
        </div>
      </header>

      <div className="builder-layout">
        <aside className="builder-palette">
          <h4><Plus size={12} /> Blocks</h4>
          {PALETTE.map((item) => (
            <button type="button" className="palette-item" key={item.type} onClick={() => addNode(item.type)} title={item.hint}>
              <item.icon size={13} /> {item.label}
            </button>
          ))}
          <div className="divider" />
          <label className="field">
            <span className="label">Strategy name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </label>
          <div className="builder-state">
            <span className={`badge ${engine.state === 'running' ? 'badge-live' : ''}`}><i className="dot" /> {engine.state}</span>
            <span className="mono">{usd(engine.pnl)}</span>
          </div>
          <div className="flex flex-col gap-1 mt-2">
            <button type="button" className="btn btn-sm btn-primary" onClick={engine.toggle}>
              {engine.state === 'running' ? <Square size={12} /> : <Play size={12} />}
              {engine.state === 'running' ? 'Pause plan' : engine.state === 'paused' ? 'Resume plan' : 'Run plan'}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={engine.stop} disabled={engine.state === 'idle'}><Square size={11} /> Stop</button>
          </div>
          <RiskNote tone="info">Wallet {usd(walletBalance)}. Plan uses {plan.useMartingale ? `martingale ${plan.multiplier}×` : 'flat stake'}.</RiskNote>
        </aside>

        <section className="builder-canvas" aria-label="Strategy blocks">
          <div className="builder-canvas-head">
            <span><Layers size={13} /> Execution flow</span>
            <span className="muted">Top to bottom · {nodes.length} blocks</span>
          </div>
          {!nodes.length && <EmptyState icon={Braces} title="Canvas is empty">Add a block from the palette to begin.</EmptyState>}
          {nodes.map((node, index) => {
            const meta = PALETTE.find((p) => p.type === node.type) || PALETTE[0];
            return (
              <div
                key={node.id}
                className={`builder-node ${selectedId === node.id ? 'active' : ''} ${node.enabled ? '' : 'disabled'}`}
                onClick={() => setSelectedId(node.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter') setSelectedId(node.id); }}
              >
                <span className="num">{index + 1}</span>
                <meta.icon size={14} />
                <div className="grow">
                  <strong>{meta.label}</strong>
                  <span>{summarise(node)}</span>
                </div>
                <div className="builder-node-actions">
                  <button type="button" className="icon-btn" onClick={(e) => { e.stopPropagation(); updateNode(node.id, { enabled: !node.enabled }); }} aria-label={node.enabled ? 'Disable block' : 'Enable block'} title={node.enabled ? 'Disable' : 'Enable'}>
                    <Zap size={11} />
                  </button>
                  <button type="button" className="icon-btn" onClick={(e) => { e.stopPropagation(); moveNode(node.id, -1); }} aria-label="Move block up"><ArrowUp size={11} /></button>
                  <button type="button" className="icon-btn" onClick={(e) => { e.stopPropagation(); moveNode(node.id, 1); }} aria-label="Move block down"><ArrowDown size={11} /></button>
                  <button type="button" className="icon-btn" onClick={(e) => { e.stopPropagation(); removeNode(node.id); }} aria-label="Delete block"><Trash2 size={11} /></button>
                </div>
              </div>
            );
          })}
          <button type="button" className="builder-add" onClick={() => addNode('signal')}><Plus size={13} /> Add logic block</button>
        </section>

        <aside className="builder-side">
          <Panel title="Inspector" icon={SlidersHorizontal} subtitle={selected ? PALETTE.find((p) => p.type === selected.type)?.hint : 'Select a block'}>
            {!selected ? <EmptyState icon={Wand2} title="Nothing selected" /> : (
              <div className="builder-inspector">
                <Toggle id="block-enabled" checked={selected.enabled} onChange={(v) => updateNode(selected.id, { enabled: v })} label="Block enabled" />
                {selected.type === 'market' && (
                  <label className="field">
                    <span className="label">Market</span>
                    <select className="select" value={selected.config.symbol} onChange={(e) => { updateConfig(selected.id, { symbol: e.target.value }); setCurrentSymbol(e.target.value); }}>
                      {['R_10', 'R_25', 'R_50', 'R_75', 'R_100', '1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V'].map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                )}
                {selected.type === 'signal' && (
                  <>
                    <label className="field"><span className="label">Edge gate — {Math.round(Number(selected.config.threshold) * 100)}%</span><input className="input" type="range" min="50" max="95" value={Math.round(Number(selected.config.threshold) * 100)} onChange={(e) => updateConfig(selected.id, { threshold: Number(e.target.value) / 100 })} /></label>
                    <label className="field"><span className="label">Lookback</span><select className="select" value={selected.config.lookback} onChange={(e) => updateConfig(selected.id, { lookback: Number(e.target.value) })}>{[10, 20, 30, 50, 100, 180].map((n) => <option key={n} value={n}>{n} ticks</option>)}</select></label>
                  </>
                )}
                {selected.type === 'execution' && (
                  <>
                    <label className="field"><span className="label">Contract family</span><select className="select" value={selected.config.mode} onChange={(e) => updateConfig(selected.id, { mode: e.target.value })}><option value="overunder">Over / Under</option><option value="risefall">Rise / Fall</option><option value="matchesdiffers">Matches / Differs</option><option value="evenodd">Even / Odd</option></select></label>
                    {selected.config.mode !== 'risefall' && selected.config.mode !== 'evenodd' && (
                      <label className="field"><span className="label">Barrier digit</span><select className="select" value={selected.config.barrier} onChange={(e) => updateConfig(selected.id, { barrier: Number(e.target.value) })}>{Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>{i}</option>)}</select></label>
                    )}
                    <label className="field"><span className="label">Duration</span><select className="select" value={selected.config.durationTicks} onChange={(e) => updateConfig(selected.id, { durationTicks: Number(e.target.value) })}>{[1, 2, 3, 5, 8, 10].map((n) => <option key={n} value={n}>{n} ticks</option>)}</select></label>
                  </>
                )}
                {selected.type === 'risk' && (
                  <>
                    <label className="field"><span className="label">Base stake</span><input className="input mono" type="number" min="0.35" value={selected.config.stake} onChange={(e) => updateConfig(selected.id, { stake: Number(e.target.value) })} /></label>
                    <Toggle id="builder-martingale" checked={!!selected.config.useMartingale} onChange={(v) => updateConfig(selected.id, { useMartingale: v })} label="Martingale after loss" />
                    <div className="controls-row two">
                      <label className="field"><span className="label">Multiplier</span><input className="input" type="number" min="1" step="0.1" value={selected.config.multiplier} onChange={(e) => updateConfig(selected.id, { multiplier: Number(e.target.value) })} /></label>
                      <label className="field"><span className="label">Max stake</span><input className="input" type="number" min="1" value={selected.config.maxStake} onChange={(e) => updateConfig(selected.id, { maxStake: Number(e.target.value) })} /></label>
                    </div>
                  </>
                )}
                {selected.type === 'limits' && (
                  <div className="controls-row two">
                    <label className="field"><span className="label">Take profit</span><input className="input" type="number" min="0" value={selected.config.takeProfit} onChange={(e) => updateConfig(selected.id, { takeProfit: Number(e.target.value) })} /></label>
                    <label className="field"><span className="label">Stop loss</span><input className="input" type="number" min="0" value={selected.config.stopLoss} onChange={(e) => updateConfig(selected.id, { stopLoss: Number(e.target.value) })} /></label>
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel title="Generated XML" icon={Code2} actions={<button type="button" className="icon-btn" onClick={copyXml} aria-label="Copy XML"><Code2 size={12} /></button>}>
            <pre className="xml-box">{xml}</pre>
          </Panel>

          <Panel title="Engine log" icon={Bot} actions={<span className="badge">{engine.runCount} runs</span>}>
            <div className="bot-log builder-log" aria-live="polite">
              {!engine.activity.length && <div>Run the plan to see decisions and rejections.</div>}
              {engine.activity.slice(0, 10).map((entry) => <div key={entry.id} className={entry.tone}>{new Date(entry.at).toLocaleTimeString()} · {entry.message}</div>)}
            </div>
          </Panel>
        </aside>
      </div>

      <Panel title="Saved strategies" subtitle="Persisted in your account through the strategies API." icon={Save} actions={<span className="badge">{strategies.length} saved</span>}>
        {!strategies.length ? <EmptyState icon={Save} title="No saved strategies">Name a plan and press Save strategy.</EmptyState> : (
          <div className="saved-grid">
            {strategies.map((strategy) => (
              <div className="strategy-card" key={strategy.id}>
                <div className="flex justify-between items-start gap-2">
                  <h4>{strategy.name}</h4>
                  <span className="badge">{new Date(strategy.updated_at).toLocaleDateString()}</span>
                </div>
                <p>{strategy.config?.plan ? `${strategy.config.plan.marketMode} · ${Math.round(Number(strategy.config.plan.threshold) * 100)}% gate · ${usd(strategy.config.plan.stake)}` : 'Saved configuration'}</p>
                <div className="strategy-meta">
                  <span className="badge">{strategy.config?.nodes?.length || 0} blocks</span>
                  <span className="badge">{(strategy.config?.xml || '').length} chars</span>
                </div>
                <div className="copy-foot">
                  <button type="button" className="btn btn-sm btn-outline" onClick={() => load(strategy)}><Play size={11} /> Load</button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => removeSaved(strategy)}><Trash2 size={11} /> Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[ch]));
}
