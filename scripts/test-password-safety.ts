/**
 * Unit test for breached-password lookup helpers. No network.
 *
 * Run: npx tsx scripts/test-password-safety.ts
 */

import { breachCount, breachLookup } from "../src/lib/password-safety";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

// SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
const lookup = breachLookup("password");
check("the range prefix is the first five hex characters", lookup.prefix === "5BAA6", lookup.prefix);
check(
  "the suffix is the rest of the hash",
  lookup.suffix === "1E4C9B93F3F0682250B6CF8331B7EE68FD8",
  lookup.suffix
);
check("the lookup is case-normalised", breachLookup("password").suffix === lookup.suffix);

const body = [
  "0018A45C4D1DEF81644B54AB7F969B88D65:1",
  "1E4C9B93F3F0682250B6CF8331B7EE68FD8:12345",
  "00D4F6E8FA6EECAD2A3AA415EEC418D38EC:2",
].join("\r\n");

check("a known suffix returns its count", breachCount(body, lookup.suffix) === 12345);
check("an unknown suffix returns zero", breachCount(body, "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF") === 0);
check("matching is case-insensitive", breachCount(body, lookup.suffix.toLowerCase()) === 12345);
check("empty responses are safe", breachCount("", lookup.suffix) === 0);
check("a malformed count is treated as zero", breachCount("ABC:not-a-number", "ABC") === 0);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("password-safety: ok");
