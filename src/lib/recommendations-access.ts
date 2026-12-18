import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { hasPrivateSession } from "./private-access";

export const recommendationsPath = "/api/recomendacoes";
export const recommendationsHeaders = { "Cache-Control": "private, no-store" };

function equalSecret(a: string, b: string) {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

export async function recommendationsDenial(request: Request) {
  if (request.method === "GET" && new URL(request.url).pathname === recommendationsPath) {
    const key = process.env.JULIUS_RECOMENDACOES_KEY;
    const appKey = process.env.JULIUS_API_KEY;
    const authorization = request.headers.get("authorization");
    if (key && key.length >= 32 && !/[^!-~]/.test(key) && authorization &&
      (!appKey || !equalSecret(key, appKey)) && equalSecret(authorization, `Bearer ${key}`)) return null;
    if (await hasPrivateSession(request)) return null;
  }
  return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: recommendationsHeaders });
}
