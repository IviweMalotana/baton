/**
 * Unit test for per-branch preview URL resolution (pure, no network).
 *
 * Run: npx tsx scripts/test-preview.ts
 */

import { buildPreviewUrl, slugBranch } from "../src/lib/agents/preview";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("preview URL helpers\n");

check("lowercases and replaces unsafe branch characters", slugBranch("MyLittleBA/Fix Login!") === "mylittleba-fix-login");
check("trims leading/trailing dashes", slugBranch("--MyLittleBA--") === "mylittleba");
check("caps hostname-length slugs", slugBranch("a".repeat(100)).length === 63);

const branchTemplate = "https://app-{branch}.up.railway.app";
check(
  "substitutes a sanitized branch",
  buildPreviewUrl(branchTemplate, "MyLittleBA/AB12CD34", "acme/webapp") ===
    "https://app-mylittleba-ab12cd34.up.railway.app"
);

check(
  "substitutes {repo}",
  buildPreviewUrl("https://{repo}.preview.dev", "MyLittleBA-x", "acme/webapp") ===
    "https://acme/webapp.preview.dev"
);

check(
  "substitutes {repoName}",
  buildPreviewUrl("https://{repoName}-{branch}.preview.dev", "MyLittleBA-x", "acme/webapp") ===
    "https://webapp-mylittleba-x.preview.dev"
);

check(
  "strips a trailing slash",
  buildPreviewUrl("https://preview.dev/", "MyLittleBA-x", null) === "https://preview.dev"
);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: preview templates resolve branch/repo placeholders safely.");
