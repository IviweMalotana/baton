import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How many recent runs the live activity strip needs. */
const MAX_RUNS = 20;

/**
 * Company-scoped live agent activity for one request.
 *
 * Returns operational metadata only (role, status, step label, model and
 * timing). Task outputs, prompts and secrets stay on the server.
 */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const request = await db.request.findFirst({
    where: { id: params.id, companyId: user.companyId },
    select: { id: true },
  });
  if (!request) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const runs = await db.agentRun.findMany({
    where: { requestId: request.id },
    orderBy: { startedAt: "desc" },
    take: MAX_RUNS,
    select: {
      role: true,
      status: true,
      step: true,
      model: true,
      startedAt: true,
      finishedAt: true,
      error: true,
    },
  });

  return NextResponse.json(
    {
      runs: runs.map((run) => ({
        role: run.role,
        status: run.status,
        step: run.step,
        model: run.model,
        startedAt: run.startedAt.toISOString(),
        finishedAt: run.finishedAt ? run.finishedAt.toISOString() : null,
        error: run.error,
      })),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
