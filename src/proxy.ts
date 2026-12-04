import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";

/** The staff meetings app's own address. Only the meetings app is served there. */
const MEETING_HOST = "meeting.demisrestaurant.co.uk";

/** Paths the meetings app needs on its own address. Everything else there is 404. */
function isMeetPath(pathname: string) {
  return (
    pathname === "/meet" ||
    pathname.startsWith("/meet/") ||
    pathname.startsWith("/api/meet/") ||
    pathname.startsWith("/_next/") ||
    pathname === "/icon.svg" ||
    pathname === "/favicon.ico"
  );
}

function meetingHost(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/") return NextResponse.redirect(new URL("/meet", req.url), 307);
  if (isMeetPath(pathname)) {
    const res = NextResponse.next();
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  }
  return new NextResponse("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" },
  });
}

/** The live site never serves the meetings app; only its own address does (local dev allowed). */
function meetOnMainSite(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isMeet = pathname === "/meet" || pathname.startsWith("/meet/") || pathname.startsWith("/api/meet/");
  if (!isMeet) return false;
  // Checks both the parsed URL and the Host header, so the rule doesn't depend on how a
  // Next.js version fills in nextUrl.
  const hosts = [req.nextUrl.hostname, req.headers.get("host")?.split(":")[0] || ""];
  return hosts.some((h) => h.endsWith("demisrestaurant.co.uk") && h !== MEETING_HOST);
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (req.nextUrl.hostname === MEETING_HOST || req.headers.get("host")?.split(":")[0] === MEETING_HOST) {
    return meetingHost(req);
  }
  if (meetOnMainSite(req)) return new NextResponse("Not found", { status: 404 });

  // Protect admin routes (except /admin/login)
  // Pictures under /admin (e.g. the login page photo) are public files, never redirected.
  const isFile = /\.(?:jpe?g|png|webp|avif|gif|svg|ico)$/i.test(pathname);
  if (pathname.startsWith("/admin") && !pathname.startsWith("/admin/login") && !isFile) {
    const token = req.cookies.get("admin_token")?.value;

    if (!token) {
      return NextResponse.redirect(new URL("/admin/login", req.url));
    }

    try {
      const secret = process.env.ADMIN_JWT_SECRET;
      if (!secret) {
        return NextResponse.redirect(new URL("/admin/login", req.url));
      }
      await jwtVerify(token, new TextEncoder().encode(secret));
    } catch {
      // Invalid or expired token
      const response = NextResponse.redirect(new URL("/admin/login", req.url));
      response.cookies.delete("admin_token");
      return response;
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/meet",
    "/meet/:path*",
    "/api/meet/:path*",
    // Everything on the meetings address (and only there), so the main site never shows on it.
    { source: "/:path*", has: [{ type: "host", value: "meeting.demisrestaurant.co.uk" }] },
  ],
};
