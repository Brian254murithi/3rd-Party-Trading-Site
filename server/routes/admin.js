import { Router } from 'express';
import { requireAuth, requireAdmin } from '../auth.js';
import { db, getWallet, audit } from '../db.js';

const router = Router();
router.use(requireAuth, requireAdmin);

router.get('/stats', (req, res) => {
  const users = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  const activeUsers = db.prepare("SELECT COUNT(*) AS c FROM users WHERE status='active'").get().c;
  const trades = db.prepare('SELECT COUNT(*) AS c FROM trades').get().c;
  const openTrades = db.prepare("SELECT COUNT(*) AS c FROM trades WHERE status='open'").get().c;
  const volume = db.prepare('SELECT COALESCE(SUM(stake),0) AS v FROM trades').get().v;
  const pnl = db.prepare("SELECT COALESCE(SUM(profit),0) AS p FROM trades WHERE status != 'open'").get().p;
  const strategies = db.prepare('SELECT COUNT(*) AS c FROM strategies').get().c;
  const follows = db.prepare('SELECT COUNT(*) AS c FROM copy_follows').get().c;
  const totalBalance = db.prepare('SELECT COALESCE(SUM(balance),0) AS b FROM wallets').get().b;
  const signups = db.prepare("SELECT substr(created_at,1,10) AS day, COUNT(*) AS count FROM users GROUP BY day ORDER BY day DESC LIMIT 14").all();
  const tradeDays = db.prepare("SELECT substr(created_at,1,10) AS day, COUNT(*) AS count, COALESCE(SUM(stake),0) AS volume FROM trades GROUP BY day ORDER BY day DESC LIMIT 14").all();
  res.json({
    stats: {
      users, active_users: activeUsers, trades, open_trades: openTrades,
      volume: Number(volume.toFixed(2)), pnl: Number(pnl.toFixed(2)),
      strategies, follows, total_balance: Number(totalBalance.toFixed(2)),
      signups, trade_days: tradeDays,
    },
  });
});

router.get('/users', (req, res) => {
  const q = String(req.query.q || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 20;
  const offset = (page - 1) * limit;
  const where = q ? 'WHERE lower(u.name) LIKE ? OR lower(u.email) LIKE ?' : '';
  const args = q ? [`%${q.toLowerCase()}%`, `%${q.toLowerCase()}%`] : [];
  const total = db.prepare(`SELECT COUNT(*) AS c FROM users u ${where}`).get(...args).c;
  const rows = db.prepare(`
    SELECT u.*, w.balance, w.currency,
      (SELECT COUNT(*) FROM trades t WHERE t.user_id = u.id) AS trade_count,
      (SELECT COUNT(*) FROM strategies s WHERE s.user_id = u.id) AS strategy_count
    FROM users u LEFT JOIN wallets w ON w.user_id = u.id
    ${where} ORDER BY u.created_at DESC LIMIT ? OFFSET ?
  `).all(...args, limit, offset);
  res.json({
    users: rows.map((r) => ({
      id: r.id, name: r.name, email: r.email, role: r.role, status: r.status,
      created_at: r.created_at, last_login_at: r.last_login_at,
      balance: r.balance, currency: r.currency,
      trade_count: r.trade_count, strategy_count: r.strategy_count,
    })),
    page, total, pages: Math.max(1, Math.ceil(total / limit)),
  });
});

router.patch('/users/:id', (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  const role = req.body?.role;
  const status = req.body?.status;
  if (role && !['user', 'admin'].includes(role)) return res.status(400).json({ error: 'Invalid role.' });
  if (status && !['active', 'suspended'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  if (target.id === req.user.id && (role === 'user' || status === 'suspended')) {
    return res.status(400).json({ error: 'You cannot demote or suspend your own administrator account.' });
  }
  if (target.role === 'admin' && role === 'user') {
    const admins = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role='admin'").get().c;
    if (admins <= 1) return res.status(400).json({ error: 'At least one administrator is required.' });
  }
  db.prepare('UPDATE users SET role = ?, status = ? WHERE id = ?')
    .run(role || target.role, status || target.status, target.id);
  audit(req.user.id, 'admin.user_update', { target: target.id, role: role || target.role, status: status || target.status }, req.ip);
  res.json({ ok: true });
});

router.post('/users/:id/wallet', (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  const wallet = getWallet(target.id);
  if (!wallet) return res.status(404).json({ error: 'Wallet not found.' });
  const set = req.body?.set;
  const delta = req.body?.delta;
  let next = wallet.balance;
  if (set != null) {
    const n = Number(set);
    if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return res.status(400).json({ error: 'Invalid balance.' });
    next = n;
  } else if (delta != null) {
    const n = Number(delta);
    if (!Number.isFinite(n) || Math.abs(n) > 1_000_000) return res.status(400).json({ error: 'Invalid adjustment.' });
    next = Math.max(0, wallet.balance + n);
  } else {
    return res.status(400).json({ error: 'Provide set or delta.' });
  }
  db.prepare('UPDATE wallets SET balance = ?, updated_at = ? WHERE user_id = ?').run(Number(next.toFixed(2)), new Date().toISOString(), target.id);
  audit(req.user.id, 'admin.wallet_adjust', { target: target.id, set, delta, next }, req.ip);
  res.json({ wallet: getWallet(target.id) });
});

router.get('/trades', (req, res) => {
  const limit = Math.min(200, Number(req.query.limit) || 50);
  const rows = db.prepare(`
    SELECT t.*, u.email FROM trades t JOIN users u ON u.id = t.user_id
    ORDER BY t.created_at DESC LIMIT ?
  `).all(limit);
  res.json({ trades: rows });
});

router.get('/strategies', (req, res) => {
  const rows = db.prepare(`
    SELECT s.*, u.email FROM strategies s JOIN users u ON u.id = s.user_id
    ORDER BY s.updated_at DESC LIMIT 100
  `).all();
  res.json({ strategies: rows.map((r) => ({ ...r, config_json: undefined })) });
});

router.get('/follows', (req, res) => {
  const rows = db.prepare(`
    SELECT f.*, u.email, c.name AS trader_name FROM copy_follows f
    JOIN users u ON u.id = f.user_id JOIN copy_traders c ON c.id = f.trader_id
    ORDER BY f.created_at DESC LIMIT 100
  `).all();
  res.json({ follows: rows });
});

router.get('/audit', (req, res) => {
  const rows = db.prepare(`
    SELECT a.*, u.email FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
    ORDER BY a.created_at DESC LIMIT 100
  `).all();
  res.json({ logs: rows.map((r) => ({ ...r, meta: r.meta ? JSON.parse(r.meta) : null })) });
});

export default router;
