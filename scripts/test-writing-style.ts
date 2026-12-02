/**
 * Unit test for structured company writing style parsing and prompt blocks.
 *
 * Run: npx tsx scripts/test-writing-style.ts
 */

import {
  DEFAULT_WRITING_STYLE,
  parseWritingStyle,
  resolveWritingStyle,
  isValidWritingStyle,
} from "../src/lib/writing-style";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("writing style\n");

const fallback = parseWritingStyle("");
check("defaults to plain / concise / third person", fallback.tone === "plain" && fallback.length === "concise" && fallback.person === "third");
check("defaults are the exported default", fallback.readingLevel === DEFAULT_WRITING_STYLE.readingLevel);

const invalid = parseWritingStyle({
  tone: "shouty",
  person: "fourth",
  length: "epic",
  readingLevel: "academic",
  bannedPhrases: ["leverage", "synergy"],
  preferredTerms: ["customer, not user"],
  sample: "Short. Direct. Human.",
});
check("invalid options fall back", invalid.tone === "plain" && invalid.person === "third");
check("keeps valid lists", invalid.bannedPhrases.length === 2 && invalid.preferredTerms.length === 1);

check(
  "valid style is accepted",
  isValidWritingStyle({
    tone: "direct",
    person: "second",
    length: "concise",
    readingLevel: "plain",
    bannedPhrases: [],
    preferredTerms: [],
    sample: "",
  })
);
check(
  "invalid style is rejected",
  !isValidWritingStyle({
    tone: "direct",
    person: "second",
    length: "concise",
    readingLevel: "plain",
    bannedPhrases: "no",
    preferredTerms: [],
    sample: "",
  })
);

const resolved = resolveWritingStyle({
  tone: "warm",
  person: "second",
  length: "detailed",
  readingLevel: "plain",
  bannedPhrases: ["leverage", "synergy"],
  preferredTerms: ["customer, not user", "invoice, not bill"],
  sample: "We keep it human and specific.",
});
check("label reflects the style", resolved.label.includes("Warm") && resolved.label.includes("detailed"));
check("prompt includes tone", resolved.promptBlock.includes("Tone: Warm"));
check("prompt includes banned phrases", resolved.promptBlock.includes("leverage"));
check("prompt includes preferred terms", resolved.promptBlock.includes("invoice, not bill"));
check("prompt includes sample voice", resolved.promptBlock.includes("We keep it human and specific."));

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: writing style is validated and resolves into an agent prompt block.");
