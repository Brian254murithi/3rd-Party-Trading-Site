import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { sessionUser } from './auth.js';
import authRoutes from './routes/auth.js';
import derivOAuthRoutes from './routes/deriv-oauth.js';
import derivRoutes from './routes/deriv.js';
import tradeRoutes from './routes/trades.js';
import walletRoutes from './routes/wallet.js';
import strategyRoutes from './routes/strategies.js';
import copyRoutes from './routes/copy.js';
import notificationRoutes from './routes/notifications.js';
import adminRoutes from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

export const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (config.isProduction) {
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self' wss://ws.derivws.com https://ws.derivws.com",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '));
  }
  next();
});

app.use(express.json({ limit: '256kb' }));
app.use(cookieParser());
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

if (!config.isProduction) {
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin === config.clientOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'digitflow-pro-api',
    version: '1.0.0',
    environment: config.nodeEnv,
    live_trading_enabled: config.liveTradingEnabled,
    time: new Date().toISOString(),
  });
});

app.get('/api/public/context', (req, res) => {
  const user = sessionUser(req);
  res.json({
    authenticated: !!user,
    user,
    live_trading_enabled: config.liveTradingEnabled,
    execution_mode: 'paper',
    data_source: 'Deriv public WebSocket (app_id 1089)',
    version: '1.0.0',
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/deriv/oauth', derivOAuthRoutes);
app.use('/api/deriv', derivRoutes);
app.use('/api/trades', tradeRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/strategies', strategyRoutes);
app.use('/api/copy', copyRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

const distDir = path.join(rootDir, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { maxAge: config.isProduction ? '1y' : 0, index: false }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  const status = Number(err?.status || err?.statusCode) || 500;
  // Do not log request bodies or upstream request parameters; OAuth codes,
  // PKCE verifiers and bearer tokens must never reach application logs.
  console.error('[error]', err?.stack || err?.message || err);
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: config.isProduction ? 'Unexpected server error' : (err?.message || 'Unexpected server error'),
  });
});

export default app;
