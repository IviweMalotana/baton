# Platform console and Railway consolidation

Status: assessment + design. Nothing here is deployed yet.

Goal: one console at `admin.bedifferentpackaging.com` that shows the commercial
and operating numbers for every product, with a link into each product. MyLittleBA
stays preparation-only. The console is an aggregator, not a shared database and
not an iframe shell.

## 1. What is live today (verified 2026-12-06)

| Surface | Host | Stack | Platform |
| --- | --- | --- | --- |
| MyLittleBA (BA app) | `MyLittleBA-production-18c9d813.up.railway.app` | Next.js 14, Prisma, worker | Railway `poetic-love` / `MyLittleBA` |
| BDP API | `api.bedifferentpackaging.com` | ASP.NET Core 8, EF, Hangfire | Railway `stunning-commitment` / `bdp-api` |
| BDP admin | `admin.bedifferentpackaging.com` | React + Vite SPA (static) | Vercel |
| BDP storefront | `www.bedifferentpackaging.com` | Next.js 16, ISR | Vercel |
| Sales Assist | not on a branded host yet | Next.js 14, Prisma, Deepgram bridge | Vercel or Railway (both prepared) |
| `accountzzz` / yearend | local | FastAPI + Next, Docker Compose | not part of this estate |

The console hostname the brief asks for is already the BDP admin portal. That
is the one hard naming conflict. It has to be resolved before any DNS work.

## 2. Can everything run on Railway?

Verdict: yes. Three of the five services are already Railway-shaped, and the
two Vercel surfaces use nothing Vercel-only.

| App | Railway | Work needed | Risk |
| --- | --- | --- | --- |
| MyLittleBA | Already runs there | none | none |
| BDP API | Already runs there | none | none |
| BDP admin (Vite) | Yes | nginx/Caddy image, SPA fallback, copy headers | low |
| BDP storefront (Next) | Yes | Node image, npm build, ISR cache is ephemeral | low-medium |
| Sales Assist (Next) | Yes, already has `Dockerfile` + `railway.json` | none beyond env | low |

Notes:

- **BDP admin** is a static bundle. `vercel.json` is only a rewrite to
  `index.html` plus security headers. A 10-line `nginx.conf` reproduces it.
  `VITE_API_URL` is a build-time env var, so the Railway build must receive it.
- **BDP storefront** uses ISR (`revalidate = 3600`) and a sitemap. Self-hosted
  Next supports that; the cache lives on the container filesystem, so a
  redeploy starts cold and a second replica would not share it. Run one
  replica, or accept a cold cache after deploys. The image optimiser is already
  disabled (`unoptimized: true`), so there is no Vercel image quota dependency.
  It uses `bun` in `vercel.json`; switch to `npm ci && npm run build` with the
  checked-in `package-lock.json`.
- **Sales Assist** is the strongest case for leaving serverless. Its Deepgram
  route streams a live call for the length of the call, but the route sets
  `maxDuration = 60`. On a long-lived Railway container that is a non-issue; on
  a serverless function it truncates transcription. It also has no worker, so
  one container is the whole deployment.
- **BDP API** runs Hangfire recurring jobs (the daily subscription charge pass).
  Those need an always-on process and are a poor fit for serverless.
- **Vercel Hobby is non-commercial** by licence, and this estate sells things.
  The realistic Vercel option is Pro at $20/seat/month, which removes most of
  the cost advantage. The repo already documents free-tier build rate limits
  delaying deploys.
- **One Railway sharp edge:** BDP API writes into `wwwroot` (`invoices`,
  `uploads/artwork`) on the container filesystem. Containers are ephemeral, so
  attach a Railway volume at `/app/wwwroot` or move those files to object
  storage before cutover. This is independent of the console work.

Indicative Railway cost at 2026 rates ($20/vCPU-month, $10/GB-month, $0.05/GB
egress): MyLittleBA 1 GB, BDP API 0.5 GB, storefront 0.5 GB, admin 0.25 GB, Sales
0.5 GB, plus Postgres. That is roughly $25-45/month at idle and $50-80 under
real traffic, versus Vercel Pro seats plus the existing Railway API. Consolidating
does not make hosting free; it makes the bill one line and removes the build
throttling.

## 3. Console shape

### Hostnames

Proposed (recommended, matches the brief):

| Host | Serves |
| --- | --- |
| `admin.bedifferentpackaging.com` | Platform console (MyLittleBA codebase, host rewrite) |
| `app.bedifferentpackaging.com` | MyLittleBA BA app (same Railway service, no rewrite) |
| `bdp.bedifferentpackaging.com` | BDP admin SPA, moved off `admin` |
| `www.bedifferentpackaging.com` | Storefront |
| `api.bedifferentpackaging.com` | BDP API |
| `sales.bedifferentpackaging.com` | Sales Assist |

Lower-risk alternative: leave the BDP admin on `admin` and run the console on
`console.bedifferentpackaging.com`. This avoids moving a working staff tool,
but it does not match the stated address.

Implementation is one Next app, two hosts:

- `src/middleware.ts` rewrites page requests on the console host to `/console/*`
  and leaves `/_next`, `/api`, and static assets alone.
- The console has its own route group, layout and sign-in, gated on
  `isPlatformAdmin`. It uses the same `User` table but a host-only cookie, so
  signing into the console does not sign into the BA app. Do not widen the
  cookie to `.bedifferentpackaging.com`.
- The console nav is: Overview, Products, Costs, Alerts, and absolute links to
  BA, BDP admin, Storefront and Sales. Yeezy rules apply: hairlines, mono
  numerals, no decorative cards.

### Contract

Every product exposes one read-only endpoint:

```
GET /api/internal/metrics
Authorization: Bearer $CONSOLE_METRICS_SECRET
X-Console-Timestamp: <unix seconds>
X-Console-Signature: hex(hmac_sha256(secret, timestamp + "." + "/api/internal/metrics"))
```

Reject requests with more than 5 minutes of clock skew. Return aggregates only:
no emails, no customer names, no provider payloads, no tokens. Constant-time
compare; rate-limit; never log the secret.

```json
{
  "product": "MyLittleBA",
  "version": 1,
  "generatedAt": "2026-12-07T09:00:00.000Z",
  "revenue": {
    "currency": "ZAR",
    "mrr": 0,
    "arr": 0,
    "activeSubscriptions": 0,
    "pastDue": 0,
    "trialing": 0,
    "churned30d": null
  },
  "cost": {
    "monthToDateUsd": 0,
    "lifetimeUsd": 0,
    "calls": 0,
    "tokensIn": 0,
    "tokensOut": 0
  },
  "usage": { "workspaces": 0, "activeWorkspaces": 0, "members": 0, "requests30d": 0 },
  "pipeline": { "awaitingApproval": 0, "readyForDev": 0, "failedJobs": 0 },
  "health": { "ok": true, "checks": { "database": true } },
  "links": { "app": "https://app...", "admin": "https://app.../admin" }
}
```

Revenue stays in the product's own currency; cost is always USD. The console
converts to ZAR for the total at `CONSOLE_USD_ZAR_RATE`. Both are budget
figures, not invoices. `usage` and `pipeline` are numeric maps so a product can
add keys without a console release.

### Storage and refresh

No shared database. The console owns:

```prisma
model ProductSnapshot {
  id         String   @id @default(cuid())
  product    String
  day        DateTime
  capturedAt DateTime @default(now())
  ok         Boolean  @default(true)
  error      String?
  payload    String   // JSON; SQLite has no Json type in this project
  @@unique([product, day])
  @@index([day])
}
```

- `GET /api/console/snapshot` (protected by `CONSOLE_CRON_SECRET`) pulls every
  registered product, writes/updates the day's row, and returns a summary.
- Railway cron calls it once a day (02:10 SAST). The console page also offers
  Refresh, and falls back to a live fetch (60s cache) when the latest snapshot
  is stale.
- Product registry lives in `src/lib/console/products.ts`; URLs and secrets come
  from env, not code. Missing product secret = that product shows "not
  configured" instead of breaking the page.

### Numbers mapping

| Product | MRR | Cost | Usage | Source |
| --- | --- | --- | --- | --- |
| MyLittleBA | `Company` plan x price | `AiUsage` MTD/lifetime | `Company`, `User`, `Request`, `AgentRun` | MyLittleBA DB (new endpoint) |
| BDP | subscription `metrics` MRR (ZAR) | `AiUsage.EstimatedCostUsd` MTD | orders/revenue/customers/products | `BDP.API` (new endpoint reusing `DashboardController`, `AdminSubscriptionsController`, `AiUsageController`) |
| Sales Assist | `PLANS[].priceUsd` x active companies | `UsageEvent.costUsd` MTD | workspaces, minutes, docs, sessions | Sales DB (new endpoint) |

- MyLittleBA and BDP both bill through the same Paystack business but with different
  plan codes. Summing is safe today; verify plan codes stay disjoint.
- Sales prices are USD. Show native USD per product, and a ZAR total at a
  configured `CONSOLE_USD_ZAR_RATE`, clearly labelled as converted.
- Sales has no cancellation timestamp, so `churned30d` is `null`, not zero.

### Implemented in this repo

| Piece | File |
| --- | --- |
| Snapshot model | `prisma/schema.prisma` (`ProductSnapshot`) |
| Metric shape, validation, totals | `src/lib/console/types.ts` |
| Request signing | `src/lib/console/signature.ts` |
| Registry | `src/lib/console/products.ts` |
| MyLittleBA collector | `src/lib/console/MyLittleBA-metrics.ts` |
| Pull, persist, read history | `src/lib/console/collect.ts` |
| MyLittleBA metrics endpoint | `src/app/api/internal/metrics/route.ts` |
| Cron endpoint | `src/app/api/console/snapshot/route.ts` |
| Console page (platform admins) | `src/app/console/page.tsx` |
| Console sign-in + MFA | `src/app/console/login/` |
| Host rewrite (opt-in) | `src/middleware.ts` |
| Manual refresh | `src/app/actions/console.ts` |
| Tests | `scripts/test-console-metrics.ts`, `scripts/test-safe-next.ts` |

The console is live at `/console` in the app and linked from `/admin`. It shows
the aggregate totals, a cross-product comparison table, and then one section per
product with every figure that product reports: revenue block, AI cost, usage,
pipeline and health checks. Nothing is hidden behind the summary row.

`CONSOLE_HOST` defaults to `admin.bedifferentpackaging.com` and drives the host
rewrite: that host serves only `/console` and its login, with its own host-only
session. Set it to an empty string to keep the console at `/console` only.

The BDP and Sales endpoints are implemented in their own repos and deployed:

- Sales Assist: `src/app/api/internal/metrics/route.ts`.
- BDP API: `BDP.API/Controllers/InternalMetricsController.cs`, now on `main`
  and deployed.

All three secrets are configured and a live snapshot has been captured for
every product. Those rows show real data, not "not configured".

Production env to set:

| Variable | Used by |
| --- | --- |
| `CONSOLE_METRICS_SECRET` | MyLittleBA endpoint; also the default MyLittleBA row |
| `CONSOLE_CRON_SECRET` | `/api/console/snapshot` |
| `CONSOLE_HOST` | console host rewrite; defaults to `admin.bedifferentpackaging.com`, empty = `/console` only |
| `CONSOLE_USD_ZAR_RATE` | ZAR totals (falls back to `USD_ZAR_RATE`) |
| `BA_APP_URL` | absolute link to the BA app |
| `BDP_METRICS_URL`, `BDP_METRICS_SECRET` | BDP row |
| `BDP_APP_URL`, `BDP_ADMIN_URL` | BDP links |
| `SALES_METRICS_URL`, `SALES_METRICS_SECRET`, `SALES_APP_URL` | Sales row |

Smoke test the MyLittleBA endpoint (the signature is HMAC-SHA256 over
`timestamp + "." + path`):

```bash
TS=$(date +%s)
SIG=$(printf '%s' "$TS./api/internal/metrics" | openssl dgst -sha256 -hmac "$CONSOLE_METRICS_SECRET" -hex | sed 's/^.* //')
curl -s https://<MyLittleBA-host>/api/internal/metrics \
  -H "Authorization: Bearer $CONSOLE_METRICS_SECRET" \
  -H "X-Console-Timestamp: $TS" \
  -H "X-Console-Signature: $SIG"
```

Cron on Railway: a service running
`curl -fsS -H "Authorization: Bearer $CONSOLE_CRON_SECRET" https://admin.bedifferentpackaging.com/api/console/snapshot`
once a day. The console and MyLittleBA share one deployment, so this hits the same
worker either way.

### Live deployment state

The cutover is live. Every host resolves and serves the right product:

| Host | Serves | Backing |
| --- | --- | --- |
| `admin.bedifferentpackaging.com` | Platform console (login + `/console`) | Railway `poetic-love/MyLittleBA` |
| `app.bedifferentpackaging.com` | MyLittleBA BA app | Railway `poetic-love/MyLittleBA` |
| `bdp.bedifferentpackaging.com` | BDP staff admin | Vercel `bdp-management` |
| `sales.bedifferentpackaging.com` | Sales Assist | Railway `worthy-adventure/sales-assist` |
| `www.bedifferentpackaging.com` | BDP storefront | existing |
| `api.bedifferentpackaging.com` | BDP API | Railway `stunning-commitment/bdp-api` |

`admin` was removed from the Vercel project on 7 Dec, so the old BDP host cannot
serve stale content. BDP is only at `bdp`.

All three products expose and answer their metrics endpoints:

| Product | Service | Metrics |
| --- | --- | --- |
| MyLittleBA | `poetic-love/MyLittleBA` | `GET /api/internal/metrics` |
| BDP | `stunning-commitment/bdp-api` | `GET /api/internal/metrics` |
| Sales Assist | `worthy-adventure/sales-assist` | `GET /api/internal/metrics` |

DNS lives at Hostking (`ns01.hkdns.host`). The console, app and sales records
are CNAMEs to Railway; `bdp` is a CNAME to Vercel; each Railway host also has
its `_railway-verify` TXT record. `admin` no longer points at Vercel, so the
BDP admin is reachable at `bdp` only.

MyLittleBA production env now points at the real links:
`BA_APP_URL=https://app.bedifferentpackaging.com`,
`BDP_APP_URL=https://www.bedifferentpackaging.com`,
`BDP_ADMIN_URL=https://bdp.bedifferentpackaging.com`,
`SALES_APP_URL=https://sales.bedifferentpackaging.com`. The metrics URLs stay
on the Railway hosts because the console calls them server to server.

Verify:

- `https://admin.bedifferentpackaging.com/` → 307 to `/login`
- `https://admin.bedifferentpackaging.com/console/login` → 200
- `https://app.bedifferentpackaging.com/console/login` → 200
- `https://bdp.bedifferentpackaging.com/` → 200 (BDP admin)
- `https://sales.bedifferentpackaging.com/` → 200

BDP storage is object-backed: R2 is configured, so product images and media go
to the bucket, invoices are generated on the fly, and the BDP metrics payload
reports a `storage` health check. No invoice or artwork depends on the
container's ephemeral disk.

Each product links back to the console in its own navigation (MyLittleBA for platform
admins, Sales sidebar, BDP sidebar for Admins).

Snapshot capture runs automatically: the MyLittleBA server calls
`/api/console/snapshot` about 90 seconds after boot and then every 24 hours
(`CONSOLE_SNAPSHOT_INTERVAL_HOURS`). The Refresh button still works. The loop is
skipped on serverless and when `CONSOLE_CRON_SECRET` is unset.

### Single sign-on and OTP

The console is the only login. The platform admin
(`admin@bedifferentpackaging.com`) has TOTP enabled, so opening the console
needs a password and a 6-digit code. Products no longer ask for a password when
opened from the console.

Flow:

1. Sign in at `admin` with password + TOTP.
2. A product tile or nav link goes to `/api/sso/start?product=<id>`.
3. That route requires a platform-admin session, then mints a two-minute,
   product-scoped ticket signed with `CONSOLE_SSO_SECRET` (HMAC-SHA256 over a
   base64url JSON body).
4. The product verifies the same ticket and opens its own normal session:
   - **MyLittleBA**: `/api/sso` → `MyLittleBA_session` → `/dashboard`.
   - **Sales Assist**: `/api/sso` → `sales_assist_session` → `/app`.
   - **BDP**: `/api/auth/sso` → BDP JWT + `bdp_auth` cookie → `/sso#token=…`
     → the SPA stores it and goes to `/`.

Account mapping: the ticket carries `admin@bedifferentpackaging.com`. MyLittleBA
uses the workspace pinned by `CONSOLE_SSO_COMPANY_SLUG` (currently
`be-different-packaging`); Sales Assist attaches the identity to the oldest
workspace as `OWNER`. BDP already had that email as an Admin, so SSO reuses it.
The platform admin's TOTP secret is the one already registered for that BDP
admin, so there is one authenticator entry, not two.

Security:

- The ticket expires in 120 seconds, is scoped to one product, and is only
  minted for a platform admin who passed TOTP.
- A platform admin without TOTP is redirected to `/console/login/mfa-setup`
  before the console or any product opens.
- Every launch writes an `sso.start` audit row with the product.
- No password or long-lived token crosses a product boundary. Each product
  still issues its own session.
- BDP keeps its own TOTP enforcement for direct logins. SSO trusts the console
  because the console already did the second factor.
- Sales Assist has no second factor of its own; it inherits the console's.

Env:

| Variable | Where |
| --- | --- |
| `CONSOLE_SSO_SECRET` | MyLittleBA, Sales Assist, BDP API (same value) |
| `CONSOLE_SSO_COMPANY_SLUG` | optional MyLittleBA/Sales workspace pin (`be-different-packaging` for MyLittleBA) |
| `CONSOLE_SNAPSHOT_INTERVAL_HOURS` | optional, default 24 |
| `CONSOLE_BDP_REDIRECT` | optional BDP admin base URL (defaults to `https://bdp.bedifferentpackaging.com`) |
| `ALLOWED_ORIGINS` | BDP API must include `https://bdp.bedifferentpackaging.com` |
| `AUTH_COOKIE_DOMAIN` | BDP API, `.bedifferentpackaging.com` for the JWT cookie |

## 4. Work plan

Phase 0 (decision): confirm hostnames + DNS access.

Phase 1 (Railway, no console yet):
1. BDP admin: add `Dockerfile` (nginx) + `nginx.conf`; build with
   `VITE_API_URL`; deploy; verify login/orders.
2. BDP storefront: add Next `Dockerfile`; use npm; deploy; verify ISR, sitemap,
   checkout, Paystack callback.
3. Sales Assist: deploy the existing Dockerfile; set Postgres + app URL.
4. Attach a volume to BDP API `/app/wwwroot`.
5. Move DNS one host at a time; keep Vercel projects 48h as fallback, then
   remove them so two projects do not fight over the same repo.

Phase 2 (console):
1. MyLittleBA: `ProductSnapshot`, registry, `/api/internal/metrics`, console routes,
   middleware host rewrite, snapshot endpoint + cron. **Done.**
2. BDP API: `InternalMetricsController` with the shared secret filter.
   **Done and deployed on `main`.**
3. Sales Assist: `src/app/api/internal/metrics/route.ts`. **Done.**
4. Set `CONSOLE_METRICS_SECRET` on the three products, matching secrets on the
   console, and `CONSOLE_CRON_SECRET` on MyLittleBA + the cron service.
5. Verify with real data, then flip DNS: `admin` to the console and BDP admin to
   `bdp`. `CONSOLE_HOST` already defaults to the admin host; set it only for a
   staged move.

Phase 3 (cleanup): links from each product to the console, Vercel retirement,
alert thresholds (failed jobs, payment failures, spend > MRR).

## 5. Boundaries to keep

- MyLittleBA remains preparation-only: no code writing, commits, branches or PRs.
- Console shows aggregates and links; it does not proxy customer records or
  reuse product sessions.
- Never expose a product's database or provider payload to another product.
- Console secrets are server-side only; no `NEXT_PUBLIC_` variants.
- Keep the BA app and the console independently deployable even while they
  share one image.
