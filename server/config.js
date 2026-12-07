import 'dotenv/config';
import crypto from 'node:crypto';

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  databasePath: process.env.DATABASE_PATH || './data/digitflow.db',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me-please-1234567890',
  tokenKey: process.env.TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET || 'dev-only-token-key-change-me-12345',
  cookieName: process.env.COOKIE_NAME || 'dfp_session',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 168),
  adminEmail: process.env.ADMIN_EMAIL || 'admin@digitflowpro.local',
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin12345!',
  derivAppId: process.env.DERIV_APP_ID || '1089',
  // App ID that issued a Personal Access Token (PAT). This is separate from
  // DERIV_APP_ID, which is used for public market-data WebSocket connections.
  derivPatAppId: process.env.DERIV_PAT_APP_ID || '',
  derivOAuth: {
    clientId: process.env.DERIV_OAUTH_CLIENT_ID || '',
    // Deriv documents public OAuth2 clients with PKCE and no client secret.
    // A secret is supported only for deployments Deriv has registered as confidential clients.
    clientSecret: process.env.DERIV_OAUTH_CLIENT_SECRET || '',
    redirectUri: process.env.DERIV_OAUTH_REDIRECT_URI || `${(process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/$/, '')}/callback`,
    scope: process.env.DERIV_OAUTH_SCOPE || 'trade',
    authUrl: process.env.DERIV_OAUTH_AUTH_URL || 'https://auth.deriv.com/oauth2/auth',
    tokenUrl: process.env.DERIV_OAUTH_TOKEN_URL || 'https://auth.deriv.com/oauth2/token',
    // Optional RFC 7009 endpoint. Deriv's public docs do not publish one for
    // third-party apps, so local revocation is always performed regardless.
    revocationUrl: process.env.DERIV_OAUTH_REVOCATION_URL || '',
    apiBaseUrl: process.env.DERIV_API_BASE_URL || 'https://api.derivws.com',
    stateCookieName: process.env.DERIV_OAUTH_STATE_COOKIE || 'dfp_oauth_state',
    stateTtlMs: Number(process.env.DERIV_OAUTH_STATE_TTL_MS || 10 * 60 * 1000),
    timeoutMs: Number(process.env.DERIV_OAUTH_TIMEOUT_MS || 15000),
  },
  liveTradingEnabled: process.env.LIVE_TRADING_ENABLED === 'true',
  isProduction: process.env.NODE_ENV === 'production',
};

export function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

export function signToken(payload) {
  const body = { ...payload, exp: Date.now() + config.sessionTtlHours * 3600 * 1000 };
  const data = base64url(JSON.stringify(body));
  const sig = crypto.createHmac('sha256', config.jwtSecret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', config.jwtSecret).update(data).digest('base64url');
  const a = Buffer.from(sig || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!payload?.sub || !payload?.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function encryptSecret(plain) {
  const key = crypto.createHash('sha256').update(config.tokenKey).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

export function decryptSecret(value) {
  if (!value) return null;
  try {
    const [ivB64, tagB64, dataB64] = value.split('.');
    const key = crypto.createHash('sha256').update(config.tokenKey).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
