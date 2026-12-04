/**
 * Unit test for prototype generation — deterministic wireframe and the
 * sanitising applied to model HTML before it is served sandboxed.
 *
 * Run: npx tsx scripts/test-prototype.ts
 */

import {
  fallbackPrototype,
  sanitizePrototypeHtml,
  type PrototypeInput,
} from "../src/lib/agents/prototype";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const input: PrototypeInput = {
  title: "Add CSV export to orders",
  description: "Stakeholders export the orders list as CSV.",
  acceptanceCriteria: ["Export button is visible", "Only members can export"],
  screens: ["Orders list", "Export confirmation"],
  components: ["Button", "OrdersTable"],
  assets: [{ kind: "prototype", title: "Export flow", url: "https://figma.com/x" }],
};

console.log("\nprototype\n");

console.log("fallback wireframe");
const html = fallbackPrototype(input);
check("returns a full document", html.trimStart().startsWith("<!doctype html>") && html.includes("</html>"));
check("includes the request title", html.includes("Add CSV export to orders"));
check("renders a tab per screen", (html.match(/data-screen=/g) ?? []).length === 2);
check("renders a panel per screen", (html.match(/<section class="panel/g) ?? []).length === 2);
check("lists acceptance criteria", html.includes("Export button is visible") && html.includes("Only members can export"));
check("names reused components", html.includes("Button") && html.includes("OrdersTable"));
check("has interactive tab script", html.includes("addEventListener") && html.includes("showState"));
check("no external URLs", !/https?:\/\//.test(html.replace(/<!doctype html>/i, "")));
check("escapes user text", !fallbackPrototype({ ...input, title: '<script>x</script>' }).includes("<script>x"));
check("falls back to generic screens", fallbackPrototype({ ...input, screens: [] }).includes("Overview"));

console.log("\nsanitising model HTML");
check("rejects non-strings", sanitizePrototypeHtml(42) === null);
check("rejects empty strings", sanitizePrototypeHtml("   ") === null);
check("wraps a fragment in a document", Boolean(sanitizePrototypeHtml("<p>hi</p>")?.startsWith("<!doctype html>")));
check("keeps inline styles and scripts", Boolean(sanitizePrototypeHtml("<style>body{}</style><script>1</script>")?.includes("<script>1</script>")));
const external = sanitizePrototypeHtml(
  '<html><head><link rel="stylesheet" href="https://cdn/x.css"></head><body><script src="https://cdn/x.js"></script><img src="https://track/pixel.gif"></body></html>'
) ?? "";
check("removes external scripts", !external.includes("cdn/x.js"));
check("removes external stylesheets", !external.includes("cdn/x.css"));
check("removes external image URLs", !external.includes("https://track/pixel.gif"));
check("removes nested iframes", !sanitizePrototypeHtml('<html><iframe src="https://x"></iframe></html>')?.includes("<iframe"));
check("blocks fetch calls", !sanitizePrototypeHtml("<script>fetch('https://x')</script>")?.includes("fetch("));
check("blocks XMLHttpRequest", !sanitizePrototypeHtml("<script>new XMLHttpRequest()</script>")?.includes("XMLHttpRequest"));
check("blocks window.top access", !sanitizePrototypeHtml("<script>window.top.location = 'x'</script>")?.includes("window.top"));
check("strips @import", !sanitizePrototypeHtml("<style>@import 'x.css';</style>")?.includes("@import"));
const long = sanitizePrototypeHtml("<html>" + "a".repeat(100000) + "</html>") ?? "";
check("caps document length", long.length <= 80000);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: prototypes are clickable, self-contained and safe to serve.");
