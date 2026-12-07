import crypto from 'node:crypto';
import { db, now, uid, notify } from './db.js';
import { config } from './config.js';
import { hashPassword } from './auth.js';

const COPY_TRADERS = [
  {
    id: 'ctr_amina', name: 'Amina K.', handle: 'amina_flow', strategy: 'Differs pressure · Volatility 100',
    win_rate: 78.4, total_return: 214.8, followers: 1284, risk: 'Medium',
    markets: ['R_100', '1HZ100V'], accent: '#00c786',
    sparkline: [12, 18, 15, 24, 22, 31, 28, 36, 44, 41, 52, 58],
  },
  {
    id: 'ctr_tunde', name: 'Tunde A.', handle: 'tunde_ticks', strategy: 'Rise/Fall momentum · 1s indices',
    win_rate: 71.2, total_return: 168.3, followers: 942, risk: 'Low',
    markets: ['1HZ10V', '1HZ25V', '1HZ50V'], accent: '#00c5ec',
    sparkline: [6, 9, 14, 12, 19, 23, 21, 30, 34, 38, 44, 49],
  },
  {
    id: 'ctr_zara', name: 'Zara M.', handle: 'zara_quant', strategy: 'Quantum score · Over/Under 2',
    win_rate: 84.1, total_return: 302.6, followers: 2210, risk: 'High',
    markets: ['R_50', 'R_75'], accent: '#8575ff',
    sparkline: [18, 25, 21, 33, 40, 36, 48, 55, 51, 64, 72, 81],
  },
  {
    id: 'ctr_kev', name: 'Kevin O.', handle: 'kev_speed', strategy: 'SpeedBot scalp · 5-tick cycles',
    win_rate: 66.9, total_return: 91.4, followers: 511, risk: 'High',
    markets: ['R_10', 'R_25'], accent: '#f1b200',
    sparkline: [8, 4, 11, 7, 16, 12, 20, 18, 25, 22, 30, 28],
  },
  {
    id: 'ctr_naomi', name: 'Naomi W.', handle: 'naomi_calm', strategy: 'Even/Odd defense · low exposure',
    win_rate: 74.8, total_return: 122.9, followers: 736, risk: 'Low',
    markets: ['R_50', '1HZ50V'], accent: '#f94047',
    sparkline: [5, 8, 7, 12, 11, 15, 19, 17, 22, 26, 25, 31],
  },
  {
    id: 'ctr_david', name: 'David N.', handle: 'david_accum', strategy: 'Accumulator ladder · 3% growth',
    win_rate: 80.2, total_return: 187.5, followers: 1105, risk: 'Medium',
    markets: ['R_75', '1HZ75V'], accent: '#f472b6',
    sparkline: [9, 13, 17, 15, 24, 29, 27, 35, 39, 46, 44, 53],
  },
];

export function ensureSeed() {
  const admin = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(config.adminEmail.toLowerCase());
  if (!admin) {
    const id = uid('usr');
    const ts = now();
    db.prepare('INSERT INTO users (id,name,email,password_hash,role,status,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, 'DigitFlow Admin', config.adminEmail.toLowerCase(), hashPassword(config.adminPassword), 'admin', 'active', ts, null);
    db.prepare('INSERT INTO wallets (user_id,balance,currency,updated_at) VALUES (?,?,?,?)').run(id, 10000, 'USD', ts);
  }

  const demoEmail = 'demo@digitflowpro.local';
  const demo = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(demoEmail);
  if (!demo) {
    const id = uid('usr');
    const ts = now();
    db.prepare('INSERT INTO users (id,name,email,password_hash,role,status,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, 'Demo Trader', demoEmail, hashPassword('Demo12345!'), 'user', 'active', ts, null);
    db.prepare('INSERT INTO wallets (user_id,balance,currency,updated_at) VALUES (?,?,?,?)').run(id, 10000, 'USD', ts);
    notify(id, 'Your demo desk is ready', 'You have $10,000 in paper funds. Market data streams live from Deriv; order execution is simulated.', 'success');
  }

  for (const t of COPY_TRADERS) {
    const exists = db.prepare('SELECT id FROM copy_traders WHERE id = ?').get(t.id);
    if (!exists) {
      db.prepare(`INSERT INTO copy_traders (id,name,handle,strategy,win_rate,total_return,followers,risk,markets,accent,sparkline)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(t.id, t.name, t.handle, t.strategy, t.win_rate, t.total_return, t.followers, t.risk,
          JSON.stringify(t.markets), t.accent, JSON.stringify(t.sparkline));
    }
  }

  const seeded = db.prepare("SELECT value FROM settings WHERE key='seeded_at'").get();
  if (!seeded) {
    db.prepare("INSERT INTO settings (key,value) VALUES ('seeded_at',?)").run(now());
  }
}

const isDirect = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/server/seed.js');
if (isDirect) {
  ensureSeed();
  const salt = crypto.randomBytes(4).toString('hex');
  console.log(`Seed complete (${salt}).`);
  console.log(`Admin: ${config.adminEmail} / ${config.adminPassword}`);
  console.log('Demo: demo@digitflowpro.local / Demo12345!');
}
