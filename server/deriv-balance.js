import { config, decryptSecret } from './config.js';
import { db, now } from './db.js';
import {
  DerivOAuthError,
  connectionView,
  markOAuthStatus,
  updateAccountBalance,
} from './deriv-oauth.js';

const LEGACY_WS = `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(config.derivAppId)}`;
const FATAL_CODES = new Set([
  'not_connected',
  'authorization_revoked',
  'oauth_token_expired',
  'oauth_insufficient_scope',
  'pat_insufficient_scope',
  'pat_app_id_required',
  'pat_app_id_invalid',
  'balance_account_not_found',
  'balance_target_invalid',
  'balance_stream_url_invalid',
]);

function balanceError(message, { status = 502, code = 'balance_stream_failed', cause } = {}) {
  return new DerivOAuthError(message, { status, code, cause });
}

function validateSocketUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    const testLocal = config.nodeEnv === 'test' && ['ws:', 'wss:'].includes(url.protocol);
    if (url.protocol !== 'wss:' && !testLocal) return null;
    const host = url.hostname.toLowerCase();
    const allowed = host === 'derivws.com'
      || host.endsWith('.derivws.com')
      || (config.nodeEnv === 'test' && ['127.0.0.1', 'localhost'].includes(host));
    return allowed ? url.toString() : null;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url, options = {}) {
  try {
    return await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(config.derivOAuth.timeoutMs),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw balanceError('Deriv did not respond in time while opening the balance stream.', {
        status: 504,
        code: 'balance_timeout',
        cause: err,
      });
    }
    throw balanceError('Could not reach Deriv to open the balance stream.', {
      status: 502,
      code: 'balance_unavailable',
      cause: err,
    });
  }
}

/**
 * Ask Deriv for a one-time WebSocket target for one authorized account.
 * OAuth/PAT connections use the documented OTP endpoint; legacy tokens keep
 * the old authorize-on-connect path so existing local data remains readable.
 */
export async function fetchBalanceSocketUrl(row, loginid) {
  if (!row) {
    throw balanceError('No Deriv account is connected.', { status: 404, code: 'not_connected' });
  }
  if (!loginid || typeof loginid !== 'string' || loginid.length > 64) {
    throw balanceError('A valid Deriv account identifier is required.', { status: 400, code: 'balance_account_invalid' });
  }

  const token = decryptSecret(row.token_enc);
  if (!token) {
    throw balanceError('The stored Deriv authorization could not be read. Reconnect your account.', {
      status: 401,
      code: 'authorization_revoked',
    });
  }

  if (row.provider === 'api_token') {
    return { url: LEGACY_WS, mode: 'authorize', token };
  }

  if (row.provider !== 'oauth2' && row.provider !== 'pat') {
    throw balanceError('This Deriv connection cannot open a live balance stream.', {
      status: 400,
      code: 'balance_target_invalid',
    });
  }

  if (row.oauth_status === 'revoked') {
    throw balanceError('Deriv authorization was revoked. Reconnect your Deriv account.', {
      status: 401,
      code: 'authorization_revoked',
    });
  }
  if (row.oauth_status === 'expired') {
    throw balanceError('Deriv authorization expired. Reconnect your Deriv account.', {
      status: 401,
      code: 'oauth_token_expired',
    });
  }
  if (row.token_expires_at && Date.parse(row.token_expires_at) <= Date.now()) {
    throw balanceError('Deriv authorization expired. Reconnect your Deriv account.', {
      status: 401,
      code: 'oauth_token_expired',
    });
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (row.provider === 'pat') {
    const appId = String(row.pat_app_id || config.derivPatAppId || '').trim();
    if (!appId) {
      throw balanceError(
        'A Deriv App ID is required to open a Personal Access Token balance stream.',
        { status: 400, code: 'pat_app_id_required' },
      );
    }
    headers['Deriv-App-ID'] = appId;
  }

  const endpoint = `${config.derivOAuth.apiBaseUrl.replace(/\/$/, '')}/trading/v1/options/accounts/${encodeURIComponent(loginid)}/otp`;
  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers,
  });

  let body = null;
  try { body = await response.json(); } catch { body = null; }
  const providerMessage = typeof body?.errors?.[0]?.message === 'string'
    ? body.errors[0].message
    : '';

  if (response.status === 401) {
    if (row.provider === 'pat' && /invalid application/i.test(providerMessage)) {
      throw balanceError('Deriv rejected the App ID associated with this Personal Access Token.', {
        status: 400,
        code: 'pat_app_id_invalid',
      });
    }
    throw balanceError('Deriv authorization is no longer valid. Reconnect your account.', {
      status: 401,
      code: 'authorization_revoked',
    });
  }
  if (response.status === 403) {
    throw balanceError(
      row.provider === 'pat'
        ? 'This Personal Access Token does not include the trade scope required for a balance stream.'
        : 'This Deriv authorization does not include the trade scope required for a balance stream.',
      { status: 403, code: row.provider === 'pat' ? 'pat_insufficient_scope' : 'oauth_insufficient_scope' },
    );
  }
  if (response.status === 404) {
    throw balanceError('Deriv could not find this authorized account for a balance stream.', {
      status: 404,
      code: 'balance_account_not_found',
    });
  }
  if (response.status === 400) {
    throw balanceError('Deriv could not open a balance stream for this account.', {
      status: 400,
      code: 'balance_target_invalid',
    });
  }
  if (!response.ok) {
    throw balanceError(`Deriv could not open the balance stream (HTTP ${response.status}).`, {
      status: 502,
      code: 'balance_otp_failed',
    });
  }

  const socketUrl = body?.data?.url || body?.url;
  const safeUrl = validateSocketUrl(socketUrl);
  if (!safeUrl) {
    throw balanceError('Deriv returned an invalid WebSocket target for the balance stream.', {
      status: 502,
      code: 'balance_stream_url_invalid',
    });
  }

  return { url: safeUrl, mode: 'otp' };
}

async function loadBalanceSocketTarget(userId, loginid) {
  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(userId);
  const view = connectionView(row);
  if (!view) {
    throw balanceError('No Deriv account is connected.', { status: 404, code: 'not_connected' });
  }
  if (!view.accounts.some((account) => account.loginid === loginid)) {
    throw balanceError('That Deriv account is not part of this authorization.', {
      status: 404,
      code: 'balance_account_not_found',
    });
  }
  return fetchBalanceSocketUrl(row, loginid);
}

function providerCode(data) {
  return String(data?.code || data?.error?.code || '').trim();
}

function providerMessage(data) {
  const message = data?.message || data?.error?.message;
  return typeof message === 'string' && message.length <= 300
    ? message
    : 'Deriv closed or rejected the balance subscription.';
}

function providerErrorIsFatal(data) {
  const code = providerCode(data);
  if (code) {
    return /Authorization|Token|Scope|AppID|Application/i.test(code);
  }
  return /login|authoriz|token|scope|app.?id/i.test(providerMessage(data));
}

function applyFatalStatus(userId, code) {
  if (code === 'authorization_revoked') {
    markOAuthStatus(userId, 'revoked', { clearToken: true });
  } else if (code === 'oauth_token_expired') {
    markOAuthStatus(userId, 'expired', { clearToken: true });
  } else if (code === 'oauth_insufficient_scope' || code === 'pat_insufficient_scope') {
    markOAuthStatus(userId, 'insufficient_scope');
  }
}

export class DerivBalanceStreamManager {
  constructor({
    fetchTarget = loadBalanceSocketTarget,
    WebSocketImpl = globalThis.WebSocket,
    retryBaseMs = 1_200,
    retryMaxMs = 30_000,
    connectTimeoutMs = 15_000,
  } = {}) {
    this.fetchTarget = fetchTarget;
    this.WebSocketImpl = WebSocketImpl;
    this.retryBaseMs = retryBaseMs;
    this.retryMaxMs = retryMaxMs;
    this.connectTimeoutMs = connectTimeoutMs;
    this.entries = new Map();
  }

  get size() {
    return this.entries.size;
  }

  subscribe({ userId, loginid, send, close }) {
    if (!userId || !loginid || typeof send !== 'function') {
      throw new Error('A user, Deriv account and stream writer are required.');
    }

    const key = `${userId}:${loginid}`;
    let entry = this.entries.get(key);
    const newEntry = !entry;
    if (!entry) {
      entry = {
        key,
        userId,
        loginid,
        clients: new Set(),
        socket: null,
        retryTimer: null,
        timeout: null,
        retries: 0,
        reqId: 1,
        subscriptionId: null,
        status: 'connecting',
        lastError: null,
        closed: false,
        manualClose: false,
      };
      this.entries.set(key, entry);
    }

    const client = { send, close: typeof close === 'function' ? close : null };
    entry.clients.add(client);
    this.broadcast(entry, 'status', this.statusPayload(entry));

    if (newEntry) {
      this.open(entry).catch((err) => this.handleFailure(entry, err));
    }

    return () => {
      entry.clients.delete(client);
      if (entry.clients.size === 0) this.destroy(entry);
    };
  }

  closeAll() {
    for (const entry of [...this.entries.values()]) this.destroy(entry);
  }

  closeUser(userId, message = 'The Deriv connection changed. Reconnecting the live balance stream.') {
    for (const entry of [...this.entries.values()]) {
      if (entry.userId !== userId) continue;
      for (const client of [...entry.clients]) {
        try {
          client.send('status', { status: 'disconnected', loginid: entry.loginid, error: null, message });
        } catch { /* the browser may already be gone */ }
        try { client.close?.(); } catch { /* already closed */ }
      }
      entry.clients.clear();
      this.destroy(entry);
    }
  }

  statusPayload(entry) {
    return {
      status: entry.status,
      loginid: entry.loginid,
      error: entry.lastError,
    };
  }

  broadcast(entry, event, data) {
    for (const client of [...entry.clients]) {
      try {
        client.send(event, data);
      } catch {
        entry.clients.delete(client);
      }
    }
    if (entry.clients.size === 0 && !entry.closed) this.destroy(entry);
  }

  clearTimer(entry) {
    if (entry.timeout) {
      clearTimeout(entry.timeout);
      entry.timeout = null;
    }
  }

  closeSocket(entry) {
    this.clearTimer(entry);
    const socket = entry.socket;
    entry.socket = null;
    if (!socket) return;
    if (entry.subscriptionId) {
      try { socket.send(JSON.stringify({ forget: entry.subscriptionId })); } catch { /* socket may already be closed */ }
    }
    try { socket.close(); } catch { /* already closed */ }
  }

  destroy(entry) {
    if (entry.closed) return;
    entry.closed = true;
    entry.manualClose = true;
    if (entry.retryTimer) {
      clearTimeout(entry.retryTimer);
      entry.retryTimer = null;
    }
    this.closeSocket(entry);
    this.entries.delete(entry.key);
  }

  sendBalanceRequest(entry) {
    const socket = entry.socket;
    if (!socket) return;
    const reqId = entry.reqId++;
    try {
      socket.send(JSON.stringify({ balance: 1, subscribe: 1, req_id: reqId }));
    } catch {
      this.handleFailure(entry, balanceError('Could not subscribe to the Deriv balance stream.', {
        code: 'balance_subscribe_failed',
      }));
    }
  }

  async open(entry) {
    if (entry.closed || entry.clients.size === 0) return;
    this.closeSocket(entry);
    entry.status = 'connecting';
    entry.lastError = null;
    this.broadcast(entry, 'status', this.statusPayload(entry));

    let target;
    try {
      target = await this.fetchTarget(entry.userId, entry.loginid);
    } catch (err) {
      this.handleFailure(entry, err);
      return;
    }
    if (entry.closed || entry.clients.size === 0) return;

    let socket;
    try {
      socket = new this.WebSocketImpl(target.url);
    } catch (err) {
      this.handleFailure(entry, balanceError('Could not open the Deriv balance connection.', {
        code: 'balance_socket_failed',
        cause: err,
      }));
      return;
    }

    entry.socket = socket;
    entry.manualClose = false;
    entry.timeout = setTimeout(() => {
      if (entry.socket === socket) {
        this.closeSocket(entry);
        this.handleFailure(entry, balanceError('Deriv did not confirm the balance subscription in time.', {
          status: 504,
          code: 'balance_subscribe_timeout',
        }));
      }
    }, this.connectTimeoutMs);
    entry.timeout.unref?.();

    socket.onopen = () => {
      if (entry.socket !== socket) return;
      try {
        if (target.mode === 'authorize') {
          socket.send(JSON.stringify({ authorize: target.token }));
        } else {
          this.sendBalanceRequest(entry);
        }
      } catch {
        this.handleFailure(entry, balanceError('Could not authenticate the Deriv balance connection.', {
          code: 'balance_socket_failed',
        }));
      }
    };

    socket.onmessage = (event) => {
      if (entry.socket !== socket) return;
      let data;
      try { data = JSON.parse(event.data); } catch { return; }

      if (data?.error) {
        this.handleProviderError(entry, data);
        return;
      }

      if (data?.msg_type === 'authorize' && data.authorize) {
        this.sendBalanceRequest(entry);
        return;
      }

      if (data?.msg_type === 'balance' && data.balance) {
        this.handleBalance(entry, data);
      }
    };

    socket.onerror = () => {
      if (entry.socket === socket && !entry.closed) {
        entry.lastError = 'The Deriv balance connection reported an error.';
      }
    };

    socket.onclose = () => {
      if (entry.socket !== socket) return;
      entry.socket = null;
      this.clearTimer(entry);
      if (entry.closed || entry.status === 'error' || entry.manualClose) return;
      this.scheduleReconnect(entry, 'Deriv closed the balance connection.');
    };
  }

  handleBalance(entry, data) {
    const raw = data.balance;
    const loginid = String(raw.loginid || entry.loginid);
    if (loginid !== entry.loginid) return;
    const balance = Number(raw.balance);
    if (!Number.isFinite(balance)) return;
    const currency = typeof raw.currency === 'string' ? raw.currency.toUpperCase().slice(0, 10) : null;

    if (data.subscription?.id) entry.subscriptionId = String(data.subscription.id);
    const result = updateAccountBalance(entry.userId, loginid, balance, currency);
    if (!result) {
      this.handleFailure(entry, balanceError('The authorized Deriv account is no longer available.', {
        status: 404,
        code: 'balance_account_not_found',
      }));
      return;
    }

    this.clearTimer(entry);
    entry.retries = 0;
    entry.status = 'live';
    entry.lastError = null;
    this.broadcast(entry, 'balance', {
      loginid,
      balance,
      currency: currency || result.account.currency,
      synced_at: result.synced_at || now(),
      selected: result.selected,
    });
    this.broadcast(entry, 'status', this.statusPayload(entry));
  }

  handleProviderError(entry, data) {
    const code = providerCode(data) || 'balance_provider_error';
    const message = providerMessage(data);
    if (providerErrorIsFatal(data)) {
      const safeCode = /Scope/i.test(code) || /scope/i.test(message)
        ? 'oauth_insufficient_scope'
        : /expired/i.test(message)
          ? 'oauth_token_expired'
          : 'authorization_revoked';
      applyFatalStatus(entry.userId, safeCode);
      entry.status = 'error';
      entry.lastError = message;
      this.broadcast(entry, 'stream-error', { code: safeCode, message, fatal: true });
      this.broadcast(entry, 'status', this.statusPayload(entry));
      this.closeSocket(entry);
      return;
    }
    this.closeSocket(entry);
    this.scheduleReconnect(entry, message);
  }

  handleFailure(entry, err) {
    const code = err?.code || 'balance_stream_failed';
    const message = err?.message || 'The Deriv balance stream is unavailable.';
    if (FATAL_CODES.has(code)) {
      applyFatalStatus(entry.userId, code);
      entry.status = 'error';
      entry.lastError = message;
      this.broadcast(entry, 'stream-error', { code, message, fatal: true });
      this.broadcast(entry, 'status', this.statusPayload(entry));
      this.closeSocket(entry);
      return;
    }
    this.scheduleReconnect(entry, message);
  }

  scheduleReconnect(entry, message) {
    if (entry.closed || entry.clients.size === 0 || entry.retryTimer) return;
    entry.retries += 1;
    entry.status = 'reconnecting';
    entry.lastError = message || 'The Deriv balance stream disconnected.';
    const delay = Math.min(
      this.retryMaxMs,
      this.retryBaseMs * (2 ** Math.min(entry.retries - 1, 5)),
    ) + Math.floor(Math.random() * 250);
    this.broadcast(entry, 'status', {
      ...this.statusPayload(entry),
      retry_in_ms: delay,
    });
    entry.retryTimer = setTimeout(() => {
      entry.retryTimer = null;
      this.open(entry).catch((err) => this.handleFailure(entry, err));
    }, delay);
    entry.retryTimer.unref?.();
  }
}

export const balanceStreamManager = new DerivBalanceStreamManager();
