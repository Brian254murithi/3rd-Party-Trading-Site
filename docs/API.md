# API reference

Base URL in development: `http://localhost:4000/api`
Base URL in production: `/api` on the application origin.

All responses are JSON. Errors use:

```json
{ "error": "Human-readable message", "code": "optional_machine_code" }
```

Authentication uses the `dfp_session` httpOnly cookie set by `/auth/login`, `/auth/register`, `/auth/demo`, `/auth/deriv` or the OAuth callback. A bearer token is also accepted through `Authorization: Bearer <session-token>` for tooling, but browsers should rely on the cookie. All API responses are sent with `Cache-Control: no-store`.

## Status codes

| Code  | Meaning                                                                  |
| ----- | ------------------------------------------------------------------------ |
| `200` | OK                                                                       |
| `201` | Created                                                                  |
| `400` | Validation or business-rule failure                                      |
| `401` | Missing/invalid session, or invalid login                                |
| `403` | Suspended account or insufficient role                                   |
| `404` | Resource not found                                                       |
| `409` | Conflict (duplicate email, existing admin, Deriv account already linked) |
| `429` | Auth rate limit exceeded                                                 |
| `500` | Unexpected server error                                                  |
| `502` | Upstream Deriv OAuth/PAT/token/account failure                           |
| `503` | OAuth is not configured                                                  |
| `504` | Upstream Deriv timeout                                                   |

---

## Public

### `GET /health`

No auth.

```json
{
  "ok": true,
  "service": "digitflow-pro-api",
  "version": "1.0.0",
  "environment": "production",
  "live_trading_enabled": false,
  "time": "2026-12-02T19:10:39.384Z"
}
```

### `GET /public/context`

No auth. Returns the current session user if present.

```json
{
  "authenticated": false,
  "user": null,
  "live_trading_enabled": false,
  "execution_mode": "paper",
  "data_source": "Deriv public WebSocket (app_id 1089)",
  "version": "1.0.0"
}
```

---

## Deriv OAuth

See [DERIV_OAUTH.md](DERIV_OAUTH.md) for registration and security details.

### `GET /deriv/oauth/status`

Public. Returns whether OAuth is configured and the non-secret configuration surface.

```json
{
  "provider": "deriv-oauth2-pkce",
  "configured": true,
  "missing": [],
  "redirect_uri": "http://localhost:5173/callback",
  "scope": "trade",
  "authorization_endpoint": "https://auth.deriv.com/oauth2/auth",
  "token_endpoint": "https://auth.deriv.com/oauth2/token",
  "api_base_url": "https://api.derivws.com",
  "revocation_configured": false,
  "execution_mode": "paper",
  "live_trading_enabled": false
}
```

The client secret is never returned.

### `GET /deriv/oauth/start`

Creates a 256-bit state, PKCE S256 verifier/challenge, stores the verifier encrypted with a short expiry, sets the httpOnly `dfp_oauth_state` cookie and redirects (`302`) to Deriv's authorization URL. An existing session binds the request to that local profile. Rate limited: 20/minute.

If OAuth is not configured it returns `503 oauth_not_configured`.

### `POST /deriv/oauth/callback`

Body:

```json
{ "code": "AUTHORIZATION_CODE", "state": "RANDOM_STATE" }
```

Validates the cookie and one-time database state, consumes the state, exchanges the code on the backend with the encrypted PKCE verifier, fetches `GET /trading/v1/options/accounts`, encrypts the access token and account snapshot, links or creates the local profile, and sets the session cookie. Rate limited: 15/minute.

Success returns the same session payload as login, including the safe `deriv` view. No token material is returned.

Safe error codes include:

| Code                                  | HTTP          | Meaning                                               |
| ------------------------------------- | ------------- | ----------------------------------------------------- |
| `oauth_callback_invalid`              | `400`         | Missing code/state                                    |
| `oauth_state_invalid`                 | `400`         | State cookie or database record mismatch              |
| `oauth_state_used`                    | `400`         | State already consumed                                |
| `oauth_state_expired`                 | `400`         | State past its short TTL                              |
| `invalid_authorization_code`          | `400`         | Deriv rejected the code as invalid/expired/used       |
| `oauth_session_mismatch`              | `401`         | Authenticated start and callback profiles differ      |
| `oauth_account_conflict`              | `409`         | Deriv account already linked to another local profile |
| `oauth_client_rejected`               | `502`         | Deriv rejected the client configuration               |
| `oauth_token_exchange_failed`         | `502`         | Provider token endpoint failure                       |
| `oauth_unavailable` / `oauth_timeout` | `502` / `504` | Network failure or timeout                            |

---

## Authentication

### `POST /auth/register`

Body:

```json
{
  "name": "Ada Trader",
  "email": "ada@example.com",
  "password": "StrongPass123!"
}
```

- Name: at least 2 characters
- Email: valid, unique (case-insensitive)
- Password: 8–128 characters
- Rate limited: 12/minute per IP + path

Success `201`:

```json
{
  "user": {
    "id": "usr_...",
    "name": "Ada Trader",
    "email": "ada@example.com",
    "role": "user",
    "status": "active"
  },
  "wallet": { "user_id": "usr_...", "balance": 10000, "currency": "USD" },
  "deriv": null
}
```

### `POST /auth/login`

```json
{ "email": "demo@digitflowpro.local", "password": "Demo12345!" }
```

Success `200` returns the same session payload as registration. Invalid credentials return `401`. Suspended accounts return `403`. Rate limited: 20/minute per IP + path.

### `POST /auth/logout`

Requires auth. Clears the session cookie. Returns `{ "ok": true }`.

### `GET /auth/me`

Requires auth. Returns user, paper wallet and optional Deriv connection snapshot. Returns `401` without a valid session.

### `POST /auth/demo`

Creates a fresh throwaway demo account with a `$10,000` paper wallet and signs it in. Rate limited: 10/minute.

### `POST /auth/deriv`

Advanced fallback: authorizes a legacy Deriv API token over the public WebSocket, or a Personal Access Token (`pat_...`) over Deriv's REST accounts API, and signs in the linked local profile (creating one if needed). It does not accept OAuth authorization codes; those must use `/deriv/oauth/callback`.

```json
{ "token": "pat_...", "appId": "app12345" }
```

`appId` is the App ID that issued a PAT and falls back to `DERIV_PAT_APP_ID`. It is ignored for legacy tokens. The token is encrypted at rest and never returned. No real order is placed. Returns the same session payload as login.

### `POST /auth/bootstrap-admin`

Creates the first administrator only when no administrator exists. After the seed has run it returns `409`.

```json
{ "name": "Admin", "email": "admin@example.com", "password": "Admin12345!" }
```

---

## Deriv connection (authenticated)

### `GET /deriv`

```json
{
  "connection": {
    "provider": "oauth2",
    "loginid": "VRTC12345",
    "currency": "USD",
    "balance": 10000,
    "is_virtual": true,
    "status": "active",
    "expired": false,
    "expires_at": "2027-01-02T12:00:00.000Z",
    "scopes": ["trade"],
    "accounts": [
      {
        "loginid": "VRTC12345",
        "currency": "USD",
        "balance": 10000,
        "is_virtual": true,
        "account_type": "demo",
        "status": "active",
        "group": "demo",
        "selected": true
      }
    ],
    "account_type": "demo",
    "account_count": 1,
    "selected": true,
    "connected_at": "2026-12-03T...",
    "updated_at": "2026-12-03T...",
    "last_verified_at": "2026-12-03T..."
  }
}
```

`connection` is `null` when not linked. Token fields, PKCE verifiers, OTPs and authorization codes are never present. `selected` marks the account currently shown by the workspace; `account_count` is derived from the authorized account list.

`status` is one of `active`, `expired`, `revoked` or `insufficient_scope`. A legacy API-token connection uses `provider: "api_token"`, a Personal Access Token uses `provider: "pat"`, and OAuth uses `provider: "oauth2"`. PATs and legacy tokens have empty scopes and no expiry.

### `POST /deriv/connect`

Advanced token fallback:

```json
{ "token": "pat_...", "appId": "app12345" }
```

For a `pat_...` token, the backend calls `GET /trading/v1/options/accounts` with `Authorization: Bearer` and `Deriv-App-ID`; for a legacy token it uses the public WebSocket. `appId` falls back to `DERIV_PAT_APP_ID`. The token and account snapshot are encrypted. Returns `{ "connection": {...}, "notice": "..." }`. Rate limited: 10/minute. Connecting a token replaces an existing OAuth connection.

### `POST /deriv/account`

Selects one of the accounts returned by Deriv:

```json
{ "loginid": "CR123456" }
```

The value is matched against the stored, authorized account snapshot before the selected row is updated. Unknown or foreign account identifiers return `400` with `code: "deriv_account_unknown"`; they are never fetched from the browser. The response is `{ "connection": {...} }`.

### `GET /deriv/stream?loginid=VRTC12345`

Authenticated Server-Sent Events stream for the selected account. The route verifies the session cookie and that `loginid` belongs to the stored authorization. It returns:

- `snapshot`: the safe `connection` object.
- `status`: `connecting`, `live`, `reconnecting`, `error` or `disconnected`, with an optional `error` and `retry_in_ms`.
- `balance`: `{ loginid, balance, currency, synced_at }` after a successful Deriv balance subscription.
- `stream-error`: safe `{ code, message, fatal }` when the upstream bridge cannot continue.

The Deriv access token and the WebSocket OTP are used only inside the server process and never appear in an SSE event or URL. The browser reconnects automatically after transient disconnects. `404 not_connected` means no Deriv link exists; `409 deriv_not_live` means the link is expired, revoked or missing scope; `400 deriv_account_unknown` means the login ID is not authorized.

### `POST /deriv/refresh`

Requires a stored connection. For OAuth, checks the stored expiry, calls `GET /trading/v1/options/accounts` with the decrypted Bearer token from the server, and returns `{ "connection": {...} }`. A PAT reuses its stored App ID and the same REST endpoint. A legacy token re-authorizes over WebSocket. Rate limited: 20/minute.

OAuth and PAT refresh errors:

| Code                                         | HTTP          | Action                                                    |
| -------------------------------------------- | ------------- | --------------------------------------------------------- |
| `oauth_token_expired`                        | `401`         | OAuth token cleared; reconnect                            |
| `authorization_revoked`                      | `401`         | OAuth token cleared; reconnect                            |
| `oauth_insufficient_scope`                   | `403`         | OAuth token retained; register/request the required scope |
| `oauth_unavailable` / `oauth_timeout`        | `502` / `504` | Token retained; retry later                               |
| `pat_invalid_token`                          | `401`         | PAT cleared; reconnect with a valid token                 |
| `pat_app_id_invalid` / `pat_app_id_required` | `400`         | Correct the issuing App ID; connection retained           |
| `pat_insufficient_scope`                     | `403`         | PAT retained; status becomes `insufficient_scope`         |

### `DELETE /deriv/connect`

Deletes the stored connection and encrypted token/account snapshot. For OAuth it first attempts remote RFC 7009 revocation when `DERIV_OAUTH_REVOCATION_URL` is configured. PATs must be revoked separately in the Deriv dashboard; local deletion always occurs. Returns:

```json
{ "ok": true, "local_revoked": true, "remote_revoked": false }
```

---

## Wallet (authenticated)

### `GET /wallet`

```json
{
  "wallet": {
    "user_id": "usr_...",
    "balance": 10000,
    "currency": "USD",
    "updated_at": "..."
  }
}
```

### `POST /wallet/reset`

Resets the paper balance to `10000`. Returns `400` while any paper position is open.

```json
{ "wallet": { "...": "..." } }
```

---

## Trades (authenticated)

Supported `contract_type` values:

`CALL`, `PUT`, `RISE`, `FALL`, `DIGITOVER`, `DIGITUNDER`, `DIGITMATCH`, `DIGITDIFF`, `DIGITEVEN`, `DIGITODD`, `ACCU`, `AVIATOR`.

### `GET /trades?limit=50&status=open`

- `limit`: 1–200, default 50
- `status`: optional `open`, `won`, `lost`, `sold`

```json
{
  "trades": [
    {
      "id": "trd_...",
      "symbol": "R_100",
      "symbol_name": "Volatility 100 Index",
      "contract_type": "CALL",
      "stake": 10,
      "duration_ticks": 5,
      "barrier": null,
      "prediction": "rise",
      "entry_spot": 100,
      "exit_spot": 101.2,
      "exit_digit": 2,
      "multiplier": null,
      "payout_rate": 0.95,
      "status": "won",
      "profit": 9.5,
      "source": "manual",
      "strategy_id": null,
      "created_at": "...",
      "settled_at": "..."
    }
  ]
}
```

### `POST /trades`

Opens one paper position and debits the wallet immediately.

Direction example:

```json
{
  "symbol": "R_100",
  "symbol_name": "Volatility 100 Index",
  "contract_type": "CALL",
  "stake": 10,
  "duration_ticks": 5,
  "entry_spot": 100,
  "source": "dtrader"
}
```

Digit example:

```json
{
  "symbol": "R_50",
  "contract_type": "DIGITOVER",
  "stake": 5,
  "duration_ticks": 3,
  "barrier": 5,
  "entry_spot": 1234.56,
  "source": "manual"
}
```

Accumulator example:

```json
{
  "symbol": "R_75",
  "contract_type": "ACCU",
  "stake": 10,
  "duration_ticks": 5,
  "multiplier": 1.03,
  "entry_spot": 5000,
  "source": "manual"
}
```

Aviator example (barrier is the auto target, or `100` for manual cash-out):

```json
{
  "symbol": "R_100",
  "contract_type": "AVIATOR",
  "stake": 5,
  "duration_ticks": 1,
  "barrier": 100,
  "prediction": "manual",
  "entry_spot": 1,
  "source": "aviator"
}
```

Success `201`:

```json
{ "trade": { "...": "..." }, "wallet": { "balance": 9990, "...": "..." } }
```

Range rules: stake `0.35–1000`, duration `1–10` ticks, digit barrier `0–9`, accumulator multiplier `1.01–1.20`, Aviator barrier `1.01–100`.

### `POST /trades/bulk`

Creates up to 20 positions. Each item uses the same shape as `POST /trades`. Partial success is supported.

```json
{
  "trades": [
    {
      "symbol": "R_10",
      "contract_type": "CALL",
      "stake": 2,
      "entry_spot": 100
    },
    { "symbol": "R_10", "contract_type": "NOPE", "stake": 2 }
  ]
}
```

Success `201` when at least one row is created (otherwise `400`):

```json
{
  "trades": [{ "...": "..." }],
  "errors": [{ "index": 1, "error": "Unsupported contract type." }],
  "wallet": { "balance": 9998, "...": "..." }
}
```

### `POST /trades/:id/settle`

Only the owner may settle an open trade. The server calculates the result; clients provide the observed exit.

Direction:

```json
{ "exit_spot": 101.2, "exit_digit": 2 }
```

Digits can supply `exit_digit` directly or an `exit_spot` from which the digit is derived.

Accumulator:

```json
{ "exit_spot": 5100 }
```

Aviator with manual cash-out (settles as `sold` when `cashout <= crash`):

```json
{ "cashout": 2.5, "crash": 3.2 }
```

Aviator with auto cash-out / crash only (barrier is the stored target):

```json
{ "crash": 1.4 }
```

Returns the updated trade and wallet. A closed trade cannot be settled again (`400`).

### `GET /trades/stats`

```json
{
  "stats": {
    "total": 12,
    "closed": 10,
    "open": 2,
    "wins": 6,
    "win_rate": 60,
    "volume": 120,
    "pnl": 14.2,
    "by_day": { "2026-12-02": 14.2 }
  }
}
```

`win_rate` counts `won` only; Aviator `sold` orders are profitable but reported separately in the UI.

---

## Strategies (authenticated)

### `GET /strategies`

```json
{
  "strategies": [
    {
      "id": "str_...",
      "name": "My builder strategy",
      "config": { "nodes": [] },
      "created_at": "...",
      "updated_at": "..."
    }
  ]
}
```

### `POST /strategies`

```json
{ "name": "My builder strategy", "config": { "nodes": [], "plan": {} } }
```

Name 2–60 characters; config must be an object serialized under 20 KB.

### `PUT /strategies/:id`

Owner only. Body: `name`, `config`. Returns the updated strategy. Unknown IDs or other owners' IDs return `404`.

### `DELETE /strategies/:id`

Owner only. Returns `{ "ok": true }`.

---

## Copy trading (authenticated)

### `GET /copy`

Returns all seeded demonstration desks with the caller's follow state:

```json
{
  "traders": [
    {
      "id": "ctr_amina",
      "name": "Amina K.",
      "handle": "amina_flow",
      "strategy": "Differs pressure · Volatility 100",
      "win_rate": 78.4,
      "total_return": 214.8,
      "followers": 1284,
      "risk": "Medium",
      "markets": ["R_100", "1HZ100V"],
      "accent": "#00c786",
      "sparkline": [12, 18, 15],
      "following": true,
      "allocation": 50,
      "active": true
    }
  ]
}
```

These are seeded illustrative desks, not live third-party traders.

### `POST /copy/:id/follow`

```json
{ "allocation": 75 }
```

Allocation must be `10–1000`. Creates or reactivates a follow. Returns `{ "ok": true, "trader": {...} }`.

### `POST /copy/:id/pause`

```json
{ "active": false }
```

Pauses or resumes an existing follow. Returns `{ "ok": true, "active": false }`.

### `DELETE /copy/:id/follow`

Removes the allocation. Returns `{ "ok": true }`.

---

## Notifications (authenticated)

### `GET /notifications`

Returns up to 40 newest notifications:

```json
{
  "notifications": [
    {
      "id": "ntf_...",
      "title": "Trade settled in profit",
      "body": "R_100 CALL closed +$9.50.",
      "tone": "success",
      "read": false,
      "created_at": "..."
    }
  ]
}
```

### `POST /notifications/read-all`

Marks every notification read. Returns `{ "ok": true }`.

### `POST /notifications/:id/read`

Marks one owned notification read. Returns `{ "ok": true }` (also for an unknown id, idempotently).

---

## Admin (authenticated + `admin` role)

All admin routes return `403` for non-admins.

### `GET /admin/stats`

```json
{
  "stats": {
    "users": 3,
    "active_users": 3,
    "trades": 12,
    "open_trades": 1,
    "volume": 120,
    "pnl": 14.2,
    "strategies": 2,
    "follows": 1,
    "total_balance": 29750,
    "signups": [{ "day": "2026-12-02", "count": 3 }],
    "trade_days": [{ "day": "2026-12-02", "count": 12, "volume": 120 }]
  }
}
```

### `GET /admin/users?q=search&page=1`

20 users per page, newest first. Search is case-insensitive over name/email.

```json
{
  "users": [
    {
      "id": "usr_...",
      "name": "Demo Trader",
      "email": "demo@digitflowpro.local",
      "role": "user",
      "status": "active",
      "created_at": "...",
      "last_login_at": "...",
      "balance": 10000,
      "currency": "USD",
      "trade_count": 4,
      "strategy_count": 1
    }
  ],
  "page": 1,
  "total": 1,
  "pages": 1
}
```

### `PATCH /admin/users/:id`

```json
{ "role": "user", "status": "active" }
```

- Roles: `user`, `admin`
- Statuses: `active`, `suspended`
- Admins cannot demote or suspend their own account.
- The last administrator cannot be demoted.

Returns `{ "ok": true }`.

### `POST /admin/users/:id/wallet`

Set an exact balance:

```json
{ "set": 1234.5 }
```

Or apply a delta (clamped at zero):

```json
{ "delta": -34.5 }
```

Limits: absolute values up to `1,000,000`. Returns `{ "wallet": {...} }` and writes an audit entry.

### `GET /admin/trades?limit=100`

All accounts, joined with user email. `limit` is capped at 200.

```json
{
  "trades": [
    {
      "id": "trd_...",
      "email": "demo@digitflowpro.local",
      "symbol": "R_100",
      "...": "..."
    }
  ]
}
```

### `GET /admin/strategies`

Newest 100 strategies with owner email and parsed `config`.

### `GET /admin/follows`

Newest 100 copy allocations with owner email and trader name.

### `GET /admin/audit`

Newest 100 audit entries, parsed `meta`:

```json
{
  "logs": [
    {
      "id": "aud_...",
      "user_id": "usr_...",
      "email": "admin@digitflowpro.local",
      "action": "admin.wallet_adjust",
      "meta": { "target": "usr_...", "next": 1200 },
      "ip": "::1",
      "created_at": "..."
    }
  ]
}
```

---

## Unknown routes

`/api/*` unknown paths return `404` with `{ "error": "API endpoint not found" }`.

## Where valuing and settlement happen

- Order prices are fixed paper payout rates in `server/deriv.js`.
- Settlement is performed server-side in `server/routes/trades.js`; client-supplied values are validated and cannot set arbitrary profit.
- Market ticks are public Deriv quotes. The browser connects directly to Deriv's public WebSocket. If that connection fails, a seeded local random-walk feed is used and the UI displays a simulation banner.
