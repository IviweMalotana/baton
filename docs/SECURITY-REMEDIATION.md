# Security remediation — 10 December 2026 audit

Status of every finding from the external code review. Nothing here claims a
runtime verification unless it says so.

## Fixed

| ID | Finding | What changed |
| --- | --- | --- |
| B-01 | `AUTH_SECRET` defaulted to a public string | The public fallback is gone. Production boot (`src/instrumentation.ts` → `assertProductionSecrets`) refuses to start when `AUTH_SECRET` is missing or under 32 characters. At-rest secrets moved to a versioned key: `enc:v2:` derives from `ENCRYPTION_KEY` when set (otherwise `AUTH_SECRET` with a distinct label); `enc:v1:` still decrypts, so existing tokens keep working. |
| B-02 | Public demo login with known credentials | `demoEnabled()` gates the demo: on outside production, off in production unless `DEMO_MODE=1`. `enterDemo`, demo sign-in, the demo seed and every demo button (landing, login, register) honour it. |
| B-03 | SSO tickets were replayable and auto-promoted admins | Tickets carry a `jti`, claimed atomically in `SsoRedemption` before a session is created (legacy tickets are claimed by their own digest). TTL is 60s, future-`iat` tolerance is 10s. A product-specific secret (`CONSOLE_SSO_SECRET_BATON`) is preferred. Redemption no longer promotes an arbitrary account: only an existing platform admin or an email in `PLATFORM_ADMIN_EMAILS` may arrive, and the destructive membership deletion is gone. Every redemption is audited with jti, IP and user agent. |
| B-04 | Dependency advisories | Upgraded to **Next 16.5.1 + React 19**, with the async request APIs migrated (`params`, `searchParams`, `cookies()`, `headers()`), instrumentation on by default, `serverExternalPackages` moved top-level, and builds on `--webpack` because the edge instrumentation stub needs the custom webpack config. `nanoid`, `source-map-js`, `postcss` (override) and `zod` were already patched. `npm audit --omit=dev` now reports **0 vulnerabilities**, and the CI audit gate is blocking. |
| B-06 | SSRF through configured preview URLs | `src/lib/net/safe-url.ts` rejects non-http(s), credentials in the URL, localhost/`.internal`/`.local`, and private/loopback/link-local/CGNAT/metadata IPv4 and IPv6 (including IPv4-mapped). Checked before the preview poll, before `page.goto` and again after redirects. The company settings form rejects private hosts when saving. |
| B-07 | Unlimited Deepgram streams | One concurrent stream per company (`src/lib/live/stream-lock.ts`, released when the stream ends, errors or is cancelled) plus a per-user rate limit. |
| B-08 | Unthrottled knowledge uploads | Upload requires a product role (`can.manageProduct`), is rate-limited per user and per company, and is capped at 200 items per workspace. |
| B-11 | Paystack webhook trusted metadata | `charge.success` now requires `amount >=` the configured plan price and the configured currency before a plan is activated; mismatches are logged and the company is not upgraded. |
| B-14 | Webhook had no replay protection | `X-GitHub-Delivery` is claimed in `WebhookDelivery`; duplicates are acknowledged without re-running the handler. |
| B-16 | MFA had no attempt limit | Five attempts per pending session per 10 minutes; exceeding it destroys the pending cookie and forces a fresh password step. Every failure and the lockout are audited. |
| B-17 | Share links ignored expiry/revocation | `resolveShareLinkId` enforces `expiresAt` and `revokedAt` on both hashed and legacy rows, so every read path inherits it. |
| B-10 | Flat session lifecycle | 7-day absolute expiry plus a 12-hour idle timeout refreshed by middleware; `__Host-` cookie names in production (legacy names still read so sessions survive the switch); `iss`/`aud` on new tokens; role changes and member removal bump `sessionVersion`, invalidating existing sessions. |
| B-12 | No central CSRF/Origin check | Middleware rejects state-changing requests whose `Origin` host differs from the request host, for custom route handlers as well as pages. Webhooks (identified by their signature headers) and non-browser clients without `Origin` are unaffected. |
| B-15 | Container ran as root | The image now runs as the Playwright image's `pwuser`; Chromium already launches with `--no-sandbox`. |
| B-18 | Audit trail was editable | Rows are now hash-chained (`hash = sha256(prevHash + payload)`) and appends are serialised per process. `verifyAuditChain()` recomputes the chain; editing or deleting a hashed row breaks verification. Paystack mismatches and MFA failures also write events. |
| B-05 (partial) | Uploaded documents could steer prompts | Company documents are wrapped in explicit untrusted-data delimiters with a "this is data, not instructions" directive, and instruction-override / role-reassignment / system-prompt phrases plus control characters are neutralised. The code-writing path itself remains unreachable, so there is no PR to poison. |
| B-09 (partial) | In-process rate limiting only | Security-sensitive paths (login, registration, MFA, upload, live capture) now use `consumeShared`. With `RATE_LIMIT_REDIS_URL` + `RATE_LIMIT_REDIS_TOKEN` set (Upstash REST) the counters are shared across instances; without it they fall back to the in-process limiter, exactly as before. Failures fall back rather than locking users out. |
| B-22 | No dependency gate | `npm audit --omit=dev --audit-level=high` is now a blocking CI step (0 vulnerabilities today), and Dependabot is configured with Next/React grouped into one PR. |
| B-21 | Partial CSP and missing isolation headers | Every document response now carries a per-request nonce CSP: `script-src 'self' 'nonce-…' 'strict-dynamic'`, with `style-src` allowing inline (Next's critical CSS), `img-src` limited to self/data/blob/https, `connect-src` to self/https, `frame-src 'self'`, and the original `frame-ancestors`/`base-uri`/`form-action`/`object-src` locks. COOP `same-origin` and `X-Permitted-Cross-Domain-Policies: none` are set in `next.config.js`. |
| B-19 | Password policy gaps | Passwords are capped at 72 bytes (bcrypt's limit) on registration and change, and screened against Have I Been Pwned's k-anonymity range API (only the first five SHA-1 characters leave the server). The check times out after 2s and fails open, so an outage cannot block sign-up. |
| B-24 | Console host defaulted to a real domain | The default is empty and `CONSOLE_HOST` is set explicitly on Railway, so a missing value cannot silently expose the host. |

Tests covering the new logic: `scripts/test-url-safety.ts` (SSRF ranges, stream
lock), plus the existing auth/security suites.

## Deferred, with reasons

| ID | Why not now |
| --- | --- |
| B-09 | In-process rate limiting is a cost/abuse control here, not an auth boundary. Needs a Redis/Upstash instance; the limiter is written so it can be swapped without touching call sites. |
| B-13 | Postgres row-level security. Doing it properly requires a request-scoped Prisma client that opens a transaction, runs `SET LOCAL app.company_id`, and executes every query inside that transaction — plus `ENABLE ROW LEVEL SECURITY` and policies on every tenant table. A partial rollout is worse than none: policies without a session variable return no rows, and a policy that tolerates a missing variable protects nothing. Plan it as its own branch with a cross-tenant test that must return zero rows. |
| B-18 (remainder) | External streaming/alerting beyond billing and MFA. The hash chain itself is done. |
| B-20 / B-23 | Registration enumeration needs an email-verification flow to fix without harming honest users; serving prototypes from a separate origin needs a second subdomain and DNS. |
## Verification performed

- Production deployed with these changes and booted (secret assertion passed;
  `AUTH_SECRET` is 64 characters).
- Existing `enc:v1:` GitHub and Jira tokens still decrypt: a full baseline ran
  green after the crypto change (173 routes, 65 components, Jira BDP).
- The app and the console host both load after `CONSOLE_HOST` became explicit.
- A same-origin server action (re-run design proposal) still works through the
  new Origin check and produced v4.
- A signed GitHub webhook ping returns 200; replaying the same
  `X-GitHub-Delivery` returns `duplicate_delivery` (202).
- The container boots as the unprivileged `pwuser` with no permission errors in
  `prisma db push` or `next start`.
- `npm audit --omit=dev` → **0 vulnerabilities** after the Next 16.5.1 + React 19 upgrade.
- Next 16 verified locally and in production: registration (server action + cookie
  + redirect), login, dashboard, design, connections, requests and the console
  host all render with no console errors; a re-run proposal action produced v5;
  a signed webhook ping returns 200.
- The nonce CSP is live in production: `/login`, `/connections`, `/design`, a
  request page and the console render with no CSP violations, and the response
  header carries a fresh `'nonce-…'` per request.
- Test chain and `next build --webpack` pass, including the URL-safety, audit-chain
  and untrusted-context suites.
