import { normalizeText } from "./normalize";
import { exactTargetUnit, offerPackage, packageLabel, positive, sameProductPackage } from "./recommendation-package";
import type { ProductSnapshot } from "./commercial-snapshots";
import { civilDate } from "./public-flyer";

type Amount = string | number | null;
type Condition = "regular" | "loyalty";
type Reason = "reposicao" | "meta" | "historico";

export type Offer = {
  skuId: number;
  product: string;
  catalogProduct?: string;
  category?: string | null;
  brand: string | null;
  market: string;
  unit: string | null;
  unitType: string | null;
  unitQuantity: Amount;
  flyerProduct: string | null;
  price: Amount;
  normalizedPrice: Amount;
  normalizedUnit: string | null;
  condition: string;
  endsOn: string;
};
export type NeedLink = {
  skuId: number;
  needId: number;
  name: string;
  keywords: string[];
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
const containsTerm = (label: string, term: string) => term.length >= 2 && ` ${label} `.includes(` ${term} `);
const startsWithTerm = (label: string, term: string) => term.length >= 2 && (label === term || label.startsWith(`${term} `));
const neutralModifiers = new Set(["tradicional", "organico", "organica", "premium", "integral"]);

function purchaseHistory(purchases: Purchase[], today: number, offer: Offer, pack: NonNullable<ReturnType<typeof offerPackage>>) {
  const pricesByDay = new Map<number, number[]>();
  const legacyDays = new Set<number>();
  let conflictingSnapshot = false;
  const catalogBrand = terms(offer.brand ?? "");
  const catalogProduct = offer.catalogProduct ?? offer.product;
  const legacySkuMakesSense = pack.explicitInName && containsTerm(pack.identity, catalogBrand) &&
    sameProductPackage({ ...offer, product: catalogProduct }, pack);
  for (const purchase of purchases) {
    const day = dayNumber(purchase.day);
    const qty = positive(purchase.quantity);
    const unit = positive(purchase.price);
    const total = positive(purchase.total);
    if (!Number.isFinite(day) || day > today || day < today - recommendationHistoryDays || !qty || !Number.isSafeInteger(qty) || !unit || !total) continue;
    if (Math.abs(qty * unit - total) > 0.005001 * (qty + 1)) continue;
    if (!purchase.snapshot) {
      if (legacySkuMakesSense) legacyDays.add(day);
      continue;
    }
    const { name, brand, ...presentation } = purchase.snapshot;
    const purchaseBrand = terms(brand ?? "") || catalogBrand;
    if (!pack.explicitInName || !containsTerm(pack.identity, purchaseBrand) || !sameProductPackage({ product: name, ...presentation }, pack)) {
      conflictingSnapshot = true;
      continue;
    }
    const prices = pricesByDay.get(day);
    if (prices) prices.push(unit);
    else pricesByDay.set(day, [unit]);
  }
  const proofCadence = cadenceRemaining(pricesByDay.keys(), today);
  const frequency = new Set([...pricesByDay.keys(), ...legacyDays]);
  return {
    reference: proofCadence !== null ? median([...pricesByDay.values()].map(median)) : null,
    restockIn: proofCadence ?? (conflictingSnapshot ? null : cadenceRemaining(frequency, today)),
  };
}

function matchStrength(offer: Offer, link: NeedLink): number {
  const label = terms(offer.product);
  const brand = terms(offer.brand ?? "");
  const productCategory = terms(offer.category ?? "");
  const needCategory = terms(link.category ?? "");
  if (productCategory && needCategory && productCategory !== needCategory) return 0;
  const unbranded = brand && label.startsWith(`${brand} `) ? label.slice(brand.length + 1) : label;
  const keywords = Array.isArray(link.keywords) ? link.keywords.filter((kw) => typeof kw === "string") : [];
  return Math.max(0, ...[link.name, ...keywords].map((name) => {
    const term = terms(name);
    if (startsWithTerm(label, term) || startsWithTerm(unbranded, term)) return term.length;
    // Uma categoria genérica em comum não confirma a identidade no meio de outro produto.
    if (productCategory !== term || needCategory !== term || !containsTerm(unbranded, term)) return 0;
    const prefix = ` ${unbranded} `.split(` ${term} `, 1)[0].trim();
    return prefix.split(" ").every((word) => neutralModifiers.has(word)) ? term.length : 0;
  }));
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
    mercados.add(mercado);

    const pack = offerPackage(offer, preco);
    if (!pack) continue;
    const history = purchaseHistory(histories.get(offer.skuId) ?? [], today, offer, pack);
    const matches = (links.get(offer.skuId) ?? []).flatMap((link) => {
      const strength = matchStrength(offer, link);
      const compatible = exactTargetUnit(link.targetUnit, pack);
      return strength && (compatible || !link.targetUnit) ? [{ link, strength, target: compatible ? positive(link.targetPrice) : null }] : [];
    }).sort((a, b) => (a.target ?? Infinity) - (b.target ?? Infinity) || b.strength - a.strength || a.link.needId - b.link.needId);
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
    const produto = (offer.flyerProduct ?? offer.product).trim();
    candidates.push({
      item: { produto, mercado, preco, validade, condicao, janela, motivo, economia: Math.round(savings), unidade },
      skuId: offer.skuId,
      skuLabel: JSON.stringify([pack.identity, unidade]),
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
