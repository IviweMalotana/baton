import { NextResponse, type NextRequest } from "next/server";

/**
 * Serve the platform console from its own hostname in the same deployment.
 *
 * Inactive until CONSOLE_HOST is set, so this changes nothing on the BA host.
 * When it is set, every page on that host is the console (or its login); the
 * BA app is not reachable there. The session cookie is host-only, so the
 * console has its own sign-in.
 */
const CONSOLE_HOST = (process.env.CONSOLE_HOST ?? "").trim().toLowerCase();

export function middleware(request: NextRequest) {
  if (!CONSOLE_HOST) return NextResponse.next();

  const host = (request.headers.get("host") ?? "")
    .split(":")[0]
    .trim()
    .toLowerCase();
  if (host !== CONSOLE_HOST) return NextResponse.next();

  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/console") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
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

  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
