/**
 * Unit test for the audit hash chain. Pure logic; no DB.
 *
 * Run: npx tsx scripts/test-audit-chain.ts
 */

import { auditHash, type AuditPayload } from "../src/lib/audit";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

const base: AuditPayload = {
  companyId: "c1",
  actorId: "u1",
  actorEmail: "a@example.com",
  action: "login.succeeded",
  target: null,
  metadata: "{}",
  createdAt: "2026-12-10T00:00:00.000Z",
};

const a = auditHash("", base);
const b = auditHash("", base);
check("the hash is deterministic", a === b, `${a} vs ${b}`);
check("the hash is 64 hex characters", /^[0-9a-f]{64}$/.test(a), a);

check(
  "changing the action changes the hash",
  auditHash("", { ...base, action: "login.failed" }) !== a
);
check(
  "changing metadata changes the hash",
  auditHash("", { ...base, metadata: '{"x":1}' }) !== a
);
check(
  "changing the previous hash changes the hash",
  auditHash("prev", base) !== a
);

const prev = a;
const next = auditHash(prev, { ...base, action: "member.removed" });
check("a chained row depends on its predecessor", auditHash(prev, { ...base, action: "member.removed" }) === next);
check("the same payload under a different chain differs", auditHash("", { ...base, action: "member.removed" }) !== next);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("audit-chain: ok");
