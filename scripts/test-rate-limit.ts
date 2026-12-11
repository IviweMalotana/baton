/**
 * Unit test for the rate limiter. No DB/network: the shared backend is not
 * configured, so these exercise the in-process fallback.
 *
 * Run: npx tsx scripts/test-rate-limit.ts
 */

import { consume, consumeShared, reset, resetShared } from "../src/lib/rate-limit";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

async function main() {
  delete process.env.RATE_LIMIT_REDIS_URL;
  delete process.env.RATE_LIMIT_REDIS_TOKEN;

  reset("t:sync");
  check("the first hit is allowed", consume("t:sync", 2, 60_000).allowed);
  check("the second hit is allowed", consume("t:sync", 2, 60_000).allowed);
  const third = consume("t:sync", 2, 60_000);
  check("over the limit is refused", !third.allowed);
  check("a retry-after is provided", third.retryAfterSeconds > 0);
  reset("t:sync");
  check("reset clears the bucket", consume("t:sync", 2, 60_000).allowed);

  reset("t:shared");
  check("shared falls back without config", (await consumeShared("t:shared", 1, 60_000)).allowed);
  check(
    "the fallback still enforces the limit",
    !(await consumeShared("t:shared", 1, 60_000)).allowed
  );
  await resetShared("t:shared");
  check(
    "resetShared clears the fallback",
    (await consumeShared("t:shared", 1, 60_000)).allowed
  );

  console.log("");
  if (failures > 0) {
    console.error(`FAILED: ${failures} assertion(s) failed.`);
    process.exit(1);
  }
  console.log("rate-limit: ok");
}

void main();
