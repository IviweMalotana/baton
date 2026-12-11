# Row-level security — cutover plan

**Status:** groundwork only. Nothing is enforced in production today.

The audit's finding B-13 is that tenant isolation is application-level: every
query relies on a `where: { companyId }` written by hand, and one missed filter
is a cross-tenant leak. Postgres RLS fixes the failure mode at the database.

This is deliberately staged. A partial rollout is worse than none: policies
without a tenant setting return no rows, and a policy that tolerates a missing
setting protects nothing.

## What exists today

- `prisma/rls.sql` — policies for the 25 tables that carry `companyId`, plus
  `Company` (keyed by `id`). `ENABLE` + `FORCE` so the table owner is subject
  too. **Not applied.**
- `src/lib/tenant.ts` — `runWithTenant`, `runUnscoped`, `currentTenant` and
  `tenantContext` on `AsyncLocalStorage`. Inert until the data layer uses it.
- The session JWT now carries `companyId`, so a request-scoped layer can set the
  setting without another query.
- The job dispatcher wraps each job in `runWithTenant(companyId, …)`.

## Cutover, in order

1. **Transaction wrapper.** Add a Prisma client whose model operations open a
   transaction, run `SELECT set_config('app.company_id', $1, true)`, and execute
   the query inside it. Verify on staging that includes/relations are covered.
2. **Request context.** Derive the tenant from the session claim (pages and
   server actions) and from `runWithTenant` (worker). Requests without a tenant
   (login, registration, public share links, webhooks) must use an explicit
   `runUnscoped` path with a separate, narrowly scoped query.
3. **Child tables.** Add `EXISTS` policies for tables without `companyId`
   (Brd, Plan, DeliveryTask, Ticket, AgentRun, PullRequestRef, Build, Check,
   UatRun, AcceptanceRun, BugFixRun, RegressionRun, CodeReview, ReleaseNote,
   version tables). A child table left open leaks through the parent.
4. **Apply the SQL** on a staging copy first, then production, in a maintenance
   window. `prisma db push` does not run this file; apply it with `psql`.
5. **Tests.** With two seeded companies, every list/detail query must return
   zero rows for the other tenant, and an unscoped query must return zero, not
   everything. Run it in CI against a Postgres service container.
6. **Observability.** Log `currentTenant()` with query time so a missing context
   is visible before users report blank screens.

## Why not now

Steps 1–3 touch every data access path, the worker, webhooks, the public share
view and the platform console's cross-tenant aggregates. Doing it in one pass
without a staging database and a two-tenant regression suite would risk silently
hiding production data. It needs its own branch and a watched deploy.

Until then the application-level checks stay, and the docs no longer claim RLS.
