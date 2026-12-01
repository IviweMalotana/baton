/**
 * Unit test for company runtime configuration validation.
 *
 * Run: npx tsx scripts/test-company-config.ts
 */

import {
  isHttpUrl,
  isValidLoginPath,
  isValidPreviewTemplate,
  normalizeModelRoute,
} from "../src/lib/company-config";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("company configuration validation\n");

check("accepts an http(s) URL", isHttpUrl("https://app.acme.com"));
check("rejects a bare hostname", !isHttpUrl("app.acme.com"));
check("rejects a non-http protocol", !isHttpUrl("ftp://app.acme.com"));

check(
  "accepts a preview template with placeholders",
  isValidPreviewTemplate("https://app-{branch}.up.railway.app")
);
check(
  "accepts repo placeholders",
  isValidPreviewTemplate("https://{repoName}-{branch}.preview.dev")
);
check(
  "rejects a template that does not produce a URL",
  !isValidPreviewTemplate("app-{branch}")
);
check(
  "rejects a template containing whitespace",
  !isValidPreviewTemplate("https://app-{branch}.preview.dev/hello world")
);

check(
  "normalizes a DeepSeek route",
  normalizeModelRoute(" DeepSeek : deepseek-flash ") === "deepseek:deepseek-flash"
);
check(
  "rejects Anthropic routing",
  normalizeModelRoute("anthropic:claude-sonnet-4-5") === null
);
check("rejects a route without a model", normalizeModelRoute("deepseek:") === null);
check("rejects a route without a provider", normalizeModelRoute("deepseek-flash") === null);

check("accepts a relative login path", isValidLoginPath("/login"));
check("accepts an absolute login URL", isValidLoginPath("https://app.acme.com/login"));
check("rejects a login path with spaces", !isValidLoginPath("/sign in"));
check("rejects a bare login hostname", !isValidLoginPath("app.acme.com/login"));

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: company URLs, preview templates, login paths and DeepSeek routing validate safely.");
