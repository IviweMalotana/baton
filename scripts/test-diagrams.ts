/**
 * Unit test for the diagram suite — kinds, deterministic fallbacks, Mermaid
 * validation, normalization and the builder/PR notes. Pure logic; no DB/network.
 *
 * Run: npx tsx scripts/test-diagrams.ts
 */

import {
  DIAGRAM_KINDS,
  DIAGRAM_SPECS,
  diagramLabel,
  diagramNotes,
  fallbackDiagrams,
  normalizeDiagramDrafts,
  sanitizeDiagramSource,
  type DiagramInput,
} from "../src/lib/agents/diagrams";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const input: DiagramInput = {
  title: "Add CSV export to orders",
  description: "Let stakeholders export the orders list.",
  acceptanceCriteria: ["Export button visible", "CSV contains every column"],
  steps: ["Add export route", "Add button", "Test permissions"],
  components: ["Button", "OrdersTable"],
  screens: ["Orders list"],
  integrations: ["GitHub", "Jira"],
};

console.log("\ndiagrams\n");

console.log("kinds");
check("five diagram kinds", DIAGRAM_KINDS.length === 5, `${DIAGRAM_KINDS.length}`);
check("kinds are unique", new Set(DIAGRAM_KINDS).size === 5);
check(
  "kinds cover process, BPMN, state, architecture and cross-org",
  ["process", "bpmn", "state", "architecture", "cross-org"].every((k) =>
    DIAGRAM_KINDS.includes(k as never)
  )
);
check("every kind has a label and step", DIAGRAM_SPECS.every((s) => s.label && s.step));
check("diagramLabel maps a known kind", diagramLabel("bpmn") === "BPMN lanes");
check("diagramLabel passes through unknown kinds", diagramLabel("network") === "network");

console.log("\nfallbacks");
const fallbacks = fallbackDiagrams(input);
check("one fallback per kind", fallbacks.length === 5);
check(
  "fallbacks keep the canonical kind order",
  fallbacks.every((d, i) => d.kind === DIAGRAM_SPECS[i].kind)
);
check(
  "every fallback starts with a valid Mermaid root",
  fallbacks.every((d, i) => d.source.startsWith(DIAGRAM_SPECS[i].root))
);
check("process fallback uses the plan steps", fallbacks[0].source.includes("Add export route"));
check("process fallback includes a rework loop", /rework|Fix and retest/i.test(fallbacks[0].source));
check("BPMN fallback has swimlanes", (fallbacks[1].source.match(/subgraph/g) ?? []).length >= 3);
check("state fallback ends at the terminal state", fallbacks[2].source.includes("--> [*]"));
check("architecture fallback uses real components", fallbacks[3].source.includes("OrdersTable"));
check("architecture fallback uses integrations", fallbacks[3].source.includes("GitHub"));
check("cross-org fallback names training", /training/i.test(fallbacks[4].source));
check(
  "titles carry the request",
  fallbacks.every((d) => d.title.includes("Add CSV export to orders"))
);
check(
  "labels are stripped of unsafe characters",
  !fallbacks.some((d) => /[<>|]/.test(d.title))
);
const unsafe = fallbackDiagrams({ ...input, components: ['Bad <script> "component"'] });
check(
  "unsafe component text never reaches the source",
  !unsafe[3].source.includes("<script") && unsafe[3].source.includes("Bad script component")
);

console.log("\nsanitising model output");
check("rejects HTML", sanitizeDiagramSource("<script>alert(1)</script>") === null);
check("rejects javascript: URLs", sanitizeDiagramSource("flowchart TD\nA[javascript:alert(1)]") === null);
check("rejects non-Mermaid text", sanitizeDiagramSource("Here is a diagram!") === null);
check("accepts a valid flowchart", sanitizeDiagramSource("flowchart TD\nA-->B") === "flowchart TD\nA-->B");
check("strips mermaid fences", sanitizeDiagramSource("```mermaid\nflowchart TD\nA-->B\n```") === "flowchart TD\nA-->B");
check("accepts state diagrams", Boolean(sanitizeDiagramSource("stateDiagram-v2\n[*] --> A")));
check("caps very long sources", (sanitizeDiagramSource("flowchart TD\n" + "A-->B\n".repeat(3000)) ?? "").length <= 8000);

console.log("\nnormalizeDiagramDrafts");
const filled = normalizeDiagramDrafts({ diagrams: [{ kind: "process", title: "Custom", source: "flowchart TD\nX-->Y", notes: "custom" }] }, input);
check("always returns five diagrams", filled.length === 5);
check("uses the model's valid diagram", filled[0].source.includes("X-->Y") && filled[0].title === "Custom");
check("fills missing kinds from fallbacks", filled.slice(1).every((d) => d.source.length > 0));
const bad = normalizeDiagramDrafts({ diagrams: [{ kind: "state", title: "Bad", source: "<script>x</script>" }] }, input);
check("replaces an invalid model diagram with the fallback", bad[2].source.startsWith("stateDiagram-v2"));
const duplicates = normalizeDiagramDrafts(
  { diagrams: [{ kind: "state", source: "stateDiagram-v2\n[*] --> A" }, { kind: "state", source: "stateDiagram-v2\n[*] --> B" }] },
  input
);
check("keeps one diagram per kind", duplicates.filter((d) => d.kind === "state").length === 1);
check("tolerates a missing diagrams array", normalizeDiagramDrafts({}, input).length === 5);
check("tolerates a null response", normalizeDiagramDrafts(null, input).length === 5);

console.log("\ndiagramNotes");
const notes = diagramNotes(fallbacks);
check("includes every label", DIAGRAM_SPECS.every((s) => notes.includes(s.label)));
check("wraps sources in mermaid fences", (notes.match(/```mermaid/g) ?? []).length === 5);
check("includes the source", notes.includes("flowchart TD"));
check("empty input yields empty notes", diagramNotes([]) === "");

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: five diagram kinds, safe Mermaid, fallbacks and notes behave correctly.");
