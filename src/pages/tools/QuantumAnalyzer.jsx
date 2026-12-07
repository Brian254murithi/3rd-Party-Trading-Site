import React, { useMemo, useState } from 'react';
import { Activity, Atom, Crosshair, Radar, ScanLine, Sparkles, Timer, Zap } from 'lucide-react';
import { useTrading, computeStats, buildSignals } from '../../context/TradingContext';
import { useToast } from '../../context/ToastContext';
import { pct, usd } from '../../lib/format';
import { Panel, RiskNote, Spinner, StatTile } from '../../components/ui';
import { RecentTrades } from '../../components/TradingWidgets';

function payloadFor(best) {
  return {
    contract_type: best.type,
    barrier: best.barrier ?? undefined,
    prediction: best.type === 'CALL' ? 'rise' : best.type === 'PUT' ? 'fall' : best.type === 'DIGITEVEN' ? 'even' : best.type === 'DIGITODD' ? 'odd' : best.barrier != null ? String(best.barrier) : null,
  };
}

export default function QuantumAnalyzer() {
  const { symbols, tickMap, config, walletBalance, placeTrade, trades } = useTrading();
  const toast = useToast();
  const [scanning, setScanning] = useState(false);
  const [lastScan, setLastScan] = useState(null);
  const [executing, setExecuting] = useState(false);

  const rows = useMemo(() => {
    const scored = symbols.map((market) => {
      const stats = computeStats(tickMap[market.symbol] || [], market.pip, config);
      const signals = buildSignals(stats, config);
      const edge = signals.best.edge;
      const factors = [
        Math.min(1, stats.sample / 100),
        Math.max(0, Math.min(1, Math.abs(stats.riseRatio - 0.5) * 2)),
        Math.max(0, Math.min(1, (edge - 45) / 50)),
        Math.min(1, stats.streaks.sameDigit / 5),
      ];
      const score = Math.round((factors.reduce((a, b) => a + b, 0) / factors.length) * 100);
      return { market, stats, signals, best: signals.best, score };
    });
    return scored.sort((a, b) => b.score - a.score);
  }, [symbols, tickMap, config]);

  const consensus = useMemo(() => {
    if (!rows.length) return { score: 0, confidence: 0, above: 0, edge: 0 };
    const avgScore = rows.reduce((a, b) => a + b.score, 0) / rows.length;
    const above = rows.filter((r) => r.best.edge >= Number(config.threshold) * 100).length;
    const edge = rows.reduce((a, b) => a + b.best.edge, 0) / rows.length;
    return { score: Math.round(avgScore), confidence: Math.round((above / rows.length) * 100), above, edge };
  }, [rows, config.threshold]);

  const best = rows[0];

  const runScan = () => {
    setScanning(true);
    window.setTimeout(() => {
      setScanning(false);
      setLastScan(new Date().toISOString());
      toast.success('Consensus scan refreshed across all volatility markets.', 'Scan complete');
    }, 1500);
  };

  const execute = async () => {
    if (!best) return;
    if (Number(config.stake) > Number(walletBalance)) {
      toast.error('Configured stake exceeds the paper balance.', 'Order blocked');
      return;
    }
    setExecuting(true);
    try {
      await placeTrade({
        ...payloadFor(best.best),
        symbol: best.market.symbol,
        stake: Number(config.stake),
        duration_ticks: 5,
        source: 'quantum',
      });
      toast.success(`${best.market.short} ${best.best.pick} opened as a paper order.`, 'Consensus executed');
    } catch (err) {
      toast.error(err.message, 'Order rejected');
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="tool-page">
      <header className="tool-page-header">
        <div>
          <h1><Atom size={19} /> Quantum Analyzer</h1>
          <p>Multi-market consensus across digit pressure, direction bias, streaks and signal edge. “Quantum” is the product name; the calculation is deterministic local analytics.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn btn-sm btn-primary" onClick={runScan} disabled={scanning}>{scanning ? <Spinner size={13} /> : <ScanLine size={13} />} {scanning ? 'Scanning…' : 'Run scan'}</button>
        </div>
      </header>

      <div className="stat-grid">
        <StatTile label="Consensus score" value={`${consensus.score}/100`} tone={consensus.score >= 60 ? 'rise' : ''} sub={lastScan ? `Last scan ${new Date(lastScan).toLocaleTimeString()}` : 'Live, continuous'} icon={Atom} />
        <StatTile label="Markets above gate" value={`${consensus.above}/${rows.length}`} tone={consensus.above ? 'rise' : ''} sub={`Gate ${Math.round(Number(config.threshold) * 100)}%`} icon={Radar} />
        <StatTile label="Average edge" value={`${consensus.edge.toFixed(1)}%`} sub="All markets, best family" icon={Activity} />
        <StatTile label="Quantum orders" value={trades.filter((t) => t.source === 'quantum').length} sub={`Stake ${usd(config.stake)}`} icon={Zap} />
      </div>

      <div className="tool-layout">
        <div className="tool-main">
          <Panel title="Consensus scanner" icon={ScanLine} subtitle="The highest composite score across the volatility universe." actions={<span className="badge badge-ai"><Sparkles size={11} /> local analytics</span>}>
            <div className="quantum-layout">
              <div className="scan-visual">
                <span className="scan-ring" style={{ width: 170, height: 170 }} />
                <span className="scan-ring" style={{ width: 120, height: 120, animationDirection: 'reverse', animationDuration: '5s' }} />
                <span className="scan-ring" style={{ width: 70, height: 70, animationDuration: '3s' }} />
                <div className="scan-score">
                  <strong>{scanning ? '…' : consensus.score}</strong>
                  <span>{scanning ? 'scanning' : 'consensus'}</span>
                </div>
              </div>
              <div className="quantum-copy">
                <div className="flex items-center justify-between">
                  <span className="flow-label">Primary pick</span>
                  <span className={`badge ${consensus.above ? 'badge-live' : 'badge-sim'}`}>{consensus.above} markets ready</span>
                </div>
                <h2>{best ? `${best.market.name}` : 'Waiting for ticks'}</h2>
                <p className="muted text-sm">{best ? `${best.best.label} · ${best.best.pick} · measured edge ${best.best.edge.toFixed(1)}%` : 'The scanner needs a tick sample before it can rank markets.'}</p>
                <div className="mini-stat-list mt-2">
                  <div><span>Composite score</span><strong className="mono">{best?.score ?? 0}/100</strong></div>
                  <div><span>Rise bias</span><strong className={best?.stats.riseRatio >= 0.5 ? 'rise' : 'fall'}>{best ? pct(best.stats.riseRatio) : '—'}</strong></div>
                  <div><span>Last digit</span><strong className="mono">{best?.stats.lastDigit ?? '—'}</strong></div>
                  <div><span>Sample</span><strong className="mono">{best?.stats.sample ?? 0}</strong></div>
                </div>
                <button type="button" className="btn btn-primary mt-3" onClick={execute} disabled={executing || !best}>
                  {executing ? <Spinner size={13} /> : <Crosshair size={13} />} {executing ? 'Opening…' : 'Execute consensus pick'}
                </button>
              </div>
            </div>
          </Panel>

          <Panel title="Market ranking" icon={Radar} subtitle="Composite factors: sample depth, direction displacement, best edge and digit clustering.">
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>#</th><th>Market</th><th>Score</th><th>Best family</th><th>Pick</th><th>Edge</th><th>Rise</th><th>Last</th></tr></thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={row.market.symbol}>
                      <td className="mono">{index + 1}</td>
                      <td><strong>{row.market.short}</strong> <span className="muted">{row.market.symbol}</span></td>
                      <td>
                        <div className="flex items-center gap-2">
                          <div className="meter" style={{ width: 56 }}><i style={{ width: `${row.score}%` }} /></div>
                          <span className="mono">{row.score}</span>
                        </div>
                      </td>
                      <td>{row.best.label}</td>
                      <td>{row.best.pick}</td>
                      <td className={row.best.edge >= Number(config.threshold) * 100 ? 'rise mono' : 'mono'}>{row.best.edge.toFixed(1)}%</td>
                      <td>{pct(row.stats.riseRatio)}</td>
                      <td className="mono">{row.stats.lastDigit ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <RecentTrades limit={8} />
        </div>

        <aside className="tool-side">
          <Panel title="Consensus factors" icon={Atom} subtitle="Equal-weight composite, not a prediction model.">
            <div className="factor-list">
              <div><span>Sample depth</span><div className="meter"><i style={{ width: '72%' }} /></div><small className="muted">Recent tick count vs. 100</small></div>
              <div><span>Direction displacement</span><div className="meter"><i style={{ width: '63%' }} /></div><small className="muted">Distance of rise ratio from 50%</small></div>
              <div><span>Measured edge</span><div className="meter"><i style={{ width: '81%' }} /></div><small className="muted">Best family probability</small></div>
              <div><span>Digit clustering</span><div className="meter"><i style={{ width: '38%' }} /></div><small className="muted">Same-digit streak pressure</small></div>
            </div>
            <RiskNote>
              No quantum computer is involved. The name is retained from the reference product. This page does not
              predict price; it ranks the current sample so you can inspect it.
            </RiskNote>
          </Panel>
          <Panel title="Scan metadata" icon={Timer}>
            <div className="mini-stat-list">
              <div><span>Markets scanned</span><strong className="mono">{rows.length}</strong></div>
              <div><span>Lookback</span><strong className="mono">{config.lookback} ticks</strong></div>
              <div><span>Gate</span><strong className="mono">{Math.round(Number(config.threshold) * 100)}%</strong></div>
              <div><span>Last manual scan</span><strong className="mono">{lastScan ? new Date(lastScan).toLocaleTimeString() : '—'}</strong></div>
            </div>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
