import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { db, now, uid, audit, getWallet, notify } from '../db.js';
import { payouts } from '../deriv.js';

const router = Router();
router.use(requireAuth);

const DIGIT_TYPES = new Set(['DIGITOVER', 'DIGITUNDER', 'DIGITMATCH', 'DIGITDIFF', 'DIGITEVEN', 'DIGITODD']);
const DIRECTION_TYPES = new Set(['CALL', 'PUT', 'RISE', 'FALL']);

function validNumber(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

function tradeView(row) {
  if (!row) return null;
  return {
    id: row.id,
    symbol: row.symbol,
    symbol_name: row.symbol_name,
    contract_type: row.contract_type,
    stake: row.stake,
    duration_ticks: row.duration_ticks,
    barrier: row.barrier,
    prediction: row.prediction,
    entry_spot: row.entry_spot,
    exit_spot: row.exit_spot,
    exit_digit: row.exit_digit,
    multiplier: row.multiplier,
    payout_rate: row.payout_rate,
    status: row.status,
    profit: row.profit,
    source: row.source,
    strategy_id: row.strategy_id,
    created_at: row.created_at,
    settled_at: row.settled_at,
  };
}

function createTrade(userId, payload) {
  const symbol = String(payload.symbol || '').slice(0, 32);
  const contractType = String(payload.contract_type || '').toUpperCase();
  const known = [...DIGIT_TYPES, ...DIRECTION_TYPES, 'ACCU', 'AVIATOR'];
  if (!symbol) throw new Error('Market is required.');
  if (!known.includes(contractType)) throw new Error('Unsupported contract type.');
  const stake = validNumber(payload.stake, 0.35, 1000);
  if (stake === null) throw new Error('Stake must be between 0.35 and 1000 USD.');
  const duration = Math.round(validNumber(payload.duration_ticks, 1, 10) ?? 5);
  let barrier = null;
  let prediction = null;
  let multiplier = null;

  if (DIGIT_TYPES.has(contractType)) {
    barrier = Math.round(validNumber(payload.barrier, 0, 9) ?? 5);
    prediction = String(payload.prediction ?? barrier);
  } else if (DIRECTION_TYPES.has(contractType)) {
    prediction = contractType === 'CALL' || contractType === 'RISE' ? 'rise' : 'fall';
  } else if (contractType === 'ACCU') {
    multiplier = validNumber(payload.multiplier, 1.01, 1.2) ?? 1.03;
  } else if (contractType === 'AVIATOR') {
    barrier = validNumber(payload.barrier, 1.01, 100);
    prediction = payload.prediction != null ? String(payload.prediction) : null;
    if (barrier === null) throw new Error('Cash-out multiplier is required.');
  }

  const wallet = getWallet(userId);
  if (!wallet) throw new Error('Wallet not found.');
  if (wallet.balance < stake) throw new Error('Insufficient paper balance for this stake.');

  const entrySpot = validNumber(payload.entry_spot, -1e12, 1e12);
  if ((DIRECTION_TYPES.has(contractType) || contractType === 'ACCU') && entrySpot === null) {
    throw new Error('Wait for a market tick before opening this contract.');
  }
  const payoutRate = contractType === 'AVIATOR' ? 0 : (payouts[contractType] ?? 0.9);
  const id = uid('trd');
  const ts = now();

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE wallets SET balance = balance - ?, updated_at = ? WHERE user_id = ?').run(stake, ts, userId);
    db.prepare(`INSERT INTO trades
      (id,user_id,symbol,symbol_name,contract_type,stake,duration_ticks,barrier,prediction,entry_spot,exit_spot,exit_digit,multiplier,payout_rate,status,profit,source,strategy_id,created_at,settled_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, userId, symbol, String(payload.symbol_name || symbol).slice(0, 80), contractType, stake, duration,
        barrier, prediction, entrySpot, null, null, multiplier, payoutRate, 'open', 0,
        String(payload.source || 'manual').slice(0, 60), payload.strategy_id || null, ts, null);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return db.prepare('SELECT * FROM trades WHERE id = ?').get(id);
}

function settleTrade(userId, trade, body) {
  if (!trade) throw new Error('Trade not found.');
  if (trade.user_id !== userId) throw new Error('Trade not found.');
  if (trade.status !== 'open') throw new Error('This trade is already closed.');

  const type = trade.contract_type;
  let won = false;
  let profit = -trade.stake;
  let exitSpot = validNumber(body.exit_spot, -1e12, 1e12);
  let exitDigit = body.exit_digit != null ? Math.round(validNumber(body.exit_digit, 0, 9) ?? 0) : null;
  let closeStatus = 'lost';
  let explicitStatus = null;

  if (type === 'AVIATOR') {
    const crash = validNumber(body.crash ?? body.multiplier ?? body.exit_spot, 1, 500);
    if (crash === null) throw new Error('Crash multiplier is required.');
    const manualCashout = body.cashout != null ? validNumber(body.cashout, 1, 500) : null;
    if (body.cashout != null && manualCashout === null) throw new Error('Cash-out multiplier must be between 1 and 500.');
    if (manualCashout !== null) {
      // Manual cash-out: the client submits the multiplier reached before the round crashed.
      exitSpot = manualCashout;
      won = crash >= manualCashout;
      profit = won ? Number((trade.stake * (manualCashout - 1)).toFixed(2)) : -trade.stake;
      explicitStatus = won ? 'sold' : 'lost';
    } else {
      // Auto cash-out: barrier is the target set when the position was opened.
      exitSpot = crash;
      won = crash >= Number(trade.barrier);
      profit = won ? Number((trade.stake * (Number(trade.barrier) - 1)).toFixed(2)) : -trade.stake;
      explicitStatus = won ? 'sold' : 'lost';
    }
  } else if (type === 'ACCU') {
    if (exitSpot === null) throw new Error('Exit spot is required.');
    won = trade.entry_spot != null && exitSpot > Number(trade.entry_spot);
    profit = won ? Number((trade.stake * (trade.payout_rate || 0.05) * trade.duration_ticks).toFixed(2)) : -trade.stake;
  } else if (DIGIT_TYPES.has(type)) {
    if (exitDigit === null) {
      if (exitSpot === null) throw new Error('Exit digit is required.');
      exitDigit = Math.abs(Math.round(exitSpot * 100000)) % 10;
    }
    const b = Math.round(Number(trade.barrier));
    if (type === 'DIGITOVER') won = exitDigit > b;
    else if (type === 'DIGITUNDER') won = exitDigit < b;
    else if (type === 'DIGITMATCH') won = exitDigit === b;
    else if (type === 'DIGITDIFF') won = exitDigit !== b;
    else if (type === 'DIGITEVEN') won = exitDigit % 2 === 0;
    else if (type === 'DIGITODD') won = exitDigit % 2 === 1;
    profit = won ? Number((trade.stake * trade.payout_rate).toFixed(2)) : -trade.stake;
  } else {
    if (exitSpot === null) throw new Error('Exit spot is required.');
    const entry = Number(trade.entry_spot);
    const isRise = trade.contract_type === 'CALL' || trade.contract_type === 'RISE';
    won = isRise ? exitSpot > entry : exitSpot < entry;
    profit = won ? Number((trade.stake * trade.payout_rate).toFixed(2)) : -trade.stake;
  }

  if (explicitStatus) closeStatus = explicitStatus;
  else if (won) closeStatus = 'won';
  const ts = now();
  const credit = won ? trade.stake + profit : 0;

  db.exec('BEGIN');
  try {
    db.prepare(`UPDATE trades SET status=?,profit=?,exit_spot=?,exit_digit=?,multiplier=?,settled_at=? WHERE id=?`)
      .run(closeStatus, profit, exitSpot, exitDigit, type === 'AVIATOR' ? exitSpot : null, ts, trade.id);
    if (credit > 0) {
      db.prepare('UPDATE wallets SET balance = balance + ?, updated_at = ? WHERE user_id = ?').run(credit, ts, userId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  if (won && profit >= 5) {
    notify(userId, 'Trade settled in profit', `${trade.symbol} ${trade.contract_type} closed +$${profit.toFixed(2)}.`, 'success');
  }
  return db.prepare('SELECT * FROM trades WHERE id = ?').get(trade.id);
}

router.get('/', (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const status = req.query.status;
  let rows;
  if (status === 'open' || status === 'won' || status === 'lost' || status === 'sold') {
    rows = db.prepare('SELECT * FROM trades WHERE user_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?').all(req.user.id, status, limit);
  } else {
    rows = db.prepare('SELECT * FROM trades WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(req.user.id, limit);
  }
  res.json({ trades: rows.map(tradeView) });
});

router.get('/stats', (req, res) => {
  const rows = db.prepare('SELECT status, profit, stake, created_at FROM trades WHERE user_id = ?').all(req.user.id);
  const closed = rows.filter((r) => r.status !== 'open');
  const wins = closed.filter((r) => r.status === 'won').length;
  const volume = rows.reduce((s, r) => s + Number(r.stake || 0), 0);
  const pnl = closed.reduce((s, r) => s + Number(r.profit || 0), 0);
  const open = rows.filter((r) => r.status === 'open').length;
  const byDay = {};
  for (const r of closed) {
    const day = String(r.created_at).slice(0, 10);
    byDay[day] = (byDay[day] || 0) + Number(r.profit || 0);
  }
  res.json({
    stats: {
      total: rows.length,
      closed: closed.length,
      open,
      wins,
      win_rate: closed.length ? Number(((wins / closed.length) * 100).toFixed(1)) : 0,
      volume: Number(volume.toFixed(2)),
      pnl: Number(pnl.toFixed(2)),
      by_day: byDay,
    },
  });
});

router.post('/', (req, res) => {
  try {
    const trade = createTrade(req.user.id, req.body || {});
    audit(req.user.id, 'trade.open', { id: trade.id, symbol: trade.symbol, stake: trade.stake, type: trade.contract_type }, req.ip);
    res.status(201).json({ trade: tradeView(trade), wallet: getWallet(req.user.id) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/bulk', (req, res) => {
  const items = Array.isArray(req.body?.trades) ? req.body.trades.slice(0, 20) : [];
  if (!items.length) return res.status(400).json({ error: 'No trades supplied.' });
  const created = [];
  const errors = [];
  for (let i = 0; i < items.length; i += 1) {
    try {
      created.push(createTrade(req.user.id, items[i]));
    } catch (err) {
      errors.push({ index: i, error: err.message });
    }
  }
  audit(req.user.id, 'trade.bulk', { requested: items.length, created: created.length }, req.ip);
  res.status(created.length ? 201 : 400).json({
    trades: created.map(tradeView),
    errors,
    wallet: getWallet(req.user.id),
  });
});

router.post('/:id/settle', (req, res) => {
  const trade = db.prepare('SELECT * FROM trades WHERE id = ?').get(req.params.id);
  try {
    const updated = settleTrade(req.user.id, trade, req.body || {});
    audit(req.user.id, 'trade.settle', { id: updated.id, status: updated.status, profit: updated.profit }, req.ip);
    res.json({ trade: tradeView(updated), wallet: getWallet(req.user.id) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
