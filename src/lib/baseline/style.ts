import { getDefaultBranch, getFile, getTree } from "../github";

/**
 * Read the existing Gherkin corpus and record how this team writes requirements.
 *
 * Deterministic on purpose: category names, tag vocabulary, scenario wording and
 * Given/When/Then usage are counted from the real `.feature` files. The profile
 * is injected into later story/BRD prompts so new requirements sound like the
 * ones the team already owns.
 */

export interface RequirementsStyleProfile {
  found: number;
  categories: Record<string, number>;
  tags: string[];
  scenarios: number;
  gherkin: { given: number; when: number; then: number; and: number };
  narrative: { asA: number; iWant: number; soThat: number };
  titles: string[];
  exampleScenarios: string[];
  note?: string;
}

export function parseFeature(path: string, text: string) {
  const category = path.split("/")[1] ?? "uncategorised";
  const tags = [...text.matchAll(/@[\w-]+/g)].map((m) => m[0]);
  const featureTitle = text.match(/^\s*Feature:\s*(.+)$/m)?.[1]?.trim() ?? "";
  const scenarios = [...text.matchAll(/^\s*Scenario(?: Outline)?:\s*(.+)$/gm)].map((m) =>
    m[1].trim()
  );
  const count = (word: string) =>
    (text.match(new RegExp(`^\\s*${word}\\b`, "gmi")) ?? []).length;
  return {
    category,
    tags,
    featureTitle,
    scenarios,
    given: count("Given"),
    when: count("When"),
    then: count("Then"),
    and: count("And"),
    asA: /^\s*As an?\b/im.test(text) ? 1 : 0,
    iWant: /^\s*I want\b/im.test(text) ? 1 : 0,
    soThat: /^\s*So that\b/im.test(text) ? 1 : 0,
  };
}

export async function learnRequirementsStyle(args: {
  repo: string;
  token: string;
}): Promise<RequirementsStyleProfile> {
  const client = { token: args.token, repo: args.repo };
  const { base } = await getDefaultBranch(client);
  const { entries } = await getTree(client, base);
  const files = entries
    .filter((entry) => entry.type === "blob" && /^requirements\/.*\.feature$/i.test(entry.path))
    .map((entry) => entry.path)
    .slice(0, 60);

  if (files.length === 0) {
    return {
      found: 0,
      categories: {},
      tags: [],
      scenarios: 0,
      gherkin: { given: 0, when: 0, then: 0, and: 0 },
      narrative: { asA: 0, iWant: 0, soThat: 0 },
      titles: [],
      exampleScenarios: [],
      note: "No requirements/*.feature files were found in the repository.",
    };
  }

  const parsed = [];
  for (const path of files) {
    const file = await getFile(client, path, base);
    if (file) parsed.push(parseFeature(path, file.contents));
  }

  const categories: Record<string, number> = {};
  const tagCounts: Record<string, number> = {};
  let scenarios = 0;
  const totals = { given: 0, when: 0, then: 0, and: 0 };
  const narrative = { asA: 0, iWant: 0, soThat: 0 };
  const titles: string[] = [];
  const exampleScenarios: string[] = [];

  for (const feature of parsed) {
    categories[feature.category] = (categories[feature.category] ?? 0) + 1;
    for (const tag of feature.tags) {
      tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
    }
    scenarios += feature.scenarios.length;
    totals.given += feature.given;
    totals.when += feature.when;
    totals.then += feature.then;
    totals.and += feature.and;
    narrative.asA += feature.asA;
    narrative.iWant += feature.iWant;
    narrative.soThat += feature.soThat;
    if (feature.featureTitle && titles.length < 8) titles.push(feature.featureTitle);
    for (const scenario of feature.scenarios) {
      if (exampleScenarios.length < 8) exampleScenarios.push(scenario);
    }
  }

  return {
    found: parsed.length,
    categories,
    tags: Object.entries(tagCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([tag, count]) => `${tag} (${count})`),
    scenarios,
    gherkin: totals,
    narrative,
    titles,
    exampleScenarios,
  };
}
