import { NextResponse, type NextRequest } from "next/server";

/**
 * Admin gate. The product's clients (the Lurk website, the extension, Telegram, the schedulers) only use the APIs
 * below; everything else this app serves is for us: its own pages (/admin, the old dev UI with a user switcher),
 * the admin, test and debug APIs. Those need HTTP Basic auth with ADMIN_PASSWORD (any user name). Without
 * ADMIN_PASSWORD they're open on localhost and closed in production.
 */
const PUBLIC_API = /^\/api\/(auth|ui|captures|missions|telegram|cron)(\/|$)/;

export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (PUBLIC_API.test(path) || req.method === "OPTIONS") return NextResponse.next();

  const password = process.env.ADMIN_PASSWORD?.trim();
  if (!password) {
    return process.env.NODE_ENV === "production"
      ? new NextResponse("Admin is turned off (ADMIN_PASSWORD is not set).", { status: 403 })
      : NextResponse.next();
  }
  const header = req.headers.get("authorization") ?? "";
  let given = "";
  try {
    if (header.startsWith("Basic ")) given = atob(header.slice(6)).split(":").slice(1).join(":");
  } catch {
    // malformed header: not signed in
  }
  if (given.length === password.length && safeEqual(given, password)) return NextResponse.next();
  return new NextResponse("Admin password required.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Lurk admin", charset="UTF-8"' },
  });
}

/** Constant-time comparison (same length checked by the caller). */
function safeEqual(a: string, b: string): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const config = {
  // Everything except Next's own static files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
