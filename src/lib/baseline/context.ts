import type { JiraLanguageProfile } from "./jira";
import type { FigmaProfile } from "./figma";
import type { RequirementsStyleProfile } from "./style";
import { resolveBaselineProfile } from "./runner";

/**
 * The baseline block injected into discovery, BRD, story and planning prompts.
 *
 * It is evidence, not instruction copy: the agents are told to reuse this
 * team's existing structure and vocabulary instead of inventing a new one.
 * Company defaults are layered under project overrides. Kept bounded so it
 * cannot crowd out the request itself.
 */
export async function baselinePrompt(
  companyId: string,
  projectId?: string | null
): Promise<string> {
  const profile = await resolveBaselineProfile(companyId, projectId);
  if (!profile) return "";

  const design = profile.designSystem as {
    count?: number;
    components?: string[];
    prUrl?: string | null;
    doc?: string;
  };
  const requirements = profile.requirementsStyle as RequirementsStyleProfile;
  const jira = profile.jiraLanguage as JiraLanguageProfile;
  const figma = profile.figma as FigmaProfile;
  const map = profile.systemMap as {
    routes?: number;
    screens?: number;
    apis?: number;
    components?: number;
    entities?: number;
  };

  const lines: string[] = [
    "## What MyLittleBA learned from this team's existing product",
    "Write the new artefact in this team's established structure and vocabulary. Do not introduce a new template when one already exists below.",
  ];

  if (map.routes || map.entities) {
    lines.push(
      `- Codebase map: ${map.routes ?? 0} routes, ${map.screens ?? 0} screens, ${
        map.apis ?? 0
      } APIs, ${map.components ?? 0} components, ${map.entities ?? 0} entities.`
    );
  }

  if (design?.count) {
    lines.push(
      `- Design system: ${design.count} reusable component(s)${
        design.components?.length
          ? ` — ${design.components.slice(0, 18).join(", ")}`
          : ""
      }. New UI must reuse these components and their rules.`
    );
    if (design.doc) {
      lines.push(
        `- Design rules (excerpt from the recorded component catalogue): ${design.doc
          .replace(/\s+/g, " ")
          .slice(0, 1600)}`
      );
    }
  }

  if (figma?.connected && (figma.components?.length || figma.styles?.length)) {
    lines.push(
      `- Figma${figma.fileName ? ` (${figma.fileName})` : ""}: ${
        figma.components?.length ?? 0
      } components, ${figma.styles?.length ?? 0} styles, ${
        figma.screens?.length ?? 0
      } screens. Reuse these components and styles for new UI.`
    );
    if (figma.components?.length) {
      lines.push(`- Figma components: ${figma.components.slice(0, 24).join(", ")}.`);
    }
    if (figma.styles?.length) {
      lines.push(`- Figma styles: ${figma.styles.slice(0, 24).join(", ")}.`);
    }
    if (figma.screens?.length) {
      lines.push(
        `- Figma screens: ${figma.screens
          .slice(0, 20)
          .map((screen) => screen.name)
          .join(", ")}.`
      );
    }
    if (figma.prototypeUrl) {
      lines.push(`- Existing prototype: ${figma.prototypeUrl}`);
    }
  }

  if (requirements?.found) {
    lines.push(
      `- Existing requirements: ${requirements.found} feature(s), ${
        requirements.scenarios
      } scenario(s). Categories: ${Object.entries(requirements.categories)
        .map(([name, count]) => `${name} (${count})`)
        .join(", ")}.`
    );
    if (requirements.tags.length) {
      lines.push(`- Tag vocabulary: ${requirements.tags.join(", ")}.`);
    }
    if (requirements.titles.length) {
      lines.push(`- Feature-title examples: ${requirements.titles.join(" | ")}.`);
    }
    if (requirements.exampleScenarios.length) {
      lines.push(
        `- Scenario-title examples: ${requirements.exampleScenarios.join(" | ")}.`
      );
    }
    lines.push(
      `- Gherkin usage: Given ${requirements.gherkin.given}, When ${
        requirements.gherkin.when
      }, Then ${requirements.gherkin.then}, And ${requirements.gherkin.and}. ` +
        `Narrative blocks: As a ${requirements.narrative.asA}, I want ${
          requirements.narrative.iWant
        }, So that ${requirements.narrative.soThat}.`
    );
  }

  if (jira?.project) {
    lines.push(
      `- Jira ${jira.project.key} (${jira.project.name}): ${
        jira.issueTypes?.join(", ") ?? "issue types not read"
      }. Statuses: ${jira.statuses?.join(", ") ?? "not read"}.`
    );
    if (jira.summaryStyle) {
      lines.push(
        `- Jira summary style: median ${jira.summaryStyle.medianWords} words; ${
          jira.summaryStyle.startsWithVerb
        } start with a verb; ${jira.summaryStyle.usesAsA} use "As a…". Examples: ${jira.summaryStyle.examples
          .slice(0, 5)
          .join(" | ")}.`
      );
    }
    if (jira.descriptionStyle) {
      lines.push(
        `- Jira description style: ${jira.descriptionStyle.usesHeadings} use headings, ${
          jira.descriptionStyle.usesAcceptanceCriteria
        } use acceptance criteria, ${jira.descriptionStyle.usesGherkin} use Given/When/Then. ` +
          `Sections seen: ${
            jira.descriptionStyle.sections.join(", ") || "none"
          }. Story-point field: ${
            jira.descriptionStyle.storyPointField ?? "not identified"
          }; acceptance field: ${
            jira.descriptionStyle.acceptanceField ?? "not identified"
          }.`
      );
    }
    if (jira.examples?.length) {
      lines.push(
        `- Jira issue examples: ${jira.examples
          .slice(0, 3)
          .map(
            (example) =>
              `${example.key} [${example.type}] "${example.summary}"${
                example.description
                  ? ` — ${example.description.replace(/\s+/g, " ").slice(0, 220)}`
                  : ""
              }`
          )
          .join(" || ")}`
      );
    }
  }

  if (profile.summary) {
    lines.push(`- Baseline summary: ${profile.summary}`);
  }

  // The current design truth, so stories and plans name real screens instead of
  // inventing them. Bounded to the most useful rows.
  try {
    const { latestDesignVersion } = await import("../design/graph");
    const truth = await latestDesignVersion(companyId, projectId ?? undefined);
    if (truth && truth.graph) {
      const graph = truth.graph;
      lines.push(
        `- Current design truth (code version ${truth.hash.slice(0, 8)}): ${graph.counts.screens} screens, ${graph.counts.components} components.`
      );
      const screens = graph.screens
        .filter((screen) => screen.route)
        .slice(0, 30)
        .map((screen) => `${screen.name} (${screen.route})`)
        .join(", ");
      if (screens) {
        lines.push(
          `- Existing screens (reuse or extend them before proposing new ones): ${screens}.`
        );
      }
      if (graph.components.length) {
        lines.push(
          `- Existing components: ${graph.components
            .slice(0, 24)
            .map((component) => component.name)
            .join(", ")}.`
        );
      }
    }
  } catch (error) {
    // Prompt context must never fail a stage.
    console.warn("[baseline] design truth context skipped:", (error as Error).message);
  }

  return lines.join("\n").slice(0, 7000);
}
