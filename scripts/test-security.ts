/**
 * Unit test for the security primitives — audit metadata sanitising and the
 * deletion schedule. Pure logic; no database or network.
 *
 * Verifies:
 *   1. Secret-looking keys never reach an audit row.
 *   2. Values are bounded (strings, arrays, depth).
 *   3. A deletion request schedules exactly the grace period ahead.
 *
 * Run: npx tsx scripts/test-security.ts
 */

import { sanitizeAuditMetadata, sanitizeAuditValue } from "../src/lib/audit";
import { DELETION_GRACE_DAYS, deletionScheduleFrom } from "../src/lib/company-deletion";
import { RETENTION, retentionCutoff } from "../src/lib/retention";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("\nsecurity primitives\n");

console.log("audit metadata");
const meta = sanitizeAuditMetadata({
  format: "MyLittleBA.workspace.v1",
  apiToken: "sk-live-123",
  githubAccessToken: "ghp_secret",
  password: "hunter2",
  jiraApiTokenCipher: "enc:v1:...",
  nested: { cookie: "MyLittleBA_session=abc", keep: "visible" },
});
check("drops token keys", !meta.includes("sk-live-123") && !meta.includes("ghp_secret"));
check("drops password keys", !meta.includes("hunter2"));
check("drops cipher keys", !meta.includes("enc:v1:"));
check("drops cookies at any depth", !meta.includes("MyLittleBA_session=abc"));
check("keeps benign keys", meta.includes("MyLittleBA.workspace.v1") && meta.includes("visible"));
check("never throws on null", sanitizeAuditMetadata(null) === "{}");
check("never throws on undefined", sanitizeAuditMetadata(undefined) === "{}");

const long = sanitizeAuditValue("x".repeat(900)) as string;
check("truncates long strings", long.length < 320 && long.endsWith("…"));

const deep = sanitizeAuditValue({ a: { b: { c: { d: "too deep" } } } });
check("bounds nesting depth", JSON.stringify(deep).includes("[truncated]"));

const many = sanitizeAuditValue(Array.from({ length: 100 }, (_, i) => i)) as unknown[];
check("bounds array length", many.length <= 25);

check("dates become ISO strings", sanitizeAuditValue(new Date(0)) === new Date(0).toISOString());

console.log("\ndeletion schedule");
const now = new Date("2026-01-01T00:00:00.000Z");
const scheduled = deletionScheduleFrom(now);
const days = (scheduled.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
check("grace period is seven days", DELETION_GRACE_DAYS === 7);
check("schedules the full grace period", days === 7, String(days));
check("does not mutate the input", now.toISOString() === "2026-01-01T00:00:00.000Z");
check("returns a new Date", scheduled !== now);

console.log("\nretention");
check("operational records age out after a year", RETENTION.operationalDays === 365);
check("closed requests age out after two years", RETENTION.closedRequestDays === 730);
const oneYearAgo = retentionCutoff(now, 365);
check(
  "cutoff is the requested number of days back",
  oneYearAgo.toISOString() === "2025-01-01T00:00:00.000Z",
  oneYearAgo.toISOString()
);
check("zero days means now", retentionCutoff(now, 0).getTime() === now.getTime());

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: audit metadata is sanitised and erasure follows the grace period.");
