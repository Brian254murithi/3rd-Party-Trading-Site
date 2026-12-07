import { config } from './config.js';

const DERIV_WS = `wss://ws.derivws.com/websockets/v3?app_id=${config.derivAppId}`;

/**
 * Authorize a Deriv API token over the official public WebSocket API.
 * The token is used only for this request and, when the caller chooses to
 * persist the connection, is encrypted at rest. No order is placed here.
 */
export function authorizeDerivToken(token, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (!token || typeof token !== 'string' || token.length < 8) {
      reject(new Error('Enter a valid Deriv API token.'));
      return;
    }
    let settled = false;
    let ws;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws?.close(); } catch { /* ignore */ }
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('Deriv did not respond in time. Check your connection and token permissions.')), timeoutMs);
    try {
      ws = new WebSocket(DERIV_WS);
    } catch (err) {
      finish(reject, err);
      return;
    }
    ws.onopen = () => {
      ws.send(JSON.stringify({ authorize: token }));
    };
    ws.onmessage = (event) => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.error) {
        finish(reject, new Error(data.error.message || 'Deriv rejected this token.'));
        return;
      }
      if (data.msg_type === 'authorize' && data.authorize) {
        const a = data.authorize;
        finish(resolve, {
          loginid: a.loginid,
          currency: a.currency,
          balance: Number(a.balance),
          is_virtual: !!a.is_virtual,
          email: a.email || null,
          country: a.country || null,
          scopes: a.scopes || [],
        });
      }
    };
    ws.onerror = () => finish(reject, new Error('Could not reach Deriv. Check your connection.'));
    ws.onclose = () => {
      if (!settled) finish(reject, new Error('Deriv closed the connection before authorizing.'));
    };
  });
}

function patError(message, { status = 400, code = 'pat_error' } = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizePatAccount(raw) {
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

/**
 * Authorize a new Deriv Personal Access Token (PAT) against the REST API.
 * PATs require the Deriv-App-ID header. The token is used only for this
 * request and is encrypted by the caller before being stored.
 */
export async function authorizeDerivPatToken(token, appId = config.derivPatAppId, timeoutMs = 15000) {
  if (!token || typeof token !== 'string' || !token.startsWith('pat_')) {
    throw patError('Enter a valid Deriv Personal Access Token (it starts with "pat_").', {
      code: 'pat_invalid_format',
    });
  }

  const resolvedAppId = String(appId || '').trim();
  if (!resolvedAppId) {
    throw patError(
      'A Deriv App ID is required for a Personal Access Token. Enter the App ID that issued the token or set DERIV_PAT_APP_ID.',
      { code: 'pat_app_id_required' },
    );
  }

  const endpoint = `${config.derivOAuth.apiBaseUrl.replace(/\/$/, '')}/trading/v1/options/accounts`;
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Deriv-App-ID': resolvedAppId,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw patError('Deriv did not respond in time. Try again.', { status: 504, code: 'pat_timeout' });
    }
    throw patError('Could not reach Deriv. Check the network connection and try again.', {
      status: 502,
      code: 'pat_unavailable',
    });
  }

  let body = null;
  try { body = await response.json(); } catch { body = null; }
  const providerMessage = typeof body?.errors?.[0]?.message === 'string' ? body.errors[0].message : '';

  if (response.status === 401) {
    if (/app-id header/i.test(providerMessage)) {
      throw patError('Deriv requires a Deriv-App-ID header for PAT connections.', {
        code: 'pat_app_id_required',
      });
    }
    if (/invalid application/i.test(providerMessage)) {
      throw patError(
        'Deriv rejected the App ID associated with this PAT. Enter the App ID that issued the token.',
        { code: 'pat_app_id_invalid' },
      );
    }
    throw patError('Deriv rejected this Personal Access Token. It may be invalid, expired or revoked.', {
      status: 401,
      code: 'pat_invalid_token',
    });
  }
  if (response.status === 403) {
    throw patError('This PAT does not include the trade scope required to read Options accounts.', {
      status: 403,
      code: 'pat_insufficient_scope',
    });
  }
  if (!response.ok) {
    throw patError(`Deriv account lookup failed (HTTP ${response.status}). Try again later.`, {
      status: 502,
      code: 'pat_account_lookup_failed',
    });
  }

  const candidates = Array.isArray(body?.data)
    ? body.data
    : Array.isArray(body)
      ? body
      : Array.isArray(body?.accounts)
        ? body.accounts
        : [];
  const accounts = candidates.map(normalizePatAccount).filter(Boolean);
  if (accounts.length === 0) {
    throw patError('Deriv did not return any Options accounts for this PAT.', {
      code: 'pat_no_accounts',
    });
  }

  const sorted = [...accounts].sort((a, b) => (
    Number(b.is_virtual) - Number(a.is_virtual)
    || Number(b.status === 'active') - Number(a.status === 'active')
    || a.loginid.localeCompare(b.loginid)
  ));
  const primary = sorted.find((account) => account.is_virtual) || sorted[0];

  return {
    ...primary,
    accounts: sorted,
    appId: resolvedAppId,
    scopes: [],
  };
}

export const payouts = {
  CALL: 0.95, PUT: 0.95, RISE: 0.95, FALL: 0.95,
  DIGITOVER: 0.95, DIGITUNDER: 0.95, DIGITEVEN: 0.95, DIGITODD: 0.95,
  DIGITMATCH: 7.5, DIGITDIFF: 0.16,
  ACCU: 0.05,
};

export const contractLabels = {
  CALL: 'Rise', PUT: 'Fall', RISE: 'Rise', FALL: 'Fall',
  DIGITOVER: 'Digit Over', DIGITUNDER: 'Digit Under', DIGITMATCH: 'Matches',
  DIGITDIFF: 'Differs', DIGITEVEN: 'Even', DIGITODD: 'Odd',
  ACCU: 'Accumulator', AVIATOR: 'Aviator',
};
