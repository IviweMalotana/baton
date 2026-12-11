/**
 * Unit test for the console single sign-on ticket. Pure logic; no DB/network.
 *
 * Run: npx tsx scripts/test-sso.ts
 */

import {
  isSsoProduct,
  signSsoTicket,
  verifySsoTicket,
} from "../src/lib/console/sso";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

const secret = "test-sso-secret";
const now = 1_800_000_000_000;

console.log("\nsso\n");

const ticket = signSsoTicket({
  secret,
  email: "Admin@Example.com",
  name: "Ada",
  product: "MyLittleBA",
  now,
});
check("a fresh ticket verifies", verifySsoTicket({ secret, ticket, product: "MyLittleBA", now }) !== null);
check("the email is normalised", verifySsoTicket({ secret, ticket, product: "MyLittleBA", now })?.email === "admin@example.com");
check("a ticket is scoped to its product", verifySsoTicket({ secret, ticket, product: "sales", now }) === null);
check("a tampered signature is rejected", verifySsoTicket({ secret, ticket: `${ticket}x`, product: "MyLittleBA", now }) === null);
check("a wrong secret is rejected", verifySsoTicket({ secret: "other", ticket, product: "MyLittleBA", now }) === null);
check("an expired ticket is rejected", verifySsoTicket({ secret, ticket, product: "MyLittleBA", now: now + 121_000 }) === null);
check("garbage is rejected", verifySsoTicket({ secret, ticket: "nope", product: "MyLittleBA", now }) === null);
check("a missing ticket is rejected", verifySsoTicket({ secret, ticket: null, product: "MyLittleBA", now }) === null);
check("an empty secret never verifies", verifySsoTicket({ secret: "", ticket, product: "MyLittleBA", now }) === null);
check("products are checked", isSsoProduct("bdp") && !isSsoProduct("console"));

console.log(failures === 0 ? "\nsso: ok\n" : `\nsso: ${failures} failure(s)\n`);
if (failures > 0) process.exit(1);
