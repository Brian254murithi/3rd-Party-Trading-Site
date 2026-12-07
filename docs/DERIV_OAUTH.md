# Deriv OAuth 2.0 integration

This project uses Deriv's official **OAuth 2.0 Authorization Code flow with PKCE** for connecting a Deriv account. It also supports a manual **Personal Access Token** (`pat_...`) fallback over Deriv's REST accounts API. Live order execution remains disabled.

Official references:

- <https://developers.deriv.com/docs/intro/oauth/>
- <https://developers.deriv.com/docs/options/get-accounts/>

## What caused `authorization_failed`

The old `/callback` implementation treated either `token` or `code` from the URL as a legacy Deriv API token:

```js
const token = params.get('token') || params.get('code');
auth.derivLogin(token); // POST /api/auth/deriv -> WebSocket { authorize: token }
```

Deriv's OAuth callback returns `?code=...&state=...`. That `code` is an authorization code, not a Deriv API token, and it must be exchanged at `https://auth.deriv.com/oauth2/token` with the original PKCE verifier. Sending it to the WebSocket `authorize` request therefore fails as an invalid authorization.

The replacement flow:

1. Backend creates a random `state` and PKCE `code_verifier`.
2. Backend stores the verifier encrypted and returns the authorization URL with the S256 challenge.
3. Deriv redirects to `/callback?code=...&state=...`.
4. The SPA posts `code` and `state` to `POST /api/deriv/oauth/callback`.
5. The backend validates the state cookie and one-time database record.
6. The backend exchanges the code for an access token using the verifier.
7. The backend calls `GET /trading/v1/options/accounts` with the Bearer token.
8. The access token and account snapshot are encrypted before being stored.
9. The token is never returned to the browser or written to logs.

## 1. Register the Deriv OAuth app

Register an OAuth2 app in the Deriv developer dashboard and configure:

- Application/client ID
- Redirect URI
- Allowed scopes

The redirect URI must match `DERIV_OAUTH_REDIRECT_URI` **exactly**. A mismatch commonly appears as `invalid_client`, `invalid_grant` or a redirect error.

Local development example:

```text
http://localhost:5173/callback
```

Production example:

```text
https://your-domain.example/callback
```

Do not use a trailing slash unless it is registered with one.

## 2. Environment variables

Add these to `.env`:

```dotenv
DERIV_OAUTH_CLIENT_ID=app12345
DERIV_OAUTH_REDIRECT_URI=http://localhost:5173/callback
DERIV_OAUTH_SCOPE=trade

DERIV_OAUTH_AUTH_URL=https://auth.deriv.com/oauth2/auth
DERIV_OAUTH_TOKEN_URL=https://auth.deriv.com/oauth2/token
DERIV_API_BASE_URL=https://api.derivws.com

# Separate from DERIV_APP_ID. App ID that issued a manual PAT (pat_...).
# Leave blank to enter the App ID alongside the token in the account UI.
DERIV_PAT_APP_ID=

# Deriv documents public OAuth2 clients that use PKCE and do not use a secret.
# Leave blank unless Deriv explicitly registered a confidential client for you.
DERIV_OAUTH_CLIENT_SECRET=

# Optional RFC 7009 revocation endpoint. Blank means local token deletion only.
DERIV_OAUTH_REVOCATION_URL=

DERIV_OAUTH_STATE_TTL_MS=600000
DERIV_OAUTH_TIMEOUT_MS=15000
DERIV_OAUTH_STATE_COOKIE=dfp_oauth_state
```

`DERIV_OAUTH_CLIENT_SECRET` is read only by the backend token/revocation requests. It is never returned by `/api/deriv/oauth/status`, embedded in the SPA bundle or logged.

### Why the default scope is `trade`

Deriv's `GET /trading/v1/options/accounts` endpoint lists the authorized Options accounts and documents the `trade` scope as required. This application uses that endpoint only for read-only account display. No proposal, buy, sell, or other order endpoint is called.

If the registered app does not allow `trade`, authorization fails with `invalid_scope`. If the token is missing `trade`, account lookup returns `403` and the UI reports `oauth_insufficient_scope`.

## 3. Manual Personal Access Token fallback

`pat_...` tokens are different from both legacy WebSocket API tokens and OAuth authorization codes. When the token starts with `pat_`, the backend uses Deriv's REST API instead of the WebSocket `authorize` request:

```http
GET /trading/v1/options/accounts
Authorization: Bearer pat_...
Deriv-App-ID: <the-app-id-that-issued-the-token>
Accept: application/json
```

The App ID is not a secret, but it must be the app that issued the PAT. The public `DERIV_APP_ID=1089` used for market data is not interchangeable with a PAT's application. If Deriv returns `401 Invalid application`, enter the correct App ID.

In the account panel, choose **Use an API token instead**, paste the PAT, and enter the **Deriv App ID** when the field appears. Alternatively, set `DERIV_PAT_APP_ID` on the server and leave the UI field blank. The token and returned account snapshot are encrypted with AES-256-GCM and are never returned by the API.

PATs are long-lived credentials. Revoke or rotate them from the Deriv dashboard; disconnecting in this app always deletes the local encrypted copy. The REST fallback is read-only and does not place orders.

## 4. Start the app

```bash
npm install
copy .env.example .env
npm run seed
npm run dev
```

Open <http://localhost:5173/start-login> and choose **Continue with Deriv**.

If you want to link Deriv to an **existing email/password profile**, sign in first and start the connection from the account panel. An unauthenticated OAuth start will sign into the already-linked profile when one exists, or create a new local profile named after the primary Deriv account.

For a production build:

```bash
npm run build
npm start
```

Set `COOKIE_SECURE=true` and serve over HTTPS, except for localhost development.

## API endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/deriv/oauth/status` | Public | Whether OAuth is configured, redirect URI, scope and endpoints. Never returns the secret. |
| `GET` | `/api/deriv/oauth/start` | Optional session | Creates state + PKCE, sets the state cookie, redirects to Deriv. |
| `POST` | `/api/deriv/oauth/callback` | Public + state cookie | Validates state, exchanges the code, reads accounts, links/creates the local profile, sets the session cookie. |
| `POST` | `/api/auth/deriv` | Public token entry | Signs in/link with a legacy token or a PAT; OAuth authorization codes must use the callback route. |
| `GET` | `/api/deriv` | Required | Returns the safe Deriv connection view. No token fields. |
| `POST` | `/api/deriv/account` | Required | Selects an authorized demo/real account from the encrypted account snapshot. |
| `GET` | `/api/deriv/stream` | Required | Authenticated SSE: safe snapshot/status/balance events; the browser never receives the OAuth token or OTP. |
| `POST` | `/api/deriv/refresh` | Required | Re-reads accounts with the Bearer token or revalidates a legacy API token. |
| `DELETE` | `/api/deriv/connect` | Required | Deletes local encrypted data, closes live streams and attempts remote revocation if configured. |

### Example connection view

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
    "connected_at": "2026-12-03T12:00:00.000Z",
    "updated_at": "2026-12-03T12:00:00.000Z",
    "last_verified_at": "2026-12-03T12:00:00.000Z"
  }
}
```

No `token_enc`, access token, authorization code, WebSocket OTP or PKCE verifier is included.

## Live balance bridge

The browser does not connect to a private Deriv account socket directly. For the selected account, the server:

1. Decrypts the OAuth/PAT token from SQLite.
2. Calls `POST /trading/v1/options/accounts/{loginid}/otp` on `https://api.derivws.com` with the Bearer token (and `Deriv-App-ID` for a PAT).
3. Opens the returned short-lived WebSocket URL and sends `{ "balance": 1, "subscribe": 1 }`.
4. Relays only `{ loginid, balance, currency, synced_at }` to the authenticated SSE response.
5. Updates the encrypted account snapshot and selected balance in SQLite, with duplicate-subscription prevention, reconnect backoff, a connect timeout and safe error mapping.

There is one upstream subscription per `(user, loginid)` entry regardless of how many browser tabs are open. The last browser unsubscribe closes the socket, sends `forget` when a subscription ID exists, and removes the entry. Expired/revoked connections return `409 deriv_not_live`; unknown login IDs return `400 deriv_account_unknown`; the stream never includes an OTP.

## Security controls

- **No Deriv password.** Authentication and consent happen on Deriv's domain.
- **No client secret in the browser.** Deriv's documented public-client flow uses PKCE and no secret. The optional secret is server-only.
- **State CSRF protection.** A random 256-bit state is stored in the database, bound to a short-lived httpOnly cookie, tied to the local session when initiated from an authenticated profile, and consumed once.
- **PKCE S256.** A 64-byte random verifier is generated per request, stored encrypted, and cleared from the database when the state is consumed. Only the SHA-256 challenge goes to Deriv.
- **Server-side code exchange.** The authorization code never goes to a third-party service from the browser and is never logged.
- **Encrypted at rest.** OAuth access tokens, PKCE verifiers, PATs and account snapshots use AES-256-GCM through `TOKEN_ENCRYPTION_KEY`.
- **PAT App-ID validation.** PAT REST calls send `Authorization: Bearer` and the non-secret `Deriv-App-ID` only from the backend. A wrong or missing App ID is reported safely.
- **No token in responses or URLs.** API/SSE responses expose only safe connection/account metadata. WebSocket OTPs are fetched and consumed server-side.
- **Authenticated SSE ownership check.** `/api/deriv/stream` requires the session cookie and verifies that the requested login ID is in the user's stored authorization before opening any upstream socket.
- **No fabricated balances.** The dashboard displays only the safe account snapshot returned by Deriv and the live `balance` payload from the authenticated bridge.
- **Rate limits.** `/start` is limited to 20/minute, `/callback` to 15/minute, `/stream` to 60/minute and `/account` to 30/minute per IP and path.
- **Cache prevention.** `/api/*` responses are sent with `Cache-Control: no-store`.
- **Paper-only.** No live order code path exists. `LIVE_TRADING_ENABLED=false` remains the default.

## Expiry, revocation and failure handling

Deriv access tokens expire. Deriv does not issue refresh tokens to third-party apps; its documented remedy is to run the authorization flow again.

| State | Detection | UI/API behavior |
| --- | --- | --- |
| Expired | Stored `expires_at` has passed | Local token is cleared, status becomes `expired`, refresh returns `401 oauth_token_expired`, UI shows **Reconnect** |
| Revoked/invalid | Accounts endpoint returns `401` | Local token is cleared, status becomes `revoked`, refresh returns `401 authorization_revoked` |
| Missing OAuth scope | Accounts endpoint returns `403` | Token retained, status becomes `insufficient_scope`, refresh returns `403 oauth_insufficient_scope` |
| PAT invalid/revoked | PAT accounts endpoint returns `401` | Local PAT cleared, status becomes `revoked`, refresh returns `401 pat_invalid_token` |
| PAT wrong App ID | Deriv returns `Invalid application` | `400 pat_app_id_invalid`; existing connection untouched |
| PAT missing App ID | No App ID in request or `DERIV_PAT_APP_ID` | `400 pat_app_id_required`; existing connection untouched |
| PAT missing scope | PAT accounts endpoint returns `403` | Token retained, status becomes `insufficient_scope`, refresh returns `403 pat_insufficient_scope` |
| Invalid/used OAuth code | Token endpoint returns `invalid_grant` | `400 invalid_authorization_code`; state is single-use and cannot be replayed |
| State mismatch/expiry | Cookie/database comparison | `400 oauth_state_invalid` or `oauth_state_expired` |
| Network/timeout | Fetch failure | `502 oauth_unavailable`, `504 oauth_timeout` or `502 oauth_token_exchange_failed` |
| Account not authorized | Selection/stream login ID not in stored snapshot | `400 deriv_account_unknown`; no upstream request is made |
| Connection not live | Stored status is expired/revoked/insufficient scope | `409 deriv_not_live`; the dashboard offers reconnect |
| OTP fetch rejected | Deriv returns `401`/`403`/`Invalid application` | Safe stream status/error; token is retained unless Deriv marks it revoked |
| Balance socket fails | DNS/TLS/upstream error or no balance response | `status: reconnecting` with capped exponential backoff; the snapshot remains visible |
| Balance subscription rejected | Deriv `error` message on the account socket | Safe `stream-error`; fatal authorization/scope errors require reconnect |
| Disconnect | User action | Local encrypted token deleted, streams closed; optional remote RFC 7009 revocation attempted if configured |

Deriv's public OAuth documentation does not currently publish a token-revocation endpoint for third-party apps. The app therefore always revokes locally. If your deployment has an RFC 7009 endpoint, set `DERIV_OAUTH_REVOCATION_URL`; the response reports `remote_revoked: true|false` and the audit log records the result.

## Test results

`npm test` runs the full suite against isolated temporary databases. OAuth and PAT tests use a local mock Deriv token/accounts server; no real client credentials or real account were used.

Verified cases:

1. Public status never exposes the client secret.
2. Start generates PKCE S256, encrypted verifier, state cookie and exact redirect URI.
3. Missing, mismatched, expired and replayed state are rejected.
4. Invalid authorization codes return a safe error and create no session.
5. Successful authorization exchanges the code, creates/links a local profile, encrypts the token and account snapshot, and returns no token material.
6. Authenticated refresh sends the Bearer token only from the backend.
7. Expired tokens are cleared and marked expired.
8. Revoked tokens are cleared and marked revoked.
9. Missing scope is reported without deleting the still-valid token.
10. Provider token-exchange failures return safe errors.
11. Unauthenticated Deriv data routes return `401`.
12. Disconnect attempts remote revocation and always deletes local data.
13. Malformed callback JSON is rejected without echoing authorization material.
14. PAT connection uses the REST accounts endpoint, requires the correct App ID, and encrypts the token/account snapshot.
15. PAT refresh reuses the stored App ID and returns no token material.
16. Invalid, under-scoped and mismatched PATs return safe errors without leaking the token.
17. An authorized account can be selected; foreign login IDs are rejected without an upstream lookup.
18. OAuth and PAT balance targets use the OTP endpoint and never include the access token in the returned target.
19. Two browser subscribers share one upstream subscription; a balance update reaches both, updates SQLite, and the last unsubscribe closes the socket.
20. Unauthenticated stream/account routes return `401`; a signed-in profile with no Deriv link gets `404 not_connected`.
21. Account lookup failures return `502 oauth_account_lookup_failed`, retain the token and do not echo it.
22. Logout invalidates the session for `/auth/me`, the ledger and the Deriv stream.
23. An upstream balance-socket construction failure produces a safe `reconnecting` status with backoff.
24. A fatal balance-subscription provider error streams a safe fatal error and clears the invalid token.

Latest run: **40/40 tests passing** (16 existing API tests + 24 OAuth/PAT/balance/security tests). `npm run build` also passes.

## Not tested against live Deriv

A real authorization could not be completed because no registered Deriv OAuth client ID/redirect URI was supplied for this environment. The implementation follows the published endpoints and request/response shapes, and the full flow is covered by a mock provider integration test. Do not claim a live Deriv OAuth success until a registered client completes the flow against a real account.

A PAT supplied for live testing reached Deriv's REST API, but Deriv returned `401 Invalid application` because the configured public `DERIV_APP_ID=1089` was not the app that issued the token. No live PAT account was linked. The token was not stored in the app database, written to `.env`, or returned by the API. Supply the correct issuing App ID and a fresh PAT (entered in the account UI, not a chat message) to complete live PAT validation.

The legacy API-token path remains available as an advanced fallback. It is verified against Deriv's WebSocket API, but no live token was available in this environment either.

Live account balance streaming was not verified end-to-end. Outbound WebSocket probes from this environment previously failed, and no live OAuth token could be issued with the empty `DERIV_OAUTH_CLIENT_ID`/`DERIV_OAUTH_CLIENT_SECRET`. The OTP request, target validation, subscription deduplication, balance relay, SQLite update and teardown paths are covered with a fake socket and mock OTP provider. Revalidate against a real registered client and account before claiming live balance success.

At the time of writing, `.env` has empty `DERIV_OAUTH_CLIENT_ID` and `DERIV_OAUTH_CLIENT_SECRET`, so `/api/deriv/oauth/status` reports `configured: false`. The redirect URI is `http://localhost:5173/callback`, the scope is `trade`, and `DERIV_APP_ID=1089` is only the public market-data App ID. `DERIV_PAT_APP_ID` is empty; the previously supplied PAT was rejected with `Invalid application` under App ID `1089` and must be treated as exposed.
