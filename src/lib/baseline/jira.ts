import { db } from "../db";
import {
  getIssue,
  getProjectDetail,
  listFields,
  listIssues,
  listProjectStatuses,
  listProjects,
  openConnection,
  type JiraConnectionConfig,
} from "../jira/client";

/**
 * Learn how this team actually writes Jira issues.
 *
 * This is deterministic: we read project metadata, issue types, statuses and a
 * sample of recent issues, then record the patterns a BA would copy — summary
 * phrasing, description structure, acceptance-criteria style, Gherkin use, and
 * the custom fields the team treats as estimates. No model call, no invented
 * conventions. The result is injected into later BRD/story prompts.
 */

function adfText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(adfText).join("");
  if (typeof node !== "object") return "";
  const n = node as { type?: string; text?: string; content?: unknown[]; attrs?: { text?: string } };
  if (n.type === "text") return n.text ?? "";
  if (n.type === "hardBreak") return "\n";
  if (n.type === "paragraph") return `${adfText(n.content)}\n`;
  if (n.type === "heading") return `\n${adfText(n.content)}\n`;
  if (n.type === "listItem") return `- ${adfText(n.content)}\n`;
  if (n.type === "codeBlock") return `${adfText(n.content)}\n`;
  if (n.content) return adfText(n.content);
  return "";
}

function countBy(values: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const value of values) {
    if (!value) continue;
    out[value] = (out[value] ?? 0) + 1;
  }
  return out;
}

function top(counts: Record<string, number>, take = 8): string[] {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, take)
    .map(([key, count]) => `${key} (${count})`);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export interface JiraLanguageProfile {
  connected: boolean;
  project?: { key: string; name: string };
  issueTypes?: string[];
  statuses?: string[];
  priorities?: string[];
  summaryStyle?: {
    medianWords: number;
    startsWithVerb: number;
    usesAsA: number;
    examples: string[];
  };
  descriptionStyle?: {
    usesHeadings: number;
    usesAcceptanceCriteria: number;
    usesGherkin: number;
    sections: string[];
    storyPointField: string | null;
    acceptanceField: string | null;
  };
  examples?: Array<{ key: string; type: string; summary: string; description: string }>;
  note?: string;
}

export async function learnJira(
  companyId: string,
  projectKey?: string | null
): Promise<JiraLanguageProfile> {
  const row = await db.jiraConnection.findUnique({ where: { companyId } });
  if (!row) return { connected: false, note: "Jira is not connected." };

  let cfg: JiraConnectionConfig;
  try {
    cfg = openConnection(row);
  } catch (error) {
    return { connected: true, note: (error as Error).message };
  }

  const projects = await listProjects(cfg).catch(() => []);
  // A configured key always wins, even if the project list is incomplete or
  // paginated: reading the wrong project teaches the wrong language.
  const matched = projectKey ? projects.find((p) => p.key === projectKey) : null;
  const chosen =
    matched ||
    (projectKey
      ? { key: projectKey, name: projectKey, projectTypeKey: "software" }
      : projects[0] || null);

  if (!chosen) {
    return { connected: true, note: "No Jira project was available to read." };
  }

  const { issues } = await listIssues(cfg, chosen.key, { maxResults: 100 });
  const fields = await listFields(cfg).catch(() => []);

  // An empty project still has a shape: read its issue types and statuses from
  // project metadata so the learned language is not blank on day one.
  let projectIssueTypes: string[] = [];
  let projectStatuses: string[] = [];
  if (issues.length === 0) {
    const detail = await getProjectDetail(cfg, chosen.key).catch(() => null);
    projectIssueTypes = (detail?.issueTypes ?? [])
      .map((type) => type.name ?? "")
      .filter(Boolean);
    if (projectIssueTypes.length === 0) {
      const statuses = await listProjectStatuses(cfg, chosen.key).catch(() => []);
      projectIssueTypes = statuses.map((type) => type.name ?? "").filter(Boolean);
      projectStatuses = [
        ...new Set(
          statuses.flatMap((type) =>
            (type.statuses ?? []).map((status) => status.name ?? "")
          )
        ),
      ].filter(Boolean);
    }
  }
  const full = await Promise.all(
    issues.slice(0, 15).map((issue) => getIssue(cfg, issue.key).catch(() => null))
  );

  const descriptions = full
    .map((item) => {
      if (!item) return null;
      const raw = item.raw as { fields?: { description?: unknown } };
      return adfText(raw?.fields?.description).trim();
    })
    .filter((text): text is string => Boolean(text));

  const summaries = issues.map((issue) => issue.summary).filter(Boolean);
  const words = summaries.map((summary) => summary.trim().split(/\s+/).length);
  const startsWithVerb = summaries.filter((summary) =>
    /^(add|allow|approve|archive|assign|build|buy|cancel|change|check|close|configure|connect|convert|create|delete|deliver|deploy|design|disable|document|download|edit|enable|ensure|export|fix|handle|hide|implement|import|improve|integrate|investigate|let|make|manage|migrate|move|notify|open|optimise|optimize|plan|publish|receive|rebuild|receive|record|refactor|reject|remove|rename|reorder|replace|report|request|reset|restore|review|save|schedule|see|send|set|show|split|submit|support|sync|test|track|update|upload|validate|verify|view)\b/i.test(
      summary
    )
  ).length;
  const usesAsA = summaries.filter((summary) => /^as an?\b/i.test(summary)).length;

  const sectionNames = new Set<string>();
  let usesHeadings = 0;
  let usesAcceptance = 0;
  let usesGherkin = 0;
  for (const text of descriptions) {
    if (/^[A-Z][^\n]{2,60}\n/m.test(text)) usesHeadings += 1;
    if (/acceptance criteria|definition of done|done when/i.test(text)) usesAcceptance += 1;
    if (/\bgiven\b[\s\S]{0,200}\bwhen\b[\s\S]{0,200}\bthen\b/i.test(text)) usesGherkin += 1;
    for (const match of text.matchAll(/^([A-Z][A-Za-z /&-]{2,40})$/gm)) {
      sectionNames.add(match[1].trim());
    }
  }

  const storyPointField =
    fields.find((field) => /story points?|estimate|points/i.test(field.name))?.name ?? null;
  const acceptanceField =
    fields.find((field) => /acceptance criteria/i.test(field.name))?.name ?? null;

  const examples = full
    .map((item, index) => {
      if (!item) return null;
      const raw = item.raw as { fields?: { description?: unknown } };
      return {
        key: item.summary.key,
        type: item.summary.issueType,
        summary: item.summary.summary,
        description: adfText(raw?.fields?.description).trim().slice(0, 700),
        index,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .slice(0, 5)
    .map(({ index: _index, ...rest }) => rest);

  return {
    connected: true,
    project: { key: chosen.key, name: chosen.name },
    issueTypes:
      issues.length > 0
        ? top(countBy(issues.map((issue) => issue.issueType)))
        : projectIssueTypes,
    statuses:
      issues.length > 0
        ? top(countBy(issues.map((issue) => issue.status)))
        : projectStatuses,
    priorities: top(countBy(issues.map((issue) => issue.priority ?? ""))),
    summaryStyle: {
      medianWords: median(words),
      startsWithVerb,
      usesAsA,
      examples: summaries.slice(0, 8),
    },
    descriptionStyle: {
      usesHeadings,
      usesAcceptanceCriteria: usesAcceptance,
      usesGherkin,
      sections: [...sectionNames].slice(0, 10),
      storyPointField,
      acceptanceField,
    },
    examples,
  };
}
