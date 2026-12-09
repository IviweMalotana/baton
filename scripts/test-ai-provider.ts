/**
 * Unit test for the DeepSeek-only provider routing.
 *
 * Run: npx tsx scripts/test-ai-provider.ts
 */

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function main() {
  process.env.DEEPSEEK_API_KEY = "test-key";
  process.env.DEEPSEEK_MODEL = "deepseek-test-model";

  // Dynamic imports so env is set before the modules read it.
  const text = await import("../src/lib/ai/text");
  const providers = await import("../src/lib/ai/providers");

  console.log("AI provider — DeepSeek only\n");

  check("only DeepSeek is active", text.activeProvider() === "deepseek");
  check("reports the configured model", text.activeModel() === "deepseek-test-model");
  check("AI is ready when the key exists", text.aiReady() === true);

  const fallback = providers.defaultRoute();
  check(
    "default route is DeepSeek",
    fallback.provider === "deepseek" && fallback.model === "deepseek-test-model"
  );

  const overridden = providers.pickModel(
    "ba",
    JSON.stringify({ ba: "deepseek:deepseek-special" })
  );
  check(
    "accepts an explicit DeepSeek model",
    overridden.provider === "deepseek" && overridden.model === "deepseek-special"
  );

  const oldRouting = providers.pickModel(
    "ba",
    JSON.stringify({ ba: "anthropic:claude-sonnet-4-5" })
  );
  check(
    "ignores old non-DeepSeek routing",
    oldRouting.provider === "deepseek" && oldRouting.model === "deepseek-test-model"
  );

  const malformed = providers.pickModel("ba", JSON.stringify({ ba: "deepseek:" }));
  check("malformed routing falls back safely", malformed.provider === "deepseek");

  const budgets = text.tokenBudgets(1400);
  check(
    "a truncated answer gets more room on retry",
    JSON.stringify(budgets) === JSON.stringify([1400, 2800, 4200]),
    JSON.stringify(budgets)
  );
  check(
    "token budgets are capped",
    JSON.stringify(text.tokenBudgets(4000)) === JSON.stringify([4000, 8000, 12000]),
    JSON.stringify(text.tokenBudgets(4000))
  );
  check(
    "the cap can be tightened",
    JSON.stringify(text.tokenBudgets(4000, 6000)) === JSON.stringify([4000, 6000]),
    JSON.stringify(text.tokenBudgets(4000, 6000))
  );
  check(
    "token budgets never shrink",
    text.tokenBudgets(9000).join(",") === "9000,16000",
    text.tokenBudgets(9000).join(",")
  );

  console.log("");
  if (failures > 0) {
    console.error(`FAILED: ${failures} assertion(s) failed.`);
    process.exit(1);
  }
  console.log("PASSED: only DeepSeek can be selected; old routing is ignored.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

export {};
