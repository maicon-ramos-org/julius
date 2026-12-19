import { headers } from "next/headers";
import { PublicOffers } from "@/components/public-offers";
import { RecommendationsHome } from "@/components/recommendations-home";
import { loadRecommendations } from "@/lib/load-recommendations";
import { hasPrivateSession } from "@/lib/private-access";
import type { Recommendations } from "@/lib/recommendations";

export const dynamic = "force-dynamic";
export const metadata = { title: "Julius · Ofertas de hoje" };

export default async function Home() {
  const cookie = (await headers()).get("cookie");
  // A validação é local e usa só o cookie: chaves de serviço não abrem a home privada.
  if (!cookie || !await hasPrivateSession(new Request("http://localhost/", { headers: { cookie } }))) {
    return <PublicOffers />;
  }

  let recommendations: Recommendations | null = null;
  try {
    recommendations = await loadRecommendations();
  } catch {
    // Não exponha a exceção nem tente completar a seleção com encarte público.
  }

  return <div className="mx-auto w-full max-w-6xl px-3 py-5 text-slate-950 sm:px-6 sm:py-8">
    <RecommendationsHome items={recommendations?.itens ?? null} estimates={recommendations?.estimativas} markets={recommendations?.fontesRecentes} />
    <details className="mt-5 rounded-xl border border-slate-200 bg-white">
      <summary className="min-h-11 cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
        Encarte público
      </summary>
      <PublicOffers embedded />
    </details>
  </div>;
}