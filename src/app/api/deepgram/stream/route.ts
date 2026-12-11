import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { env, features } from "@/lib/env";
import { consumeShared } from "@/lib/rate-limit";
import { acquireStream } from "@/lib/live/stream-lock";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Server-side audio bridge to Deepgram.
 *
 * The browser streams microphone chunks here; this route pipes them to
 * Deepgram's streaming endpoint with the long-lived key attached. The key never
 * reaches the browser, and no short-lived grant is required (restricted
 * Deepgram keys cannot mint one).
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  if (!features.deepgram) {
    return NextResponse.json(
      { error: "DEEPGRAM_API_KEY is not configured on this deployment." },
      { status: 503 }
    );
  }
  if (!req.body) {
    return NextResponse.json({ error: "No audio stream in the request." }, { status: 400 });
  }

  // Cost guard: one live stream per company, and a cap on how often a member
  // may start one.
  const rate = await consumeShared(`deepgram:${user.id}`, 20, 60 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many live sessions. Try again later." },
      { status: 429 }
    );
  }
  const lock = acquireStream(user.companyId);
  if (!lock) {
    return NextResponse.json(
      { error: "Another live session is already running for this workspace." },
      { status: 409 }
    );
  }

  const params = new URLSearchParams({
    model: env.DEEPGRAM_MODEL,
    language: "en",
    smart_format: "true",
    punctuate: "true",
    diarize: "true",
    interim_results: "true",
    utterance_end_ms: "1200",
    vad_events: "true",
  });

  const contentType = req.headers.get("content-type") ?? "audio/webm";
  const init = {
    method: "POST",
    headers: {
      authorization: `Token ${env.DEEPGRAM_API_KEY}`,
      "content-type": contentType,
    },
    body: req.body,
    cache: "no-store",
    // Required by Node's fetch when the request body is a stream.
    duplex: "half",
  } as RequestInit & { duplex: "half" };

  try {
    const upstream = await fetch(`https://api.deepgram.com/v1/listen?${params.toString()}`, init);
    if (!upstream.ok || !upstream.body) {
      const detail = await upstream.text().catch(() => "");
      lock.release();
      return NextResponse.json(
        { error: `Deepgram ${upstream.status}`, detail: detail.slice(0, 300) },
        { status: 502 }
      );
    }
    // Release the slot exactly when the audio stream ends, errors, or the client
    // cancels.
    const source = upstream.body;
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const reader = source.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            controller.enqueue(value);
          }
          controller.close();
        } catch (error) {
          controller.error(error);
        } finally {
          lock.release();
        }
      },
      cancel() {
        void source.cancel().catch(() => undefined);
        lock.release();
      },
    });
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
        "x-accel-buffering": "no",
      },
    });
  } catch (err) {
    lock.release();
    return NextResponse.json(
      { error: `Could not reach Deepgram: ${(err as Error).message}` },
      { status: 502 }
    );
  }
}
