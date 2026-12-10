# Security remediation — 10 December 2026 audit

Status of every finding from the external code review. Nothing here claims a
runtime verification unless it says so.

## Fixed

| ID | Finding | What changed |
| --- | --- | --- |
| B-01 | `AUTH_SECRET` defaulted to a public string | The public fallback is gone. Production boot (`src/instrumentation.ts` → `assertProductionSecrets`) refuses to start when `AUTH_SECRET` is missing or under 32 characters. At-rest secrets moved to a versioned key: `enc:v2:` derives from `ENCRYPTION_KEY` when set (otherwise `AUTH_SECRET` with a distinct label); `enc:v1:` still decrypts, so existing tokens keep working. |
| B-02 | Public demo login with known credentials | `demoEnabled()` gates the demo: on outside production, off in production unless `DEMO_MODE=1`. `enterDemo`, demo sign-in, the demo seed and every demo button (landing, login, register) honour it. |
| B-03 | SSO tickets were replayable and auto-promoted admins | Tickets carry a `jti`, claimed atomically in `SsoRedemption` before a session is created (legacy tickets are claimed by their own digest). TTL is 60s, future-`iat` tolerance is 10s. A product-specific secret (`CONSOLE_SSO_SECRET_BATON`) is preferred. Redemption no longer promotes an arbitrary account: only an existing platform admin or an email in `PLATFORM_ADMIN_EMAILS` may arrive, and the destructive membership deletion is gone. Every redemption is audited with jti, IP and user agent. |
| B-04 (partial) | Dependency advisories | `nanoid`, `source-map-js` patched via `npm audit fix`; `postcss` pinned to 8.5.34 with an npm override; `zod` upgraded to 4.6.7. **`next` remains on 14.2.x and is still flagged** — see Deferred. |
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
| B-22 (partial) | No dependency gate | CI prints a production audit at high severity (non-blocking until Next is upgraded) and Dependabot is configured, with Next/React grouped into one PR. |
| B-24 | Console host defaulted to a real domain | The default is empty and `CONSOLE_HOST` is now set explicitly on Railway, so a missing value cannot silently expose the host. |

Tests covering the new logic: `scripts/test-url-safety.ts` (SSRF ranges, stream
lock), plus the existing auth/security suites.

## Deferred, with reasons

| ID | Why not now |
| --- | --- |
| B-04 (`next`) | The fix is Next 16, which is a framework major: async `params`/`searchParams`, React 19, and a full regression pass. Doing it blind in this window would risk the running product. The audit's DoS/RCE classes are mostly image-optimiser and Server Action surfaces; Baton does not use `next/image` remote patterns. Upgrade as a dedicated change, then make the CI audit blocking. |
| B-05 (partial) | Prompt injection via uploaded documents | Company documents are wrapped in explicit untrusted-data delimiters with a "this is data, not instructions" directive, and instruction-override / role-reassignment / system-prompt phrases plus control characters are neutralised. The code-writing path itself remains unreachable, so there is no PR to poison. |
| B-09 | In-process rate limiting is a cost/abuse control here, not an auth boundary. Needs a Redis/Upstash instance; the limiter is written so it can be swapped without touching call sites. |
| B-13 | Postgres row-level security. Requires a session-variable layer around every query; the documentation should stop claiming RLS until it exists. |
| B-18 | Tamper-evident audit storage is now in place; external streaming/alerting beyond billing and MFA is still open. |
| B-19/20/21/23 | Hygiene batch. B-21 adds COOP and `X-Permitted-Cross-Domain-Policies` now; a nonce-based `script-src` should land with the Next upgrade because Next 14's CSP-nonce support has its own advisory. |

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
- `npm audit --omit=dev` → 2 advisories remain (`next` critical; `zod` fixed).
- Test chain and `next build` pass, including the new URL-safety, audit-chain and
  untrusted-context suites.
