import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { collectAll } from "@/lib/console/collect";
import { verifyBearer } from "@/lib/console/signature";

export const dynamic = "force-dynamic";

/**
 * Daily snapshot job. Railway cron (or any scheduler) calls this with
 * `Authorization: Bearer $CONSOLE_CRON_SECRET`. It is also safe to call by hand
 * while setting the console up.
 */
async function handle(request: Request) {
  if (!verifyBearer(request.headers.get("authorization"), env.CONSOLE_CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const results = await collectAll();
  return NextResponse.json(
    {
      capturedAt: new Date().toISOString(),
      ok: results.every((result) => result.ok),
      products: results.map((result) => ({
        product: result.id,
        ok: result.ok,
        error: result.error ?? null,
      })),
    },
    { headers: { "cache-control": "no-store" } }
  );
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
