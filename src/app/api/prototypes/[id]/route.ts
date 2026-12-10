import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Serve a generated prototype to its own workspace only.
 *
 * The HTML is untrusted model output. It is served with a deny-all CSP and is
 * expected to be embedded in a sandboxed iframe without `allow-same-origin`, so
 * it can run its own inline JS but cannot read cookies, storage or the parent.
 */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const prototype = await db.prototype.findFirst({
    where: { id: params.id, companyId: user.companyId },
    select: { html: true },
  });
  if (!prototype) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return new NextResponse(prototype.html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-ancestors 'self'; form-action 'none'; base-uri 'none';",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    },
  });
}
