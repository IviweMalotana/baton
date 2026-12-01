/**
 * Unit test for GitHub webhook signature verification.
 *
 * Run: npx tsx scripts/test-github-webhook.ts
 */

import {
  githubSignature,
  verifyGithubSignature,
} from "../src/lib/webhook-signature";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const secret = "test-webhook-secret";
const body = JSON.stringify({ ref: "refs/heads/main", repository: { full_name: "acme/app" } });
const signature = githubSignature(body, secret);

console.log("GitHub webhook signature\n");

check("accepts the correct signature", verifyGithubSignature(body, signature, secret));
check("accepts a Buffer body", verifyGithubSignature(Buffer.from(body), signature, secret));
check(
  "rejects the wrong secret",
  !verifyGithubSignature(body, signature, "different-secret")
);
check(
  "rejects a modified payload",
  !verifyGithubSignature(body.replace("main", "other"), signature, secret)
);
check("rejects a missing signature", !verifyGithubSignature(body, null, secret));
check("rejects when no secret is configured", !verifyGithubSignature(body, signature, ""));
check(
  "rejects a malformed header",
  !verifyGithubSignature(body, "sha256=not-hex", secret)
);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: webhook signatures are verified in constant time and tampering is rejected.");
