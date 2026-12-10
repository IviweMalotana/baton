/**
 * Unit test for released-truth matching.
 * No DB/network.
 *
 * Run: npx tsx scripts/test-design-release.ts
 */

import { proposalScreensLanded } from "../src/lib/design/release";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

const routes = new Set(["/orders", "/account", "/account/artwork"]);
const names = new Set(["order history", "artwork library"]);

check(
  "new screens that exist by route count as landed",
  proposalScreensLanded(
    [{ change: "new", name: "Artwork library", route: "/account/artwork" }],
    routes,
    names
  ).landed
);

check(
  "a new screen that is still missing is not landed",
  !proposalScreensLanded(
    [
      { change: "new", name: "Artwork library", route: "/account/artwork" },
      { change: "new", name: "Statements", route: "/account/statements" },
    ],
    routes,
    names
  ).landed
);

check(
  "a matching screen name counts as landed even when the route moved",
  proposalScreensLanded(
    [{ change: "new", name: "Order history", route: "/orders/new" }],
    routes,
    names
  ).landed
);

check(
  "changed screens are ignored when deciding release",
  !proposalScreensLanded(
    [{ change: "changed", name: "Account", route: "/account" }],
    routes,
    names
  ).landed
);

const empty = proposalScreensLanded([], routes, names);
check("an empty proposal is never released", !empty.landed && empty.newRouted.length === 0);

const result = proposalScreensLanded(
  [{ change: "new", name: "Artwork library", route: "/account/artwork" }],
  routes,
  names
);
check(
  "the landed routes are reported",
  result.newRouted.join(",") === "/account/artwork",
  result.newRouted.join(",")
);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("design-release: ok");
