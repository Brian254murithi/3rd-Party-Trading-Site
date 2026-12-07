import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfp-oauth-test-'));
const mock = {
  tokenRequests: [],
  accountRequests: [],
  otpRequests: [],
  revokedTokens: [],
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

const mockServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');

  if (req.method === 'POST' && url.pathname === '/oauth2/token') {
    const body = Object.fromEntries(new URLSearchParams(await readBody(req)));
    mock.tokenRequests.push(body);
    if (body.code === 'bad-code') return sendJson(res, 400, { error: 'invalid_grant' });
    if (body.code === 'provider-failure') return sendJson(res, 503, { error: 'temporarily_unavailable' });
    return sendJson(res, 200, {
      access_token: `mock-access-${body.code}`,
      expires_in: 3600,
      token_type: 'Bearer',
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/trading/v1/options/accounts') {
    const authorization = req.headers.authorization || '';
    const appId = req.headers['deriv-app-id'] || null;
    const isPat = authorization.startsWith('Bearer pat_');
    mock.accountRequests.push({ authorization, appId });
    if (isPat && appId !== 'app_test_12345') {
      return sendJson(res, 401, { errors: [{ status: 401, message: 'Invalid application' }] });
    }
    if (authorization === 'Bearer mock-access-accounts-failure') {
      return sendJson(res, 503, { errors: [{ status: 503, code: 'ServiceUnavailable' }] });
    }
    if (authorization === 'Bearer mock-access-revoked' || authorization.includes('pat_mock_revoked_token')) {
      return sendJson(res, 401, { errors: [{ status: 401, code: 'Unauthorized', message: 'Invalid or expired token' }] });
    }
    if (authorization === 'Bearer mock-access-insufficient' || authorization.includes('pat_mock_insufficient_token')) {
      return sendJson(res, 403, { errors: [{ status: 403, code: 'AccessDenied' }] });
    }
    return sendJson(res, 200, {
      data: [
        {
          account_id: isPat ? 'VRTPAT900001' : 'VRTC900001',
          balance: '10000.00',
          currency: 'USD',
          group: 'demo',
          status: 'active',
          account_type: 'demo',
        },
        {
          account_id: isPat ? 'CRPAT900001' : 'CR900001',
          balance: '250.25',
          currency: 'USD',
          group: 'real',
          status: 'active',
          account_type: 'real',
        },
      ],
      meta: { endpoint: '/trading/v1/options/accounts', method: 'GET' },
    });
  }

  const otpMatch = url.pathname.match(/^\/api\/trading\/v1\/options\/accounts\/([^/]+)\/otp$/);
  if (req.method === 'POST' && otpMatch) {
    const authorization = req.headers.authorization || '';
    const appId = req.headers['deriv-app-id'] || null;
    mock.otpRequests.push({ authorization, appId, loginid: decodeURIComponent(otpMatch[1]) });
    if (authorization === 'Bearer mock-access-revoked' || authorization.includes('pat_mock_revoked_token')) {
      return sendJson(res, 401, { errors: [{ status: 401, code: 'Unauthorized', message: 'Invalid or expired token' }] });
    }
    if (authorization === 'Bearer mock-access-insufficient' || authorization.includes('pat_mock_insufficient_token')) {
      return sendJson(res, 403, { errors: [{ status: 403, code: 'AccessDenied' }] });
    }
    return sendJson(res, 200, {
      data: {
        url: `wss://api.derivws.com/trading/v1/options/ws/demo?otp=mock-otp-${encodeURIComponent(decodeURIComponent(otpMatch[1]))}`,
      },
      meta: { endpoint: '/trading/v1/options/accounts/:account_id/otp', method: 'POST' },
    });
  }

  if (req.method === 'POST' && url.pathname === '/oauth2/revoke') {
    const body = Object.fromEntries(new URLSearchParams(await readBody(req)));
    if (body.token) mock.revokedTokens.push(body.token);
    return sendJson(res, 200, {});
  }

  return sendJson(res, 404, { error: 'mock_not_found' });
});

await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
const mockPort = mockServer.address().port;
const mockOrigin = `http://127.0.0.1:${mockPort}`;

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmpDir, 'oauth.db');
process.env.JWT_SECRET = 'test-only-session-secret-oauth-1234567890';
process.env.TOKEN_ENCRYPTION_KEY = 'test-only-token-key-oauth-1234567890';
process.env.ADMIN_EMAIL = 'admin@digitflowpro.local';
process.env.ADMIN_PASSWORD = 'Admin12345!';
process.env.COOKIE_SECURE = 'false';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
process.env.DERIV_OAUTH_CLIENT_ID = 'app_test_12345';
process.env.DERIV_PAT_APP_ID = 'app_test_12345';
process.env.DERIV_OAUTH_CLIENT_SECRET = 'super-secret-for-test';
process.env.DERIV_OAUTH_REDIRECT_URI = 'http://localhost:5173/callback';
process.env.DERIV_OAUTH_SCOPE = 'trade';
process.env.DERIV_OAUTH_AUTH_URL = `${mockOrigin}/oauth2/auth`;
process.env.DERIV_OAUTH_TOKEN_URL = `${mockOrigin}/oauth2/token`;
process.env.DERIV_OAUTH_REVOCATION_URL = `${mockOrigin}/oauth2/revoke`;
process.env.DERIV_API_BASE_URL = `${mockOrigin}/api`;
process.env.DERIV_OAUTH_TIMEOUT_MS = '5000';

const { app } = await import('../app.js');
const { ensureSeed } = await import('../seed.js');
const { db } = await import('../db.js');
const { encryptSecret, decryptSecret } = await import('../config.js');
const { fetchBalanceSocketUrl, DerivBalanceStreamManager } = await import('../deriv-balance.js');

ensureSeed();

const state = {
  oauthAgent: request.agent(app),
  callbackAgent: request.agent(app),
  userId: null,
};

after(() => {
  try { db.close(); } catch { /* already closed */ }
  mockServer.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function begin(agent) {
  const res = await agent.get('/api/deriv/oauth/start').redirects(0).expect(302);
  const location = new URL(res.headers.location);
  return {
    response: res,
    location,
    state: location.searchParams.get('state'),
  };
}

test('OAuth status is public and never exposes the client secret', async () => {
  const res = await request(app).get('/api/deriv/oauth/status').expect(200);
  assert.equal(res.body.configured, true);
  assert.equal(res.body.provider, 'deriv-oauth2-pkce');
  assert.equal(res.body.scope, 'trade');
  assert.equal(res.body.redirect_uri, 'http://localhost:5173/callback');
  assert.equal(res.body.execution_mode, 'paper');
  assert.equal(res.body.live_trading_enabled, false);
  assert.equal(res.body.revocation_configured, true);
  assert.equal(JSON.stringify(res.body).includes('super-secret-for-test'), false);
});

test('OAuth start creates PKCE state, a secure state cookie and a registered redirect', async () => {
  const started = await begin(state.oauthAgent);
  const { location, state: oauthState, response } = started;

  assert.equal(location.origin, mockOrigin);
  assert.equal(location.pathname, '/oauth2/auth');
  assert.equal(location.searchParams.get('response_type'), 'code');
  assert.equal(location.searchParams.get('client_id'), 'app_test_12345');
  assert.equal(location.searchParams.get('redirect_uri'), 'http://localhost:5173/callback');
  assert.equal(location.searchParams.get('scope'), 'trade');
  assert.equal(location.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(location.searchParams.get('client_secret'), null);
  assert.match(oauthState, /^[a-f0-9]{64}$/);

  const row = db.prepare('SELECT * FROM deriv_oauth_states WHERE state = ?').get(oauthState);
  assert.ok(row);
  const verifier = decryptSecret(row.code_verifier_enc);
  assert.match(verifier, /^[A-Za-z0-9._~-]{43,128}$/);
  assert.notEqual(row.code_verifier_enc, verifier);
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  assert.equal(location.searchParams.get('code_challenge'), challenge);

  const cookies = response.headers['set-cookie'] || [];
  const cookie = cookies.find((value) => value.startsWith('dfp_oauth_state='));
  assert.ok(cookie);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.match(cookie, /Path=\/api\/deriv\/oauth/i);
});

test('OAuth callback rejects missing, mismatched and expired state', async () => {
  await request(app).post('/api/deriv/oauth/callback').send({ code: 'good-code' }).expect(400);

  const mismatched = await begin(state.callbackAgent);
  const wrong = await state.callbackAgent.post('/api/deriv/oauth/callback').send({
    code: 'good-code',
    state: `${mismatched.state}-wrong`,
  }).expect(400);
  assert.equal(wrong.body.code, 'oauth_state_invalid');

  const expired = await begin(state.callbackAgent);
  db.prepare('UPDATE deriv_oauth_states SET expires_at = ? WHERE state = ?')
    .run(new Date(Date.now() - 1000).toISOString(), expired.state);
  const expiredResponse = await state.callbackAgent.post('/api/deriv/oauth/callback').send({
    code: 'good-code',
    state: expired.state,
  }).expect(400);
  assert.equal(expiredResponse.body.code, 'oauth_state_expired');
});

test('invalid authorization codes are rejected without creating a session', async () => {
  const invalidAgent = request.agent(app);
  const started = await begin(invalidAgent);
  const res = await invalidAgent.post('/api/deriv/oauth/callback').send({
    code: 'bad-code',
    state: started.state,
  }).expect(400);

  assert.equal(res.body.code, 'invalid_authorization_code');
  assert.equal(res.body.error.includes('bad-code'), false);
  await invalidAgent.get('/api/auth/me').expect(401);

  const tokenRequest = mock.tokenRequests.at(-1);
  assert.equal(tokenRequest.grant_type, 'authorization_code');
  assert.equal(tokenRequest.client_id, 'app_test_12345');
  assert.equal(tokenRequest.redirect_uri, 'http://localhost:5173/callback');
  assert.equal(tokenRequest.client_secret, 'super-secret-for-test');
  assert.match(tokenRequest.code_verifier, /^[A-Za-z0-9._~-]{43,128}$/);
});

test('successful OAuth authorization exchanges the code and stores encrypted account data', async () => {
  const started = await begin(state.oauthAgent);
  const res = await state.oauthAgent.post('/api/deriv/oauth/callback').send({
    code: 'good-code',
    state: started.state,
  }).expect(200);

  state.userId = res.body.user.id;
  assert.equal(res.body.deriv.provider, 'oauth2');
  assert.equal(res.body.deriv.loginid, 'VRTC900001');
  assert.equal(res.body.deriv.is_virtual, true);
  assert.equal(res.body.deriv.status, 'active');
  assert.equal(res.body.deriv.accounts.length, 2);
  assert.deepEqual(res.body.deriv.scopes, ['trade']);
  assert.ok(res.body.deriv.expires_at);
  assert.equal(JSON.stringify(res.body).includes('mock-access-good-code'), false);

  const me = await state.oauthAgent.get('/api/auth/me').expect(200);
  assert.equal(me.body.user.id, state.userId);

  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(state.userId);
  assert.notEqual(row.token_enc, 'mock-access-good-code');
  assert.equal(decryptSecret(row.token_enc), 'mock-access-good-code');
  assert.notEqual(row.accounts_enc, JSON.stringify(res.body.deriv.accounts));
  assert.equal(JSON.parse(decryptSecret(row.accounts_enc)).length, 2);

  const accountCall = mock.accountRequests.at(-1);
  assert.equal(accountCall.authorization, 'Bearer mock-access-good-code');

  const audit = db.prepare("SELECT * FROM audit_logs WHERE user_id = ? AND action = 'deriv.oauth_connect'").get(state.userId);
  assert.ok(audit);
  assert.equal(audit.meta.includes('mock-access-good-code'), false);
  assert.equal(audit.meta.includes('good-code'), false);

  const replay = await state.oauthAgent.post('/api/deriv/oauth/callback').send({
    code: 'good-code',
    state: started.state,
  }).expect(400);
  assert.equal(replay.body.code, 'oauth_state_invalid');
});

test('authenticated refresh uses the Bearer token and returns no token material', async () => {
  const res = await state.oauthAgent.post('/api/deriv/refresh').expect(200);
  assert.equal(res.body.connection.provider, 'oauth2');
  assert.equal(res.body.connection.loginid, 'VRTC900001');
  assert.equal(res.body.connection.balance, 10000);
  assert.ok(res.body.connection.last_verified_at);
  assert.equal(JSON.stringify(res.body).includes('mock-access'), false);
  assert.equal(mock.accountRequests.at(-1).authorization, 'Bearer mock-access-good-code');

  const listed = await state.oauthAgent.get('/api/deriv').expect(200);
  assert.equal(listed.body.connection.accounts.length, 2);
  assert.equal(JSON.stringify(listed.body).includes('mock-access'), false);
});

test('account retrieval failures are reported without leaking the token', async () => {
  const token = 'mock-access-accounts-failure';
  db.prepare('UPDATE deriv_connections SET token_enc = ?, token_expires_at = ?, oauth_status = ? WHERE user_id = ?')
    .run(
      encryptSecret(token),
      new Date(Date.now() + 3600_000).toISOString(),
      'active',
      state.userId,
    );

  const res = await state.oauthAgent.post('/api/deriv/refresh').expect(502);
  assert.equal(res.body.code, 'oauth_account_lookup_failed');
  assert.equal(JSON.stringify(res.body).includes(token), false);

  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(state.userId);
  assert.equal(row.oauth_status, 'active');
  assert.notEqual(row.token_enc, '');
});

test('expired OAuth tokens are marked expired and cleared', async () => {
  db.prepare('UPDATE deriv_connections SET token_expires_at = ?, oauth_status = ? WHERE user_id = ?')
    .run(new Date(Date.now() - 1000).toISOString(), 'active', state.userId);

  const res = await state.oauthAgent.post('/api/deriv/refresh').expect(401);
  assert.equal(res.body.code, 'oauth_token_expired');

  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(state.userId);
  assert.equal(row.oauth_status, 'expired');
  assert.equal(row.token_enc, '');

  const listed = await state.oauthAgent.get('/api/deriv').expect(200);
  assert.equal(listed.body.connection.status, 'expired');
  assert.equal(listed.body.connection.expired, true);
});

test('an authenticated browser can reconnect and refresh the same local profile', async () => {
  const started = await begin(state.oauthAgent);
  const res = await state.oauthAgent.post('/api/deriv/oauth/callback').send({
    code: 'good-code-2',
    state: started.state,
  }).expect(200);

  assert.equal(res.body.user.id, state.userId);
  assert.equal(res.body.deriv.status, 'active');
  assert.equal(decryptSecret(db.prepare('SELECT token_enc FROM deriv_connections WHERE user_id = ?').get(state.userId).token_enc), 'mock-access-good-code-2');

  const refreshed = await state.oauthAgent.post('/api/deriv/refresh').expect(200);
  assert.equal(refreshed.body.connection.status, 'active');
  assert.equal(mock.accountRequests.at(-1).authorization, 'Bearer mock-access-good-code-2');
});

test('an authorized OAuth account can be selected without fabricating account data', async () => {
  const switched = await state.oauthAgent.post('/api/deriv/account').send({ loginid: 'CR900001' }).expect(200);
  assert.equal(switched.body.connection.loginid, 'CR900001');
  assert.equal(switched.body.connection.is_virtual, false);
  assert.equal(switched.body.connection.balance, 250.25);
  assert.equal(switched.body.connection.currency, 'USD');
  assert.deepEqual(
    switched.body.connection.accounts.map((account) => [account.loginid, account.selected]),
    [['VRTC900001', false], ['CR900001', true]],
  );

  const invalid = await state.oauthAgent.post('/api/deriv/account').send({ loginid: 'CR_NOT_AUTHORIZED' }).expect(400);
  assert.equal(invalid.body.code, 'deriv_account_unknown');

  await state.oauthAgent.post('/api/deriv/account').send({ loginid: 'VRTC900001' }).expect(200);
});

test('OAuth balance targets use the OTP endpoint and never return token material', async () => {
  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(state.userId);
  const target = await fetchBalanceSocketUrl(row, 'VRTC900001');

  assert.equal(target.mode, 'otp');
  assert.match(target.url, /^wss:\/\/api\.derivws\.com\/trading\/v1\/options\/ws\/demo\?otp=/);
  assert.equal(JSON.stringify(target).includes('mock-access-good-code-2'), false);

  const call = mock.otpRequests.at(-1);
  assert.equal(call.loginid, 'VRTC900001');
  assert.equal(call.authorization, 'Bearer mock-access-good-code-2');
  assert.equal(call.appId, null);
});

test('balance stream manager shares one subscription, updates the snapshot and cleans up', async () => {
  class FakeSocket {
    static instances = [];

    constructor(url) {
      this.url = url;
      this.sent = [];
      this.closed = false;
      FakeSocket.instances.push(this);
    }

    send(raw) { this.sent.push(JSON.parse(raw)); }
    close() { this.closed = true; }
    open() { this.onopen?.({}); }
    message(data) { this.onmessage?.({ data: JSON.stringify(data) }); }
  }

  const manager = new DerivBalanceStreamManager({
    WebSocketImpl: FakeSocket,
    fetchTarget: async () => ({ url: 'wss://api.derivws.com/test-balance', mode: 'otp' }),
    retryBaseMs: 5,
    connectTimeoutMs: 100,
  });
  const first = [];
  const second = [];
  const unsubscribeFirst = manager.subscribe({
    userId: state.userId,
    loginid: 'VRTC900001',
    send: (event, data) => first.push({ event, data }),
  });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(FakeSocket.instances.length, 1);
  const socket = FakeSocket.instances[0];
  socket.open();
  assert.deepEqual(socket.sent[0], { balance: 1, subscribe: 1, req_id: 1 });

  const unsubscribeSecond = manager.subscribe({
    userId: state.userId,
    loginid: 'VRTC900001',
    send: (event, data) => second.push({ event, data }),
  });
  assert.equal(FakeSocket.instances.length, 1);
  assert.equal(manager.size, 1);
  assert.ok(second.some((item) => item.event === 'status'));

  socket.message({
    msg_type: 'balance',
    balance: { balance: '10042.55', currency: 'USD', loginid: 'VRTC900001' },
    subscription: { id: 'mock-subscription-1' },
  });

  const firstBalance = first.find((item) => item.event === 'balance');
  const secondBalance = second.find((item) => item.event === 'balance');
  assert.equal(firstBalance.data.balance, 10042.55);
  assert.equal(secondBalance.data.balance, 10042.55);
  assert.equal(firstBalance.data.loginid, 'VRTC900001');

  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(state.userId);
  assert.equal(row.balance, 10042.55);
  const accounts = JSON.parse(decryptSecret(row.accounts_enc));
  assert.equal(accounts.find((account) => account.loginid === 'VRTC900001').balance, 10042.55);

  unsubscribeSecond();
  assert.equal(socket.closed, false);
  unsubscribeFirst();
  assert.equal(socket.closed, true);
  assert.equal(manager.size, 0);
  manager.closeAll();
});

test('balance socket failures are surfaced as a safe reconnect state', async () => {
  class FailingSocket {
    constructor() {
      throw new Error('simulated upstream socket failure');
    }
  }

  const events = [];
  const manager = new DerivBalanceStreamManager({
    WebSocketImpl: FailingSocket,
    fetchTarget: async () => ({ url: 'wss://api.derivws.com/test-balance-failure', mode: 'otp' }),
    retryBaseMs: 5,
    retryMaxMs: 10,
    connectTimeoutMs: 100,
  });
  const unsubscribe = manager.subscribe({
    userId: state.userId,
    loginid: 'VRTC900001',
    send: (event, data) => events.push({ event, data }),
  });
  await new Promise((resolve) => setTimeout(resolve, 15));

  const reconnect = events.find((item) => item.event === 'status' && item.data.status === 'reconnecting');
  assert.ok(reconnect);
  assert.match(reconnect.data.error, /balance connection/i);
  assert.ok(reconnect.data.retry_in_ms >= 5);
  unsubscribe();
  assert.equal(manager.size, 0);
  manager.closeAll();
});

test('fatal balance subscription errors revoke the token and stream a safe error', async () => {
  class FakeSocket {
    static instance = null;

    constructor() {
      this.sent = [];
      this.closed = false;
      FakeSocket.instance = this;
    }

    send(raw) { this.sent.push(JSON.parse(raw)); }
    close() { this.closed = true; }
    open() { this.onopen?.({}); }
    message(data) { this.onmessage?.({ data: JSON.stringify(data) }); }
  }

  const events = [];
  const manager = new DerivBalanceStreamManager({
    WebSocketImpl: FakeSocket,
    fetchTarget: async () => ({ url: 'wss://api.derivws.com/test-balance-error', mode: 'otp' }),
    retryBaseMs: 5,
    connectTimeoutMs: 100,
  });
  const unsubscribe = manager.subscribe({
    userId: state.userId,
    loginid: 'VRTC900001',
    send: (event, data) => events.push({ event, data }),
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  FakeSocket.instance.open();
  FakeSocket.instance.message({
    msg_type: 'error',
    error: { code: 'InvalidToken', message: 'The token is invalid or expired' },
  });

  const streamError = events.find((item) => item.event === 'stream-error');
  assert.equal(streamError.data.code, 'oauth_token_expired');
  assert.equal(streamError.data.fatal, true);
  assert.equal(JSON.stringify(streamError.data).includes('mock-access'), false);
  assert.equal(FakeSocket.instance.closed, true);

  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(state.userId);
  assert.equal(row.oauth_status, 'expired');
  assert.equal(row.token_enc, '');
  unsubscribe();
  manager.closeAll();
});

test('revoked provider tokens are marked revoked and cleared', async () => {
  db.prepare('UPDATE deriv_connections SET token_enc = ?, token_expires_at = ?, oauth_status = ? WHERE user_id = ?')
    .run(
      encryptSecret('mock-access-revoked'),
      new Date(Date.now() + 3600_000).toISOString(),
      'active',
      state.userId,
    );

  const res = await state.oauthAgent.post('/api/deriv/refresh').expect(401);
  assert.equal(res.body.code, 'authorization_revoked');

  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(state.userId);
  assert.equal(row.oauth_status, 'revoked');
  assert.equal(row.token_enc, '');
  assert.ok(row.revoked_at);

  const listed = await state.oauthAgent.get('/api/deriv').expect(200);
  assert.equal(listed.body.connection.status, 'revoked');
});

test('missing OAuth scope is reported without deleting the valid token', async () => {
  db.prepare('UPDATE deriv_connections SET token_enc = ?, token_expires_at = ?, oauth_status = ? WHERE user_id = ?')
    .run(
      encryptSecret('mock-access-insufficient'),
      new Date(Date.now() + 3600_000).toISOString(),
      'active',
      state.userId,
    );

  const res = await state.oauthAgent.post('/api/deriv/refresh').expect(403);
  assert.equal(res.body.code, 'oauth_insufficient_scope');

  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(state.userId);
  assert.equal(row.oauth_status, 'insufficient_scope');
  assert.notEqual(row.token_enc, '');
});

test('provider token-exchange failures are returned as safe errors', async () => {
  const failedAgent = request.agent(app);
  const started = await begin(failedAgent);
  const res = await failedAgent.post('/api/deriv/oauth/callback').send({
    code: 'provider-failure',
    state: started.state,
  }).expect(502);

  assert.equal(res.body.code, 'oauth_token_exchange_failed');
  assert.equal(JSON.stringify(res.body).includes('provider-failure'), false);
  await failedAgent.get('/api/auth/me').expect(401);
});

test('malformed callback JSON is rejected without echoing authorization material', async () => {
  const marker = 'authorization-code-marker-should-not-leak';
  const res = await request(app)
    .post('/api/deriv/oauth/callback')
    .set('Content-Type', 'application/json')
    .send(`{"code":"${marker}"`)
    .expect(400);

  assert.equal(JSON.stringify(res.body).includes(marker), false);
});

test('PAT connection uses REST, validates the App ID and stores encrypted token data', async () => {
  const agent = request.agent(app);
  const demo = await agent.post('/api/auth/demo').expect(201);
  const userId = demo.body.user.id;
  const token = 'pat_mock_valid_token_1234567890';

  const res = await agent.post('/api/deriv/connect').send({
    token,
    appId: 'app_test_12345',
  }).expect(200);

  assert.equal(res.body.connection.provider, 'pat');
  assert.equal(res.body.connection.loginid, 'VRTPAT900001');
  assert.equal(res.body.connection.is_virtual, true);
  assert.equal(res.body.connection.accounts.length, 2);
  assert.equal(JSON.stringify(res.body).includes(token), false);

  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(userId);
  assert.notEqual(row.token_enc, token);
  assert.equal(decryptSecret(row.token_enc), token);
  assert.equal(row.pat_app_id, 'app_test_12345');
  assert.equal(JSON.parse(decryptSecret(row.accounts_enc)).length, 2);

  const call = mock.accountRequests.at(-1);
  assert.equal(call.authorization, `Bearer ${token}`);
  assert.equal(call.appId, 'app_test_12345');
});

test('PAT refresh reuses the stored App ID and returns no token material', async () => {
  const agent = request.agent(app);
  const demo = await agent.post('/api/auth/demo').expect(201);
  const userId = demo.body.user.id;
  const token = 'pat_mock_refresh_token_1234567890';

  await agent.post('/api/deriv/connect').send({
    token,
    appId: 'app_test_12345',
  }).expect(200);

  const res = await agent.post('/api/deriv/refresh').expect(200);
  assert.equal(res.body.connection.provider, 'pat');
  assert.equal(res.body.connection.loginid, 'VRTPAT900001');
  assert.equal(JSON.stringify(res.body).includes(token), false);
  assert.equal(mock.accountRequests.at(-1).appId, 'app_test_12345');

  const row = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(userId);
  assert.equal(decryptSecret(row.token_enc), token);

  const target = await fetchBalanceSocketUrl(row, row.loginid);
  assert.equal(target.mode, 'otp');
  assert.equal(JSON.stringify(target).includes(token), false);
  const otpCall = mock.otpRequests.at(-1);
  assert.equal(otpCall.authorization, `Bearer ${token}`);
  assert.equal(otpCall.appId, 'app_test_12345');
});

test('invalid, under-scoped and mismatched PATs return safe errors', async () => {
  const agent = request.agent(app);
  await agent.post('/api/auth/demo').expect(201);

  const revoked = await agent.post('/api/deriv/connect').send({
    token: 'pat_mock_revoked_token_1234567890',
    appId: 'app_test_12345',
  }).expect(401);
  assert.equal(revoked.body.code, 'pat_invalid_token');
  assert.equal(JSON.stringify(revoked.body).includes('pat_mock_revoked'), false);

  const insufficient = await agent.post('/api/deriv/connect').send({
    token: 'pat_mock_insufficient_token_1234567890',
    appId: 'app_test_12345',
  }).expect(403);
  assert.equal(insufficient.body.code, 'pat_insufficient_scope');
  assert.equal(JSON.stringify(insufficient.body).includes('pat_mock_insufficient'), false);

  const wrongApp = await agent.post('/api/deriv/connect').send({
    token: 'pat_mock_valid_token_1234567890',
    appId: 'app_wrong',
  }).expect(400);
  assert.equal(wrongApp.body.code, 'pat_app_id_invalid');
});

test('unauthenticated Deriv data routes are protected', async () => {
  await request(app).get('/api/deriv').expect(401);
  await request(app).post('/api/deriv/refresh').expect(401);
  await request(app).delete('/api/deriv/connect').expect(401);
  await request(app).get('/api/deriv/stream').expect(401);
  await request(app).post('/api/deriv/account').send({ loginid: 'VRTC900001' }).expect(401);
});

test('the live stream requires a connected Deriv account', async () => {
  const agent = request.agent(app);
  await agent.post('/api/auth/demo').expect(201);
  const res = await agent.get('/api/deriv/stream').expect(404);
  assert.equal(res.body.code, 'not_connected');
});

test('disconnect revokes the remote token when configured and always removes local data', async () => {
  const started = await begin(state.oauthAgent);
  await state.oauthAgent.post('/api/deriv/oauth/callback').send({
    code: 'final-code',
    state: started.state,
  }).expect(200);
  assert.ok(mock.revokedTokens.includes('mock-access-final-code') === false);

  const res = await state.oauthAgent.delete('/api/deriv/connect').expect(200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.local_revoked, true);
  assert.equal(res.body.remote_revoked, true);
  assert.ok(mock.revokedTokens.includes('mock-access-final-code'));

  const listed = await state.oauthAgent.get('/api/deriv').expect(200);
  assert.equal(listed.body.connection, null);
  assert.equal(db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(state.userId), undefined);
});
