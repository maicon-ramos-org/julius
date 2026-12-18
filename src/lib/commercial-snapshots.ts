import { civilDate } from "./public-flyer";

export type VerifiedOffer = {
  startsOn: string;
  endsOn: string;
  product: string;
  market: string;
  condition: "regular" | "loyalty";
  reference: string;
};

export type ProductSnapshot = {
  name: string;
  brand: string | null;
  unit: string | null;
  unitType: string | null;
  unitQuantity: number | null;
};

function label(value: unknown, max: number): string | null {
  if (typeof value !== "string" || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
  const text = value.trim();
  return text && text.length <= max ? text : null;
}

export function verifiedOfferSnapshot(item: {
  source?: unknown; verifiedOffer?: unknown; priceType?: unknown;
  productName?: unknown; marketName?: unknown; promoStart?: unknown;
  promoEnd?: unknown; promoValidUntil?: unknown;
}): VerifiedOffer | null {
  const proof = item.verifiedOffer;
  if (!proof || typeof proof !== "object" || !("reference" in proof) || Object.keys(proof).length !== 1) return null;
  const reference = proof.reference;
  // Referência de arquivo/lote/página, nunca URL, caminho, query string ou texto livre.
  if (typeof reference !== "string" || reference.trim() !== reference || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(reference)) return null;
  const condition = item.priceType;
  if (item.source !== "promo" || (condition !== "regular" && condition !== "loyalty")) return null;
  const startsOn = civilDate(item.promoStart);
  const endsOn = civilDate(item.promoEnd ?? item.promoValidUntil);
  if (!startsOn || !endsOn || startsOn > endsOn) return null;
  if ((item.promoEnd !== undefined && item.promoEnd !== endsOn) ||
      (item.promoValidUntil !== undefined && item.promoValidUntil !== endsOn)) return null;
  const product = label(item.productName, 255);
  const market = label(item.marketName, 255);
  return product && market ? { startsOn, endsOn, product, market, condition, reference } : null;
}

export function receiptProductSnapshot(item: {
  productName?: unknown; brand?: unknown; unit?: unknown; unitType?: unknown; unitQuantity?: unknown;
}): ProductSnapshot | null {
  const name = label(item.productName, 255);
  if (!name) return null; // Um ID sozinho não comprova a identidade comprada.
  const unitType = label(item.unitType, 10);
  const qty = typeof item.unitQuantity === "string" && /^\d+(?:[.,]\d+)?$/.test(item.unitQuantity)
    ? Number(item.unitQuantity.replace(",", ".")) : item.unitQuantity;
  const unitQuantity = typeof qty === "number" && Number.isFinite(qty) && qty > 0 ? qty : null;
  return { name, brand: label(item.brand, 255), unit: label(item.unit, 20), unitType, unitQuantity };
}