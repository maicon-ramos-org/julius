import { NextRequest, NextResponse } from "next/server";
import { hasServiceAccess, privateApiDenial } from "@/lib/private-access";
import { db } from "@/db";
import { prices, products, markets } from "@/db/schema";
import { eq, desc, gte, and, or, isNull } from "drizzle-orm";
import { sanitize, positiveNumber, positiveInt } from "@/lib/validation";
import { matchAndPersist } from "@/lib/match-engine";
import { findOrCreateMarket } from "@/lib/market-lookup";
import { createInsertionLog } from "@/app/api/logs/route";
import { publicFlyerWindow } from "@/lib/public-flyer";
import { storeVerifiedOffer } from "@/lib/store-verified-offer";

// Price sanity check thresholds by category keyword (BRL)
const PRICE_RANGES: Record<string, { min: number; max: number }> = {
  cerveja: { min: 1.5, max: 50 },
  vinho: { min: 5, max: 200 },
  refrigerante: { min: 2, max: 30 },
  suco: { min: 2, max: 30 },
  agua: { min: 1, max: 20 },
  leite: { min: 2, max: 30 },
  iogurte: { min: 3, max: 40 },
  queijo: { min: 5, max: 200 },
  ovo: { min: 5, max: 50 },
  arroz: { min: 3, max: 50 },
  feijao: { min: 4, max: 40 },
  macarrao: { min: 2, max: 30 },
  oleo: { min: 4, max: 40 },
  cafe: { min: 5, max: 80 },
  acucar: { min: 3, max: 30 },
  sal: { min: 1, max: 15 },
  farinha: { min: 2, max: 30 },
  chocolate: { min: 2, max: 50 },
  biscoito: { min: 2, max: 30 },
  pao: { min: 3, max: 30 },
  carne: { min: 5, max: 200 },
  frango: { min: 5, max: 80 },
  peixe: { min: 10, max: 200 },
  bacalhau: { min: 20, max: 300 },
  legumes: { min: 2, max: 20 },
  verdura: { min: 2, max: 20 },
  fruta: { min: 1, max: 30 },
  shampoo: { min: 5, max: 80 },
  sabao: { min: 3, max: 50 },
  detergente: { min: 2, max: 20 },
  papel: { min: 5, max: 50 },
  fralda: { min: 30, max: 300 },
  default: { min: 0.5, max: 500 },
};

/**
 * Check if a price is suspiciously out of range for its category.
 * Returns { suspicious: true, warning: "..." } if price is clearly wrong,
 * or { suspicious: false } if price is within acceptable range.
 */
function checkPriceSanity(
  productName: string | null,
  category: string | null,
  price: number
): { suspicious: boolean; warning?: string } {
  if (!productName && !category) return { suspicious: false };

  const text = `${productName ?? ""} ${category ?? ""}`.toLowerCase();

  for (const [keyword, range] of Object.entries(PRICE_RANGES)) {
    if (keyword !== "default" && text.includes(keyword)) {
      if (price < range.min || price > range.max) {
        return {
          suspicious: true,
          warning: `Preço ${price} fora do range esperado para "${keyword}" (R$ ${range.min}-${range.max})`,
        };
      }
      break;
    }
  }

  return { suspicious: false };
}

// Calculate normalized price per base unit (kg, L, or un)
function calcNormalized(
  price: number,
  unitType: string | null,
  unitQuantity: number | null
): { normalizedPrice: string; normalizedUnit: string } | null {
  if (!unitType || !unitQuantity || unitQuantity <= 0) return null;

  let normalizedPrice: number;
  let normalizedUnit: string;

  switch (unitType) {
    case "kg":
      normalizedPrice = price / unitQuantity;
      normalizedUnit = "kg";
      break;
    case "g":
      normalizedPrice = (price / unitQuantity) * 1000;
      normalizedUnit = "kg";
      break;
    case "L":
      normalizedPrice = price / unitQuantity;
      normalizedUnit = "L";
      break;
    case "mL":
      normalizedPrice = (price / unitQuantity) * 1000;
      normalizedUnit = "L";
      break;
    case "un":
      normalizedPrice = price / unitQuantity;
      normalizedUnit = "un";
      break;
    default:
      return null;
  }

  return {
    normalizedPrice: normalizedPrice.toFixed(4),
    normalizedUnit,
  };
}

// POST /api/prices - salvar preços extraídos de promoções
export async function POST(req: NextRequest) {
  const denied = await privateApiDenial(req);
  if (denied) return denied;
  try {
    const body = await req.json();

    // Suporta array ou objeto único
    const items = Array.isArray(body) ? body : [body];
    const canPublish = hasServiceAccess(req);
    const includesProof = items.some((item) => item?.verifiedOffer !== undefined);
    if (!canPublish && includesProof) {
      return NextResponse.json({ error: "Verified offers require service authorization" }, {
        status: 403, headers: { "Cache-Control": "private, no-store" },
      });
    }

    if (items.length > 100) {
      return NextResponse.json(
        { error: "Maximum 100 items per request" },
        { status: 400 }
      );
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const results: Array<Record<string, any>> = [];
    // Metadados privados, mesmo em lote misto, não alimentam os logs do legado.
    const legacyIndexes: number[] = [];
    for (const item of items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        results.push({ error: "Invalid price item" });
        continue;
      }
      if (item.verifiedOffer !== undefined) {
        results.push(await storeVerifiedOffer(item));
        continue;
      }
      legacyIndexes.push(results.length);
      const price = positiveNumber(item.price);
      const source = item.source === "receipt" ? "receipt" : "promo";
      const publicWindow = publicFlyerWindow(item);
      const publicProduct = sanitize(item.productName);
      const publicMarket = sanitize(item.marketName);
      if (item.publicFlyer === true && (!canPublish || !publicWindow || !publicProduct || !publicMarket || publicProduct.length > 255 || publicMarket.length > 255)) {
        results.push({ error: "Public offers require API authorization, public product and market names, and valid calendar dates" });
        continue;
      }

      let pId = positiveInt(item.productId);
      let mId = positiveInt(item.marketId);

      const productName = sanitize(item.productName);
      const marketName = sanitize(item.marketName);

      const itemUnitType = sanitize(item.unitType);
      const itemUnitQuantity = positiveNumber(item.unitQuantity);

      // Se mandou nome ao invés de ID, criar/buscar
      if (!pId && productName) {
        const existing = await db
          .select()
          .from(products)
          .where(eq(products.name, productName))
          .limit(1);
        if (existing.length > 0) {
          pId = existing[0].id;
        } else {
          const [newProduct] = await db
            .insert(products)
            .values({
              name: productName,
              brand: sanitize(item.brand) || null,
              category: sanitize(item.category) || null,
              unit: sanitize(item.unit) || null,
              unitType: itemUnitType || null,
              unitQuantity: itemUnitQuantity ? String(itemUnitQuantity) : null,
            })
            .returning();
          pId = newProduct.id;
        }
      }

      // Market lookup with accent/whitespace normalization
      if (!mId && marketName) {
        mId = await findOrCreateMarket(marketName);
      }

      // A inferência legada de clube não sobrescreve atacado.
      let priceType = ["regular", "loyalty", "bulk"].includes(item.priceType)
        ? item.priceType
        : "regular";
      if (mId && priceType !== "bulk") {
        const [market] = await db
          .select({ hasLoyalty: markets.hasLoyalty })
          .from(markets)
          .where(eq(markets.id, mId))
          .limit(1);
        if (market?.hasLoyalty) {
          priceType = "loyalty";
        }
      }

      if (!pId || !mId || !price) {
        results.push({ error: "Missing productId/marketId/price", item });
        continue;
      }

      // Update product unitType/unitQuantity if provided and product didn't have them
      if (itemUnitType && itemUnitQuantity) {
        const [existingProduct] = await db
          .select({ unitType: products.unitType, unitQuantity: products.unitQuantity })
          .from(products)
          .where(eq(products.id, pId))
          .limit(1);
        if (existingProduct && !existingProduct.unitType) {
          await db
            .update(products)
            .set({
              unitType: itemUnitType,
              unitQuantity: String(itemUnitQuantity),
            })
            .where(eq(products.id, pId));
        }
      }

      let promoValidUntil: Date | null = null;

      // Priority: promoEnd > promoValidUntil > auto-calculate from promoStart or source
      if (publicWindow) {
        promoValidUntil = new Date(`${publicWindow.endsOn}T00:00:00Z`);
      } else if (item.promoEnd) {
        const d = new Date(item.promoEnd);
        if (!isNaN(d.getTime())) {
          promoValidUntil = d;
        }
      } else if (item.promoValidUntil) {
        const d = new Date(item.promoValidUntil);
        if (!isNaN(d.getTime())) {
          promoValidUntil = d;
        }
      } else if (source === "promo") {
        // Auto-set to 7 days from now if no explicit end date for promos
        promoValidUntil = new Date();
        promoValidUntil.setDate(promoValidUntil.getDate() + 7);
      }

      // Dedup: check if same (productId, marketId, price, priceType) exists in last 24h
      const oneDayAgo = new Date();
      oneDayAgo.setDate(oneDayAgo.getDate() - 1);

      const [duplicate] = await db
        .select()
        .from(prices)
        .where(
          and(
            eq(prices.productId, pId),
            eq(prices.marketId, mId),
            eq(prices.price, String(price)),
            eq(prices.priceType, priceType),
            publicWindow ? eq(prices.source, "promo") : undefined,
            publicWindow ? eq(prices.publicFlyerEndsOn, publicWindow.endsOn) : undefined,
            publicWindow && publicProduct ? eq(prices.publicFlyerProduct, publicProduct) : undefined,
            publicWindow && publicMarket ? eq(prices.publicFlyerMarket, publicMarket) : undefined,
            publicWindow ? (publicWindow.startsOn ? eq(prices.publicFlyerStartsOn, publicWindow.startsOn) : isNull(prices.publicFlyerStartsOn)) : undefined,
            gte(prices.createdAt, oneDayAgo)
          )
        )
        .limit(1);

      if (duplicate) {
        results.push({ ...duplicate, _deduplicated: true });
        continue;
      }

      // P3: Price sanity check - flag obviously wrong OCR readings
      const sanity = checkPriceSanity(productName, item.category, price);
      if (sanity.suspicious) {
        console.warn(`[prices] Suspicious price for "${productName}": ${sanity.warning}`);
      }

      // Resolve unitType/unitQuantity for normalized price calculation
      let effectiveUnitType = itemUnitType;
      let effectiveUnitQuantity = itemUnitQuantity;
      if (!effectiveUnitType || !effectiveUnitQuantity) {
        const [prod] = await db
          .select({ unitType: products.unitType, unitQuantity: products.unitQuantity })
          .from(products)
          .where(eq(products.id, pId))
          .limit(1);
        if (prod) {
          effectiveUnitType = effectiveUnitType || prod.unitType;
          effectiveUnitQuantity =
            effectiveUnitQuantity || (prod.unitQuantity ? parseFloat(prod.unitQuantity) : null);
        }
      }

      const normalized = calcNormalized(price, effectiveUnitType, effectiveUnitQuantity);

      const [inserted] = await db
        .insert(prices)
        .values({
          productId: pId,
          marketId: mId,
          price: String(price),
          source,
          priceType,
          normalizedPrice: normalized?.normalizedPrice || null,
          normalizedUnit: normalized?.normalizedUnit || null,
          promoValidUntil,
          publicFlyerStartsOn: publicWindow?.startsOn ?? null,
          publicFlyerEndsOn: publicWindow?.endsOn ?? null,
          publicFlyerProduct: publicWindow ? publicProduct : null,
          publicFlyerMarket: publicWindow ? publicMarket : null,
        })
        .returning();

      // Run matching against active needs
      try {
        const productName = (await db
          .select({ name: products.name })
          .from(products)
          .where(eq(products.id, pId))
          .limit(1))[0]?.name;
        if (productName) {
          await matchAndPersist(pId, productName);
        }
      } catch (matchErr) {
        console.error("Match engine error (non-blocking):", matchErr);
      }

      results.push(inserted);
    }

    // Create insertion log
    const legacyResults = legacyIndexes.map((i) => results[i]);
    const legacyItems = legacyIndexes.map((i) => items[i]);
    const successfulInserts = legacyResults.filter(r => !r.error && !r._deduplicated);
    if (successfulInserts.length > 0) {
      const marketNames = [...new Set(legacyItems.map(item => item.marketName).filter(Boolean))];
      const sources = [...new Set(legacyItems.map(item => item.source === "receipt" ? "receipt" : "promo"))];

      const summary = `${successfulInserts.length} preço${successfulInserts.length > 1 ? 's' : ''} inserido${successfulInserts.length > 1 ? 's' : ''}${marketNames.length > 0 ? ` - ${marketNames.join(', ')}` : ''}`;

      const firstPromoValidUntil = legacyItems.find(item => item.promoValidUntil)?.promoValidUntil;
      let validUntil: Date | null = null;
      if (firstPromoValidUntil) {
        const d = new Date(firstPromoValidUntil);
        if (!isNaN(d.getTime())) {
          validUntil = d;
        }
      }

      await createInsertionLog({
        action: "price_insert",
        source: sources.includes("receipt") ? "receipt_scan" : "promo_scan",
        marketName: marketNames.length === 1 ? marketNames[0] : null,
        summary,
        details: {
          insertedPrices: successfulInserts,
          totalRequested: legacyItems.length,
          duplicates: legacyResults.filter(r => r._deduplicated).length,
          errors: legacyResults.filter(r => r.error).length,
        },
        itemCount: successfulInserts.length,
        promoValidUntil: validUntil,
      });
    }

    return NextResponse.json({ success: true, data: results }, includesProof ? {
      headers: { "Cache-Control": "private, no-store" },
    } : undefined);
  } catch (error) {
    console.error("Error saving prices:", error);
    return NextResponse.json(
      { error: "Failed to save prices" },
      { status: 500 }
    );
  }
}

// GET /api/prices - listar promoções recentes (últimos 7 dias)
export async function GET(req: NextRequest) {
  const denied = await privateApiDenial(req);
  if (denied) return denied;
  try {
    const { searchParams } = new URL(req.url);
    const activeOnly = searchParams.get("activeOnly") === "true";

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const conditions = [gte(prices.createdAt, sevenDaysAgo)];

    // Filter: only active promos (not expired) + receipts (always valid history)
    if (activeOnly) {
      conditions.push(
        or(
          isNull(prices.promoValidUntil),
          gte(prices.promoValidUntil, new Date()),
          eq(prices.source, "receipt")
        )!
      );
    }

    const recentPrices = await db
      .select({
        id: prices.id,
        price: prices.price,
        source: prices.source,
        priceType: prices.priceType,
        normalizedPrice: prices.normalizedPrice,
        normalizedUnit: prices.normalizedUnit,
        promoValidUntil: prices.promoValidUntil,
        createdAt: prices.createdAt,
        productName: products.name,
        productBrand: products.brand,
        productCategory: products.category,
        productUnit: products.unit,
        marketName: markets.name,
        marketLogoUrl: markets.logoUrl,
      })
      .from(prices)
      .innerJoin(products, eq(prices.productId, products.id))
      .innerJoin(markets, eq(prices.marketId, markets.id))
      .where(and(...conditions))
      .orderBy(desc(prices.createdAt))
      .limit(100);

    return NextResponse.json(recentPrices);
  } catch (error) {
    console.error("Error fetching prices:", error);
    return NextResponse.json(
      { error: "Failed to fetch prices" },
      { status: 500 }
    );
  }
}

// DELETE /api/prices - deletar um registro de preço
export async function DELETE(req: NextRequest) {
  const denied = await privateApiDenial(req);
  if (denied) return denied;
  try {
    const { searchParams } = new URL(req.url);
    const id = parseInt(searchParams.get("id") || "");
    if (isNaN(id)) {
      return NextResponse.json({ error: "id é obrigatório" }, { status: 400 });
    }

    await db.delete(prices).where(eq(prices.id, id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Error deleting price:", error);
    return NextResponse.json({ error: "Failed to delete price" }, { status: 500 });
  }
}
