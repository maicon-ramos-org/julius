import { loadPublicOffers } from "@/lib/public-offers";

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function validade(data: string) {
  return data.split("-").reverse().join("/");
}

export async function PublicOffers({ embedded = false }: { embedded?: boolean }) {
  let offers: Awaited<ReturnType<typeof loadPublicOffers>> | null = null;
  try {
    offers = await loadPublicOffers();
  } catch {
    console.error("[Julius] Falha na consulta de ofertas públicas.");
  }

  return <main className={`mx-auto w-full max-w-6xl px-4 text-slate-950 sm:px-8 ${embedded ? "py-5" : "py-8 sm:py-12"}`}>
    <header className="mb-7 border-b border-emerald-200 pb-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-bold uppercase tracking-widest text-emerald-800">Julius</span>
        {!embedded && <a href="/login" className="rounded-full border border-emerald-700 px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700">Entrar</a>}
      </div>
      <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Ofertas de hoje</h1>
      <p className="mt-2 text-sm text-slate-600">Preços de encartes com validade confirmada. Confira as condições e a disponibilidade no mercado.</p>
    </header>

    {offers === null ? <p role="status" className="rounded-xl border border-slate-200 bg-white p-5 text-slate-700">Não foi possível consultar as ofertas agora. Recarregue a página em instantes.</p>
      : offers.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-slate-700">Nenhuma oferta de encarte confirmada para hoje.</p>
      : <ul aria-label="Ofertas vigentes" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-3">
        {offers.map((offer, index) => <li key={index} className="flex min-w-0 flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-4">
          <p className="max-w-full text-sm font-medium text-slate-600 [overflow-wrap:anywhere]">{offer.market}</p>
          <h2 className="max-w-full flex-1 text-base font-semibold [overflow-wrap:anywhere]">{offer.product}</h2>
          <p className="text-2xl font-bold tabular-nums text-emerald-800">{moeda.format(Number(offer.price))}</p>
          <p className="text-sm text-slate-600">Válida até <time dateTime={offer.endsOn}>{validade(offer.endsOn)}</time></p>
          {offer.type !== "regular" && <span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-950">
            {offer.type === "loyalty" ? "Preço de clube · confira cadastro/CPF" : "Preço de atacado · confira quantidade mínima"}
          </span>}
        </li>)}
      </ul>}
  </main>;
}