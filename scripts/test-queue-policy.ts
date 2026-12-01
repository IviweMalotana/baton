/**
 * Unit test for the queue retry policy (pure, no DB).
 *
 * Run: npx tsx scripts/test-queue-policy.ts
 */

import {
  BASE_RETRY_DELAY_MS,
  MAX_ATTEMPTS,
  MAX_RETRY_DELAY_MS,
  retryDecision,
  retryDelayMs,
} from "../src/lib/queue-policy";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("queue retry policy\n");

check("first retry waits the base delay", retryDelayMs(1) === BASE_RETRY_DELAY_MS);
check("retry delay doubles", retryDelayMs(2) === BASE_RETRY_DELAY_MS * 2);
check("retry delay is capped", retryDelayMs(99) === MAX_RETRY_DELAY_MS);

const first = retryDecision(1);
check("attempt 1 retries", first.retry === true && first.delayMs === BASE_RETRY_DELAY_MS);
const lastRetry = retryDecision(MAX_ATTEMPTS - 1);
check("last retryable attempt still retries", lastRetry.retry === true);
const exhausted = retryDecision(MAX_ATTEMPTS);
check(
  `attempt ${MAX_ATTEMPTS} is terminal`,
  exhausted.retry === false && exhausted.delayMs === 0
);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: queue retries with exponential backoff and a terminal cap.");
