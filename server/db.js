import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const dbPath = path.resolve(config.databasePath);
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS wallets (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance REAL NOT NULL DEFAULT 10000,
  currency TEXT NOT NULL DEFAULT 'USD',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deriv_connections (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  loginid TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  balance REAL NOT NULL DEFAULT 0,
  is_virtual INTEGER NOT NULL DEFAULT 1,
  token_enc TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'api_token',
  oauth_status TEXT NOT NULL DEFAULT 'active',
  token_expires_at TEXT,
  scopes TEXT,
  accounts_enc TEXT,
  pat_app_id TEXT,
  last_verified_at TEXT,
  revoked_at TEXT,
  connected_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deriv_oauth_states (
  state TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  code_verifier_enc TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_deriv_oauth_states_expiry ON deriv_oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS trades (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  symbol_name TEXT,
  contract_type TEXT NOT NULL,
  stake REAL NOT NULL,
  duration_ticks INTEGER NOT NULL DEFAULT 5,
  barrier REAL,
  prediction TEXT,
  entry_spot REAL,
  exit_spot REAL,
  exit_digit INTEGER,
  multiplier REAL,
  payout_rate REAL NOT NULL DEFAULT 0.9,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','won','lost','sold')),
  profit REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  strategy_id TEXT,
  created_at TEXT NOT NULL,
  settled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_trades_user ON trades(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trades_status ON trades(status);

CREATE TABLE IF NOT EXISTS strategies (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  config_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS copy_traders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  handle TEXT NOT NULL UNIQUE,
  strategy TEXT NOT NULL,
  win_rate REAL NOT NULL,
  total_return REAL NOT NULL,
  followers INTEGER NOT NULL DEFAULT 0,
  risk TEXT NOT NULL,
  markets TEXT NOT NULL,
  accent TEXT NOT NULL DEFAULT '#8575ff',
  sparkline TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS copy_follows (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trader_id TEXT NOT NULL REFERENCES copy_traders(id) ON DELETE CASCADE,
  allocation REAL NOT NULL DEFAULT 50,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, trader_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  tone TEXT NOT NULL DEFAULT 'info',
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  meta TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// Additive migrations keep existing databases usable after the OAuth upgrade.
function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((entry) => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
  }
}
ensureColumn('deriv_connections', 'provider', "provider TEXT NOT NULL DEFAULT 'api_token'");
ensureColumn('deriv_connections', 'oauth_status', "oauth_status TEXT NOT NULL DEFAULT 'active'");
ensureColumn('deriv_connections', 'token_expires_at', 'token_expires_at TEXT');
ensureColumn('deriv_connections', 'scopes', 'scopes TEXT');
ensureColumn('deriv_connections', 'accounts_enc', 'accounts_enc TEXT');
ensureColumn('deriv_connections', 'pat_app_id', 'pat_app_id TEXT');
ensureColumn('deriv_connections', 'last_verified_at', 'last_verified_at TEXT');
ensureColumn('deriv_connections', 'revoked_at', 'revoked_at TEXT');

export const now = () => new Date().toISOString();
export const uid = (prefix = 'id') => `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;

export function audit(userId, action, meta = null, ip = null) {
  db.prepare('INSERT INTO audit_logs (id,user_id,action,meta,ip,created_at) VALUES (?,?,?,?,?,?)')
    .run(uid('aud'), userId, action, meta ? JSON.stringify(meta) : null, ip, now());
}

export function notify(userId, title, body, tone = 'info') {
  db.prepare('INSERT INTO notifications (id,user_id,title,body,tone,read,created_at) VALUES (?,?,?,?,?,0,?)')
    .run(uid('ntf'), userId, title, body, tone, now());
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    created_at: row.created_at,
    last_login_at: row.last_login_at,
  };
}

export function getWallet(userId) {
  return db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(userId) || null;
}
