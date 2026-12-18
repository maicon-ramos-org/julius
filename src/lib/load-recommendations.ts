import { sql } from "drizzle-orm";
import { db } from "@/db";
import { needs, productNeeds, receiptItems, receipts, verifiedOffers } from "@/db/schema";
import { todayInSaoPaulo } from "./public-flyer";
import { rankRecommendations, recommendationHistoryDays, type NeedLink, type Offer, type Purchase } from "./recommendations";

type RecommendationInputs = { offers: Offer[]; links: NeedLink[]; purchases: Purchase[] };

export async function loadRecommendations(now = new Date()) {
  const today = todayInSaoPaulo(now);
  // Só a prova privada conta. Não ler preços públicos/legados nem apresentação atual do catálogo.
  const { rows: [inputs] } = await db.execute<RecommendationInputs>(sql`
    WITH clock AS (
      SELECT ${today}::date AS today, ${now.toISOString()}::timestamptz AS now
    ), current_offers AS (
      SELECT DISTINCT ON (p.product_id, p.market_id, p.condition, p.product->>'packageKey')
        p.product_id AS "skuId", p.product->>'name' AS product, p.category, p.product->>'brand' AS brand,
        p.market, p.product->>'unit' AS unit, p.product->>'unitType' AS "unitType", p.product->'unitQuantity' AS "unitQuantity",
        p.price, p.condition, to_char(coalesce(p.observed_on, p.ends_on), 'YYYY-MM-DD') AS "endsOn"
      FROM ${verifiedOffers} p CROSS JOIN clock c
      WHERE p.created_at <= c.now AND p.ends_on >= c.today
        AND (p.starts_on <= c.today OR p.observed_on = c.today)
      ORDER BY p.product_id, p.market_id, p.condition, p.product->>'packageKey', p.observed_on DESC NULLS LAST, p.created_at DESC, p.id DESC
    ), candidate_skus AS (
      SELECT DISTINCT "skuId" FROM current_offers
    ), active_links AS (
      SELECT DISTINCT s."skuId", n.id AS "needId", n.name, n.category,
        n.target_price AS "targetPrice", n.target_unit AS "targetUnit"
      FROM candidate_skus s
      JOIN ${productNeeds} pn ON pn.product_id = s."skuId"
      JOIN ${needs} n ON n.id = pn.need_id AND n.active
    ), past_purchases AS (
      SELECT s."skuId", to_char(r.date, 'YYYY-MM-DD') AS day, ri.quantity, ri.unit_price AS price,
        ri.total_price AS total, ri.product_snapshot AS snapshot
      FROM candidate_skus s
      JOIN ${receiptItems} ri ON ri.product_id = s."skuId"
      JOIN ${receipts} r ON r.id = ri.receipt_id
      CROSS JOIN clock c
      WHERE ri.product_snapshot IS NOT NULL AND r.date BETWEEN c.today - ${recommendationHistoryDays}::int AND c.today
    )
    SELECT (SELECT coalesce(jsonb_agg(o), '[]'::jsonb) FROM current_offers o) AS offers,
           (SELECT coalesce(jsonb_agg(l), '[]'::jsonb) FROM active_links l) AS links,
           (SELECT coalesce(jsonb_agg(p), '[]'::jsonb) FROM past_purchases p) AS purchases
  `);
  return rankRecommendations(today, inputs.offers, inputs.links, inputs.purchases);
}
