import { sql } from "drizzle-orm";
import { db } from "@/db";
import { needs, prices, productNeeds, products, receiptItems, receipts } from "@/db/schema";
import { todayInSaoPaulo } from "./public-flyer";
import { rankRecommendations, recommendationHistoryDays, type NeedLink, type Offer, type Purchase } from "./recommendations";

type RecommendationInputs = { offers: Offer[]; links: NeedLink[]; purchases: Purchase[] };

export async function loadRecommendations(now = new Date()) {
  const today = todayInSaoPaulo(now);
  // Não leia promo_valid_until: mistura validade real com datas e horários estimados.
  const { rows: [inputs] } = await db.execute<RecommendationInputs>(sql`
    WITH clock AS (
      SELECT ${today}::date AS today, ${today}::text AS civil_day,
             ${now.toISOString()}::timestamptz AT TIME ZONE 'UTC' AS now_utc
    ), priced AS (
      SELECT p.*
      FROM ${prices} p CROSS JOIN clock c
      WHERE p.source = 'promo' AND p.created_at <= c.now_utc AND p.price > 0
    ), verified AS (
      SELECT p.*, p.verified_offer->>'product' AS offer_product, p.verified_offer->>'market' AS offer_market,
        p.verified_offer->>'condition' AS condition, p.verified_offer->>'endsOn' AS ends_on
      FROM priced p CROSS JOIN clock c
      WHERE p.verified_offer->>'condition' IN ('regular', 'loyalty')
        AND p.price_type = p.verified_offer->>'condition'
        AND nullif(btrim(p.verified_offer->>'product'), '') IS NOT NULL
        AND nullif(btrim(p.verified_offer->>'market'), '') IS NOT NULL
        AND p.verified_offer->>'reference' ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'
        AND p.verified_offer->>'startsOn' <= c.civil_day AND p.verified_offer->>'endsOn' >= c.civil_day
    ), eligible AS (
      SELECT * FROM verified
      UNION ALL
      SELECT p.*, p.public_flyer_product, p.public_flyer_market, p.price_type::text,
        to_char(p.public_flyer_ends_on, 'YYYY-MM-DD')
      FROM priced p CROSS JOIN clock c
      -- O ingest legado gravou atacado como loyalty. Não trate nenhum desses registros como clube confirmado.
      WHERE p.verified_offer IS NULL AND p.price_type = 'regular'
        AND p.public_flyer_product IS NOT NULL AND p.public_flyer_market IS NOT NULL
        AND p.public_flyer_ends_on >= c.today
        AND (p.public_flyer_starts_on IS NULL OR p.public_flyer_starts_on <= c.today)
        AND NOT EXISTS (SELECT 1 FROM verified v WHERE v.product_id = p.product_id AND v.market_id = p.market_id)
    ), current_offers AS (
      SELECT DISTINCT ON (p.product_id, p.market_id, p.condition)
        p.product_id AS "skuId", prod.name AS "catalogProduct", prod.category, prod.brand,
        CASE WHEN p.verified_offer IS NULL THEN prod.name ELSE p.offer_product END AS product,
        p.offer_market AS market, prod.unit, prod.unit_type AS "unitType", prod.unit_quantity AS "unitQuantity",
        CASE WHEN p.verified_offer IS NULL THEN p.offer_product END AS "flyerProduct",
        p.price, p.condition, p.normalized_price AS "normalizedPrice", p.normalized_unit AS "normalizedUnit",
        p.ends_on AS "endsOn"
      FROM eligible p
      JOIN ${products} prod ON prod.id = p.product_id
      ORDER BY p.product_id, p.market_id, p.condition, p.created_at DESC, p.id DESC
    ), candidate_skus AS (
      SELECT DISTINCT "skuId" FROM current_offers
    ), active_links AS (
      SELECT DISTINCT s."skuId", n.id AS "needId", n.name, n.keywords, n.category,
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
      WHERE r.date BETWEEN c.today - ${recommendationHistoryDays}::int AND c.today
    )
    SELECT (SELECT coalesce(jsonb_agg(o), '[]'::jsonb) FROM current_offers o) AS offers,
           (SELECT coalesce(jsonb_agg(l), '[]'::jsonb) FROM active_links l) AS links,
           (SELECT coalesce(jsonb_agg(p), '[]'::jsonb) FROM past_purchases p) AS purchases
  `);
  return rankRecommendations(today, inputs.offers, inputs.links, inputs.purchases);
}
