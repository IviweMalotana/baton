import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { buildHandover } from "@/lib/handover";
import { createZip } from "@/lib/zip";

export const dynamic = "force-dynamic";

/** Download the developer handover pack for a request. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const handover = await buildHandover(params.id, user.companyId);
  if (!handover) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const zip = createZip(handover.files);

  return new NextResponse(new Uint8Array(zip), {
    status: 200,
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${handover.filename}"`,
      "content-length": String(zip.length),
      "cache-control": "no-store",
    },
  });
}
