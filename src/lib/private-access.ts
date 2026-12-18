import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

export async function hasPrivateSession(request: Request) {
  const allowed = process.env.JULIUS_PRIVATE_USER_IDS?.split(",").map((id) => id.trim()).filter(Boolean) ?? [];
  if (!allowed.length || !request.headers.has("cookie")) return false;
  try {
    const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true, disableRefresh: true } });
    return Boolean(session && allowed.includes(session.user.id));
  } catch {
    return false;
  }
}

export function hasServiceAccess(request: Request) {
  const key = process.env.JULIUS_API_KEY;
  return Boolean(key && request.headers.get("authorization") === `Bearer ${key}`);
}

// Cada handler verifica o acesso antes de ler o corpo ou consultar o acervo.
export async function privateApiDenial(request: Request) {
  if (hasServiceAccess(request) || await hasPrivateSession(request)) return null;
  return NextResponse.json({ error: "Unauthorized" }, {
    status: 401,
    headers: { "Cache-Control": "private, no-store" },
  });
}