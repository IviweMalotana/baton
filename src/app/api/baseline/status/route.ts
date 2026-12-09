import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { latestBaseline, readBaselineProfile } from "@/lib/baseline/runner";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Progress poll for the onboarding screen. Returns the latest baseline run and
 * a compact profile summary. Company-scoped and authenticated; never exposes
 * repository tokens or raw Jira payloads.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const [run, profile] = await Promise.all([
    latestBaseline(user.companyId),
    readBaselineProfile(user.companyId),
  ]);

  const design = (profile?.designSystem ?? {}) as {
    count?: number;
    components?: string[];
  };
  const requirements = (profile?.requirementsStyle ?? {}) as {
    found?: number;
    scenarios?: number;
  };
  const jira = (profile?.jiraLanguage ?? {}) as {
    project?: { key: string; name: string };
    examples?: unknown[];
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
            repoFullName: profile.repoFullName,
            jiraProjectKey: profile.jiraProjectKey,
            summary: profile.summary,
            updatedAt: profile.updatedAt,
            design: {
              count: design.count ?? 0,
              components: design.components?.slice(0, 12) ?? [],
            },
            requirements: {
              found: requirements.found ?? 0,
              scenarios: requirements.scenarios ?? 0,
            },
            jira: {
              project: jira.project ?? null,
              examples: jira.examples?.length ?? 0,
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
