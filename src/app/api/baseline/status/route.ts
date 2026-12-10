import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  latestBaseline,
  resolveBaselineProfile,
} from "@/lib/baseline/runner";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Progress poll for the onboarding screen. Returns the latest baseline run and
 * a compact profile summary. Company-scoped and authenticated; never exposes
 * repository tokens or raw Jira payloads.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const projectId = new URL(request.url).searchParams.get("projectId");
  const [run, profile] = await Promise.all([
    latestBaseline(user.companyId, projectId === null ? undefined : projectId),
    resolveBaselineProfile(user.companyId, projectId),
  ]);

  const design = (profile?.designSystem ?? {}) as {
    count?: number;
    components?: string[];
  };
  const figma = (profile?.figma ?? {}) as {
    connected?: boolean;
    fileName?: string;
    components?: string[];
    styles?: string[];
    screens?: Array<{ id: string; name: string; type: string }>;
    prototypeUrl?: string;
  };
  const requirements = (profile?.requirementsStyle ?? {}) as {
    found?: number;
    scenarios?: number;
  };
  const jira = (profile?.jiraLanguage ?? {}) as {
    project?: { key: string; name: string };
    examples?: unknown[];
    issueTypes?: string[];
    statuses?: string[];
    summaryStyle?: {
      medianWords?: number;
      startsWithVerb?: number;
      usesAsA?: number;
      examples?: string[];
    };
    descriptionStyle?: {
      usesHeadings?: number;
      usesAcceptanceCriteria?: number;
      usesGherkin?: number;
      sections?: string[];
    };
  };
  const map = (profile?.systemMap ?? {}) as {
    routes?: number;
    screens?: number;
    apis?: number;
    entities?: number;
  };

  return NextResponse.json(
    {
      run,
      profile: profile
        ? {
            projectId: profile.projectId,
            repoFullName: profile.repoFullName,
            jiraProjectKey: profile.jiraProjectKey,
            summary: profile.summary,
            updatedAt: profile.updatedAt,
            design: {
              count: design.count ?? 0,
              components: design.components?.slice(0, 12) ?? [],
            },
            figma: {
              connected: Boolean(figma.connected),
              fileName: figma.fileName ?? null,
              components: figma.components?.length ?? 0,
              styles: figma.styles?.length ?? 0,
              screens: figma.screens?.length ?? 0,
              prototypeUrl: figma.prototypeUrl ?? null,
            },
            requirements: {
              found: requirements.found ?? 0,
              scenarios: requirements.scenarios ?? 0,
            },
            jira: {
              project: jira.project ?? null,
              examples: jira.examples?.length ?? 0,
              issueTypes: jira.issueTypes ?? [],
              statuses: jira.statuses ?? [],
              summaryStyle: jira.summaryStyle ?? null,
              descriptionStyle: jira.descriptionStyle ?? null,
            },
            map: {
              routes: map.routes ?? 0,
              screens: map.screens ?? 0,
              apis: map.apis ?? 0,
              entities: map.entities ?? 0,
            },
          }
        : null,
    },
    { headers: { "cache-control": "no-store" } }
  );
}
