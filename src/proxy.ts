import { NextRequest, NextResponse } from "next/server";
import { hasPrivateSession, privateApiDenial } from "@/lib/private-access";
import { recommendationsDenial, recommendationsPath } from "@/lib/recommendations-access";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === recommendationsPath) {
    return addSecurityHeaders((await recommendationsDenial(request)) ?? NextResponse.next());
  }

  if (pathname === "/ofertas/embutido") return NextResponse.next();
  if (pathname === "/") {
    // A mesma URL serve a vitrine pública e a seleção da sessão, em HTML e RSC.
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "private, no-store");
    return addSecurityHeaders(response);
  }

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
    return addSecurityHeaders((await privateApiDenial(request)) ?? NextResponse.next());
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
     * - favicon.ico e o ícone local da vitrine
     */
    "/((?!_next/static/|_next/image$|favicon\\.ico$|mercados/tenda\\.png$).*)",
  ],
};
