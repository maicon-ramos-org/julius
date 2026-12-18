import "server-only";

import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { prices } from "@/db/schema";
import { todayInSaoPaulo } from "./public-flyer";

export function loadPublicOffers(now = new Date()) {
  const today = todayInSaoPaulo(now);
  const latest = db.selectDistinctOn([prices.productId, prices.marketId, prices.priceType], {
    product: sql<string>`${prices.publicFlyerProduct}`.as("produto"),
    market: sql<string>`${prices.publicFlyerMarket}`.as("mercado"),
    price: prices.price,
    type: prices.priceType,
    endsOn: sql<string>`${prices.publicFlyerEndsOn}::text`.as("validade"),
  })
    .from(prices)
    .where(and(
      eq(prices.source, "promo"),
      isNotNull(prices.publicFlyerProduct),
      isNotNull(prices.publicFlyerMarket),
      gte(prices.publicFlyerEndsOn, today),
      or(isNull(prices.publicFlyerStartsOn), lte(prices.publicFlyerStartsOn, today)),
      gt(prices.price, "0"),
      inArray(prices.priceType, ["regular", "loyalty", "bulk"]),
    ))
    .orderBy(prices.productId, prices.marketId, prices.priceType, desc(prices.createdAt), desc(prices.id))
    .as("ofertas");

  return db.select().from(latest)
    .orderBy(asc(latest.endsOn), asc(latest.product), asc(latest.price), asc(latest.market), asc(latest.type))
    .limit(120);
}