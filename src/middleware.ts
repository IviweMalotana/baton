import { NextResponse, type NextRequest } from "next/server";
import { isConsoleHost } from "@/lib/console/host";

/**
 * Serve the platform console from its own hostname in the same deployment.
 *
 * When CONSOLE_HOST is set, every page on that host is the console or its
 * login; the BA app is not reachable there. The session cookie is host-only,
 * so the console has its own sign-in. On any other host this is a no-op.
 *
 * The middleware also refreshes the idle-timeout marker for signed-in requests.
 * The session JWT is capped at 7 days; `baton_active` caps *inactivity* at 12
 * hours (see `readSession`).
 */

const PRODUCTION = process.env.NODE_ENV === "production";
const ACTIVE_COOKIE = PRODUCTION ? "__Host-baton_active" : "baton_active";
const TOUCH_INTERVAL_MS = 60 * 1000;
const SESSION_NAMES = PRODUCTION
  ? ["__Host-baton_session", "baton_session"]
  : ["baton_session"];

function withActivity(request: NextRequest, response: NextResponse): NextResponse {
  const hasSession = SESSION_NAMES.some((name) => request.cookies.get(name)?.value);
  if (!hasSession) return response;

  const current = Number(request.cookies.get(ACTIVE_COOKIE)?.value ?? NaN);
  if (Number.isFinite(current) && Date.now() - current < TOUCH_INTERVAL_MS) {
    return response;
  }
  response.cookies.set(ACTIVE_COOKIE, String(Date.now()), {
    httpOnly: true,
    sameSite: "lax",
    secure: PRODUCTION,
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return response;
}

/**
 * Reject a state-changing browser request whose Origin is another host.
 *
 * Server Actions already compare Origin, but custom route handlers (upload,
 * live capture, export) do not. Requests without an Origin (webhooks, CLI,
 * server-to-server) are unaffected; SameSite=Lax still guards the cookie.
 */
function crossOriginRejected(request: NextRequest): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  if (request.headers.get("x-github-event") || request.headers.get("x-paystack-signature")) {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host;
    const host =
      request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
    return originHost !== host;
  } catch {
    return true;
  }
}

export function middleware(request: NextRequest) {
  if (crossOriginRejected(request)) {
    return NextResponse.json({ error: "cross_origin_rejected" }, { status: 403 });
  }

  if (!isConsoleHost(request.headers.get("host"))) {
    return withActivity(request, NextResponse.next());
  }

  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/console") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return withActivity(request, NextResponse.next());
  }

  const url = request.nextUrl.clone();

  if (pathname === "/login") {
    url.pathname = "/console/login";
  } else if (pathname === "/login/mfa") {
    url.pathname = "/console/login/mfa";
  } else {
    // Only the console exists on this host. Anything else lands on it rather
    // than exposing the BA workspace behind a shared cookie.
    url.pathname = "/console";
  }

  return withActivity(request, NextResponse.rewrite(url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
