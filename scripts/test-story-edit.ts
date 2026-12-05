/**
 * Unit test for story editing helpers: parsing, normalization and snapshots.
 *
 * Run: npx tsx scripts/test-story-edit.ts
 */

import {
  linesToArray,
  normalizeConfidence,
  normalizePoints,
  normalizeSize,
  parseStorySnapshot,
  storySnapshot,
  storyUpdateFromFields,
} from "../src/lib/story-edit";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("\nstory editing\n");

check("splits lines and strips bullets", JSON.stringify(linesToArray("- one\n* two\n\nthree")) === JSON.stringify(["one", "two", "three"]));
check("caps list length", linesToArray(Array(50).fill("x").join("\n"), 5).length === 5);
check("normalizes size", normalizeSize(" s ") === "S" && normalizeSize("nope") === "M");
check("normalizes confidence", normalizeConfidence("HIGH") === "high" && normalizeConfidence("x") === "medium");
check("clamps points", normalizePoints(99) === 21 && normalizePoints(0) === 1 && normalizePoints("x") === null);

const fields = {
  epic: "Checkout",
  title: "Saved cards",
  asA: "customer",
  iWant: "saved cards",
  soThat: "checkout is faster",
  acceptance: '["card is saved"]',
  size: "L",
  points: 5,
  confidence: "high",
  frontend: "Card list",
  backend: "Payment method API",
  ux: "Empty state",
  testing: "Save and reuse",
  qaRules: "[]",
  playwright: "test('x', async () => {})",
  files: '["src/CardList.tsx"]',
};

const snapshot = storySnapshot(fields);
const restored = parseStorySnapshot(snapshot);
check("snapshot round-trips", restored?.title === "Saved cards" && restored.size === "L" && restored.points === 5);
check("snapshot keeps per-discipline notes", restored?.frontend === "Card list" && restored?.testing === "Save and reuse");
check("invalid snapshots are rejected", parseStorySnapshot("not json") === null && parseStorySnapshot('{"title":""}') === null);

const update = storyUpdateFromFields({ ...fields, size: "bogus", points: 99, confidence: "bogus" });
check("updates normalize size/points/confidence", update.size === "M" && update.points === 21 && update.confidence === "medium");
check("updates clamp long text", storyUpdateFromFields({ ...fields, title: "x".repeat(400) }).title.length <= 200);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: story edits parse, normalize and snapshot correctly.");
