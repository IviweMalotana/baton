/**
 * Unit test for the SSRF guard and the live-stream lock. No network/DB.
 *
 * Run: npx tsx scripts/test-url-safety.ts
 */

import {
  assertPublicHttpUrl,
  isUnsafeHostname,
  isPublicHttpUrl,
} from "../src/lib/net/safe-url";
import { acquireStream, resetStreamLocks } from "../src/lib/live/stream-lock";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

async function main() {
  check("loopback is rejected", !(await isPublicHttpUrl("http://127.0.0.1/")));
  check("localhost is rejected", !(await isPublicHttpUrl("http://localhost:3000/")));
  check("metadata is rejected", !(await isPublicHttpUrl("http://169.254.169.254/latest/meta-data/")));
  check("private 10/8 is rejected", !(await isPublicHttpUrl("http://10.1.2.3/")));
  check("private 192.168/16 is rejected", !(await isPublicHttpUrl("https://192.168.0.10/")));
  check("IPv6 loopback is rejected", !(await isPublicHttpUrl("http://[::1]/")));
  check("credentials in the URL are rejected", !(await isPublicHttpUrl("https://user:pass@example.com/")));
  check("non-http schemes are rejected", !(await isPublicHttpUrl("file:///etc/passwd")));
  check("a public IP is allowed", await isPublicHttpUrl("https://1.1.1.1/"));

  check("hostname check blocks IPs", isUnsafeHostname("10.0.0.5"));
  check("hostname check blocks localhost", isUnsafeHostname("localhost"));
  check("hostname check allows a public name", !isUnsafeHostname("app.example.com"));

  let threw = false;
  try {
    await assertPublicHttpUrl("http://127.0.0.1/");
  } catch {
    threw = true;
  }
  check("the guard throws for unsafe URLs", threw);

  resetStreamLocks();
  const first = acquireStream("company-1");
  check("the first stream is allowed", first !== null);
  check("a second concurrent stream is refused", acquireStream("company-1") === null);
  check("another company is unaffected", acquireStream("company-2") !== null);
  first?.release();
  check("the slot is reusable after release", acquireStream("company-1") !== null);

  console.log("");
  if (failures > 0) {
    console.error(`FAILED: ${failures} assertion(s) failed.`);
    process.exit(1);
  }
  console.log("url-safety: ok");
}

void main();
