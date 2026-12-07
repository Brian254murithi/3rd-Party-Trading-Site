# DigitFlow Pro recreation â€” engineering report

Date: 7 December 2026
Reference: <https://digitflowpro.com/>

## 1. Objective

Recreate the reference product as a complete, working full-stack application rather than a screenshot-only homepage. The result must preserve the visual identity, provide real authentication, persist data, make every visible tool usable, work across desktop and mobile widths, and document exactly what is and is not real.

## 2. Reverse-engineering findings

The reference site is a React single-page application built with Lovable. Its public HTML exposed only a landing shell, `/callback` and `/start-login`; the authenticated product loaded from a single large JS bundle. Inspection of that bundle and the rendered navigation produced:

- A 17-item authenticated tool navigation: Dashboard, Bot Builder, Charts, Bulk Trader, Trading Bots, Free Bots, Over 0 Bot, Differs AI, SpeedBot, Auto Signal, Ask AI to Trade, Analysis Tool, Risk Calculator, Quantum Analyzer, Copy Trading, Aviator, DTrader.
- A dark near-black surface, cyan/violet accents, green/red market colours, compact mono numerals, thin borders and glow/gradient cards.
- Landing sections for product positioning, automation flow, platform capabilities, pricing/trust and a final conversion CTA.
- A Deriv-oriented product vocabulary: volatility indices, Rise/Fall, Over/Under, Matches/Differs, even/odd, automation, signals, risk controls and copy trading.

The reference implementation is proprietary. This recreation uses original source code and new implementation decisions; no private backend behaviour was inferred as fact.

### `authorization_failed` root cause

The inherited `/callback` code selected `params.get('code')` as if it were a legacy Deriv API token and posted it to `/api/auth/deriv`, which sends `{ authorize: token }` over the public WebSocket. An OAuth authorization code is not a WebSocket API token and must be exchanged at Deriv's token endpoint with the original PKCE verifier. The code was never exchanged, so Deriv rejected the authorization. The replacement flow never reuses the OAuth code as a token; see [docs/DERIV_OAUTH.md](docs/DERIV_OAUTH.md).

## 3. Architecture delivered

| Concern | Decision |
| --- | --- |
| Frontend | React 18 + Vite 6 + React Router 6 |
| Styling | Hand-written CSS design system derived from observed tokens, no UI framework |
| API | Express 4 REST API under `/api` |
| Persistence | SQLite via Node's built-in `node:sqlite`, no native module |
| Auth | scrypt password hashing, HMAC-SHA256 session tokens, httpOnly SameSite=Lax cookie |
| Authorization | Role checks on `/api/admin/*`; ownership checks on strategies and trades |
| Deriv OAuth | Official Authorization Code + PKCE; backend exchange, state CSRF protection, encrypted token/account storage |
| Deriv balances | Server-side OTP + authenticated WebSocket bridge; account-scoped SSE relay; no token/OTP in the browser |
| Deriv token storage | AES-256-GCM encryption at rest; access tokens, PKCE verifiers and account snapshots never returned to browser |
| Paper ledger | Server-side stakes, settlement rules, wallet credits/debits and notifications |
| Market data | Public Deriv tick WebSocket in the browser, reconnect plus clearly labelled simulation fallback |
| Tests | Node test runner + Supertest against an isolated temporary database |

## 4. Implemented scope

### Public experience

- Responsive landing page with animated product tour, feature cards, trust/risk copy, login/register/demo entry points and a not-found page.
- Email/password login and registration with screen-level validation.
- Demo session creation.
- Deriv OAuth 2.0 connection page and callback that performs a real server-side authorization-code exchange with PKCE when credentials are configured.
- OAuth is the primary call to action on `/start-login`, the connection modal and the dashboard. Legacy API-token authorization remains only under an explicitly labelled advanced/recovery option.

### Authenticated workspace

All 17 reference tabs are implemented and route correctly:

- **Dashboard** - Deriv account dashboard with demo/real groups, account switching, live/last-verified balance and sync status; plus live/simulated chart, stats, market watch, order ticket, open positions, recent trades and session P/L.
- **Bot Builder** â€” block palette, ordered canvas, inspector, execution plan, XML export/copy, deterministic paper engine, strategy save/load/delete.
- **Charts** â€” line/candle chart, market switching, digit distribution, tick tape and signal summary.
- **Bulk Trader** â€” up to 20 staged rows, templates, mixed contract types, partial success reporting and wallet refresh.
- **Trading Bots / Free Bots / Over 0 Bot** â€” tick-gated paper engines with martingale, stop-loss, take-profit and activity logs.
- **Differs AI** â€” frequency/digit analytics and paper execution; explicitly local, not an external model.
- **SpeedBot** â€” fast-cycle engine with configurable stake/horizon and risk controls.
- **Auto Signal** â€” ranked derived signals with one-click paper execution.
- **Ask AI to Trade** â€” deterministic prompt parser that maps phrases such as markets and â€œover 2â€ to a plan; no external LLM.
- **Analysis Tool** â€” digit warm/cold analysis, streak metrics, chart and suggested contracts.
- **Risk Calculator** â€” stake/stop/take sizing, expectancy and drawdown projections.
- **Quantum Analyzer** â€” local multi-factor digit/signal scoring presented as a research tool, not a prediction claim.
- **Copy Trading** â€” seeded demonstration desks, allocations, pause/resume, unfollow and optional client-side paper copy engine.
- **Aviator** â€” local crash-round animation, auto/manual cash-out, crash losses, round history and ledger; manual cash-out settles at the observed multiplier and only wins if it occurred before the generated crash point.
- **DTrader** â€” manual contract-family desk with Rise/Fall, Over/Under, Matches/Differs, Even/Odd ticket, chart, guide and order history.

### Admin console

- Platform KPIs, recent orders and signup/trade-volume bars.
- User search/pagination, role and status changes, self-demotion protection, last-admin protection.
- Paper wallet adjustment by set or delta.
- Global trade ledger, saved strategies, copy allocations and audit log.

### Cross-cutting

- Responsive navigation and layouts; no horizontal overflow at 390 px or 1440 px in headless checks.
- Loading, empty and error states.
- Toasts, confirmation dialogs, accessible labels, keyboard-focusable controls, reduced-motion CSS.
- Security headers, 256 KB JSON limit, auth rate limits, range validation, no-store API responses and audit logging.
- OAuth state/expiry/reconnect/revocation UI states, authorized-account display and explicit provider labels.
- Account dashboard live states: connecting, live, reconnecting, sync paused/error; demo/real selection is disabled while switching and never fabricates an account.
- Favicon, web manifest and 512 px app icon.

## 5. Deliberate non-claims

These are documented in the UI and README, not hidden:

1. **No real trading.** `LIVE_TRADING_ENABLED=false`; there is no live order code path. Every order is written to the local paper ledger.
2. **Deriv OAuth is implemented but not live-tested in this environment.** No registered Deriv OAuth client ID or real account was supplied. The full flow is covered against a local mock provider; a live connection requires configuring the registered client and redirect URI.
3. **No external AI.** Ask AI, Differs AI and Quantum Analyzer are local deterministic algorithms.
4. **Copy desks are seeded demonstrations**, not live third-party traders.
5. **Aviator is a local simulation**, not Deriv's live Aviator feed.
6. **Market feed can fall back.** The public Deriv WSS was unavailable during validation (handshake returned HTTP 520), so the simulation fallback was exercised. The client does not claim live data when in that mode.

## 6. Test report

### 6.1 Build

Command: `npm run build`

Result: **pass**

- Vite 6.4.6, 1,616 modules transformed.
- Latest production assets:
  - `dist/assets/index-*.css` - 85.74 kB (16.30 kB gzip)
  - `dist/assets/index-*.js` - 453.02 kB (126.88 kB gzip)
- The build script now forces `NODE_ENV=production`; without it, the development `NODE_ENV` in `.env` produced a 1,047 kB React development bundle. The forced production build is 453.02 kB.
- Initial build exposed a wrong import source (`react-router` is not the DOM package in this version). All imports were corrected to `react-router-dom`; the build then passed.
- A runtime-bootstrap gap was also found during review: `TradingProvider` was not mounted. It was added inside `AuthProvider`; authenticated pages then rendered correctly.

### 6.2 API integration suite

Command: `npm test`

Environment: isolated temp SQLite database, seeded users/copy desks, Supertest agents with real cookies.

Result: **40/40 passing** (16 API + 24 OAuth/PAT/balance/security)

Deriv suite (mock provider, isolated database):

| Area | Checks |
| --- | --- |
| Public config | configured status, endpoints, paper mode; client secret absent |
| PKCE/state | S256 challenge, encrypted verifier, state cookie, exact redirect, expiry/mismatch/replay rejection |
| Authorization | successful code exchange, one-time code use, invalid code rejection, no session on failure |
| Token storage | OAuth access token, PAT and account snapshot encrypted at rest; no token in JSON or audit metadata; malformed JSON does not echo authorization material |
| Account retrieval | Bearer-authenticated `/trading/v1/options/accounts`; multiple authorized accounts returned; authorized account selection and foreign-login rejection |
| Live balances | OTP target for OAuth and PAT, token non-exposure, one shared upstream subscription for two SSE subscribers, balance relay to both, SQLite snapshot update, last-unsubscribe teardown, socket retry, fatal subscription error and token clearing |
| Session invalidation | Logout clears the cookie and protected ledger/Deriv routes return `401` |
| Failure states | expired token, provider-revoked token, missing scope, provider/network failure |
| PAT fallback | REST account lookup, App-ID header validation, encrypted token/account snapshot, refresh reuse, invalid/under-scoped/mismatched errors |
| Access control | unauthenticated `/deriv`, `/deriv/refresh`, `/deriv/connect`, `/deriv/stream`, `/deriv/account` rejected; no-link stream returns `404 not_connected` |
| Disconnect | optional remote RFC 7009 revocation plus unconditional local deletion |

Existing API suite:

| Area | Checks |
| --- | --- |
| Health/context | service identity, paper flag, unauthenticated context |
| Registration | input validation, hashed password, wallet creation, session, duplicate rejection |
| Login | bad credentials, seeded demo login, unauthenticated guard |
| Trades | open, wallet debit, win settlement, double-settlement rejection |
| Contract rules | digit settlement, Aviator manual cash-out (`sold`), Aviator crash loss |
| Bulk | partial success and per-row errors |
| Strategies | create/list/update/delete, cross-account 404, validation |
| Copy | follow, allocation persistence, pause, unfollow, invalid allocation |
| Notifications | list and mark-all-read |
| RBAC | non-admin forbidden from admin routes |
| Admin | stats, search, wallet set/delta, self-demotion guard, audit log, trade list |
| Wallet reset | blocked while a position is open, succeeds after settlement |
| Unknown API | JSON 404 |

Observed runtime: approximately 15-40 seconds, depending on machine load.

Required scenario coverage:

| # | Scenario | Evidence |
| --- | --- | --- |
| 1 | Successful OAuth connect and account retrieval | `successful OAuth authorization...`; mock token + accounts endpoint |
| 2 | Invalid/mismatched/replayed callback state | `OAuth callback rejects missing, mismatched and expired state` |
| 3 | Invalid or expired authorization code | `invalid authorization codes are rejected...`; expired-token test |
| 4 | Invalid app ID | PAT `Invalid application` tests; provider-exchange failure test |
| 5 | Insufficient permissions/scope | `missing OAuth scope...`; PAT under-scoped test |
| 6 | Deriv WebSocket failure | `balance socket failures are surfaced as a safe reconnect state` |
| 7 | Account retrieval error | `account retrieval failures are reported without leaking the token`; no-link stream test |
| 8 | Balance subscription failure | `fatal balance subscription errors revoke the token and stream a safe error` |
| 9 | Logout/session invalidation | `logout invalidates the session cookie for protected Deriv and ledger routes` |
| 10 | Responsive demo/real account selection | Account-selection API test; headless 390 px/1440 px DOM checks; demo/real dashboard groups |

### 6.3 Headless browser smoke test

Tooling: Chrome headless with the DevTools Protocol, production build served by Express.

- Authenticated session established through the real `/api/auth/login` endpoint.
- All 17 `/app/*` routes loaded with the app shell, correct tab count and no uncaught runtime exceptions.
- 1440 px desktop: no horizontal overflow (document width 1425 px inside a 1440 px viewport).
- 390 px mobile: landing, dashboard, Aviator, Builder, Copy Trading and admin routes had `scrollWidth === innerWidth`; no horizontal scrolling.
- Admin console rendered KPIs, six navigation sections, two users, a working user table and the wallet modal.
- OAuth UI smoke checks: `/start-login` rendered the unconfigured-OAuth notice with the API-token recovery option under advanced settings; `/callback` rendered the idle callback state. No React runtime failures appeared in the rendered DOM.
- Post-change headless checks: the authenticated dashboard rendered the Deriv account panel, OAuth labels and empty-connection state; the account modal opened with OAuth as the primary path and no visible token input; 390 px mobile had `scrollWidth === innerWidth`; no uncaught runtime exceptions were recorded.
- No front-end console errors other than the expected public Deriv WSS handshake failure; the UI fell back to â€œSIMULATEDâ€ and continued working.

### 6.4 Interactive smoke checks

| Interaction | Result |
| --- | --- |
| DTrader â€œOpen CALL positionâ€ | Toast shown; wallet `10000 â†’ 9990`; one open trade returned by API |
| Bulk Trader â€œSubmit batchâ€ (3 default rows) | â€œ3 paper positions opened.â€; 3 `bulk` trades present in the ledger |
| Bot Builder â€œSave strategyâ€ | â€œStrategy saved to your workspace.â€; strategy count `0 â†’ 1`; saved card appeared |
| Copy Trading â€œCopy this deskâ€ â†’ â€œStart copyingâ€ | â€œFollowing Zara M. with $50.00 per copied paper trade.â€; follow count `1` |
| Aviator place bet with 2.00Ã— auto cash-out | Position opened at `$10`; auto-settled as `sold` at 2.00Ã— for `+$10.00` |
| Admin wallet modal | Opened for the correct user with current balance and delta/set controls |

### 6.5 Current test limitations

- No registered Deriv OAuth client or live Deriv API token was available, so neither authorization path was exercised end-to-end against a real account. OAuth was exercised against a local mock that implements the documented token, accounts and OTP endpoints. The implementation returns safe, specific errors if Deriv rejects the request or is unreachable.
- Live balance delivery to a real Deriv account socket was not verified. Outbound WebSocket probes from this environment previously failed, and `.env` has empty `DERIV_OAUTH_CLIENT_ID`/`DERIV_OAUTH_CLIENT_SECRET`, so OAuth reports `configured: false`. OTP retrieval, target validation, subscription deduplication, balance relay and teardown are covered with a fake socket.
- The public Deriv tick feed was unavailable during validation, so the live branch was not observed end-to-end. The simulation branch was exercised.
- The headless smoke suite is an ad-hoc validation script and is not part of `npm test`; the committed automated suite is the API integration suite. Adding Playwright is the recommended next step for permanent browser regression coverage.
- Visual screenshots were captured for landing, dashboard, Aviator, admin and mobile views but not evaluated by an automated visual-diff service.

## 7. Security review

- No plaintext passwords or Deriv tokens in the database.
- Deriv OAuth uses PKCE S256, a single-use cookie-bound state record, backend-only code exchange and encrypted token/verifier/account storage.
- OAuth errors do not echo authorization codes or tokens; API responses use `Cache-Control: no-store`.
- Expired/revoked tokens are erased locally; optional RFC 7009 remote revocation is attempted when configured.
- Live balance streaming is authenticated and account-scoped; the OAuth token and WebSocket OTP stay in the server process, upstream subscribers are deduplicated per user/account, and the browser receives only balance/status data.
- Session tokens are signed and expiry-checked in constant time.
- Cookie is httpOnly; production can force `Secure`.
- RBAC is enforced server-side, not only by hiding UI.
- Trade settlement logic is server-side; clients cannot submit arbitrary profit.
- Ownership checks protect strategy mutations and trade settlement.
- Admin wallet changes and security events are audited.
- Production CSP restricts scripts/styles/images/connections and allows the Deriv WSS origin.
- Remaining risks: SQLite/in-memory limiters are single-process; no CSRF token (SameSite mitigates); no email verification or password reset; no multi-factor authentication; dependency vulnerabilities must be monitored.

## 8. Deployment summary

1. Use Node 22.5+ (26 recommended).
2. Set strong `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, change seeded admin credentials, set `NODE_ENV=production`, `COOKIE_SECURE=true`.
3. Store `DATABASE_PATH` on a persistent volume.
4. Register the exact production `/callback` URL with Deriv and set `DERIV_OAUTH_CLIENT_ID` / `DERIV_OAUTH_REDIRECT_URI`. If using the manual PAT fallback, also set `DERIV_PAT_APP_ID` or enter the issuing App ID with each token.
5. `npm ci && npm run build && npm start`.
6. Terminate TLS with Nginx/Caddy and proxy to the Node port.
7. Back up the SQLite database and WAL files.

SQLite is appropriate for this single-instance recreation. Multi-instance deployment requires PostgreSQL and a shared rate-limit store.

## 9. Verification commands

```bash
npm install
npm run seed
npm run build
npm test
npm start
```

Seeded credentials are listed in `README.md`. The API reference is in `docs/API.md`.

## 10. Conclusion

The recreation delivers the complete public and authenticated product surface, all 17 tools, persistent accounts and paper trading, an admin console, responsive layouts, and reproducible API tests. Its most important honesty property is explicit separation between the working local application and the parts that still require external credentials or agreements. Deriv OAuth, account selection, the manual PAT REST fallback and the server-side live balance bridge are implemented end-to-end and mock-tested, but a live authorization and live balance socket remain unverified without a registered client, the App ID that issued the PAT and working outbound WebSocket access. Order execution stays paper-only; live Aviator, live copy traders and external AI remain explicitly local/demo features.









