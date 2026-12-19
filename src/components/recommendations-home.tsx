import type { EstimatedRecommendation, Recommendations } from "@/lib/recommendations";

type Item = Recommendations["itens"][number];

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const reasons = {
  reposicao: "Reposição próxima",
  meta: "Abaixo da meta",
  historico: "Abaixo do preço habitual",
} satisfies Record<Item["motivo"], string>;
const groups = [
  { window: "hoje", title: "Prioridade hoje" },
  { window: "semana", title: "Para esta semana" },
] as const;

type GroupsProps = { items: Item[]; estimated?: false } | { items: EstimatedRecommendation[]; estimated: true };

function RecommendationGroups({ items, estimated = false }: GroupsProps) {
  const GroupHeading = estimated ? "h3" : "h2";
  const ProductHeading = estimated ? "h4" : "h3";
  return <div className="space-y-4">
    {groups.map(({ window, title }) => {
      const group = items.filter((item) => item.janela === window);
      if (!group.length) return null;
      const id = `${estimated ? "estimates" : "recommendations"}-${window}`;
      return <section key={window} aria-labelledby={id}>
        <GroupHeading id={id} className="mb-2 text-base font-semibold">{title}</GroupHeading>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {group.map((item) => {
            const condition = !estimated && "condicao" in item ? item.condicao : undefined;
            return <li key={JSON.stringify([item.produto, item.mercado, item.unidade, condition, item.validade])} className="min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2.5 [overflow-wrap:anywhere]">
              <ProductHeading className="text-sm font-semibold leading-snug">{item.produto}</ProductHeading>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className={estimated ? "whitespace-nowrap text-lg font-bold tabular-nums text-slate-800" : "whitespace-nowrap text-lg font-bold tabular-nums text-emerald-800"}>{moeda.format(item.preco)}</span>
                {item.unidade && <span className="text-xs text-slate-600">{estimated ? `Embalagem: ${item.unidade}` : `por ${item.unidade}`}</span>}
              </div>
              <p className="mt-1 text-sm text-slate-700">{item.mercado}</p>
              <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-slate-600">
                <time dateTime={item.validade} className="whitespace-nowrap tabular-nums">{`${estimated ? "Validade registrada:" : "Até"} ${item.validade.split("-").reverse().join("/")}`}</time>
                {estimated ? <span className="font-semibold text-slate-800">Confira o preço por embalagem e as condições na loja</span>
                  : condition === "loyalty" ? <span className="rounded bg-amber-100 px-1.5 font-semibold text-amber-950">Preço de clube</span>
                  : <span>Preço regular</span>}
              </p>
              <p className="mt-1 text-xs font-medium text-slate-700">{estimated ? "Pode valer a pena se o preço por embalagem for confirmado" : reasons[item.motivo]}</p>
            </li>;
          })}
        </ul>
      </section>;
    })}
  </div>;
}

export function RecommendationsHome({ items, estimates, markets = [] }: { items: Item[] | null; estimates?: EstimatedRecommendation[]; markets?: string[] }) {
  return <section aria-labelledby="recommendations-title">
    <header className="mb-4 border-b border-emerald-200 pb-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-bold uppercase tracking-widest text-emerald-800">Julius</span>
        <a href="/painel" className="inline-flex min-h-11 items-center rounded-full border border-emerald-700 px-4 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700">Meu painel</a>
      </div>
      <h1 id="recommendations-title" className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">O que comprar</h1>
      {markets.length > 0 && <p className="mt-1 text-xs text-slate-600">Coleta registrada nos últimos 7 dias: {new Intl.ListFormat("pt-BR").format(markets)}.</p>}
    </header>

    {items === null ? <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">Não foi possível carregar suas recomendações. Recarregue a página em instantes.</p>
      : items.length === 0 ? (estimates?.length ? null : <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">Nenhuma recomendação agora. {markets.length ? "Há preços coletados, mas não encontramos uma boa compra com preço e embalagem comparáveis." : "Ainda não há preços recentes para comparar."}</p>)
      : <RecommendationGroups items={items} />}

    {items !== null && estimates && estimates.length > 0 && <section className="mt-5 border-t border-slate-200 pt-4" aria-labelledby="estimates-title">
      <h2 id="estimates-title" className="mb-3 text-lg font-semibold">Estimativas de compra</h2>
      <RecommendationGroups items={estimates} estimated />
    </section>}
  </section>;
}
