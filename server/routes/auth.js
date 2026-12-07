import { Router } from 'express';
import { db, now, uid, audit, notify } from '../db.js';
import {
  hashPassword, verifyPassword, setSessionCookie, clearSessionCookie, requireAuth,
  rateLimit, validEmail, validPassword, sessionUser,
} from '../auth.js';
import { config, encryptSecret } from '../config.js';
import { authorizeDerivPatToken, authorizeDerivToken } from '../deriv.js';
import { sessionPayload } from '../session-payload.js';

const router = Router();

const userPayload = sessionPayload;

router.post('/register', rateLimit({ max: 12 }), (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || String(name).trim().length < 2) return res.status(400).json({ error: 'Please enter your name.' });
  if (!validEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (!validPassword(password)) return res.status(400).json({ error: 'Password must be at least 8 characters.' });

  const normalized = String(email).trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(normalized);
  if (existing) return res.status(409).json({ error: 'An account with that email already exists.' });

  const id = uid('usr');
  const ts = now();
  db.prepare('INSERT INTO users (id,name,email,password_hash,role,status,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, String(name).trim(), normalized, hashPassword(password), 'user', 'active', ts, ts);
  db.prepare('INSERT INTO wallets (user_id,balance,currency,updated_at) VALUES (?,?,?,?)')
    .run(id, 10000, 'USD', ts);
  notify(id, 'Welcome to DigitFlow Pro', 'Your $10,000 paper-trading workspace is ready. Market data is live; orders are simulated until a live execution provider is configured.', 'success');
  audit(id, 'auth.register', { email: normalized }, req.ip);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  setSessionCookie(res, user);
  res.status(201).json(userPayload(user));
});

router.post('/login', rateLimit({ max: 20 }), (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });
  const user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(String(email).trim().toLowerCase());
  if (!user || !verifyPassword(password, user.password_hash)) {
    audit(user?.id || null, 'auth.login_failed', { email: String(email).slice(0, 120) }, req.ip);
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (user.status !== 'active') return res.status(403).json({ error: 'This account is suspended. Contact support.' });
  const ts = now();
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(ts, user.id);
  audit(user.id, 'auth.login', null, req.ip);
  setSessionCookie(res, user);
  res.json(userPayload(user));
});

router.post('/logout', (req, res) => {
  requireAuth(req, res, () => {
    audit(req.user.id, 'auth.logout', null, req.ip);
    clearSessionCookie(res);
    res.json({ ok: true });
  });
});

router.get('/me', (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Not signed in' });
  res.json(userPayload(user));
});

router.post('/demo', rateLimit({ max: 10 }), (req, res) => {
  const id = uid('usr');
  const ts = now();
  const email = `demo_${id.slice(4, 12)}@digitflowpro.local`;
  db.prepare('INSERT INTO users (id,name,email,password_hash,role,status,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, 'Demo Trader', email, hashPassword(uid('demo')), 'user', 'active', ts, ts);
  db.prepare('INSERT INTO wallets (user_id,balance,currency,updated_at) VALUES (?,?,?,?)').run(id, 10000, 'USD', ts);
  notify(id, 'Demo workspace created', 'You are exploring with a $10,000 paper balance. Register an account to keep your strategies.', 'info');
  audit(id, 'auth.demo', null, req.ip);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  setSessionCookie(res, user);
  res.status(201).json(userPayload(user));
});

router.post('/deriv', rateLimit({ max: 12 }), async (req, res) => {
  const { token: rawToken, appId: rawAppId } = req.body || {};
  const token = typeof rawToken === 'string' ? rawToken.trim() : rawToken;
  const appId = typeof rawAppId === 'string' ? rawAppId.trim() : rawAppId;
  const isPat = typeof token === 'string' && token.startsWith('pat_');
  try {
    const account = isPat
      ? await authorizeDerivPatToken(token, appId || config.derivPatAppId)
      : await authorizeDerivToken(token);
    const provider = isPat ? 'pat' : 'api_token';
    const accountsEnc = isPat ? encryptSecret(JSON.stringify(account.accounts)) : null;
    const patAppId = isPat ? account.appId : null;
    let link = db.prepare('SELECT * FROM deriv_connections WHERE loginid = ?').get(account.loginid);
    let user;
    if (link) {
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(link.user_id);
      if (!user || user.status !== 'active') return res.status(403).json({ error: 'This Deriv account is linked to a suspended profile.' });
      db.prepare(`
        UPDATE deriv_connections SET
          balance=?, currency=?, is_virtual=?, token_enc=?, provider=?,
          oauth_status='active', token_expires_at=NULL, scopes=NULL, accounts_enc=?,
          pat_app_id=?, last_verified_at=?, revoked_at=NULL, updated_at=?
        WHERE user_id=?
      `).run(
        account.balance,
        account.currency,
        account.is_virtual ? 1 : 0,
        encryptSecret(token),
        provider,
        accountsEnc,
        patAppId,
        now(),
        now(),
        link.user_id,
      );
    } else {
      const id = uid('usr');
      const ts = now();
      const email = `${String(account.loginid).toLowerCase()}@deriv.local`;
      const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (exists) return res.status(409).json({ error: 'A local profile already uses this Deriv login. Sign in with email instead.' });
      db.prepare('INSERT INTO users (id,name,email,password_hash,role,status,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(id, `Deriv ${account.loginid}`, email, hashPassword(uid('deriv')), 'user', 'active', ts, ts);
      db.prepare('INSERT INTO wallets (user_id,balance,currency,updated_at) VALUES (?,?,?,?)').run(id, 10000, 'USD', ts);
      db.prepare(`
        INSERT INTO deriv_connections
          (user_id, loginid, currency, balance, is_virtual, token_enc, provider,
           oauth_status, accounts_enc, pat_app_id, last_verified_at, connected_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        id,
        account.loginid,
        account.currency,
        account.balance,
        account.is_virtual ? 1 : 0,
        encryptSecret(token),
        provider,
        'active',
        accountsEnc,
        patAppId,
        ts,
        ts,
        ts,
      );
      notify(id, 'Deriv account connected', `Authorized ${account.loginid} (${account.is_virtual ? 'demo' : 'real'}) with a ${isPat ? 'Personal Access Token' : 'legacy API token'}. Trading in this workspace remains paper-only.`, 'success');
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    }
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now(), user.id);
    audit(user.id, 'auth.deriv_login', { loginid: account.loginid, provider, app_id: patAppId }, req.ip);
    setSessionCookie(res, user);
    res.json(userPayload(user));
  } catch (err) {
    const status = Number(err?.status) || 401;
    res.status(status >= 400 && status < 600 ? status : 401).json({
      error: err?.message || 'Could not authorize this Deriv token.',
      code: err?.code || 'deriv_login_failed',
    });
  }
});

// Admin bootstrap endpoint is intentionally disabled after the seeded admin exists.
router.post('/bootstrap-admin', (req, res) => {
  const count = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'").get().c;
  if (count > 0) return res.status(409).json({ error: 'An administrator already exists.' });
  const { name, email, password } = req.body || {};
  if (!validEmail(email) || !validPassword(password)) return res.status(400).json({ error: 'Valid email and 8+ character password required.' });
  const id = uid('usr');
  const ts = now();
  db.prepare('INSERT INTO users (id,name,email,password_hash,role,status,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, String(name || 'Administrator'), String(email).toLowerCase(), hashPassword(password), 'admin', 'active', ts, ts);
  db.prepare('INSERT INTO wallets (user_id,balance,currency,updated_at) VALUES (?,?,?,?)').run(id, 10000, 'USD', ts);
  audit(id, 'admin.bootstrap', null, req.ip);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  setSessionCookie(res, user);
  res.status(201).json(userPayload(user));
});

export default router;
