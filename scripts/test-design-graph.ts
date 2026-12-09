/**
 * Unit test for the code-derived design graph's identity hash.
 * No DB/network.
 *
 * Run: npx tsx scripts/test-design-graph.ts
 */

import { graphHash, type DesignGraph } from "../src/lib/design/graph";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

function graph(capturedAt: string, screenName = "Orders"): DesignGraph {
  return {
    repo: "acme/web",
    capturedAt,
    screens: [
      {
        id: "s1",
        name: screenName,
        route: "/orders",
        purpose: "See orders",
        states: ["default"],
        confidence: "observed",
      },
    ],
    routes: [{ path: "/orders", kind: "page", method: "GET" }],
    components: [{ id: "c1", name: "Table", filePath: "src/Table.tsx", summary: "" }],
    entities: [],
    apis: [],
    modules: [],
    counts: {
      screens: 1,
      routes: 1,
      components: 1,
      entities: 0,
      apis: 0,
      modules: 0,
    },
  };
}

const a = graphHash(graph("2026-01-01T00:00:00.000Z"));
const b = graphHash(graph("2026-02-02T00:00:00.000Z"));
check("an unchanged scan keeps the same hash", a === b, `${a} vs ${b}`);

const c = graphHash(graph("2026-01-01T00:00:00.000Z", "Invoices"));
check("a changed screen changes the hash", a !== c, `${a} vs ${c}`);

check("the hash is stable across calls", a === graphHash(graph("2026-01-01T00:00:00.000Z")));
check("the hash is 16 hex characters", /^[0-9a-f]{16}$/.test(a), a);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("design-graph: ok");
