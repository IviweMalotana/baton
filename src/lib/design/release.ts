import { db } from "../db";
import type { DesignGraph } from "./graph";

/**
 * Released truth.
 *
 * A proposal becomes "released" when the code actually contains its proposed
 * screens. That is checked against the current design graph: every new screen
 * the proposal routed must exist by route (or by name). A proposal with no new
 * routed screens cannot be proven landed, so it stays approved rather than
 * being marked released on a guess.
 */

interface ProposedScreen {
  name?: unknown;
  route?: unknown;
  change?: unknown;
}

/** True when every new routed screen in the proposal exists in the graph. */
export function proposalScreensLanded(
  proposed: ProposedScreen[],
  routes: Set<string>,
  names: Set<string>
): { landed: boolean; newRouted: string[] } {
  const newRouted = proposed.filter(
    (screen) =>
      screen.change === "new" &&
      typeof screen.route === "string" &&
      screen.route.trim().length > 0
  );
  if (newRouted.length === 0) return { landed: false, newRouted: [] };

  const landed = newRouted.every((screen) => {
    const route = String(screen.route);
    const name = String(screen.name ?? "").toLowerCase();
    return routes.has(route) || (name.length > 0 && names.has(name));
  });
  return { landed, newRouted: newRouted.map((screen) => String(screen.route)) };
}

export interface ReleaseResult {
  checked: number;
  released: string[];
}

export async function releaseDesignProposals(args: {
  companyId: string;
  projectId: string | null;
  graph: DesignGraph;
  versionId: string;
}): Promise<ReleaseResult> {
  const proposals = await db.designProposal.findMany({
    where: {
      companyId: args.companyId,
      status: "approved",
      baseVersionId: { not: args.versionId },
    },
    select: { id: true, requestId: true, proposedJson: true },
  });

  const routes = new Set(args.graph.routes.map((route) => route.path));
  const names = new Set(
    args.graph.screens.map((screen) => screen.name.toLowerCase())
  );

  const released: string[] = [];
  for (const proposal of proposals) {
    let proposed: ProposedScreen[] = [];
    try {
      const parsed = JSON.parse(proposal.proposedJson) as {
        screens?: ProposedScreen[];
      };
      proposed = Array.isArray(parsed.screens) ? parsed.screens : [];
    } catch {
      continue;
    }

    const check = proposalScreensLanded(proposed, routes, names);
    if (!check.landed) continue;

    await db.designProposal.update({
      where: { id: proposal.id },
      data: { status: "released" },
    });
    await db.pipelineEvent.create({
      data: {
        requestId: proposal.requestId,
        stage: "design",
        level: "info",
        message:
          "Design proposal released: its proposed screens are now in the code.",
        data: JSON.stringify({
          event: "design.released",
          proposalId: proposal.id,
          versionId: args.versionId,
          routes: check.newRouted,
        }),
      },
    });
    released.push(proposal.id);
  }

  return { checked: proposals.length, released };
}
