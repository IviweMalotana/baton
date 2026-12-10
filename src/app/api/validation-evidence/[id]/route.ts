import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { validationEvidenceMarkdown } from "@/lib/agents/validation";

export const dynamic = "force-dynamic";

/** Download a sealed validation pack as Markdown. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const evidence = await db.validationEvidence.findFirst({
    where: { id: params.id, companyId: user.companyId },
  });
  if (!evidence) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const [request, story, before, after, approver] = await Promise.all([
    db.request.findUnique({ where: { id: evidence.requestId }, select: { title: true } }),
    evidence.storyId
      ? db.story.findUnique({
          where: { id: evidence.storyId },
          select: { key: true, title: true, acceptance: true },
        })
      : Promise.resolve(null),
    evidence.beforeRunId
      ? db.validationRun.findUnique({ where: { id: evidence.beforeRunId } })
      : Promise.resolve(null),
    db.validationRun.findUnique({ where: { id: evidence.afterRunId } }),
    evidence.approvedById
      ? db.user.findUnique({ where: { id: evidence.approvedById }, select: { email: true } })
      : Promise.resolve(null),
  ]);

  const parseSteps = (value: string | undefined): string[] => {
    try {
      const parsed = JSON.parse(value ?? "[]");
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  };

  const markdown = validationEvidenceMarkdown({
    requestTitle: request?.title ?? "Request",
    story: story
      ? {
          key: story.key,
          title: story.title,
          acceptance: parseSteps(story.acceptance),
        }
      : null,
    before: before
      ? {
          status: before.status,
          url: before.url,
          detail: before.detail,
          steps: parseSteps(before.steps),
        }
      : null,
    after: after
      ? {
          status: after.status,
          url: after.url,
          detail: after.detail,
          steps: parseSteps(after.steps),
        }
      : { status: "missing", url: "—", detail: "The after-run was deleted.", steps: [] },
    verdict: evidence.verdict,
    note: evidence.note,
    approvedBy: approver?.email ?? null,
    approvedAt: evidence.approvedAt,
  });

  return new NextResponse(markdown, {
    status: 200,
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": `attachment; filename="validation-${evidence.id.slice(0, 8)}.md"`,
      "cache-control": "no-store",
    },
  });
}
