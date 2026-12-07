import crypto from 'node:crypto';
import { config, decryptSecret, encryptSecret } from './config.js';
import { db, now } from './db.js';

const PROVIDER = 'oauth2';

export class DerivOAuthError extends Error {
  constructor(message, { status = 400, code = 'oauth_error', cause } = {}) {
    super(message);
    this.name = 'DerivOAuthError';
    this.status = status;
    this.code = code;
    if (cause) this.cause = cause;
  }
}

export function oauthConfigured() {
  const { clientId, redirectUri, authUrl, tokenUrl, apiBaseUrl } = config.derivOAuth;
  return Boolean(clientId && redirectUri && authUrl && tokenUrl && apiBaseUrl);
}

export function oauthConfigurationStatus() {
  const { clientId, redirectUri, scope, authUrl, tokenUrl, apiBaseUrl } = config.derivOAuth;
  const missing = [];
  if (!clientId) missing.push('DERIV_OAUTH_CLIENT_ID');
  if (!redirectUri) missing.push('DERIV_OAUTH_REDIRECT_URI');
  if (!authUrl) missing.push('DERIV_OAUTH_AUTH_URL');
  if (!tokenUrl) missing.push('DERIV_OAUTH_TOKEN_URL');
  if (!apiBaseUrl) missing.push('DERIV_API_BASE_URL');

  return {
    provider: 'deriv-oauth2-pkce',
    configured: missing.length === 0,
    missing,
    redirect_uri: redirectUri || null,
    scope,
    authorization_endpoint: authUrl || null,
    token_endpoint: tokenUrl || null,
    api_base_url: apiBaseUrl || null,
    revocation_configured: Boolean(config.derivOAuth.revocationUrl),
    execution_mode: 'paper',
    live_trading_enabled: false,
  };
}

export function timingSafeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function createOAuthRequest(userId = null) {
  if (!oauthConfigured()) {
    throw new DerivOAuthError(
      'Deriv OAuth is not configured on this server. Set DERIV_OAUTH_CLIENT_ID and DERIV_OAUTH_REDIRECT_URI.',
      { status: 503, code: 'oauth_not_configured' },
    );
  }

  const state = crypto.randomBytes(32).toString('hex');
  const codeVerifier = crypto.randomBytes(64).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const createdAt = now();
  const expiresAt = new Date(Date.now() + config.derivOAuth.stateTtlMs).toISOString();

  db.prepare('DELETE FROM deriv_oauth_states WHERE expires_at < ?').run(createdAt);
  db.prepare(`
    INSERT INTO deriv_oauth_states
      (state, user_id, code_verifier_enc, redirect_uri, scope, created_at, expires_at, used_at)
    VALUES (?,?,?,?,?,?,?,NULL)
  `).run(
    state,
    userId || null,
    encryptSecret(codeVerifier),
    config.derivOAuth.redirectUri,
    config.derivOAuth.scope,
    createdAt,
    expiresAt,
  );

  const url = new URL(config.derivOAuth.authUrl);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.derivOAuth.clientId);
  url.searchParams.set('redirect_uri', config.derivOAuth.redirectUri);
  url.searchParams.set('scope', config.derivOAuth.scope);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');

  return {
    url: url.toString(),
    state,
    codeChallenge,
    ttlMs: config.derivOAuth.stateTtlMs,
  };
}

export function getOAuthState(state) {
  if (!state || typeof state !== 'string' || state.length > 256) return null;
  return db.prepare('SELECT * FROM deriv_oauth_states WHERE state = ?').get(state) || null;
}

export function markOAuthStateUsed(state) {
  const result = db.prepare(`
    UPDATE deriv_oauth_states
    SET used_at = ?, code_verifier_enc = ''
    WHERE state = ? AND used_at IS NULL
  `).run(now(), state);
  return Number(result.changes) > 0;
}

function providerErrorFromTokenResponse(response, body) {
  const providerCode = typeof body?.error === 'string' ? body.error : '';
  if (providerCode === 'invalid_grant') {
    return new DerivOAuthError(
      'The Deriv authorization code is invalid, expired, or already used. Start the connection again.',
      { status: 400, code: 'invalid_authorization_code' },
    );
  }
  if (providerCode === 'invalid_client') {
    return new DerivOAuthError(
      'Deriv rejected the OAuth client configuration. Check the server credentials and registered redirect URI.',
      { status: 502, code: 'oauth_client_rejected' },
    );
  }
  if (providerCode === 'invalid_scope') {
    return new DerivOAuthError(
      'Deriv rejected the requested OAuth scope. Check the scopes enabled on the registered app.',
      { status: 400, code: 'oauth_scope_rejected' },
    );
  }
  return new DerivOAuthError(
    `Deriv could not complete the token exchange${response.status ? ` (HTTP ${response.status})` : ''}. Try again.`,
    { status: 502, code: 'oauth_token_exchange_failed' },
  );
}

async function fetchWithTimeout(url, options = {}) {
  try {
    return await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(config.derivOAuth.timeoutMs),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new DerivOAuthError(
        'Deriv did not respond in time. Check the network connection and try again.',
        { status: 504, code: 'oauth_timeout', cause: err },
      );
    }
    throw new DerivOAuthError(
      'Could not reach Deriv. Check the network connection and try again.',
      { status: 502, code: 'oauth_unavailable', cause: err },
    );
  }
}

export async function exchangeAuthorizationCode({ code, stateRow }) {
  if (!stateRow) {
    throw new DerivOAuthError('OAuth state is missing or invalid.', { status: 400, code: 'oauth_state_invalid' });
  }
  if (!code || typeof code !== 'string' || code.length > 4096) {
    throw new DerivOAuthError('The OAuth authorization code is missing.', { status: 400, code: 'oauth_code_missing' });
  }

  const codeVerifier = decryptSecret(stateRow.code_verifier_enc);
  if (!codeVerifier) {
    throw new DerivOAuthError(
      'The stored PKCE verifier could not be read. Start the Deriv connection again.',
      { status: 400, code: 'oauth_state_corrupt' },
    );
  }

  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.derivOAuth.clientId,
    code,
    code_verifier: codeVerifier,
    redirect_uri: stateRow.redirect_uri,
  });
  if (config.derivOAuth.clientSecret) form.set('client_secret', config.derivOAuth.clientSecret);

  const response = await fetchWithTimeout(config.derivOAuth.tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });

  let body = null;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) throw providerErrorFromTokenResponse(response, body);

  const accessToken = typeof body?.access_token === 'string' ? body.access_token : '';
  const expiresIn = Number(body?.expires_in);
  if (accessToken.length < 8 || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new DerivOAuthError(
      'Deriv returned an incomplete token response. Start the connection again.',
      { status: 502, code: 'oauth_token_response_invalid' },
    );
  }

  const responseScope = typeof body?.scope === 'string' ? body.scope.trim() : '';
  const scopes = (responseScope || stateRow.scope || '')
    .split(/\s+/)
    .filter(Boolean);

  return {
    accessToken,
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
    expiresIn,
    scopes,
  };
}

export async function revokeRemoteToken(accessToken) {
  if (!accessToken || !config.derivOAuth.revocationUrl) return false;
  const form = new URLSearchParams({
    token: accessToken,
    token_type_hint: 'access_token',
    client_id: config.derivOAuth.clientId,
  });
  if (config.derivOAuth.clientSecret) form.set('client_secret', config.derivOAuth.clientSecret);

  try {
    const response = await fetchWithTimeout(config.derivOAuth.revocationUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function normalizeAccount(raw) {
  const loginid = String(raw?.account_id || raw?.loginid || '').trim();
  if (!loginid) return null;
  const accountType = String(raw?.account_type || '').toLowerCase();
  const rawBalance = typeof raw?.balance === 'string' ? raw.balance.replace(/,/g, '') : raw?.balance;
  return {
    loginid,
    currency: String(raw?.currency || 'USD').toUpperCase(),
    balance: Number.isFinite(Number(rawBalance)) ? Number(rawBalance) : 0,
    is_virtual: accountType ? accountType === 'demo' || accountType === 'virtual' : !!raw?.is_virtual,
    account_type: accountType || (raw?.is_virtual ? 'demo' : 'real'),
    status: String(raw?.status || 'active').toLowerCase(),
    group: raw?.group ? String(raw.group) : null,
  };
}

export async function fetchOptionsAccounts(accessToken) {
  const endpoint = `${config.derivOAuth.apiBaseUrl.replace(/\/$/, '')}/trading/v1/options/accounts`;
  const response = await fetchWithTimeout(endpoint, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  if (response.status === 401) {
    throw new DerivOAuthError(
      'Deriv authorization is no longer valid (expired or revoked). Reconnect your Deriv account.',
      { status: 401, code: 'authorization_revoked' },
    );
  }
  if (response.status === 403) {
    throw new DerivOAuthError(
      'This Deriv authorization does not include the trade scope required to read Options accounts.',
      { status: 403, code: 'oauth_insufficient_scope' },
    );
  }
  if (!response.ok) {
    throw new DerivOAuthError(
      `Deriv account lookup failed (HTTP ${response.status}). Try again later.`,
      { status: 502, code: 'oauth_account_lookup_failed' },
    );
  }

  let body = null;
  try { body = await response.json(); } catch { body = null; }
  const candidates = Array.isArray(body?.data)
    ? body.data
    : Array.isArray(body)
      ? body
      : Array.isArray(body?.accounts)
        ? body.accounts
        : [];
  const accounts = candidates.map(normalizeAccount).filter(Boolean);
  if (accounts.length === 0) {
    throw new DerivOAuthError(
      'Deriv did not return any Options accounts for this authorization.',
      { status: 400, code: 'oauth_no_accounts' },
    );
  }
  return accounts;
}

export function sortAccounts(accounts) {
  return [...accounts].sort((a, b) => (
    Number(b.is_virtual) - Number(a.is_virtual)
    || Number(b.status === 'active') - Number(a.status === 'active')
    || a.loginid.localeCompare(b.loginid)
  ));
}

export function pickPrimaryAccount(accounts, preferredLoginid = null) {
  const sorted = sortAccounts(accounts);
  return sorted.find((account) => account.loginid === preferredLoginid)
    || sorted.find((account) => account.is_virtual)
    || sorted[0];
}

export function saveOAuthConnection(userId, { accounts, token, preferredLoginid = null }) {
  const sorted = sortAccounts(accounts);
  const primary = pickPrimaryAccount(sorted, preferredLoginid);
  const ts = now();
  const existing = db.prepare('SELECT user_id, connected_at FROM deriv_connections WHERE user_id = ?').get(userId);
  const encryptedToken = encryptSecret(token.accessToken);
  const encryptedAccounts = encryptSecret(JSON.stringify(sorted));
  const scopes = JSON.stringify(token.scopes || []);

  if (existing) {
    db.prepare(`
      UPDATE deriv_connections SET
        loginid=?, currency=?, balance=?, is_virtual=?, token_enc=?, provider=?,
        oauth_status='active', token_expires_at=?, scopes=?, accounts_enc=?,
        last_verified_at=?, revoked_at=NULL, updated_at=?
      WHERE user_id=?
    `).run(
      primary.loginid,
      primary.currency,
      primary.balance,
      primary.is_virtual ? 1 : 0,
      encryptedToken,
      PROVIDER,
      token.expiresAt,
      scopes,
      encryptedAccounts,
      ts,
      ts,
      userId,
    );
  } else {
    db.prepare(`
      INSERT INTO deriv_connections
        (user_id, loginid, currency, balance, is_virtual, token_enc, provider,
         oauth_status, token_expires_at, scopes, accounts_enc, last_verified_at,
         revoked_at, connected_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL,?,?)
    `).run(
      userId,
      primary.loginid,
      primary.currency,
      primary.balance,
      primary.is_virtual ? 1 : 0,
      encryptedToken,
      PROVIDER,
      'active',
      token.expiresAt,
      scopes,
      encryptedAccounts,
      ts,
      ts,
      ts,
    );
  }

  return db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(userId);
}

export function markOAuthStatus(userId, status, { clearToken = false } = {}) {
  const ts = now();
  const revokedAt = status === 'revoked' ? ts : null;
  if (clearToken) {
    db.prepare(`
      UPDATE deriv_connections
      SET oauth_status=?, token_enc='', revoked_at=?, updated_at=?
      WHERE user_id=?
    `).run(status, revokedAt, ts, userId);
  } else {
    db.prepare('UPDATE deriv_connections SET oauth_status=?, revoked_at=?, updated_at=? WHERE user_id=?')
      .run(status, revokedAt, ts, userId);
  }
}

export async function refreshOAuthConnection(userId) {
  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(userId);
  if (!row) throw new DerivOAuthError('No Deriv account connected.', { status: 404, code: 'not_connected' });
  if (row.provider !== PROVIDER) {
    throw new DerivOAuthError('This connection uses an API token, not OAuth.', { status: 400, code: 'not_oauth' });
  }
  if (row.oauth_status === 'revoked') {
    throw new DerivOAuthError('Deriv authorization was revoked. Reconnect your Deriv account.', { status: 401, code: 'authorization_revoked' });
  }
  if (row.oauth_status === 'expired') {
    throw new DerivOAuthError('Deriv authorization expired. Reconnect your Deriv account.', { status: 401, code: 'oauth_token_expired' });
  }
  if (row.token_expires_at && Date.parse(row.token_expires_at) <= Date.now()) {
    markOAuthStatus(userId, 'expired', { clearToken: true });
    throw new DerivOAuthError('Deriv authorization expired. Reconnect your Deriv account.', { status: 401, code: 'oauth_token_expired' });
  }

  const token = decryptSecret(row.token_enc);
  if (!token) {
    markOAuthStatus(userId, 'revoked', { clearToken: true });
    throw new DerivOAuthError('The stored Deriv authorization could not be read. Reconnect your account.', { status: 401, code: 'authorization_revoked' });
  }

  let accounts;
  try {
    accounts = await fetchOptionsAccounts(token);
  } catch (err) {
    if (err?.code === 'authorization_revoked') {
      markOAuthStatus(userId, 'revoked', { clearToken: true });
    } else if (err?.code === 'oauth_insufficient_scope') {
      markOAuthStatus(userId, 'insufficient_scope');
    }
    throw err;
  }

  const sorted = sortAccounts(accounts);
  const primary = pickPrimaryAccount(sorted, row.loginid);
  const ts = now();
  db.prepare(`
    UPDATE deriv_connections SET
      loginid=?, currency=?, balance=?, is_virtual=?, accounts_enc=?,
      oauth_status='active', revoked_at=NULL, last_verified_at=?, updated_at=?
    WHERE user_id=?
  `).run(
    primary.loginid,
    primary.currency,
    primary.balance,
    primary.is_virtual ? 1 : 0,
    encryptSecret(JSON.stringify(sorted)),
    ts,
    ts,
    userId,
  );

  return db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(userId);
}

export function findLinkedAccounts(accounts) {
  const loginids = accounts.map((account) => account.loginid);
  if (loginids.length === 0) return [];
  const placeholders = loginids.map(() => '?').join(',');
  return db.prepare(`SELECT * FROM deriv_connections WHERE loginid IN (${placeholders})`).all(...loginids);
}

export function parseAccounts(row) {
  if (row.accounts_enc) {
    const raw = decryptSecret(row.accounts_enc);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      } catch { /* fall through to the single-account view */ }
    }
  }
  return [{
    loginid: row.loginid,
    currency: row.currency,
    balance: Number(row.balance) || 0,
    is_virtual: !!row.is_virtual,
    account_type: row.is_virtual ? 'demo' : 'real',
    status: 'active',
    group: null,
  }];
}

/**
 * Apply a read-only balance update from the authenticated account stream.
 * Only the selected account changes the top-level balance; every account's
 * cached snapshot is kept current so switching remains instant and truthful.
 */
export function updateAccountBalance(userId, loginid, balance, currency = null) {
  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(userId);
  if (!row || !Number.isFinite(Number(balance))) return null;

  const accounts = parseAccounts(row).map((account) => (
    account.loginid === loginid
      ? { ...account, balance: Number(balance), currency: currency || account.currency }
      : account
  ));
  if (!accounts.some((account) => account.loginid === loginid)) return null;

  const selected = row.loginid === loginid;
  const ts = now();
  db.prepare(`
    UPDATE deriv_connections SET
      balance=?, currency=?, accounts_enc=?, last_verified_at=?, updated_at=?
    WHERE user_id=?
  `).run(
    selected ? Number(balance) : row.balance,
    selected && currency ? currency : row.currency,
    encryptSecret(JSON.stringify(accounts)),
    ts,
    ts,
    userId,
  );

  return {
    account: accounts.find((account) => account.loginid === loginid),
    selected,
    synced_at: ts,
  };
}

function parseScopes(row) {
  if (!row.scopes) return [];
  try {
    const parsed = JSON.parse(row.scopes);
    return Array.isArray(parsed) ? parsed.filter((scope) => typeof scope === 'string') : [];
  } catch {
    return String(row.scopes).split(/\s+/).filter(Boolean);
  }
}

export function connectionView(row) {
  if (!row) return null;
  const expiresAt = row.token_expires_at || null;
  const expired = Boolean(expiresAt && Date.parse(expiresAt) <= Date.now());
  let status = row.oauth_status || 'active';
  if (status === 'active' && expired) status = 'expired';
  const accounts = parseAccounts(row).map((account) => ({
    ...account,
    selected: account.loginid === row.loginid,
  }));

  return {
    provider: row.provider || 'api_token',
    loginid: row.loginid,
    currency: row.currency,
    balance: Number(row.balance) || 0,
    is_virtual: !!row.is_virtual,
    account_type: row.is_virtual ? 'demo' : 'real',
    connected_at: row.connected_at,
    updated_at: row.updated_at,
    status,
    expired,
    expires_at: expiresAt,
    scopes: parseScopes(row),
    accounts,
    account_count: accounts.length,
    selected: accounts.some((account) => account.selected),
    last_verified_at: row.last_verified_at || row.updated_at,
  };
}
