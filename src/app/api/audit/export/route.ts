import { NextResponse, type NextRequest } from "next/server";
import { can, getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Upper bound so a large workspace cannot trigger a multi-gigabyte download. */
const MAX_ROWS = 5000;

type AuditType = "pipeline" | "billing";

/** Quote a CSV field only when it needs it, doubling embedded quotes. */
function csvField(value: string | null | undefined): string {
  let text = value ?? "";
  // Spreadsheet apps treat leading = + - @ (and tab/CR) as formulas. Prefix
  // with an apostrophe so audit text can never execute as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function csvRow(cells: Array<string | null | undefined>): string {
  return cells.map(csvField).join(",");
}

function csvResponse(type: AuditType, rows: string[]): NextResponse {
  const date = new Date().toISOString().slice(0, 10);
  const body = `${rows.join("\r\n")}\r\n`;

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="MyLittleBA-audit-${type}-${date}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Company-scoped audit export.
 *
 * `?type=pipeline` (default) exports the pipeline event trail; `?type=billing`
 * exports processed Paystack events. Raw event payloads are deliberately left
 * out of both exports so internal detail and customer data are not widened.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!can.manageCompany(user.role)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const typeParam = req.nextUrl.searchParams.get("type") ?? "pipeline";
  if (typeParam !== "pipeline" && typeParam !== "billing") {
    return NextResponse.json(
      { error: "type must be pipeline or billing" },
      { status: 400 }
    );
  }

  if (typeParam === "billing") {
    const events = await db.billingEvent.findMany({
      where: { companyId: user.companyId },
      orderBy: { createdAt: "desc" },
      take: MAX_ROWS,
      select: {
        type: true,
        reference: true,
        eventId: true,
        createdAt: true,
      },
    });

    const rows = [
      csvRow(["time", "type", "reference", "company", "event_id"]),
      ...events.map((event) =>
        csvRow([
          event.createdAt.toISOString(),
          event.type,
          event.reference,
          user.companyName,
          event.eventId,
        ])
      ),
    ];

    return csvResponse("billing", rows);
  }

  const events = await db.pipelineEvent.findMany({
    where: { request: { companyId: user.companyId } },
    orderBy: { createdAt: "desc" },
    take: MAX_ROWS,
    select: {
      stage: true,
      level: true,
      message: true,
      createdAt: true,
      request: { select: { id: true, title: true } },
    },
  });

  const rows = [
    csvRow(["time", "stage", "level", "request", "request_id", "message"]),
    ...events.map((event) =>
      csvRow([
        event.createdAt.toISOString(),
        event.stage,
        event.level,
        event.request.title,
        event.request.id,
        event.message,
      ])
    ),
  ];

  return csvResponse("pipeline", rows);
}
