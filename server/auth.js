import crypto from 'node:crypto';
import { db, publicUser } from './db.js';
import { config, signToken, verifyToken } from './config.js';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }).toString('hex');
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  try {
    const [algo, n, r, p, salt, hash] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const computed = crypto.scryptSync(password, salt, 64, { N: Number(n), r: Number(r), p: Number(p) });
    const expected = Buffer.from(hash, 'hex');
    return computed.length === expected.length && crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

export function setSessionCookie(res, user) {
  const token = signToken({ sub: user.id, role: user.role });
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: config.sessionTtlHours * 3600 * 1000,
    path: '/',
  });
  return token;
}

export function clearSessionCookie(res) {
  res.clearCookie(config.cookieName, { path: '/' });
}

export function readToken(req) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return req.cookies?.[config.cookieName] || null;
}

export function requireAuth(req, res, next) {
  const token = readToken(req);
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: 'Authentication required' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (!user) return res.status(401).json({ error: 'Session no longer valid' });
  if (user.status !== 'active') return res.status(403).json({ error: 'Account suspended' });
  req.user = user;
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Administrator access required' });
  next();
}

export function sessionUser(req) {
  const token = readToken(req);
  const payload = verifyToken(token);
  if (!payload) return null;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (!user || user.status !== 'active') return null;
  return publicUser(user);
}

export function rateLimit({ windowMs = 60_000, max = 30 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const key = `${req.ip}:${req.path}`;
    const nowMs = Date.now();
    const record = hits.get(key);
    if (!record || nowMs - record.start > windowMs) {
      hits.set(key, { start: nowMs, count: 1 });
      return next();
    }
    record.count += 1;
    if (record.count > max) {
      res.setHeader('Retry-After', Math.ceil((windowMs - (nowMs - record.start)) / 1000));
      return res.status(429).json({ error: 'Too many attempts. Please wait and try again.' });
    }
    next();
  };
}

export function validEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}

export function validPassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}
