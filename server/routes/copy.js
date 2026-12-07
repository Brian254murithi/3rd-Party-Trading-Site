import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { db, now, audit } from '../db.js';

const router = Router();
router.use(requireAuth);

function traderView(row, follow) {
  let sparkline = [];
  let markets = [];
  try { sparkline = JSON.parse(row.sparkline || '[]'); } catch { sparkline = []; }
  try { markets = JSON.parse(row.markets || '[]'); } catch { markets = []; }
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    strategy: row.strategy,
    win_rate: row.win_rate,
    total_return: row.total_return,
    followers: row.followers,
    risk: row.risk,
    markets,
    accent: row.accent,
    sparkline,
    following: !!follow,
    allocation: follow ? follow.allocation : 0,
    active: follow ? !!follow.active : false,
  };
}

router.get('/', (req, res) => {
  const traders = db.prepare('SELECT * FROM copy_traders ORDER BY total_return DESC').all();
  const follows = db.prepare('SELECT * FROM copy_follows WHERE user_id = ?').all(req.user.id);
  const map = new Map(follows.map((f) => [f.trader_id, f]));
  res.json({ traders: traders.map((t) => traderView(t, map.get(t.id))) });
});

router.post('/:id/follow', (req, res) => {
  const trader = db.prepare('SELECT * FROM copy_traders WHERE id = ?').get(req.params.id);
  if (!trader) return res.status(404).json({ error: 'Trader not found.' });
  const allocation = Math.round(Number(req.body?.allocation ?? 50) * 100) / 100;
  if (!Number.isFinite(allocation) || allocation < 10 || allocation > 1000) {
    return res.status(400).json({ error: 'Allocation must be between 10 and 1000 USD per copied trade.' });
  }
  const existing = db.prepare('SELECT * FROM copy_follows WHERE user_id = ? AND trader_id = ?').get(req.user.id, trader.id);
  if (existing) {
    db.prepare('UPDATE copy_follows SET allocation = ?, active = 1, created_at = ? WHERE user_id = ? AND trader_id = ?')
      .run(allocation, now(), req.user.id, trader.id);
  } else {
    db.prepare('INSERT INTO copy_follows (user_id,trader_id,allocation,active,created_at) VALUES (?,?,?,?,?)')
      .run(req.user.id, trader.id, allocation, 1, now());
    db.prepare('UPDATE copy_traders SET followers = followers + 1 WHERE id = ?').run(trader.id);
  }
  audit(req.user.id, 'copy.follow', { trader: trader.id, allocation }, req.ip);
  res.json({ ok: true, trader: traderView(db.prepare('SELECT * FROM copy_traders WHERE id = ?').get(trader.id), { allocation, active: 1 }) });
});

router.post('/:id/pause', (req, res) => {
  const follow = db.prepare('SELECT * FROM copy_follows WHERE user_id = ? AND trader_id = ?').get(req.user.id, req.params.id);
  if (!follow) return res.status(404).json({ error: 'You are not copying this trader.' });
  const active = req.body?.active ? 1 : 0;
  db.prepare('UPDATE copy_follows SET active = ? WHERE user_id = ? AND trader_id = ?').run(active, req.user.id, req.params.id);
  res.json({ ok: true, active: !!active });
});

router.delete('/:id/follow', (req, res) => {
  const follow = db.prepare('SELECT * FROM copy_follows WHERE user_id = ? AND trader_id = ?').get(req.user.id, req.params.id);
  if (!follow) return res.status(404).json({ error: 'You are not copying this trader.' });
  db.prepare('DELETE FROM copy_follows WHERE user_id = ? AND trader_id = ?').run(req.user.id, req.params.id);
  db.prepare('UPDATE copy_traders SET followers = MAX(0, followers - 1) WHERE id = ?').run(req.params.id);
  audit(req.user.id, 'copy.unfollow', { trader: req.params.id }, req.ip);
  res.json({ ok: true });
});

export default router;
