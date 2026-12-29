import { normalizeText } from "./normalize";

type Dimension = "kg" | "L" | "un";
type Size = { dimension: Dimension; amount: number };
type Package = Size & { kind: string | null; identity: string };
type PackageInput = { product: string; unit: string | null; unitType: string | null; unitQuantity: string | number | null };
const measure = String.raw`(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|unidades?|un)\b`;
const kinds = "lata|garrafa|caixa|pote|sache|pacote|frasco|cartela";
const countUnit = new RegExp(`^(?:un|unid|unidade|pc|pct|${kinds})\\.?$`);
const kindPattern = new RegExp(`\\b(${kinds})\\b`);
const unitPattern = new RegExp(`^(?:${kinds})?\\s*${measure}$`);
const targetPattern = new RegExp(`^(?:(${kinds})\\s+)?${measure}$`);
const quantityConditions = [
  /\b(?:atacado|a partir de|(?:leve|pague|compre|acima de|minimo de)\s+\d|kit|combo|fardo|pack|na compra de|por kg|segunda unidade)\b/,
  /\b(?:para|acima de|a partir de)\s+\d+\s*(?:un(?:id(?:ades?)?)?\.?\s*)?(?:ou\s+mais|\+)/,
  /\b(?:na\s+)?compra\s+(?:minima\s+(?:de\s+)?|de\s+)(?:\d|duas?\b|tres\b)/,
  /\b(?:quantidade\s+minima|limite\s+de|somente\s+acima\s+de|por quilo)\b/,
  /\d\s*[x×]\s*(?:\d|r\s*\$)|\bc\s*\/\s*\d|\bcom\s*\d+\s*(?:un|unid|unidades?)\b/,
  /\b\d+\s*(?:un(?:id(?:ades?)?)?\.?\s*)?(?:(?:por|\/|=)\s*(?:r\s*\$\s*)?\d|r\s*\$|\+\s*\d)/,
  /\b\d+\s+(?:un|unid|unidades?)\s+(?:a|de)\s+r\s*\$/,
];

export function hasQuantityCondition(value: string): boolean {
  const label = normalizeText(value);
  return quantityConditions.some((pattern) => pattern.test(label));
}

export function isPackageCountUnit(unit: string | null): boolean {
  return countUnit.test(normalizeText(unit ?? ""));
}

export function labelSegmentsOutsideMeasure(label: string): string[] {
  // Dimensões são fronteiras: não componha uma marca com lados diferentes do peso.
  const name = normalizeText(label);
  const parts: string[] = [];
  let start = 0;
  for (const measureMatch of name.matchAll(new RegExp(measure, "g"))) {
    parts.push(name.slice(start, measureMatch.index));
    start = measureMatch.index + measureMatch[0].length;
  }
  parts.push(name.slice(start));
  return parts;
}

export function positive(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value))) return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function size(amount: string | number | null, unit: string): Size | null {
  const n = positive(typeof amount === "string" ? amount.replace(",", ".") : amount);
  if (n === null) return null;
  if (unit === "g" || unit === "kg") return { dimension: "kg", amount: unit === "kg" ? n * 1000 : n };
  if (unit === "ml" || unit === "l") return { dimension: "L", amount: unit === "l" ? n * 1000 : n };
  if (/^(?:un|unidades?)$/.test(unit) && Number.isSafeInteger(n)) return { dimension: "un", amount: n };
  return null;
}

function sameSize(a: Size, b: Size) {
  return a.dimension === b.dimension && Math.abs(a.amount - b.amount) < 1e-6;
}

function packageKind(text: string): string | null {
  return text.match(kindPattern)?.[1] ?? null;
}

export function readPackage(input: PackageInput): Package | null {
  const name = normalizeText(input.product);
  const unit = normalizeText(input.unit ?? "");
  if (!name || hasQuantityCondition(name) || hasQuantityCondition(unit)) return null;
  const fromName = [...name.matchAll(new RegExp(measure, "g"))];
  const fromUnit = unit.match(unitPattern);
  if (fromName.length > 1 || (unit && !fromUnit && !isPackageCountUnit(unit))) return null;
  const structured = input.unitType === null ? null : size(input.unitQuantity, normalizeText(input.unitType));
  const named = fromName[0] ? size(fromName[0][1], fromName[0][2]) : null;
  const inUnit = fromUnit ? size(fromUnit[1], fromUnit[2]) : null;
  if ((fromName.length && !named) || ((input.unitType !== null || input.unitQuantity !== null) && !structured)) return null;
  const pack = named ?? inUnit ?? structured;
  if (!pack || [named, structured, inUnit].some((other) => other && !sameSize(pack, other))) return null;

  const nameKind = packageKind(name);
  const unitKind = unit.replace(/\.$/, "") === "pct" ? "pacote" : packageKind(unit);
  if (nameKind && unitKind && nameKind !== unitKind) return null;
  const identity = name.replace(new RegExp(measure), " ").replace(kindPattern, " ")
    .replace(/[^a-z0-9]+/g, " ").trim();
  return identity ? { ...pack, kind: nameKind ?? unitKind, identity } : null;
}

export function sameProductPackage(input: PackageInput, pack: Package): boolean {
  const other = readPackage(input);
  return Boolean(other && other.identity && other.identity === pack.identity && other.kind === pack.kind && sameSize(other, pack));
}

export function exactTargetUnit(targetUnit: string | null, pack: Package): boolean {
  const target = normalizeText(targetUnit ?? "");
  const match = target.match(targetPattern);
  if (!match) return false;
  const targetSize = size(match[2], match[3]);
  return Boolean(targetSize && sameSize(targetSize, pack) && (!match[1] || match[1] === pack.kind));
}

export function packageLabel(pack: Package): string {
  const large = pack.dimension !== "un" && pack.amount >= 1000;
  const unit = large ? pack.dimension : ({ kg: "g", L: "mL", un: "un" } as const)[pack.dimension];
  const quantity = (large ? pack.amount / 1000 : pack.amount).toLocaleString("pt-BR", { useGrouping: false, maximumFractionDigits: 6 });
  return `${pack.kind ? `${pack.kind} ` : ""}${quantity} ${unit}`;
}
