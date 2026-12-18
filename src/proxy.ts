import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";

async function hasPrivateSession(request: NextRequest) {
  const allowed = process.env.JULIUS_PRIVATE_USER_IDS?.split(",").map((id) => id.trim()).filter(Boolean) ?? [];
  if (!allowed.length || !(
    request.cookies.has("better-auth.session_token") || request.cookies.has("__Secure-better-auth.session_token")
  )) return false;
  try {
    const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true, disableRefresh: true } });
    return Boolean(session && allowed.includes(session.user.id));
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === "/ofertas/embutido") return NextResponse.next();
  if (pathname === "/") return addSecurityHeaders(NextResponse.next());

  // Allow auth API routes
  if (pathname.startsWith("/api/auth/")) {
    return addSecurityHeaders(NextResponse.next());
  }

  // Login page: if already has session cookie, redirect to the private dashboard
  if (pathname === "/login") {
    if (await hasPrivateSession(request)) {
      return addSecurityHeaders(NextResponse.redirect(new URL("/painel", request.url)));
    }
    return addSecurityHeaders(NextResponse.next());
  }

  // Protect API routes — check API key or session cookie
  if (pathname.startsWith("/api/")) {
    // Check API key first (for agent/programmatic access)
    const apiKey = process.env.JULIUS_API_KEY;
    if (apiKey && request.headers.get("authorization") === `Bearer ${apiKey}`) {
      return addSecurityHeaders(NextResponse.next());
    }

    // Fall back to session cookie (browser users)
    if (!(await hasPrivateSession(request))) {
      return addSecurityHeaders(
        NextResponse.json({ error: "Unauthorized" }, { status: 401 })
      );
    }

    return addSecurityHeaders(NextResponse.next());
  }

  // Protect app pages — redirect to login if not authenticated
  if (!(await hasPrivateSession(request))) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return addSecurityHeaders(NextResponse.redirect(loginUrl));
  }

  return addSecurityHeaders(NextResponse.next());
}

function addSecurityHeaders(response: NextResponse) {
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-XSS-Protection", "1; mode=block");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  );
  return response;
}

export const config = {
  matcher: [
    /*
     * Match all paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico
     */
    "/((?!_next/static/|_next/image$|favicon\\.ico$).*)",
  ],
};
