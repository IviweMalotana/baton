import { AsyncLocalStorage } from "async_hooks";

/**
 * Tenant context for the (future) RLS layer.
 *
 * This module is inert today: nothing enforces Postgres row-level security yet.
 * It exists so the cutover can be staged:
 *
 *  1. Jobs and explicit blocks call `runWithTenant(companyId, fn)` around their
 *     database work. This records which tenant owns the work.
 *  2. The data layer opens a transaction, runs
 *     `SET LOCAL app.company_id = <tenant>` and executes the queries inside it.
 *  3. `prisma/rls.sql` is applied, so a query without a tenant setting returns
 *     no rows instead of another tenant's rows.
 *
 * Until step 3, `currentTenant()` is only used for diagnostics and audit.
 */

export type TenantSource = "session" | "job" | "system";

export interface TenantContext {
  companyId: string;
  source: TenantSource;
}

const storage = new AsyncLocalStorage<TenantContext>();

/** Run a block with an explicit tenant. Used by the worker and jobs. */
export function runWithTenant<T>(
  companyId: string | null | undefined,
  fn: () => T,
  source: TenantSource = "job"
): T {
  if (!companyId) return fn();
  return storage.run({ companyId, source }, fn);
}

/**
 * Run a block with no tenant. Background work that legitimately spans tenants
 * (retention sweeps, platform metrics) should use this so the intent is explicit
 * once RLS is enforced.
 */
export function runUnscoped<T>(fn: () => T): T {
  return storage.exit(fn);
}

/** The current tenant, or null outside a tenant block. */
export function currentTenant(): string | null {
  return storage.getStore()?.companyId ?? null;
}

/** Full context, for audit metadata and diagnostics. */
export function tenantContext(): TenantContext | null {
  return storage.getStore() ?? null;
}
