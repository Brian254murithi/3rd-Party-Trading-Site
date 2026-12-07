import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, ArrowUpRight, ChevronRight, Coins, Crosshair, History, Layers, Radio, Wallet } from 'lucide-react';
import { useTrading } from '../context/TradingContext';
import { useToast } from '../context/ToastContext';
import { CONTRACT_OPTIONS, PAYOUTS, marketBySymbol, money, pct, timeAgo, usd, lastDigit } from '../lib/format';
import { DigitBars, EmptyState, Field, Panel, RiskNote, StatusBadge, Pnl } from './ui';

const TYPE_HELP = {
  CALL: 'Win when the exit spot is above your entry spot.',
  PUT: 'Win when the exit spot is below your entry spot.',
  DIGITOVER: 'Win when the last digit is greater than the barrier.',
  DIGITUNDER: 'Win when the last digit is less than the barrier.',
  DIGITMATCH: 'Win when the last digit matches the barrier.',
  DIGITDIFF: 'Win when the last digit differs from the barrier.',
  DIGITEVEN: 'Win when the last digit is even.',
  DIGITODD: 'Win when the last digit is odd.',
  ACCU: 'Accumulator simulation: growth accrues per tick while the market rises.',
};

export function TradeTicket({ source = 'manual', defaultType = 'CALL', compact = false }) {
  const { currentMarket, currentSymbol, walletBalance, config, placeTrade, openTrades } = useTrading();
  const toast = useToast();
  const [contractType, setContractType] = useState(defaultType);
  const [stake, setStake] = useState(10);
  const [duration, setDuration] = useState(5);
  const [barrier, setBarrier] = useState(2);
  const [multiplier, setMultiplier] = useState(1.03);
  const [busy, setBusy] = useState(false);

  const isDigit = contractType.startsWith('DIGIT');
  const isAccu = contractType === 'ACCU';
  const isMatch = contractType === 'DIGITMATCH';
  const payoutRate = PAYOUTS[contractType] ?? 0.95;
  const profitPreview = isAccu
    ? Number(stake) * payoutRate * Number(duration)
    : Number(stake) * payoutRate;
  const totalPreview = isAccu ? Number(stake) + profitPreview : Number(stake) + profitPreview;
  const deficit = Number(stake) > Number(walletBalance || 0);
  const myOpen = openTrades.filter((t) => t.source === source).length;

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const payload = {
        symbol: currentSymbol,
        contract_type: contractType,
        stake: Number(stake),
        duration_ticks: Number(duration),
        barrier: isDigit ? Number(barrier) : undefined,
        prediction: isDigit ? String(barrier) : contractType === 'CALL' ? 'rise' : 'fall',
        multiplier: isAccu ? Number(multiplier) : undefined,
        source,
      };
      await placeTrade(payload);
    } catch {
      /* toast is raised by the trading context */
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title="Order ticket"
      subtitle={`${currentMarket.name} · paper execution`}
      icon={Crosshair}
      className="trade-panel"
      actions={<span className="badge badge-primary">{myOpen} open</span>}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Contract type" hint={TYPE_HELP[contractType]}>
          <select className="select" value={contractType} onChange={(e) => setContractType(e.target.value)}>
            {CONTRACT_OPTIONS.map((o) => <option value={o.value} key={o.value}>{o.label}</option>)}
            <option value="ACCU">Accumulator</option>
          </select>
        </Field>

        {isDigit && (
          <Field label={`Barrier digit — ${barrier}`}>
            <input
              className="input"
              type="range"
              min="0"
              max="9"
              value={barrier}
              onChange={(e) => setBarrier(e.target.value)}
              aria-label="Barrier digit"
            />
            <div className="digit-quick">
              {Array.from({ length: 10 }, (_, i) => (
                <button type="button" key={i} className={Number(barrier) === i ? 'active' : ''} onClick={() => setBarrier(i)}>{i}</button>
              ))}
            </div>
          </Field>
        )}

        {isAccu && (
          <Field label="Growth rate" hint="Server accepts 1.01–1.20. Paper model only.">
            <input className="input" type="number" min="1.01" max="1.2" step="0.01" value={multiplier} onChange={(e) => setMultiplier(e.target.value)} />
          </Field>
        )}

        <Field label="Stake (USD)">
          <input className="input mono" type="number" min="0.35" max="1000" step="0.01" value={stake} onChange={(e) => setStake(e.target.value)} />
          <div className="quick-amounts">
            {[5, 10, 25, 50].map((amount) => (
              <button type="button" key={amount} onClick={() => setStake(amount)}>{amount}</button>
            ))}
          </div>
        </Field>

        <Field label="Duration (ticks)">
          <select className="select" value={duration} onChange={(e) => setDuration(e.target.value)}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n} tick{n === 1 ? '' : 's'}</option>)}
          </select>
        </Field>

        <div className="order-summary">
          <div><span>Payout rate</span><strong className="mono">{(payoutRate * 100).toFixed(0)}%</strong></div>
          <div><span>Potential profit</span><strong className="rise mono">{usd(profitPreview)}</strong></div>
          <div className="total"><span>Potential return</span><span>{usd(totalPreview)}</span></div>
        </div>

        <RiskNote tone="info">
          Paper order. The live Deriv price feed is used for settlement data, but no real-money order is transmitted.
        </RiskNote>

        {deficit && <div className="auth-error">Stake exceeds your available paper balance.</div>}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || deficit || !Number(stake)}>
          {busy ? 'Opening…' : `Open ${isMatch ? 'match' : contractType.replace('DIGIT', 'digit ')} position`}
        </button>
      </form>
    </Panel>
  );
}

export function MarketWatch({ limit, title = 'Market watch' }) {
  const { symbols, tickMap, currentSymbol, setCurrentSymbol } = useTrading();
  const rows = useMemo(() => symbols.slice(0, limit || symbols.length).map((market) => {
    const arr = tickMap[market.symbol] || [];
    const last = arr.at(-1)?.quote;
    const first = arr.slice(-25)[0]?.quote;
    const change = last && first ? (Number(last) - Number(first)) / Number(first) : 0;
    return { ...market, last, change };
  }), [symbols, tickMap, limit]);

  return (
    <Panel title={title} icon={Radio} actions={<span className="badge">{rows.length} markets</span>} bodyClassName="watch-list">
      {rows.map((market) => (
        <button
          type="button"
          key={market.symbol}
          className={`watch-row ${currentSymbol === market.symbol ? 'active' : ''}`}
          onClick={() => setCurrentSymbol(market.symbol)}
          title={`Switch to ${market.name}`}
        >
          <span className="watch-name">
            <i style={{ background: market.color }} aria-hidden="true" />
            <span>
              <strong>{market.short}</strong>
              <small>{market.symbol}</small>
            </span>
          </span>
          <span className="watch-price">
            <strong className="mono">{market.last != null ? Number(market.last).toFixed(market.pip === 0.01 ? 2 : market.pip === 0.001 ? 3 : 4) : '—'}</strong>
            <small className={market.change >= 0 ? 'rise' : 'fall'}>{market.change >= 0 ? '+' : ''}{(market.change * 100).toFixed(2)}%</small>
          </span>
        </button>
      ))}
    </Panel>
  );
}

export function OpenPositions({ compact = false }) {
  const { openTrades, currentMarket, setCurrentSymbol } = useTrading();
  const navigate = useNavigate();
  return (
    <Panel
      title="Open positions"
      subtitle="Positions settle automatically from incoming ticks."
      icon={Layers}
      actions={<span className="badge badge-info">{openTrades.length} live</span>}
    >
      {!openTrades.length ? (
        <EmptyState icon={Layers} title="No open positions">Your next paper order will appear here.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Market</th><th>Type</th><th>Stake</th><th>Entry</th><th>Opened</th><th /></tr>
            </thead>
            <tbody>
              {openTrades.slice(0, compact ? 4 : 20).map((trade) => (
                <tr key={trade.id}>
                  <td>{marketBySymbol(trade.symbol).short}</td>
                  <td className="mono">{trade.contract_type}{trade.barrier != null ? ` ${trade.barrier}` : ''}</td>
                  <td className="mono">{usd(trade.stake)}</td>
                  <td className="mono">{trade.entry_spot != null ? Number(trade.entry_spot).toFixed(4) : '—'}</td>
                  <td className="muted">{timeAgo(trade.created_at)}</td>
                  <td>
                    {trade.contract_type === 'AVIATOR' ? (
                      <button type="button" className="btn btn-sm btn-outline" onClick={() => navigate('/app/aviator')}>Cash out</button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setCurrentSymbol(trade.symbol)}
                        title={`Focus ${currentMarket.name}`}
                      >
                        <ChevronRight size={13} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export function TradeTable({ trades, limit = 12, showSource = true, empty = 'No trades yet.' }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Time</th><th>Market</th><th>Type</th><th>Stake</th><th>Entry</th><th>Exit</th>
            {showSource && <th>Source</th>}
            <th>Status</th><th className="text-right">P/L</th>
          </tr>
        </thead>
        <tbody>
          {!trades?.length && <tr><td colSpan={showSource ? 9 : 8}><EmptyState icon={History} title={empty} /></td></tr>}
          {(trades || []).slice(0, limit).map((trade) => (
            <tr key={trade.id}>
              <td className="muted">{timeAgo(trade.settled_at || trade.created_at)}</td>
              <td>{marketBySymbol(trade.symbol).short}</td>
              <td className="mono">{trade.contract_type}{trade.barrier != null && trade.contract_type.startsWith('DIGIT') ? ` ${trade.barrier}` : ''}</td>
              <td className="mono">{usd(trade.stake)}</td>
              <td className="mono">{trade.entry_spot != null ? Number(trade.entry_spot).toFixed(4) : '—'}</td>
              <td className="mono">{trade.exit_digit != null ? `d${trade.exit_digit}` : trade.exit_spot != null ? Number(trade.exit_spot).toFixed(4) : '—'}</td>
              {showSource && <td className="muted">{String(trade.source || 'manual').replace(/_/g, ' ')}</td>}
              <td><StatusBadge status={trade.status} /></td>
              <td className="text-right">{trade.status === 'open' ? <span className="muted">—</span> : <Pnl value={trade.profit} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RecentTrades({ limit = 8 }) {
  const { trades } = useTrading();
  return (
    <Panel title="Recent settlements" icon={History} actions={<span className="badge">{trades.length} total</span>}>
      <TradeTable trades={trades.filter((t) => t.status !== 'open')} limit={limit} />
    </Panel>
  );
}

export function SessionPnlCard() {
  const { sessionPnl, trades, walletBalance } = useTrading();
  const closed = trades.filter((t) => t.status !== 'open');
  const wins = closed.filter((t) => t.status === 'won' || t.status === 'sold').length;
  return (
    <div className="session-strip">
      <div><Wallet size={14} /><span>Balance</span><strong className="mono">{usd(walletBalance)}</strong></div>
      <div><Activity size={14} /><span>Session P/L</span><strong className={sessionPnl >= 0 ? 'rise mono' : 'fall mono'}>{usd(sessionPnl)}</strong></div>
      <div><Coins size={14} /><span>Win rate</span><strong className="mono">{closed.length ? `${Math.round((wins / closed.length) * 100)}%` : '—'}</strong></div>
      <div><ArrowUpRight size={14} /><span>Settled</span><strong className="mono">{closed.length}</strong></div>
    </div>
  );
}

export function DigitPanel() {
  const { stats, currentMarket } = useTrading();
  return (
    <Panel
      title="Last-digit distribution"
      subtitle={`${currentMarket.name} · ${stats.sample || configSample(stats)} tick sample`}
      icon={Activity}
      actions={<span className="badge badge-primary">Last: {stats.lastDigit ?? '—'}</span>}
    >
      <DigitBars stats={stats} />
      <div className="digit-foot">
        <span>Rise pressure <strong className="rise">{pct(stats.riseRatio)}</strong></span>
        <span>Even <strong className="info">{pct(stats.evenRatio)}</strong></span>
        <span>Momentum <strong className={stats.momentum >= 0 ? 'rise' : 'fall'}>{(stats.momentum * 100).toFixed(3)}%</strong></span>
      </div>
    </Panel>
  );
}

function configSample(stats) {
  return stats?.digits?.length || 0;
}

export function TickTape({ rows = 12 }) {
  const { ticks, currentMarket } = useTrading();
  const tape = ticks.slice(-rows).reverse();
  return (
    <div className="tick-tape" role="table" aria-label="Recent ticks">
      <div className="tick-tape-head" role="row"><span>Time</span><span>Quote</span><span>Digit</span></div>
      {tape.map((tick, index) => (
        <div className="tick-tape-row" role="row" key={`${tick.epoch}-${index}`}>
          <span className="muted mono">{new Date((tick.epoch || Date.now() / 1000) * 1000).toLocaleTimeString()}</span>
          <span className="mono">{Number(tick.quote).toFixed(currentMarket.pip === 0.01 ? 2 : currentMarket.pip === 0.001 ? 3 : 4)}</span>
          <span className={`mono ${lastDigit(tick.quote, currentMarket.pip) === 0 ? 'rise' : ''}`}>{lastDigit(tick.quote, currentMarket.pip)}</span>
        </div>
      ))}
    </div>
  );
}
