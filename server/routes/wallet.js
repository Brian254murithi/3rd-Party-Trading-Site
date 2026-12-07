import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { db, now, getWallet, audit } from '../db.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  res.json({ wallet: getWallet(req.user.id) });
});

router.post('/reset', (req, res) => {
  const open = db.prepare("SELECT COUNT(*) AS c FROM trades WHERE user_id = ? AND status = 'open'").get(req.user.id).c;
  if (open > 0) return res.status(400).json({ error: 'Wait for open positions to settle before resetting your demo balance.' });
  const amount = 10000;
  db.prepare('UPDATE wallets SET balance = ?, updated_at = ? WHERE user_id = ?').run(amount, now(), req.user.id);
  audit(req.user.id, 'wallet.reset', { amount }, req.ip);
  res.json({ wallet: getWallet(req.user.id) });
});

export default router;
