import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfp-api-test-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmpDir, 'test.db');
process.env.JWT_SECRET = 'test-only-session-secret-please-change-1234567890';
process.env.TOKEN_ENCRYPTION_KEY = 'test-only-token-key-please-change-1234567890';
process.env.ADMIN_EMAIL = 'admin@digitflowpro.local';
process.env.ADMIN_PASSWORD = 'Admin12345!';
process.env.COOKIE_SECURE = 'false';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';

const { app } = await import('../app.js');
const { ensureSeed } = await import('../seed.js');
const { db } = await import('../db.js');

ensureSeed();

const state = {
  userAgent: request.agent(app),
  demoAgent: request.agent(app),
  adminAgent: request.agent(app),
  userId: null,
  tradeId: null,
  strategyId: null,
};

after(() => {
  try { db.close(); } catch { /* already closed */ }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('health endpoint reports paper execution', async () => {
  const res = await request(app).get('/api/health').expect(200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.live_trading_enabled, false);
  assert.equal(res.body.service, 'digitflow-pro-api');
});

test('public context is available without a session', async () => {
  const res = await request(app).get('/api/public/context').expect(200);
  assert.equal(res.body.authenticated, false);
  assert.equal(res.body.execution_mode, 'paper');
});

test('registration validates input and creates a hashed account', async () => {
  const bad = await request(app).post('/api/auth/register').send({ name: 'A', email: 'not-an-email', password: 'short' }).expect(400);
  assert.match(bad.body.error, /name/i);

  const res = await state.userAgent.post('/api/auth/register').send({
    name: 'API Tester',
    email: 'api.tester@example.com',
    password: 'StrongPass123!',
  }).expect(201);

  assert.equal(res.body.user.email, 'api.tester@example.com');
  assert.equal(res.body.wallet.balance, 10000);
  assert.equal(res.body.user.role, 'user');
  state.userId = res.body.user.id;

  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(state.userId);
  assert.match(row.password_hash, /^scrypt\$/);
  assert.ok(!row.password_hash.includes('StrongPass123!'));

  const me = await state.userAgent.get('/api/auth/me').expect(200);
  assert.equal(me.body.user.id, state.userId);
});

test('duplicate registration, bad login and unauthenticated access are rejected', async () => {
  const duplicate = await request(app).post('/api/auth/register').send({
    name: 'Another Tester',
    email: 'API.TESTER@example.com',
    password: 'StrongPass123!',
  }).expect(409);
  assert.match(duplicate.body.error, /exists/i);

  const badLogin = await request(app).post('/api/auth/login').send({
    email: 'api.tester@example.com',
    password: 'wrong-password',
  }).expect(401);
  assert.match(badLogin.body.error, /invalid/i);

  await request(app).get('/api/trades').expect(401);
  await request(app).get('/api/admin/stats').expect(401);
});

test('seeded demo account can sign in and sees an empty ledger', async () => {
  const res = await state.demoAgent.post('/api/auth/login').send({
    email: 'demo@digitflowpro.local',
    password: 'Demo12345!',
  }).expect(200);
  assert.equal(res.body.wallet.balance, 10000);
  assert.equal(res.body.user.role, 'user');

  const trades = await state.demoAgent.get('/api/trades').expect(200);
  assert.ok(Array.isArray(trades.body.trades));
});

test('logout invalidates the session cookie for protected Deriv and ledger routes', async () => {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({
    email: 'demo@digitflowpro.local',
    password: 'Demo12345!',
  }).expect(200);
  await agent.get('/api/auth/me').expect(200);

  const logout = await agent.post('/api/auth/logout').expect(200);
  assert.equal(logout.body.ok, true);

  await agent.get('/api/auth/me').expect(401);
  await agent.get('/api/trades').expect(401);
  await agent.get('/api/deriv/stream').expect(401);
});

test('trade lifecycle debits the wallet and credits a winning settlement', async () => {
  const opened = await state.userAgent.post('/api/trades').send({
    symbol: 'R_100',
    symbol_name: 'Volatility 100 Index',
    contract_type: 'CALL',
    stake: 10,
    duration_ticks: 5,
    entry_spot: 100,
    source: 'test',
  }).expect(201);

  assert.equal(opened.body.trade.status, 'open');
  assert.equal(opened.body.wallet.balance, 9990);
  state.tradeId = opened.body.trade.id;

  const settled = await state.userAgent.post(`/api/trades/${state.tradeId}/settle`).send({ exit_spot: 101.2 }).expect(200);
  const expectedProfit = Number((10 * opened.body.trade.payout_rate).toFixed(2));
  assert.equal(settled.body.trade.status, 'won');
  assert.equal(settled.body.trade.profit, expectedProfit);
  assert.equal(settled.body.wallet.balance, 10000 - 10 + 10 + expectedProfit);

  const replay = await state.userAgent.post(`/api/trades/${state.tradeId}/settle`).send({ exit_spot: 101.2 }).expect(400);
  assert.match(replay.body.error, /already closed/i);
});

test('digit and Aviator contract settlement rules are enforced', async () => {
  const digit = await state.userAgent.post('/api/trades').send({
    symbol: 'R_50',
    contract_type: 'DIGITOVER',
    stake: 5,
    duration_ticks: 3,
    barrier: 5,
    entry_spot: 1234.56,
    source: 'test-digit',
  }).expect(201);
  const digitSettled = await state.userAgent.post(`/api/trades/${digit.body.trade.id}/settle`).send({ exit_digit: 8 }).expect(200);
  assert.equal(digitSettled.body.trade.status, 'won');

  const aviator = await state.userAgent.post('/api/trades').send({
    symbol: 'R_100',
    contract_type: 'AVIATOR',
    stake: 5,
    duration_ticks: 1,
    barrier: 100,
    prediction: 'manual',
    entry_spot: 1,
    source: 'aviator',
  }).expect(201);
  const sold = await state.userAgent.post(`/api/trades/${aviator.body.trade.id}/settle`).send({ cashout: 2.5, crash: 3.2 }).expect(200);
  assert.equal(sold.body.trade.status, 'sold');
  assert.equal(sold.body.trade.profit, 7.5);

  const crashed = await state.userAgent.post('/api/trades').send({
    symbol: 'R_100',
    contract_type: 'AVIATOR',
    stake: 5,
    duration_ticks: 1,
    barrier: 2,
    prediction: 'auto 2',
    entry_spot: 1,
    source: 'aviator',
  }).expect(201);
  const lost = await state.userAgent.post(`/api/trades/${crashed.body.trade.id}/settle`).send({ cashout: 2.5, crash: 1.4 }).expect(200);
  assert.equal(lost.body.trade.status, 'lost');
  assert.equal(lost.body.trade.profit, -5);
});

test('bulk orders partially succeed and report rejected rows', async () => {
  const res = await state.userAgent.post('/api/trades/bulk').send({
    trades: [
      { symbol: 'R_10', contract_type: 'CALL', stake: 2, entry_spot: 100, source: 'test-bulk' },
      { symbol: 'R_10', contract_type: 'PUT', stake: 2, entry_spot: 100, source: 'test-bulk' },
      { symbol: 'R_10', contract_type: 'NOPE', stake: 2 },
    ],
  }).expect(201);
  assert.equal(res.body.trades.length, 2);
  assert.equal(res.body.errors.length, 1);
  assert.equal(res.body.errors[0].index, 2);
});

test('strategy CRUD is scoped to the signed-in account', async () => {
  const created = await state.userAgent.post('/api/strategies').send({
    name: 'API Test Strategy',
    config: { nodes: [{ id: 'n1', type: 'condition' }], stake: 5 },
  }).expect(201);
  state.strategyId = created.body.strategy.id;
  assert.equal(created.body.strategy.name, 'API Test Strategy');

  const listed = await state.userAgent.get('/api/strategies').expect(200);
  assert.ok(listed.body.strategies.some((row) => row.id === state.strategyId));

  const updated = await state.userAgent.put(`/api/strategies/${state.strategyId}`).send({
    name: 'Updated API Strategy',
    config: { nodes: [], stake: 7 },
  }).expect(200);
  assert.equal(updated.body.strategy.name, 'Updated API Strategy');

  await state.demoAgent.put(`/api/strategies/${state.strategyId}`).send({
    name: 'Hijack',
    config: { nodes: [] },
  }).expect(404);

  const invalid = await state.userAgent.post('/api/strategies').send({ name: 'x', config: {} }).expect(400);
  assert.match(invalid.body.error, /at least 2/i);

  await state.userAgent.delete(`/api/strategies/${state.strategyId}`).expect(200);
  const afterDelete = await state.userAgent.get('/api/strategies').expect(200);
  assert.ok(!afterDelete.body.strategies.some((row) => row.id === state.strategyId));
});

test('copy trading follow, pause and unfollow persist', async () => {
  const list = await state.userAgent.get('/api/copy').expect(200);
  assert.ok(list.body.traders.length >= 6);
  const trader = list.body.traders[0];

  const follow = await state.userAgent.post(`/api/copy/${trader.id}/follow`).send({ allocation: 75 }).expect(200);
  assert.equal(follow.body.trader.following, true);
  assert.equal(follow.body.trader.allocation, 75);

  const paused = await state.userAgent.post(`/api/copy/${trader.id}/pause`).send({ active: false }).expect(200);
  assert.equal(paused.body.active, false);

  const bad = await state.userAgent.post(`/api/copy/${trader.id}/follow`).send({ allocation: 5 }).expect(400);
  assert.match(bad.body.error, /allocation/i);

  const unfollow = await state.userAgent.delete(`/api/copy/${trader.id}/follow`).expect(200);
  assert.equal(unfollow.body.ok, true);
});

test('notifications are listed and can be marked read', async () => {
  const list = await state.userAgent.get('/api/notifications').expect(200);
  assert.ok(list.body.notifications.length >= 1);
  await state.userAgent.post('/api/notifications/read-all').expect(200);
  const afterRead = await state.userAgent.get('/api/notifications').expect(200);
  assert.equal(afterRead.body.notifications.some((notification) => !notification.read), false);
});

test('admin endpoints are forbidden to normal users', async () => {
  await state.userAgent.get('/api/admin/stats').expect(403);
  await state.userAgent.get('/api/admin/users').expect(403);
});

test('admin can inspect the platform, adjust wallets and read the audit log', async () => {
  const login = await state.adminAgent.post('/api/auth/login').send({
    email: 'admin@digitflowpro.local',
    password: 'Admin12345!',
  }).expect(200);
  assert.equal(login.body.user.role, 'admin');

  const stats = await state.adminAgent.get('/api/admin/stats').expect(200);
  assert.ok(stats.body.stats.users >= 3);
  assert.ok(stats.body.stats.volume >= 0);

  const users = await state.adminAgent.get('/api/admin/users?q=api.tester').expect(200);
  assert.equal(users.body.users.length, 1);
  assert.equal(users.body.users[0].id, state.userId);

  const wallet = await state.adminAgent.post(`/api/admin/users/${state.userId}/wallet`).send({ set: 1234.5 }).expect(200);
  assert.equal(wallet.body.wallet.balance, 1234.5);

  const delta = await state.adminAgent.post(`/api/admin/users/${state.userId}/wallet`).send({ delta: -34.5 }).expect(200);
  assert.equal(delta.body.wallet.balance, 1200);

  const selfDemote = await state.adminAgent.patch(`/api/admin/users/${login.body.user.id}`).send({ role: 'user' }).expect(400);
  assert.match(selfDemote.body.error, /cannot demote/i);

  const audit = await state.adminAgent.get('/api/admin/audit').expect(200);
  assert.ok(audit.body.logs.some((entry) => entry.action === 'admin.wallet_adjust'));

  const trades = await state.adminAgent.get('/api/admin/trades?limit=5').expect(200);
  assert.ok(Array.isArray(trades.body.trades));
});

test('wallet reset is blocked while a position is open and works afterwards', async () => {
  const opened = await state.demoAgent.post('/api/trades').send({
    symbol: 'R_25',
    contract_type: 'CALL',
    stake: 3,
    entry_spot: 2000,
    source: 'test-reset',
  }).expect(201);

  const blocked = await state.demoAgent.post('/api/wallet/reset').expect(400);
  assert.match(blocked.body.error, /open positions/i);

  await state.demoAgent.post(`/api/trades/${opened.body.trade.id}/settle`).send({ exit_spot: 2001 }).expect(200);
  const reset = await state.demoAgent.post('/api/wallet/reset').expect(200);
  assert.equal(reset.body.wallet.balance, 10000);
});

test('unknown API endpoints return JSON 404s', async () => {
  const res = await request(app).get('/api/not-a-real-endpoint').expect(404);
  assert.match(res.body.error, /not found/i);
});
