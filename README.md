# DigitFlow Pro — full-stack recreation

A working recreation of the DigitFlow Pro landing page and authenticated Deriv automation desk. The UI follows the reference product's dark, cyan/violet visual language; the application behind it is a new, original implementation with its own database, authentication, REST API, paper-trading ledger and admin console.

> **Paper trading only.** This project does not transmit real-money orders to Deriv. `LIVE_TRADING_ENABLED` is `false` and the server has no live order-placement code path. Market data can come from Deriv's public tick WebSocket; simulated prices are used automatically when that feed is unavailable.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, React Router 6, Vite 6, hand-written CSS design system, Lucide icons |
| Backend | Node.js 22.5+ / 26, Express 4 |
| Database | SQLite through Node's built-in `node:sqlite` (`DatabaseSync`) |
| Authentication | scrypt password hashing, HMAC-SHA256 session tokens, httpOnly cookies; Deriv OAuth 2.0 Authorization Code + PKCE; manual PAT/legacy token fallback |
| Secrets | AES-256-GCM encryption for stored Deriv OAuth access tokens, PKCE verifiers, account snapshots, Personal Access Tokens and legacy API tokens |
| Tests | `node:test` + Supertest API suite |
| Market data | Deriv public WebSocket `wss://ws.derivws.com/websockets/v3?app_id=1089` with labelled local fallback |

No native database driver or external service is required. The database is a file created on first start.

## Requirements

- Node.js **22.5 or newer** (Node 26 recommended; built-in SQLite and global `WebSocket` are required)
- npm 10+
- Windows, macOS or Linux
- Optional: an internet connection for the public Deriv tick feed. The app remains usable without it.

## Install and run

```bash
npm install
copy .env.example .env      # Windows
# cp .env.example .env      # macOS/Linux
npm run seed                # creates the database, admin, demo user and copy desks
npm run dev                 # API on :4000, Vite on :5173
```

Open <http://localhost:5173>. The API health check is <http://localhost:4000/api/health>.

To enable Deriv OAuth, register an OAuth2 app with Deriv, then set `DERIV_OAUTH_CLIENT_ID`, `DERIV_OAUTH_CLIENT_SECRET` if Deriv issued one, and the exact registered `DERIV_OAUTH_REDIRECT_URI`. See [docs/DERIV_OAUTH.md](docs/DERIV_OAUTH.md) for the complete configuration, security model and troubleshooting guide. Without those values the app clearly labels OAuth as unconfigured and keeps an explicitly advanced token recovery option available.

The manual fallback accepts legacy WebSocket API tokens and newer Personal Access Tokens (`pat_...`). A PAT calls Deriv's REST accounts endpoint with `Authorization: Bearer` and `Deriv-App-ID`; enter the App ID that issued the token in the account UI or set `DERIV_PAT_APP_ID`. The public `DERIV_APP_ID=1089` is not interchangeable with the app that issued a PAT.

### Seeded accounts

| Role | Email | Password |
| --- | --- | --- |
| Administrator | `admin@digitflowpro.local` | `Admin12345!` |
| Demo trader | `demo@digitflowpro.local` | `Demo12345!` |

Change these before any public deployment (`ADMIN_EMAIL`, `ADMIN_PASSWORD`). Registration is also open from the UI.

### Production build

```bash
npm run build
npm start
```

`npm start` runs the production Express server on `PORT` (default `4000`) and serves the built SPA from `dist/`. Ensure `COOKIE_SECURE=true` and `NODE_ENV=production` behind HTTPS.

### Useful scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | API and Vite dev server together |
| `npm run dev:api` | API only, with Node watch mode |
| `npm run dev:web` | Vite only |
| `npm run build` | Production frontend build |
| `npm start` | Production server serving `dist/` |
| `npm run seed` | Idempotent seed of admins, demo user, copy desks |
| `npm test` | Full API + OAuth/PAT integration test suite |
| `npm run preview` | Vite preview only (no API proxy) |

## Environment

Copy `.env.example` to `.env`. The defaults are development-safe but **must be replaced** for anything public.

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `4000` | API / production web port |
| `NODE_ENV` | `development` | Set to `production` when deployed |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed dev CORS origin |
| `DATABASE_PATH` | `./data/digitflow.db` | SQLite file path |
| `JWT_SECRET` | dev fallback | Change to a long random value; signs sessions |
| `TOKEN_ENCRYPTION_KEY` | falls back to `JWT_SECRET` | AES key material for OAuth access tokens, PKCE verifiers, account snapshots and API tokens |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `COOKIE_NAME` | `dfp_session` | Session cookie name |
| `SESSION_TTL_HOURS` | `168` | Session lifetime |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | seeded admin | Used by the idempotent seed |
| `DERIV_APP_ID` | `1089` | Public Deriv app id for market data and legacy WebSocket auth |
| `DERIV_PAT_APP_ID` | empty | App ID that issued a Personal Access Token (`pat_...`); separate from the market-data app id |
| `DERIV_OAUTH_CLIENT_ID` | empty | Registered Deriv OAuth2 app ID |
| `DERIV_OAUTH_REDIRECT_URI` | `http://localhost:5173/callback` | Must exactly match the URI registered with Deriv |
| `DERIV_OAUTH_SCOPE` | `trade` | Minimum documented scope for reading Options accounts |
| `DERIV_OAUTH_AUTH_URL` | Deriv auth endpoint | `https://auth.deriv.com/oauth2/auth` |
| `DERIV_OAUTH_TOKEN_URL` | Deriv token endpoint | `https://auth.deriv.com/oauth2/token` |
| `DERIV_API_BASE_URL` | `https://api.derivws.com` | Server-side Deriv REST base URL |
| `DERIV_OAUTH_CLIENT_SECRET` | empty | Optional server-only secret for confidential clients; not used by Deriv's documented PKCE public-client flow |
| `DERIV_OAUTH_REVOCATION_URL` | empty | Optional RFC 7009 revocation endpoint; local deletion always occurs |
| `DERIV_OAUTH_STATE_TTL_MS` | `600000` | OAuth state lifetime (10 minutes) |
| `DERIV_OAUTH_TIMEOUT_MS` | `15000` | Upstream Deriv request timeout |
| `DERIV_OAUTH_STATE_COOKIE` | `dfp_oauth_state` | httpOnly OAuth state cookie name |
| `LIVE_TRADING_ENABLED` | `false` | Intentionally unused for order transmission |

## Implemented pages

Public:

- `/` — landing page with animated product tour, feature sections, pricing/trust content, login/demo CTAs
- `/login`, `/register` — email/password auth with validation and demo access
- `/start-login` — official Deriv OAuth 2.0 start, with an advanced API-token fallback
- `/callback` — OAuth state/code/error handling in the SPA; the code exchange itself happens only in the API
- 404 page

Authenticated workspace (`/app/:tool?`), with all 17 reference tools:

1. Dashboard
2. Bot Builder
3. Charts
4. Bulk Trader
5. Trading Bots
6. Free Bots
7. Over 0 Bot
8. Differs AI
9. SpeedBot
10. Auto Signal
11. Ask AI to Trade
12. Analysis Tool
13. Risk Calculator
14. Quantum Analyzer
15. Copy Trading
16. Aviator
17. DTrader

Administrator console (`/admin/:section?`):

- Overview KPIs and recent orders
- User search, role/status management, paper-wallet adjustment
- Global trade ledger
- Saved strategies
- Copy allocations
- Audit log

## What actually works

- Account registration, login, logout, demo sessions, session refresh and protected routing.
- Official Deriv OAuth 2.0 Authorization Code flow with PKCE, server-side code exchange, state CSRF protection, encrypted access-token storage and authorized-account display.
- Responsive Deriv account dashboard with demo/real account groups, account switching, OAuth connection status, last sync time and live balance updates.
- Server-side authenticated Deriv WebSocket balance bridge using the account OTP endpoint, relayed to the browser over authenticated SSE without exposing tokens or OTPs.
- Manual Deriv Personal Access Token (`pat_...`) connections over the REST accounts API with App-ID validation, plus the legacy WebSocket token fallback as an advanced recovery option.
- Expired, revoked, missing-scope, invalid-code, state-mismatch, invalid-PAT, stream-auth and network-failure handling with a clearly labelled reconnect path.
- scrypt password hashes, HMAC-signed httpOnly session cookies, rate limiting on auth endpoints, account suspension checks.
- Persistent SQLite storage for users, wallets, Deriv connections/OAuth state, trades, strategies, copy follows, notifications, audit logs.
- Paper order creation, bulk orders, settlement, wallet debits/credits, trade history and statistics.
- Digit, direction, accumulator and Aviator settlement rules, including manual Aviator cash-out and crash losses.
- Bot Builder blocks, XML export, deterministic paper engine, saved strategy CRUD.
- Trading bots with tick-gated execution, martingale, TP/SL and activity logs.
- Copy-trading allocations, pause/resume, unfollow and an optional client-side paper copy engine.
- Notifications, admin wallet adjustments, platform stats, audit log and RBAC.
- Responsive desktop/tablet/mobile layouts; headless browser checks confirmed no horizontal overflow at 390 px and 1440 px.

## Intentional limitations

- **No real order execution.** Every order is a paper order in the local database. No Deriv trading endpoint is called.
- **Deriv OAuth needs a registered client.** The OAuth implementation is complete, but this environment has no registered Deriv OAuth client ID or real account, so the full flow was verified against a local mock provider rather than live Deriv. Configure the environment values and redirect URI before claiming a live connection.
- **"AI" tools are local deterministic analytics.** Ask AI is a rule-based prompt parser. Differs AI and Quantum Analyzer use frequency/streak analytics. No external LLM is called.
- **Copy desks are seeded demonstrations.** They are clearly labelled as non-live and place local paper orders only while the copy page is open.
- **Aviator is a local crash simulation.** Crash points are generated client-side with a 3% house edge. It is not connected to Deriv's Aviator product.
- **Public market feed dependency.** The public Deriv WebSocket may be blocked, rate-limited or unavailable. When it is, the UI switches to a clearly labelled simulated feed; this was observed during development (HTTP 520 on the WSS handshake).
- **Rate limiting is in-process.** It is adequate for a single server process but not a distributed deployment.

## Project structure

```text
.
├─ index.html
├─ vite.config.js
├─ package.json
├─ .env.example
├─ public/               favicon, manifest, app icon, reference-style imagery
├─ src/
│  ├─ main.jsx          providers and router bootstrap
│  ├─ App.jsx           routes and auth/admin guards
│  ├─ styles.css        design tokens, components, responsive rules
│  ├─ context/          Auth, Trading/feed, Toast
│  ├─ hooks/            shared bot engine
│  ├─ components/       UI primitives, trading widgets, account modal
│  ├─ pages/            landing, auth, callback, dashboard, admin, 404
│  └─ pages/tools/      17 authenticated tools
├─ server/
│  ├─ index.js          server bootstrap
│  ├─ app.js            Express app, security headers, static SPA, errors
│  ├─ config.js         env config, session signing, token crypto
│  ├─ auth.js           password hashing, sessions, RBAC, validation
│  ├─ db.js             SQLite schema, additive migrations and helpers
│  ├─ deriv.js          public tick + legacy token/PAT authorization
│  ├─ deriv-oauth.js    PKCE, state, token exchange, account lookup, encrypted views
│  ├─ session-payload.js shared user/wallet/Deriv session response
│  ├─ seed.js           idempotent seed
│  ├─ routes/           auth, deriv-oauth, deriv, trades, wallet, strategies, copy, notifications, admin
│  └─ tests/            API and OAuth/PAT integration tests
└─ docs/
   ├─ API.md            endpoint reference
   └─ DERIV_OAUTH.md    OAuth/PAT setup, security model and test matrix
```

## Database

The schema is created automatically in `server/db.js`. Core tables:

- `users` — name, unique email, scrypt hash, role, status, timestamps
- `wallets` — one paper wallet per user, balance and currency
- `deriv_connections` — provider, login id, currency, balance, demo flag, encrypted token/account snapshot, OAuth status, scopes and expiry
- `deriv_oauth_states` — single-use state, optional local user binding, encrypted PKCE verifier, redirect URI, scope and expiry
- `trades` — symbol, contract type, stake, ticks, barrier, prediction, entry/exit, status, P/L, source, timestamps
- `strategies` — JSON configuration owned by a user
- `copy_traders` / `copy_follows` — seeded desks and per-user allocations
- `notifications` — per-user notifications and read state
- `audit_logs` — security-relevant actions, optional metadata and IP
- `settings` — seed bookkeeping

SQLite runs in WAL mode with foreign keys enabled. Deleting a user cascades their wallets, trades, strategies, follows and notifications.

## Security notes

- Passwords use Node `crypto.scryptSync` with per-password salt and constant-time comparison.
- Sessions are HMAC-signed, expiry-checked and delivered as `httpOnly`, `SameSite=Lax` cookies. Set `COOKIE_SECURE=true` with HTTPS.
- Deriv OAuth uses PKCE S256. The authorization code is exchanged only on the backend, the PKCE verifier is encrypted, and the state is single-use, cookie-bound and expiring.
- OAuth access tokens, PKCE verifiers, account snapshots, Personal Access Tokens and legacy API tokens are encrypted with AES-256-GCM and never returned to the browser or logged.
- OAuth access tokens are erased locally when expired or revoked; remote RFC 7009 revocation is attempted when `DERIV_OAUTH_REVOCATION_URL` is configured. PATs are revoked in the Deriv dashboard; disconnect always deletes the local encrypted copy.
- PAT REST calls include the non-secret `Deriv-App-ID` header and a `Bearer` token only from the backend.
- Every data route requires authentication; every admin route additionally requires the `admin` role.
- Auth endpoints have in-memory rate limits.
- API payloads are size-limited to 256 KB; trading values are range-validated server-side.
- Production responses set CSP, `X-Content-Type-Options`, `X-Frame-Options`, referrer and permissions policies (CSP allows the Deriv WSS origin).
- There is no CSRF token. `SameSite=Lax` protects normal cross-site POSTs, but a same-site XSS would defeat it; keep the CSP and dependency updates in place.

## Testing

See [REPORT.md](REPORT.md) for the full test report. Quick run:

```bash
npm test
```

The test suite uses isolated temporary SQLite databases and covers health, auth, RBAC, trade lifecycle, digit/Aviator settlement, bulk orders, strategy ownership, copy follow/pause/unfollow, notifications, wallet reset and admin actions. The Deriv suite uses a local mock provider and covers OAuth PKCE/state security, successful authorization, invalid codes, expired/revoked tokens, missing scope, network failure, account retrieval, token non-exposure, unauthenticated access, disconnect revocation, PAT App-ID validation, encrypted storage, refresh, invalid/under-scoped PAT handling, account selection, OTP balance targets, subscription deduplication, live balance updates, stream authorization, account-lookup failures, balance-socket retry, fatal subscription errors and logout invalidation. Current result: **40/40 passing**; `npm run build` passes with a production React bundle.

## Deployment

### Single server (recommended for this recreation)

1. Provision Node 22.5+ and a persistent disk for the SQLite file.
2. Copy the project and run `npm ci`.
3. Create `.env` with strong secrets, `NODE_ENV=production`, `COOKIE_SECURE=true`, and a persistent `DATABASE_PATH`.
4. Register the production `https://your-domain/callback` URL with Deriv and set `DERIV_OAUTH_CLIENT_ID` plus `DERIV_OAUTH_REDIRECT_URI` to the same value.
5. Run `npm run build`.
6. Start with `npm start` under a process manager (systemd, PM2, Docker, etc.).
7. Put Nginx/Caddy in front for TLS. Proxy `/` and `/api` to the Node port; keep WebSocket upgrades enabled if you later proxy Deriv traffic through the server (the browser currently connects directly to Deriv).
8. Back up the SQLite database and WAL files. Use a scheduled SQLite backup or stop the service before copying.
9. Change the seeded admin password and set a unique `JWT_SECRET`/`TOKEN_ENCRYPTION_KEY`.

### Docker sketch

```dockerfile
FROM node:26-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production PORT=4000 DATABASE_PATH=/data/digitflow.db
VOLUME ["/data"]
EXPOSE 4000
CMD ["npm", "start"]
```

Mount `/data` persistently. Do not bake `.env` into the image.

### Scaling caveat

SQLite and the in-memory rate limiter assume a single Node process. For multiple instances, move to PostgreSQL and a shared rate-limit/session store. The REST contracts can stay the same; only `server/db.js` and the limiter need replacement.

## API reference

See [docs/API.md](docs/API.md) for request/response examples, auth requirements and status codes, and [docs/DERIV_OAUTH.md](docs/DERIV_OAUTH.md) for OAuth registration, configuration and security details.
