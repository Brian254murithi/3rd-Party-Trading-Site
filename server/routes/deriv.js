import { Router } from 'express';
import { requireAuth, rateLimit } from '../auth.js';
import { db, now, audit } from '../db.js';
import { authorizeDerivPatToken, authorizeDerivToken } from '../deriv.js';
import { encryptSecret, decryptSecret, config } from '../config.js';
import {
  DerivOAuthError,
  connectionView,
  markOAuthStatus,
  refreshOAuthConnection,
  revokeRemoteToken,
} from '../deriv-oauth.js';
import { balanceStreamManager } from '../deriv-balance.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(req.user.id);
  res.json({ connection: connectionView(row) });
});

router.get('/stream', rateLimit({ max: 60 }), (req, res) => {
  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(req.user.id);
  const view = connectionView(row);
  if (!view) {
    return res.status(404).json({ error: 'No Deriv account is connected.', code: 'not_connected' });
  }
  if (view.status !== 'active') {
    return res.status(409).json({
      error: view.status === 'expired'
        ? 'Deriv authorization expired. Reconnect your Deriv account to resume live balance updates.'
        : view.status === 'revoked'
          ? 'Deriv authorization was revoked. Reconnect your Deriv account to resume live balance updates.'
          : 'This Deriv connection cannot receive live balance updates. Reconnect it with the required permissions.',
      code: 'deriv_not_live',
    });
  }

  const requested = typeof req.query.loginid === 'string' ? req.query.loginid.trim() : '';
  const loginid = requested || row.loginid;
  if (!loginid || loginid.length > 64 || !view.accounts.some((account) => account.loginid === loginid)) {
    return res.status(400).json({
      error: 'That Deriv account is not part of this authorization.',
      code: 'deriv_account_unknown',
    });
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  req.setTimeout(0);
  res.setTimeout(0);

  let closed = false;
  let unsubscribe = null;
  const send = (event, data) => {
    if (closed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  send('snapshot', { connection: view });
  const keepAlive = setInterval(() => {
    if (!closed && !res.writableEnded) res.write(': keepalive\n\n');
  }, 20_000);
  keepAlive.unref?.();

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(keepAlive);
    try { unsubscribe?.(); } catch { /* already closed */ }
    if (!res.writableEnded) res.end();
  };
  req.on('close', cleanup);
  res.on('close', cleanup);

  try {
    unsubscribe = balanceStreamManager.subscribe({
      userId: req.user.id,
      loginid,
      send,
      close: cleanup,
    });
  } catch (err) {
    send('stream-error', {
      code: err?.code || 'balance_stream_failed',
      message: err?.message || 'The Deriv balance stream could not be opened.',
      fatal: true,
    });
    cleanup();
  }
});

router.post('/account', rateLimit({ max: 30 }), (req, res) => {
  const loginid = typeof req.body?.loginid === 'string' ? req.body.loginid.trim() : '';
  if (!loginid || loginid.length > 64) {
    return res.status(400).json({ error: 'A valid Deriv account identifier is required.', code: 'deriv_account_invalid' });
  }

  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(req.user.id);
  const view = connectionView(row);
  if (!view) {
    return res.status(404).json({ error: 'No Deriv account is connected.', code: 'not_connected' });
  }
  const account = view.accounts.find((item) => item.loginid === loginid);
  if (!account) {
    return res.status(400).json({
      error: 'That Deriv account is not part of this authorization.',
      code: 'deriv_account_unknown',
    });
  }

  const balance = Number(account.balance);
  db.prepare(`
    UPDATE deriv_connections SET loginid=?, currency=?, balance=?, is_virtual=?, updated_at=?
    WHERE user_id=?
  `).run(
    account.loginid,
    account.currency || row.currency,
    Number.isFinite(balance) ? balance : 0,
    account.is_virtual ? 1 : 0,
    now(),
    req.user.id,
  );
  audit(req.user.id, 'deriv.account_select', {
    loginid: account.loginid,
    virtual: !!account.is_virtual,
    provider: row.provider || 'api_token',
  }, req.ip);

  const updated = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(req.user.id);
  res.json({ connection: connectionView(updated) });
});

router.post('/connect', rateLimit({ max: 10 }), async (req, res) => {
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
    const ts = now();
    const existing = db.prepare('SELECT user_id FROM deriv_connections WHERE user_id = ?').get(req.user.id);
    const encrypted = encryptSecret(token);
    if (existing) {
      db.prepare(`
        UPDATE deriv_connections SET
          loginid=?, currency=?, balance=?, is_virtual=?, token_enc=?, provider=?,
          oauth_status='active', token_expires_at=NULL, scopes=NULL, accounts_enc=?,
          pat_app_id=?, last_verified_at=?, revoked_at=NULL, updated_at=?
        WHERE user_id=?
      `).run(
        account.loginid,
        account.currency,
        account.balance,
        account.is_virtual ? 1 : 0,
        encrypted,
        provider,
        accountsEnc,
        patAppId,
        ts,
        ts,
        req.user.id,
      );
    } else {
      db.prepare(`
        INSERT INTO deriv_connections
          (user_id, loginid, currency, balance, is_virtual, token_enc, provider,
           oauth_status, accounts_enc, pat_app_id, connected_at, updated_at, last_verified_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        req.user.id,
        account.loginid,
        account.currency,
        account.balance,
        account.is_virtual ? 1 : 0,
        encrypted,
        provider,
        'active',
        accountsEnc,
        patAppId,
        ts,
        ts,
        ts,
      );
    }
    balanceStreamManager.closeUser(req.user.id);
    audit(req.user.id, 'deriv.connect', {
      loginid: account.loginid,
      virtual: account.is_virtual,
      provider,
      app_id: patAppId,
    }, req.ip);
    const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(req.user.id);
    res.json({
      connection: connectionView(row),
      notice: isPat
        ? 'Deriv Personal Access Token connected. The token is encrypted at rest and order execution remains in paper mode.'
        : config.liveTradingEnabled
          ? 'Deriv account connected. Live execution capability is enabled by the deployment administrator.'
          : 'Deriv account connected for balance and account verification. Order execution remains in paper mode.',
    });
  } catch (err) {
    const status = Number(err?.status) || 400;
    res.status(status >= 400 && status < 600 ? status : 400).json({
      error: err?.message || 'Could not connect Deriv account.',
      code: err?.code || 'deriv_connect_failed',
    });
  }
});

router.post('/refresh', rateLimit({ max: 20 }), async (req, res) => {
  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'No Deriv account connected.' });

  if (row.provider === 'pat') {
    const token = decryptSecret(row.token_enc);
    if (!token) {
      markOAuthStatus(req.user.id, 'revoked', { clearToken: true });
      return res.status(401).json({
        error: 'The stored Personal Access Token could not be read. Reconnect your Deriv account.',
        code: 'pat_invalid_token',
      });
    }
    try {
      const account = await authorizeDerivPatToken(token, row.pat_app_id || config.derivPatAppId);
      const ts = now();
      db.prepare(`
        UPDATE deriv_connections SET
          loginid=?, currency=?, balance=?, is_virtual=?, accounts_enc=?,
          oauth_status='active', revoked_at=NULL, last_verified_at=?, updated_at=?
        WHERE user_id=?
      `).run(
        account.loginid,
        account.currency,
        account.balance,
        account.is_virtual ? 1 : 0,
        encryptSecret(JSON.stringify(account.accounts)),
        ts,
        ts,
        req.user.id,
      );
      balanceStreamManager.closeUser(req.user.id);
      const updated = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(req.user.id);
      return res.json({ connection: connectionView(updated) });
    } catch (err) {
      if (err?.status === 401) {
        markOAuthStatus(req.user.id, 'revoked', { clearToken: true });
      } else if (err?.code === 'pat_insufficient_scope') {
        markOAuthStatus(req.user.id, 'insufficient_scope');
      }
      const status = Number(err?.status) || 400;
      return res.status(status >= 400 && status < 600 ? status : 400).json({
        error: err?.message || 'Could not verify the Deriv Personal Access Token.',
        code: err?.code || 'pat_refresh_failed',
      });
    }
  }

  if (row.provider === 'oauth2') {
    try {
      const updated = await refreshOAuthConnection(req.user.id);
      balanceStreamManager.closeUser(req.user.id);
      return res.json({ connection: connectionView(updated) });
    } catch (err) {
      const status = err instanceof DerivOAuthError ? err.status : 400;
      return res.status(status).json({
        error: err?.message || 'Could not verify the Deriv authorization.',
        code: err instanceof DerivOAuthError ? err.code : 'oauth_refresh_failed',
      });
    }
  }

  const token = decryptSecret(row.token_enc);
  if (!token) return res.status(400).json({ error: 'Stored token could not be decrypted. Reconnect your account.' });
  try {
    const account = await authorizeDerivToken(token);
    db.prepare('UPDATE deriv_connections SET balance=?,is_virtual=?,last_verified_at=?,updated_at=? WHERE user_id=?')
      .run(account.balance, account.is_virtual ? 1 : 0, now(), now(), req.user.id);
    balanceStreamManager.closeUser(req.user.id);
    const updated = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(req.user.id);
    res.json({ connection: connectionView(updated) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/connect', async (req, res) => {
  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(req.user.id);
  let remoteRevoked = false;
  if (row?.provider === 'oauth2') {
    const token = decryptSecret(row.token_enc);
    if (token) remoteRevoked = await revokeRemoteToken(token);
  }
  balanceStreamManager.closeUser(req.user.id);
  db.prepare('DELETE FROM deriv_connections WHERE user_id = ?').run(req.user.id);
  audit(req.user.id, 'deriv.disconnect', {
    provider: row?.provider || null,
    remote_revoked: remoteRevoked,
  }, req.ip);
  res.json({ ok: true, local_revoked: true, remote_revoked: remoteRevoked });
});

export default router;
