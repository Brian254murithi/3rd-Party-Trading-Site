import { Router } from 'express';
import { db, now, uid, audit, notify } from '../db.js';
import { hashPassword, rateLimit, sessionUser, setSessionCookie } from '../auth.js';
import { config } from '../config.js';
import { sessionPayload } from '../session-payload.js';
import {
  DerivOAuthError,
  createOAuthRequest,
  exchangeAuthorizationCode,
  fetchOptionsAccounts,
  findLinkedAccounts,
  getOAuthState,
  markOAuthStateUsed,
  oauthConfigurationStatus,
  pickPrimaryAccount,
  saveOAuthConnection,
  timingSafeEqualStrings,
} from '../deriv-oauth.js';
import { balanceStreamManager } from '../deriv-balance.js';

const router = Router();

function clearStateCookie(res) {
  res.clearCookie(config.derivOAuth.stateCookieName, { path: '/api/deriv/oauth' });
}

function errorResponse(res, err) {
  const status = err instanceof DerivOAuthError ? err.status : 500;
  const body = {
    error: err instanceof DerivOAuthError
      ? err.message
      : 'The Deriv authorization could not be completed. Try again.',
    code: err instanceof DerivOAuthError ? err.code : 'oauth_failed',
  };
  return res.status(status).json(body);
}

router.get('/status', (req, res) => {
  res.json(oauthConfigurationStatus());
});

router.get('/start', rateLimit({ max: 20 }), (req, res) => {
  try {
    const currentUser = sessionUser(req);
    const request = createOAuthRequest(currentUser?.id || null);
    res.cookie(config.derivOAuth.stateCookieName, request.state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: request.ttlMs,
      path: '/api/deriv/oauth',
    });
    return res.redirect(302, request.url);
  } catch (err) {
    return errorResponse(res, err);
  }
});

router.post('/callback', rateLimit({ max: 15 }), async (req, res) => {
  const { code, state } = req.body || {};
  if (!code || typeof code !== 'string' || code.length > 4096 || !state || typeof state !== 'string') {
    clearStateCookie(res);
    return res.status(400).json({
      error: 'The Deriv callback is missing its authorization code or state.',
      code: 'oauth_callback_invalid',
    });
  }

  const cookieState = req.cookies?.[config.derivOAuth.stateCookieName];
  if (!cookieState || !timingSafeEqualStrings(cookieState, state)) {
    clearStateCookie(res);
    return res.status(400).json({
      error: 'The OAuth state check failed. Start the Deriv connection again from this browser.',
      code: 'oauth_state_invalid',
    });
  }

  const stateRow = getOAuthState(state);
  if (!stateRow) {
    clearStateCookie(res);
    return res.status(400).json({
      error: 'This Deriv authorization request is unknown or has already been cleared. Start again.',
      code: 'oauth_state_invalid',
    });
  }
  if (stateRow.used_at) {
    clearStateCookie(res);
    return res.status(400).json({
      error: 'This Deriv authorization request has already been used. Start again.',
      code: 'oauth_state_used',
    });
  }
  if (Date.parse(stateRow.expires_at) <= Date.now()) {
    clearStateCookie(res);
    return res.status(400).json({
      error: 'This Deriv authorization request expired. Start again.',
      code: 'oauth_state_expired',
    });
  }
  if (!markOAuthStateUsed(state)) {
    clearStateCookie(res);
    return res.status(400).json({
      error: 'This Deriv authorization request has already been used. Start again.',
      code: 'oauth_state_used',
    });
  }

  let linkedUser = null;
  try {
    if (stateRow.user_id) {
      const currentUser = sessionUser(req);
      if (!currentUser || currentUser.id !== stateRow.user_id) {
        throw new DerivOAuthError(
          'The browser session changed before the Deriv redirect completed. Start again from the same profile.',
          { status: 401, code: 'oauth_session_mismatch' },
        );
      }
      linkedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(stateRow.user_id);
      if (!linkedUser || linkedUser.status !== 'active') {
        throw new DerivOAuthError('The local profile is not active.', { status: 403, code: 'profile_inactive' });
      }
    }

    const token = await exchangeAuthorizationCode({ code, stateRow });
    const accounts = await fetchOptionsAccounts(token.accessToken);
    const existingLinks = findLinkedAccounts(accounts);

    if (linkedUser) {
      const conflict = existingLinks.find((link) => link.user_id !== linkedUser.id);
      if (conflict) {
        throw new DerivOAuthError(
          'One of these Deriv accounts is already linked to another local profile.',
          { status: 409, code: 'oauth_account_conflict' },
        );
      }
    } else if (existingLinks.length > 0) {
      const uniqueUserIds = [...new Set(existingLinks.map((link) => link.user_id))];
      if (uniqueUserIds.length > 1) {
        throw new DerivOAuthError(
          'These Deriv accounts are linked to different local profiles. Sign in with email first.',
          { status: 409, code: 'oauth_account_conflict' },
        );
      }
      linkedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(uniqueUserIds[0]);
      if (!linkedUser || linkedUser.status !== 'active') {
        throw new DerivOAuthError(
          'This Deriv account is linked to a suspended or missing local profile.',
          { status: 403, code: 'profile_inactive' },
        );
      }
    } else {
      const primary = pickPrimaryAccount(accounts, null);
      const email = `${String(primary.loginid).toLowerCase()}@deriv.local`;
      const exists = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
      if (exists) {
        throw new DerivOAuthError(
          'A local profile already uses this Deriv login. Sign in with that email to link OAuth.',
          { status: 409, code: 'oauth_local_profile_exists' },
        );
      }

      const id = uid('usr');
      const ts = now();
      db.prepare('INSERT INTO users (id,name,email,password_hash,role,status,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(id, `Deriv ${primary.loginid}`, email, hashPassword(uid('deriv')), 'user', 'active', ts, ts);
      db.prepare('INSERT INTO wallets (user_id,balance,currency,updated_at) VALUES (?,?,?,?)')
        .run(id, 10000, 'USD', ts);
      linkedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    }

    const existingConnection = db.prepare('SELECT loginid FROM deriv_connections WHERE user_id = ?').get(linkedUser.id);
    const saved = saveOAuthConnection(linkedUser.id, {
      accounts,
      token,
      preferredLoginid: existingConnection?.loginid || null,
    });
    balanceStreamManager.closeUser(linkedUser.id);
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now(), linkedUser.id);

    if (!existingConnection) {
      notify(
        linkedUser.id,
        'Deriv account connected with OAuth',
        `Authorized ${saved.loginid} with read-only access to ${accounts.length} Deriv account${accounts.length === 1 ? '' : 's'}. Trading in this workspace remains paper-only.`,
        'success',
      );
    }
    audit(linkedUser.id, 'deriv.oauth_connect', {
      loginid: saved.loginid,
      accounts: accounts.length,
      scopes: token.scopes,
    }, req.ip);

    setSessionCookie(res, linkedUser);
    clearStateCookie(res);
    return res.json(sessionPayload(linkedUser));
  } catch (err) {
    clearStateCookie(res);
    return errorResponse(res, err);
  }
});

export default router;
