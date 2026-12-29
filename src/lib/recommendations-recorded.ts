import { normalizeText } from "./normalize";
import { civilDate } from "./public-flyer";
import { exactTargetUnit, isPackageCountUnit, labelSegmentsOutsideMeasure, packageLabel, positive, readPackage } from "./recommendation-package";
import { recommendationHistoryDays, sameTargetVariant, type EstimatedRecommendation, type NeedLink, type Offer, type Recommendations } from "./recommendations";

export type RecordedOffer = Offer;
export type RecordedPurchase = {
  skuId: number; day: string; quantity: string | number | null; price: string | number | null;
  total: string | number | null; product: string;
  brand: string | null; unit: string | null; unitType: string | null; unitQuantity: string | number | null;
};

type Pack = NonNullable<ReturnType<typeof readPackage>>;
const dayMs = 86_400_000;
const dateOf = (day: string) => civilDate(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
const fold = (text: string) => normalizeText(text).replace(/[^a-z0-9]+/g, " ").trim();
const identity = (name: string, unit: string | undefined) => JSON.stringify([fold(name), unit ?? ""]);
const ambiguous = (name: string) => /[+/&×]|\b(?:ou|sortidos?|rende|diversos?|variados?|drenado)\b/.test(normalizeText(name));
// A ordem dos qualificadores faz parte da identidade; o peso sozinho não prova equivalência.
const nameKey = (pack: Pack) => JSON.stringify([pack.dimension, pack.amount, pack.kind, pack.identity]);
const median = (values: number[]) => {
  const sorted = values.slice().sort((a,b) => a-b);
  return (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)])/2;
};
const bySku = <T extends {skuId: number}>(rows: T[]) => {
  const index = new Map<number,T[]>();
  for (const row of rows) {
    const bucket = index.get(row.skuId);
    if (bucket) bucket.push(row); else index.set(row.skuId,[row]);
  }
  return index;
};

export function rankRecordedRecommendations(day: string, offers: RecordedOffer[], links: NeedLink[], purchases: RecordedPurchase[], confirmed: Recommendations["itens"]): EstimatedRecommendation[] {
  const today = dateOf(day);
  if (!Number.isFinite(today)) return [];
  const targets = bySku(links);
  const history = purchases.flatMap(line => {
    const used = dateOf(line.day);
    const age = (today-used)/dayMs;
    const quantity = positive(line.quantity), unitPrice = positive(line.price), total = positive(line.total);
    if (!line.product || !line.brand?.trim() || !isPackageCountUnit(line.unit) || !quantity || !Number.isSafeInteger(quantity) ||
        !unitPrice || !total || !Number.isFinite(age) || age < 0 || age > recommendationHistoryDays || ambiguous(line.product)) return [];
    if (Math.round(unitPrice*100)*quantity !== Math.round(total*100)) return [];
    const item = {product:line.product,unit:line.unit,unitType:line.unitType,unitQuantity:line.unitQuantity};
    const pack = readPackage(item);
    if (!pack) return [];
    // Aproximação conservadora para o tempo decorrido; não é um índice oficial de inflação.
    const brand = fold(line.brand);
    return brand ? [{brand, label:nameKey(pack), used, value:(total/quantity)*Math.min(1.03,Math.pow(1.06,age/365))}] : [];
  });
  const seenLabels = new Set(confirmed.map(row=>identity(row.produto,row.unidade)));
  const rows: {item: EstimatedRecommendation; key: string; savings: number; score: number}[] = [];
  for (const offer of offers) {
    const preco = positive(offer.price);
    const pack = readPackage(offer);
    const produto = offer.product.trim();
    const mercado = offer.market.trim();
    if (!preco || !pack || !mercado || preco > 1_000_000 || !civilDate(offer.endsOn) || offer.endsOn < day) continue;
    const verifiedBasis = offer.condition === "regular" || offer.condition === "loyalty";
    // Combinações de produtos e rendimentos não identificam uma apresentação comparável.
    if (ambiguous(produto)) continue;
    const unidade = packageLabel(pack);
    if (seenLabels.has(identity(produto,unidade))) continue;
    const references = new Map<number,Set<number>>();
    const label = nameKey(pack);
    const brand = fold(offer.brand ?? "");
    const labelParts = brand ? [] : labelSegmentsOutsideMeasure(produto).map(part => ` ${fold(part)} `);
    for (const h of history) {
      if (h.label !== label || (brand ? h.brand !== brand : !labelParts.some(part => part.includes(` ${h.brand} `)))) continue;
      const values = references.get(h.used) ?? new Set<number>();
      values.add(h.value);
      references.set(h.used,values);
    }
    const days = [...references.keys()].sort((a,b)=>a-b);
    const ref = days.length ? median(days.map(d=>median([...references.get(d)!]))) : Infinity;
    const elapsed = days.length ? (today-days[days.length-1])/dayMs : Infinity;
    const interval = days.length >= 2 ? median(days.slice(1).map((d,i)=>(d-days[i])/dayMs)) : Infinity;
    const restock = elapsed <= Math.min(90,Math.max(30,interval*2)) ? interval-elapsed : Infinity;
    const target = Math.min(Infinity,...(targets.get(offer.skuId) ?? []).flatMap(link=>{
      const value=positive(link.targetPrice);
      return value && exactTargetUnit(link.targetUnit,pack) && sameTargetVariant(offer,pack,link) ? [value] : [];
    }));
    const reference = Math.min(ref,target);
    if (!Number.isFinite(reference)) continue;
    const savings = 100*(reference-preco)/reference;
    // Uma só compra antiga ou uma reposição ainda distante pede economia maior.
    if (target===Infinity && days.length===1 && elapsed>90) continue;
    const minimum = target !== Infinity ? 5 : days.length===1 || restock>7 ? 15 : 8;
    if (savings < minimum || savings > 65) continue;
    const motivo = restock<=7 ? "reposicao" : target===reference ? "meta" : "historico";
    const janela = offer.endsOn===day || restock<=0 ? "hoje" : "semana";
    rows.push({key:label,savings,score:savings+(restock<=7 ? 25 : 0),item:{produto,mercado,preco,unidade,validade:offer.endsOn,motivo,janela,...(verifiedBasis ? {economia:Math.round(savings)} : {})}});
  }
  const best = new Map<string,typeof rows[number]>();
  for (const row of rows.sort((a,b)=>a.item.preco-b.item.preco || b.savings-a.savings || a.item.mercado.localeCompare(b.item.mercado,"pt-BR"))) {
    if (!best.has(row.key)) best.set(row.key,row);
  }
  return [...best.values()].sort((a,b)=>Number(b.item.janela==="hoje")-Number(a.item.janela==="hoje") || b.score-a.score || a.item.produto.localeCompare(b.item.produto,"pt-BR"))
    .filter(({item})=>{const key=identity(item.produto,item.unidade); if(seenLabels.has(key)) return false; seenLabels.add(key); return true;})
    .slice(0,Math.max(0,25-confirmed.length)).map(({item})=>item);
}
