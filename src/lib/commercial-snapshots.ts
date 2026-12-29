import { civilDate } from "./public-flyer";
import { isPackageCountUnit, positive, readPackage } from "./recommendation-package";

export type ProductSnapshot = {
  name: string;
  brand: string | null;
  unit: string | null;
  unitType: string | null;
  unitQuantity: number | null;
};

type PriceItem = Record<string, unknown>;

function label(value: unknown, max: number): string | null {
  if (typeof value !== "string" || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
  const text = value.trim();
  return text && text.length <= max ? text : null;
}

// Sem coerções (booleanos, objetos, prefixos numéricos) ou arredondamento de OCR.
function decimal(value: unknown, integerDigits: number, scale: number, allowComma = true): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const format = new RegExp(`^\\d{1,${integerDigits}}(?:${allowComma ? "[.,]" : "\\."}\\d{1,${scale}})?$`);
  return format.test(String(value)) ? positive(String(value).replace(",", ".")) : null;
}

function catalogId(value: unknown): number | null {
  const id = typeof value === "string" && /^[1-9]\d{0,9}$/.test(value) ? Number(value) : value;
  return typeof id === "number" && Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
}

function productSnapshot(item: PriceItem): ProductSnapshot | null {
  const name = label(item.productName, 255);
  const brand = label(item.brand, 255);
  const unit = label(item.unit, 20);
  const unitType = label(item.unitType, 10);
  const unitQuantity = decimal(item.unitQuantity, 7, 3);
  if (!name || (item.brand != null && !brand) || (item.unit != null && !unit) ||
      (item.unitType != null && !unitType) || (item.unitQuantity != null && !unitQuantity)) return null;
  const product = { name, brand, unit, unitType, unitQuantity };
  return readPackage({ ...product, product: name }) ? product : null;
}

export function verifiedOfferSnapshot(item: PriceItem, today: string) {
  if (item.source !== "promo" || (item.publicFlyer !== undefined && item.publicFlyer !== false)) return null;
  const proof = item.verifiedOffer;
  if (!proof || typeof proof !== "object" || Array.isArray(proof) ||
      Object.keys(proof).some((key) => !["reference", "priceBasis", "minQuantity", "observedOn"].includes(key))) return null;
  const { reference, priceBasis, minQuantity, observedOn: observed } = proof as PriceItem;
  // A condição e a unidade de venda precisam ser atestadas, não inferidas do título.
  if (priceBasis !== "per_unit" || minQuantity !== 1 || typeof reference !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(reference)) return null;
  const condition = item.priceType;
  if (condition !== "regular" && condition !== "loyalty") return null;
  const startsOn = civilDate(item.promoStart);
  const observedOn = civilDate(observed);
  const endsOn = civilDate(item.promoEnd ?? item.promoValidUntil);
  if (!endsOn || (startsOn === null) === (observedOn === null) ||
      (item.promoStart !== undefined && !startsOn) || (observed !== undefined && !observedOn) ||
      (startsOn && startsOn > endsOn) || (observedOn && (observedOn > today || observedOn > endsOn)) ||
      (item.promoEnd !== undefined && item.promoEnd !== endsOn) ||
      (item.promoValidUntil !== undefined && item.promoValidUntil !== endsOn) ||
      (item.validUntil !== undefined && item.validUntil !== endsOn)) return null;

  const productId = catalogId(item.productId);
  const marketId = catalogId(item.marketId);
  const market = label(item.marketName, 255);
  const category = label(item.category, 100);
  const price = decimal(item.price, 8, 2);
  const product = productSnapshot(item);
  if (!productId || !marketId || !market || !price || !product?.unitType || !product.unitQuantity ||
      (item.category != null && !category)) return null;
  return { productId, marketId, market, category, price: price.toFixed(2), product,
    condition, priceBasis, minQuantity, reference, startsOn, observedOn, endsOn } as const;
}

export function receiptProductSnapshot(item: PriceItem): ProductSnapshot | null {
  // Teste os valores brutos antes que o fluxo de notas aplique defaults e coerções.
  const quantity = decimal(item.quantity, 7, 3, false);
  const unitPrice = decimal(item.unitPrice, 8, 2, false);
  const totalPrice = decimal(item.totalPrice, 8, 2, false);
  if (!quantity || !Number.isSafeInteger(quantity) || !unitPrice || !totalPrice ||
      Math.round(unitPrice * 100) * quantity !== Math.round(totalPrice * 100)) return null;
  const product = productSnapshot(item);
  // A unidade de venda conta embalagens, não kg/litros. A marca deve vir da fonte.
  return product?.brand && isPackageCountUnit(product.unit) ? product : null;
}
