import React, { useMemo, useState } from 'react';
import { CheckCircle2, Layers, ListPlus, Plus, Send, Trash2, Zap } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { useToast } from '../../context/ToastContext';
import { CONTRACT_OPTIONS, marketBySymbol, usd } from '../../lib/format';
import { EmptyState, Panel, RiskNote, StatTile } from '../../components/ui';
import { RecentTrades } from '../../components/TradingWidgets';

const DEFAULT_TYPE = 'CALL';

function makeRow(symbol, overrides = {}) {
  return {
    key: Math.random().toString(36).slice(2),
    symbol,
    contract_type: DEFAULT_TYPE,
    stake: 5,
    duration_ticks: 5,
    barrier: 2,
    ...overrides,
  };
}

export default function BulkTrader() {
  const { symbols, currentSymbol, walletBalance, placeBulk, openTrades, trades } = useTrading();
  const toast = useToast();
  const [rows, setRows] = useState(() => [makeRow(currentSymbol), makeRow('R_50'), makeRow('1HZ100V')]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const totalStake = useMemo(() => rows.reduce((sum, row) => sum + Number(row.stake || 0), 0), [rows]);
  const totalPayout = useMemo(() => rows.reduce((sum, row) => {
    const rate = row.contract_type === 'DIGITMATCH' ? 7.5 : row.contract_type === 'DIGITDIFF' ? 0.16 : row.contract_type === 'ACCU' ? 0.05 * Number(row.duration_ticks) : 0.95;
    return sum + Number(row.stake || 0) * rate;
  }, 0), [rows]);

  const update = (key, patch) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const addRow = () => {
    if (rows.length >= 20) {
      toast.warning('A bulk order is limited to 20 positions.', 'Row limit');
      return;
    }
    setRows((list) => [...list, makeRow(currentSymbol)]);
  };

  const applyTemplate = (template) => {
    setRows((list) => list.map((row) => {
      if (template === 'rise') return { ...row, contract_type: 'CALL', barrier: 2 };
      if (template === 'fall') return { ...row, contract_type: 'PUT', barrier: 2 };
      if (template === 'over2') return { ...row, contract_type: 'DIGITOVER', barrier: 2 };
      if (template === 'even') return { ...row, contract_type: 'DIGITEVEN', barrier: 2 };
      if (template === 'match') return { ...row, contract_type: 'DIGITMATCH', barrier: 5 };
      return row;
    }));
  };

  const submit = async () => {
    if (!rows.length) return;
    if (totalStake > Number(walletBalance)) {
      toast.error('Combined stake exceeds your paper balance.', 'Bulk order blocked');
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const payload = rows.map((row) => ({
        symbol: row.symbol,
        contract_type: row.contract_type,
        stake: Number(row.stake),
        duration_ticks: Number(row.duration_ticks),
        barrier: row.contract_type.startsWith('DIGIT') ? Number(row.barrier) : undefined,
        prediction: row.contract_type.startsWith('DIGIT') ? String(row.barrier) : row.contract_type === 'CALL' ? 'rise' : 'fall',
        multiplier: row.contract_type === 'ACCU' ? 1.03 : undefined,
        source: 'bulk',
      }));
      const data = await placeBulk(payload);
      setResult({ created: data.trades?.length || 0, errors: data.errors || [] });
    } catch (err) {
      toast.error(err.message, 'Bulk order failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Layers size={19} /> Bulk trader</h1>
          <p>Stage up to 20 independent paper positions and submit them in one audited batch. Rejections are reported per row.</p>
        </div>
        <div className="actions"><button type="button" className="btn btn-sm btn-outline" onClick={addRow}><Plus size={13} /> Add position</button></div>
      </header>

      <div className="stat-grid">
        <StatTile label="Rows staged" value={rows.length} sub="Maximum 20" icon={ListPlus} />
        <StatTile label="Combined stake" value={usd(totalStake)} sub={`Balance ${usd(walletBalance)}`} icon={Zap} />
        <StatTile label="Indicative return" value={usd(totalStake + totalPayout)} sub="Includes stake" icon={CheckCircle2} />
        <StatTile label="Open positions" value={openTrades.length} sub={`${trades.length} lifetime orders`} icon={Layers} />
      </div>

      <Panel
        title="Batch builder"
        subtitle="Each row becomes its own trade, wallet debit and settlement."
        icon={Layers}
        actions={
          <>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => applyTemplate('rise')}>All rise</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => applyTemplate('fall')}>All fall</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => applyTemplate('over2')}>All over 2</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => applyTemplate('even')}>All even</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => applyTemplate('match')}>All match 5</button>
          </>
        }
      >
        {!rows.length ? (
          <EmptyState icon={Layers} title="No rows staged"><button type="button" className="btn btn-sm btn-primary mt-2" onClick={addRow}>Add first position</button></EmptyState>
        ) : (
          <div className="bulk-list">
            {rows.map((row, index) => (
              <div className="bulk-row" key={row.key}>
                <span className="bulk-index">{index + 1}</span>
                <label className="field">
                  <span className="label">Market</span>
                  <select className="select" value={row.symbol} onChange={(e) => update(row.key, { symbol: e.target.value })}>
                    {symbols.map((m) => <option key={m.symbol} value={m.symbol}>{m.short}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="label">Contract</span>
                  <select className="select" value={row.contract_type} onChange={(e) => update(row.key, { contract_type: e.target.value })}>
                    {CONTRACT_OPTIONS.map((o) => <option value={o.value} key={o.value}>{o.label}</option>)}
                    <option value="ACCU">Accumulator</option>
                  </select>
                </label>
                {row.contract_type.startsWith('DIGIT') ? (
                  <label className="field">
                    <span className="label">Barrier</span>
                    <select className="select mono" value={row.barrier} onChange={(e) => update(row.key, { barrier: Number(e.target.value) })}>
                      {Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>{i}</option>)}
                    </select>
                  </label>
                ) : (
                  <label className="field">
                    <span className="label">Barrier</span>
                    <input className="input" value="—" disabled />
                  </label>
                )}
                <label className="field">
                  <span className="label">Stake</span>
                  <input className="input mono" type="number" min="0.35" max="1000" step="0.01" value={row.stake} onChange={(e) => update(row.key, { stake: e.target.value })} />
                </label>
                <label className="field">
                  <span className="label">Ticks</span>
                  <select className="select" value={row.duration_ticks} onChange={(e) => update(row.key, { duration_ticks: Number(e.target.value) })}>
                    {[1, 2, 3, 5, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <div className="bulk-row-end">
                  <span className="mono">{marketBySymbol(row.symbol).short}</span>
                  <button type="button" className="icon-btn" onClick={() => setRows((list) => list.filter((r) => r.key !== row.key))} aria-label={`Remove row ${index + 1}`}><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="bulk-foot">
          <div>
            <span className="hint">Total wallet debit</span>
            <strong className="mono">{usd(totalStake)}</strong>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-outline" onClick={addRow}><Plus size={14} /> Add row</button>
            <button type="button" className="btn btn-primary" onClick={submit} disabled={busy || !rows.length || totalStake > Number(walletBalance)}>
              {busy ? 'Submitting…' : <Send size={14} />}{busy ? '' : 'Submit batch'}
            </button>
          </div>
        </div>

        {result && (
          <div className={`bulk-result ${result.errors.length ? 'warn' : 'ok'}`}>
            <CheckCircle2 size={15} />
            <span>{result.created} positions opened{result.errors.length ? `, ${result.errors.length} rejected: ${result.errors.map((e) => e.error).join(' · ')}` : '.'}</span>
          </div>
        )}

        <RiskNote>Bulk submissions debit your paper wallet row by row. If part of the batch fails, successful rows stay open and rejected rows are reported individually.</RiskNote>
      </Panel>

      <RecentTrades limit={10} />
    </div>
  );
}
