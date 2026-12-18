import type { Recommendations } from "@/lib/recommendations";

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

export function RecommendationsHome({ items }: { items: Item[] | null }) {
  return <section aria-labelledby="recommendations-title">
    <header className="mb-4 border-b border-emerald-200 pb-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-bold uppercase tracking-widest text-emerald-800">Julius</span>
        <a href="/painel" className="inline-flex min-h-11 items-center rounded-full border border-emerald-700 px-4 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700">Meu painel</a>
      </div>
      <h1 id="recommendations-title" className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">O que comprar</h1>
    </header>

    {items === null ? <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">Não foi possível carregar suas recomendações. Recarregue a página em instantes.</p>
      : items.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">Nenhuma recomendação agora. Não encontramos ofertas verificadas que atendam aos seus critérios de compra.</p>
      : <div className="space-y-4">
        {groups.map(({ window, title }) => {
          const group = items.filter((item) => item.janela === window);
          if (!group.length) return null;
          return <section key={window} aria-labelledby={`recommendations-${window}`}>
            <h2 id={`recommendations-${window}`} className="mb-2 text-base font-semibold">{title}</h2>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {group.map((item) => <li key={JSON.stringify([item.produto, item.mercado, item.unidade, item.condicao, item.validade])} className="min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2.5 [overflow-wrap:anywhere]">
                <h3 className="text-sm font-semibold leading-snug">{item.produto}</h3>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="whitespace-nowrap text-lg font-bold tabular-nums text-emerald-800">{moeda.format(item.preco)}</span>
                  {item.unidade && <span className="text-xs text-slate-600">{`por ${item.unidade}`}</span>}
                </div>
                <p className="mt-1 text-sm text-slate-700">{item.mercado}</p>
                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-slate-600">
                  <time dateTime={item.validade} className="whitespace-nowrap tabular-nums">{`Até ${item.validade.split("-").reverse().join("/")}`}</time>
                  {item.condicao === "loyalty"
                    ? <span className="rounded bg-amber-100 px-1.5 font-semibold text-amber-950">Preço de clube</span>
                    : <span>Preço regular</span>}
                </p>
                <p className="mt-1 text-xs font-medium text-slate-700">{reasons[item.motivo]}</p>
              </li>)}
            </ul>
          </section>;
        })}
      </div>}
  </section>;
}
