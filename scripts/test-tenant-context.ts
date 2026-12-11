/**
 * Unit test for the tenant context. Pure; no DB.
 *
 * Run: npx tsx scripts/test-tenant-context.ts
 */

import {
  currentTenant,
  runUnscoped,
  runWithTenant,
  tenantContext,
} from "../src/lib/tenant";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

check("no tenant outside a block", currentTenant() === null);

const inside = runWithTenant("company-a", () => currentTenant());
check("the tenant is visible inside the block", inside === "company-a", String(inside));
check("the tenant is cleared afterwards", currentTenant() === null);

const nested = runWithTenant("company-a", () =>
  runWithTenant("company-b", () => currentTenant())
);
check("a nested block overrides the tenant", nested === "company-b", String(nested));
check("the outer tenant is not leaked", currentTenant() === null);

const missing = runWithTenant(null, () => tenantContext());
check("a null company runs without a context", missing === null);

const unscoped = runWithTenant("company-a", () =>
  runUnscoped(() => currentTenant())
);
check("runUnscoped clears the tenant", unscoped === null);

const source = runWithTenant("company-a", () => tenantContext()?.source, "job");
check("the source is recorded", source === "job", String(source));

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("tenant-context: ok");
