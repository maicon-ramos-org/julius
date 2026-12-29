import { normalizeText } from "./normalize";
import { exactTargetUnit, isPackageCountUnit, readPackage, packageLabel, positive, sameProductPackage } from "./recommendation-package";
import type { ProductSnapshot } from "./commercial-snapshots";
import { civilDate } from "./public-flyer";

type Amount = string | number | null;
type Condition = "regular" | "loyalty";
type Reason = "reposicao" | "meta" | "historico";

export type Offer = {
  skuId: number;
  product: string;
  category?: string | null;
  brand: string | null;
  market: string;
  unit: string | null;
  unitType: string | null;
  unitQuantity: Amount;
  price: Amount;
  condition: string;
  endsOn: string;
};
export type NeedLink = {
  skuId: number;
  needId: number;
  name: string;
  category?: string | null;
  targetPrice: Amount;
  targetUnit: string | null;
};
export type Purchase = {
  skuId: number;
  day: string;
  quantity: Amount;
  price: Amount;
  total: Amount;
  snapshot?: ProductSnapshot | null;
};
export type Recommendations = {
  versao: 1;
  dia: string;
  mercados: string[];
  fontesRecentes?: string[];
  estimativas?: EstimatedRecommendation[];
  itens: Array<{
    produto: string;
    mercado: string;
    preco: number;
    validade: string;
    condicao: Condition;
    janela: "hoje" | "semana";
    motivo: Reason;
    economia?: number;
    unidade?: string;
  }>;
};
export type EstimatedRecommendation = Omit<Recommendations["itens"][number], "condicao">;

export const recommendationHistoryDays = 180;
const MIN_PURCHASE_DAYS = 3;
const DAY = 86_400_000;
const MIN_SAVINGS = 5;
const MAX_SAVINGS = 65;
const CLUB_PENALTY = 8;
const RESTOCK_WINDOW = 7;
const MAX_ITEMS = 25;

const collator = new Intl.Collator("pt-BR");
const textOrder = (a: string, b: string) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
const dayNumber = (day: string) => civilDate(day) ? Date.parse(`${day}T00:00:00Z`) / DAY : NaN;
const relevance = { reposicao: 35, meta: 28, historico: 20 } satisfies Record<Reason, number>;

function bySku<T extends { skuId: number }>(entries: T[]): Map<number, T[]> {
  const index = new Map<number, T[]>();
  for (const entry of entries) {
    const group = index.get(entry.skuId);
    if (group) group.push(entry);
    else index.set(entry.skuId, [entry]);
  }
  return index;
}

function median(numbers: number[]): number {
  const ordered = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2;
}

function cadenceRemaining(dates: Iterable<number>, today: number): number | null {
  const days = [...dates].sort((a, b) => a - b);
  if (days.length < MIN_PURCHASE_DAYS) return null;
  const cadence = median(days.slice(1).map((day, i) => day - days[i]));
  const elapsed = today - days[days.length - 1];
  return elapsed <= Math.min(90, Math.max(30, 2 * cadence)) ? cadence - elapsed : null;
}

const terms = (text: string) => normalizeText(text).replace(/[^a-z0-9]+/g, " ").trim();
type Pack = NonNullable<ReturnType<typeof readPackage>>;

function purchaseHistory(purchases: Purchase[], today: number, offer: Offer, pack: Pack) {
  const pricesByDay = new Map<number, Set<number>>();
  const offerBrand = terms(offer.brand ?? "");
  for (const purchase of purchases) {
    if (!offerBrand || !purchase.snapshot || !isPackageCountUnit(purchase.snapshot.unit) || terms(purchase.snapshot.brand ?? "") !== offerBrand) continue;
    const day = dayNumber(purchase.day);
    const qty = positive(purchase.quantity);
    const unit = positive(purchase.price);
    const total = positive(purchase.total);
    if (!Number.isFinite(day) || day > today || day < today - recommendationHistoryDays || !qty || !Number.isSafeInteger(qty) || !unit || !total) continue;
    const unitCents = Math.round(unit * 100);
    if (unitCents * qty !== Math.round(total * 100)) continue;
    const { name, ...presentation } = purchase.snapshot;
    if (!sameProductPackage({ product: name, ...presentation }, pack)) continue;
    // Uma observação reimportada não pode deslocar a mediana diária.
    const prices = pricesByDay.get(day) ?? new Set<number>();
    prices.add(unitCents);
    pricesByDay.set(day, prices);
  }
  const restockIn = cadenceRemaining(pricesByDay.keys(), today);
  return {
    reference: restockIn !== null ? median([...pricesByDay.values()].map((prices) => median([...prices]))) / 100 : null,
    restockIn,
  };
}

export function sameTargetVariant(offer: Offer, pack: Pack, link: NeedLink): boolean {
  const brand = terms(offer.brand ?? "");
  const productCategory = terms(offer.category ?? "");
  const needCategory = terms(link.category ?? "");
  if (productCategory && needCategory && productCategory !== needCategory) return false;
  const target = terms(link.name);
  // A normalização de palavras apagaria sinais significativos, como em “Café+”.
  if (target === "cafe" && normalizeText(link.name) !== "cafe") return false;
  // Remova só a marca capturada, nunca qualificadores como descafeinado, extra forte ou integral.
  // Keywords do vínculo fuzzy não representam a variante da meta.
  const unbranded = brand ? ` ${pack.identity} `.replace(` ${brand} `, " ").trim() : pack.identity;
  if (target === "cafe" && brand && unbranded !== pack.identity) {
    // Uma meta intencionalmente genérica aceita torrado comum, não solúvel, aromatizado,
    // sem cafeína nem anúncios com múltiplas variantes. O vínculo e a embalagem seguem obrigatórios.
    if (/^cafe (?:(?:torrado e )?moido )?(?:tradicional|extra ?forte|ex forte)$/.test(unbranded)) return true;
  }
  return Boolean(target && (target === pack.identity || target === unbranded || target === terms(offer.product)));
}

type Ranked = {
  item: Recommendations["itens"][number];
  skuId: number;
  skuLabel: string;
  needIds: number[];
  pack: string;
  score: number;
  savings: number;
};

function compareOffers(a: Ranked, b: Ranked) {
  return b.score - a.score || b.savings - a.savings ||
    Number(a.item.condicao === "loyalty") - Number(b.item.condicao === "loyalty") ||
    textOrder(b.item.validade, a.item.validade) || textOrder(a.item.produto, b.item.produto) ||
    textOrder(a.item.mercado, b.item.mercado) || a.skuId - b.skuId;
}

function compareAlternatives(a: Ranked, b: Ranked) {
  // Todas as ofertas estão acessíveis hoje. Resolva alternativas equivalentes por custo,
  // não pelo vencimento ou por porcentagens calculadas contra referências diferentes.
  const cost = (row: Ranked) => Math.round(row.item.preco * 100) * (row.item.condicao === "loyalty" ? 100 + CLUB_PENALTY : 100);
  return cost(a) - cost(b) || compareOffers(a, b);
}

export function rankRecommendations(dia: string, offers: Offer[], needs: NeedLink[], purchases: Purchase[]): Recommendations {
  const today = dayNumber(dia);
  const links = bySku(needs);
  const histories = bySku(purchases);
  const mercados = new Set<string>();
  const candidates: Ranked[] = [];

  for (const offer of offers) {
    const condicao = offer.condition;
    const preco = positive(offer.price);
    const mercado = offer.market.trim();
    if (!preco || !mercado || (condicao !== "regular" && condicao !== "loyalty") || !civilDate(offer.endsOn) || offer.endsOn < dia) continue;
    const pack = readPackage(offer);
    if (!pack) continue;
    mercados.add(mercado);
    const history = purchaseHistory(histories.get(offer.skuId) ?? [], today, offer, pack);
    const matches = (links.get(offer.skuId) ?? []).flatMap((link) => {
      const target = positive(link.targetPrice);
      return target && exactTargetUnit(link.targetUnit, pack) && sameTargetVariant(offer, pack, link) ? [{ link, target }] : [];
    }).sort((a, b) => a.target - b.target || a.link.needId - b.link.needId);
    const target = matches[0]?.target ?? null;
    if (history.reference === null && target === null) continue;

    const reference = Math.min(history.reference ?? Infinity, target ?? Infinity);
    const savings = 100 * (reference - preco) / reference;
    if (savings < MIN_SAVINGS || savings > MAX_SAVINGS) continue;

    const restockIn = history.restockIn ?? Infinity;
    const motivo: Reason = restockIn <= RESTOCK_WINDOW ? "reposicao" : target === reference ? "meta" : "historico";
    const validade = offer.endsOn;
    const janela = validade === dia || restockIn <= 0 ? "hoje" : "semana";
    const unidade = packageLabel(pack);
    const produto = offer.product.trim();
    candidates.push({
      item: { produto, mercado, preco, validade, condicao, janela, motivo, economia: Math.round(savings), unidade },
      skuId: offer.skuId,
      skuLabel: JSON.stringify([pack.identity, terms(offer.brand ?? ""), unidade]),
      needIds: matches.map(({ link }) => link.needId),
      pack: unidade,
      savings,
      score: savings + relevance[motivo] - (condicao === "loyalty" ? CLUB_PENALTY : 0),
    });
  }

  const selected: Ranked[] = [];
  const seenSkus = new Set<number>();
  const seenLabels = new Set<string>();
  const seenNeeds = new Set<number>();
  const cheaperNeedsByPack = new Map<string, Set<number>>();
  const comparable = candidates.sort(compareAlternatives).filter(({ skuLabel, needIds, pack }) => {
    const cheaperNeeds = cheaperNeedsByPack.get(pack) ?? new Set<number>();
    if (seenLabels.has(skuLabel) || needIds.some((id) => cheaperNeeds.has(id))) return false;
    seenLabels.add(skuLabel);
    for (const id of needIds) cheaperNeeds.add(id);
    cheaperNeedsByPack.set(pack, cheaperNeeds);
    return true;
  });
  for (const candidate of comparable.sort(compareOffers)) {
    if (seenSkus.has(candidate.skuId) || candidate.needIds.some((id) => seenNeeds.has(id))) continue;
    selected.push(candidate);
    seenSkus.add(candidate.skuId);
    for (const id of candidate.needIds) seenNeeds.add(id);
  }
  selected.sort((a, b) => Number(b.item.janela === "hoje") - Number(a.item.janela === "hoje") || compareOffers(a, b));
  return { versao: 1, dia, mercados: [...mercados].sort(textOrder), itens: selected.slice(0, MAX_ITEMS).map(({ item }) => item) };
}
