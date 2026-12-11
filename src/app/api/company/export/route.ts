import { NextResponse } from "next/server";
import { getCurrentUser, can } from "@/lib/auth";
import { buildWorkspaceExport } from "@/lib/company-export";
import { auditEvent } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Full workspace export for owners and admins (GDPR portability / POPIA access).
 * The response is a JSON attachment; credentials and share tokens are excluded.
 */
export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!can.manageCompany(user.role)) {
    return NextResponse.json({ error: "Only owners and admins can export" }, { status: 403 });
  }

  const data = await buildWorkspaceExport(user.companyId);
  if (!data) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }

  await auditEvent({
    companyId: user.companyId,
    actorId: user.id,
    actorEmail: user.email,
    action: "export.requested",
    target: user.companyId,
    metadata: { format: data.format },
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="MyLittleBA-${user.companySlug}-${stamp}.json"`,
      "cache-control": "no-store",
    },
  });
}
