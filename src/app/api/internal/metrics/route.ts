import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { gatherMyLittleBAMetrics } from "@/lib/console/mylittleba-metrics";
import { verifyBearer, verifyMetricsRequest } from "@/lib/console/signature";

export const dynamic = "force-dynamic";

/**
 * Read-only aggregate metrics for the platform console.
 *
 * Server-to-server only: shared bearer secret plus an HMAC over
 * `timestamp.path`, both compared in constant time. Never returns customer
 * records, tokens or provider payloads.
 */
export async function GET(request: Request) {
  const secret = env.CONSOLE_METRICS_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "metrics not configured" },
      { status: 503 }
    );
  }

  const bearer = verifyBearer(request.headers.get("authorization"), secret);
  const signed = verifyMetricsRequest({
    secret,
    timestamp: request.headers.get("x-console-timestamp"),
    signature: request.headers.get("x-console-signature"),
    path: new URL(request.url).pathname,
  });

  if (!bearer || !signed.ok) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    return NextResponse.json(await gatherMyLittleBAMetrics(), {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message || "metrics failed" },
      { status: 500 }
    );
  }
}
