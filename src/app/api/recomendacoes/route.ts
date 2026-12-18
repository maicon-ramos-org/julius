import { NextResponse } from "next/server";
import { loadRecommendations } from "@/lib/load-recommendations";
import { recommendationsDenial, recommendationsHeaders } from "@/lib/recommendations-access";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await recommendationsDenial(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await loadRecommendations(), { headers: recommendationsHeaders });
  } catch {
    return NextResponse.json({ error: "Recommendations unavailable" }, { status: 500, headers: recommendationsHeaders });
  }
}
