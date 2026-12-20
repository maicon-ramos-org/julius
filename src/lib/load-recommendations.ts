import { sql } from "drizzle-orm";
import { db } from "@/db";
import { markets, needs, prices, productNeeds, receiptItems, receipts, verifiedOffers } from "@/db/schema";
import { todayInSaoPaulo } from "./public-flyer";
import { rankRecommendations, recommendationHistoryDays, type NeedLink, type Offer, type Purchase } from "./recommendations";
import { rankRecordedRecommendations, type RecordedPurchase } from "./recommendations-recorded";

type RecommendationInputs = { offers: Offer[]; links: NeedLink[]; purchases: Purchase[]; recordedOffers: Offer[]; recordedPurchases: RecordedPurchase[]; recentMarkets: string[] };

export async function loadRecommendations(now = new Date()) {
  const today = todayInSaoPaulo(now);
  // Ofertas comprovadas e observações legadas são avaliadas e apresentadas separadamente.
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
    ), recorded_offers AS (
      SELECT DISTINCT ON (p.product_id, p.market_id, p.public_flyer_product, p.public_flyer_market)
        p.product_id AS "skuId", p.public_flyer_product AS product,
        NULL AS category, NULL AS brand, p.public_flyer_market AS market,
        NULL AS unit, NULL AS "unitType", NULL AS "unitQuantity", p.price,
        'desconhecida' AS condition, to_char(p.public_flyer_ends_on, 'YYYY-MM-DD') AS "endsOn"
      FROM ${prices} p CROSS JOIN clock c
      WHERE p.source = 'promo' AND p.price_type IN ('regular','loyalty') AND p.created_at <= (c.now AT TIME ZONE 'UTC')
        AND p.public_flyer_product IS NOT NULL AND p.public_flyer_market IS NOT NULL
        AND p.public_flyer_starts_on <= c.today AND p.public_flyer_ends_on >= c.today
        AND NOT EXISTS (SELECT 1 FROM current_offers v WHERE v."skuId"=p.product_id
                        AND v.market=p.public_flyer_market)
      ORDER BY p.product_id, p.market_id, p.public_flyer_product, p.public_flyer_market, p.created_at DESC, p.id DESC
    ), recent_markets AS (
      SELECT DISTINCT m.name FROM ${prices} p JOIN ${markets} m ON m.id=p.market_id CROSS JOIN clock c
      WHERE p.source = 'promo' AND p.created_at <= (c.now AT TIME ZONE 'UTC')
        AND p.created_at >= (c.now AT TIME ZONE 'UTC') - interval '7 days'
      ORDER BY m.name LIMIT 100
    ), candidate_skus AS (
      SELECT "skuId" FROM current_offers UNION SELECT "skuId" FROM recorded_offers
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
        AND r.created_at <= (c.now AT TIME ZONE 'UTC')
    ), recorded_purchases AS (
      SELECT ri.product_id AS "skuId", to_char(r.date, 'YYYY-MM-DD') AS day, ri.quantity, ri.unit_price AS price,
        ri.total_price AS total, ri.product_snapshot->>'name' AS product,
        ri.product_snapshot->>'brand' AS brand, ri.product_snapshot->>'unit' AS unit,
        ri.product_snapshot->>'unitType' AS "unitType", ri.product_snapshot->>'unitQuantity' AS "unitQuantity"
      FROM ${receipts} r JOIN ${receiptItems} ri ON ri.receipt_id=r.id CROSS JOIN clock c
      WHERE r.date BETWEEN c.today - ${recommendationHistoryDays}::int AND c.today
        AND r.created_at <= (c.now AT TIME ZONE 'UTC') AND ri.product_snapshot IS NOT NULL
    )
    SELECT (SELECT coalesce(jsonb_agg(o), '[]'::jsonb) FROM current_offers o) AS offers,
           (SELECT coalesce(jsonb_agg(l), '[]'::jsonb) FROM active_links l) AS links,
           (SELECT coalesce(jsonb_agg(p), '[]'::jsonb) FROM past_purchases p) AS purchases,
           (SELECT coalesce(jsonb_agg(o), '[]'::jsonb) FROM recorded_offers o) AS "recordedOffers",
           (SELECT coalesce(jsonb_agg(p), '[]'::jsonb) FROM recorded_purchases p) AS "recordedPurchases",
           (SELECT coalesce(jsonb_agg(m.name ORDER BY m.name), '[]'::jsonb) FROM recent_markets m) AS "recentMarkets"
  `);
  const confirmed = rankRecommendations(today, inputs.offers, inputs.links, inputs.purchases);
  const estimativas = rankRecordedRecommendations(today, [...inputs.offers, ...inputs.recordedOffers], inputs.links, inputs.recordedPurchases, confirmed.itens);
  return { ...confirmed, fontesRecentes: inputs.recentMarkets, ...(estimativas.length ? { estimativas } : {}) };
}
