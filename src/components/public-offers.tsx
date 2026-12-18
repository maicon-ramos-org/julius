import { loadPublicOffers } from "@/lib/public-offers";
import { publicMarketIcon } from "@/lib/public-market-icon";

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function MarketIcon({ market }: { market: string }) {
  const icon = publicMarketIcon(market);
  return <span title={market} className={`inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 text-xs font-bold ${icon.tone}`}>
    {icon.src
      // O arquivo local também funciona no quadro sem JavaScript.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={icon.src} alt={market} width="28" height="28" className="size-7 object-contain" />
      : <span role="img" aria-label={market}>{icon.mark}</span>}
  </span>;
}

export async function PublicOffers({ embedded = false }: { embedded?: boolean }) {
  let offers: Awaited<ReturnType<typeof loadPublicOffers>> | null = null;
  try {
    offers = await loadPublicOffers();
  } catch {
    console.error("[Julius] Falha na consulta de ofertas públicas.");
  }

  const hasClub = offers?.some((offer) => offer.type === "loyalty");
  const hasBulk = offers?.some((offer) => offer.type === "bulk");

  return <main className={`mx-auto w-full max-w-6xl px-3 text-slate-950 sm:px-6 ${embedded ? "py-3" : "py-5 sm:py-8"}`}>
    <header className="mb-3 border-b border-emerald-200 pb-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-bold uppercase tracking-widest text-emerald-800">Julius</span>
        {!embedded && <a href="/login" className="rounded-full border border-emerald-700 px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700">Entrar</a>}
      </div>
      <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Ofertas de hoje</h1>
      {offers !== null && offers.length > 0 && <p className="mt-1 text-xs text-slate-600">{offers.length} {offers.length === 1 ? "oferta vigente" : "ofertas vigentes"} · Sujeitas ao estoque e às condições do encarte.</p>}
      {(hasClub || hasBulk) && <p className="mt-1 text-xs text-slate-700" aria-label="Legenda dos preços">
        {hasClub && <span><b>C</b> Cadastro ou cartão do clube</span>}
        {hasClub && hasBulk && <span aria-hidden="true"> · </span>}
        {hasBulk && <span><b>A</b> Quantidade mínima no atacado</span>}
      </p>}
    </header>

    {offers === null ? <p role="status" className="rounded-xl border border-slate-200 bg-white p-5 text-slate-700">Não foi possível consultar as ofertas agora. Recarregue a página em instantes.</p>
      : offers.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-slate-700">Nenhuma oferta de encarte confirmada para hoje.</p>
      : <ul aria-label="Ofertas vigentes" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))]">
        {offers.map((offer, index) => <li key={index} className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2">
          <div className="flex items-center justify-between gap-1">
            <MarketIcon market={offer.market} />
            <time dateTime={offer.endsOn} title={`Válida até ${offer.endsOn.split("-").reverse().join("/")}`} className="whitespace-nowrap text-right text-[0.6875rem] font-medium tabular-nums text-slate-600">
              Até {offer.endsOn.slice(5).split("-").reverse().join("/")}
            </time>
          </div>
          <h2 className="grow text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{offer.product}</h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-lg font-bold leading-none tabular-nums text-emerald-800">{moeda.format(Number(offer.price))}</p>
            {offer.type !== "regular" && <span role="img" aria-label={offer.type === "loyalty" ? "Preço de clube" : "Preço de atacado"} className="rounded bg-amber-100 px-1 text-[0.6875rem] font-semibold text-amber-950">
              {offer.type === "loyalty" ? "C" : "A"}
            </span>}
          </div>
        </li>)}
      </ul>}
  </main>;
}