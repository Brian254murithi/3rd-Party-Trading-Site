import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { db, now, uid, audit } from '../db.js';

const router = Router();
router.use(requireAuth);

function view(row) {
  let config = {};
  try { config = JSON.parse(row.config_json); } catch { config = {}; }
  return {
    id: row.id,
    name: row.name,
    config,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

router.get('/', (req, res) => {
  const rows = db.prepare('SELECT * FROM strategies WHERE user_id = ? ORDER BY updated_at DESC').all(req.user.id);
  res.json({ strategies: rows.map(view) });
});

router.post('/', (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 60);
  const config = req.body?.config;
  if (name.length < 2) return res.status(400).json({ error: 'Strategy name must be at least 2 characters.' });
  if (!config || typeof config !== 'object') return res.status(400).json({ error: 'A strategy configuration is required.' });
  const json = JSON.stringify(config);
  if (json.length > 20000) return res.status(400).json({ error: 'Strategy configuration is too large.' });
  const id = uid('str');
  const ts = now();
  db.prepare('INSERT INTO strategies (id,user_id,name,config_json,created_at,updated_at) VALUES (?,?,?,?,?,?)')
    .run(id, req.user.id, name, json, ts, ts);
  audit(req.user.id, 'strategy.create', { id, name }, req.ip);
  res.status(201).json({ strategy: view(db.prepare('SELECT * FROM strategies WHERE id = ?').get(id)) });
});

router.put('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM strategies WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Strategy not found.' });
  const name = String(req.body?.name ?? row.name).trim().slice(0, 60);
  const config = req.body?.config;
  if (!config || typeof config !== 'object') return res.status(400).json({ error: 'A strategy configuration is required.' });
  const json = JSON.stringify(config);
  if (json.length > 20000) return res.status(400).json({ error: 'Strategy configuration is too large.' });
  db.prepare('UPDATE strategies SET name=?,config_json=?,updated_at=? WHERE id=?').run(name, json, now(), row.id);
  audit(req.user.id, 'strategy.update', { id: row.id, name }, req.ip);
  res.json({ strategy: view(db.prepare('SELECT * FROM strategies WHERE id = ?').get(row.id)) });
});

router.delete('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM strategies WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Strategy not found.' });
  db.prepare('DELETE FROM strategies WHERE id = ?').run(row.id);
  audit(req.user.id, 'strategy.delete', { id: row.id, name: row.name }, req.ip);
  res.json({ ok: true });
});

export default router;
