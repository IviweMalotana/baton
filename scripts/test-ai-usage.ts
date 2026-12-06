/**
 * Unit test for AI cost accounting — price defaults, token cost maths and the
 * per-workspace usage context. Pure logic; no DB/network.
 *
 * Run: npx tsx scripts/test-ai-usage.ts
 */

import {
  costMicros,
  currentAiUsage,
  prices,
  withAiUsage,
} from "../src/lib/ai/usage";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function main() {
  console.log("\nai usage\n");

  console.log("prices");
  const p = prices();
  check("default input price is $0.27 / 1M", p.input === 270_000, String(p.input));
  check("default cached price is $0.07 / 1M", p.cached === 70_000, String(p.cached));
  check("default output price is $1.10 / 1M", p.output === 1_100_000, String(p.output));

  console.log("\ncost");
  check("1M prompt tokens cost $0.27", costMicros(1_000_000, 0) === 270_000);
  check("1M completion tokens cost $1.10", costMicros(0, 1_000_000) === 1_100_000);
  check(
    "fully cached prompt costs the cached rate",
    costMicros(1_000_000, 0, 1_000_000) === 70_000
  );
  check(
    "half-cached prompt blends both rates",
    costMicros(1_000_000, 0, 500_000) === 170_000
  );
  check("small calls round to the nearest micro-dollar", costMicros(10, 0) === 3);
  check("an empty call costs nothing", costMicros(0, 0) === 0);
  check("negative token counts are clamped", costMicros(-10, -10) === 0);
  check(
    "cached tokens cannot exceed the prompt",
    costMicros(100, 0, 1_000) === costMicros(100, 0, 100)
  );

  console.log("\ncontext");
  const scope = await withAiUsage({ companyId: "company-1" }, () =>
    withAiUsage({ requestId: "request-1", kind: "prompt", role: "ba" }, async () =>
      currentAiUsage()
    )
  );
  check("outer context is inherited", scope?.companyId === "company-1");
  check("inner context wins", scope?.requestId === "request-1" && scope?.kind === "prompt");
  check("role is carried for the run", scope?.role === "ba");
  check("context does not leak after the run", currentAiUsage() === undefined);

  console.log("");
  if (failures > 0) {
    console.error(`FAILED: ${failures} assertion(s) failed.`);
    process.exit(1);
  }
  console.log("PASSED: AI cost maths and per-workspace usage contexts are correct.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
