import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { markets, products, verifiedOffers } from "@/db/schema";
import { verifiedOfferSnapshot } from "./commercial-snapshots";
import { normalizeText } from "./normalize";
import { todayInSaoPaulo } from "./public-flyer";
import { readPackage } from "./recommendation-package";

export async function storeVerifiedOffer(item: Record<string, unknown>, today = todayInSaoPaulo()) {
  const proof = verifiedOfferSnapshot(item, today);
  if (!proof) return { error: "Invalid verified offer: require existing IDs, source labels, explicit per-unit terms, package and civil dates" };

  const pack = readPackage({ ...proof.product, product: proof.product.name })!;
  const packageKey = JSON.stringify([pack.kind, pack.dimension, pack.amount.toFixed(6)]);
  // A página/arquivo pode mudar num reenvio da mesma observação. Não renove sua data de gravação.
  const fingerprint = createHash("sha256").update(JSON.stringify([
    proof.productId, proof.marketId, normalizeText(proof.market), pack.identity, normalizeText(proof.product.brand ?? ""),
    packageKey, proof.condition, proof.price, proof.startsOn, proof.observedOn, proof.endsOn,
  ])).digest("hex");

  const columns = { id: verifiedOffers.id, price: verifiedOffers.price, createdAt: verifiedOffers.createdAt };
  const findExisting = async () => (await db.select({ ...columns, product: verifiedOffers.product, market: verifiedOffers.market })
    .from(verifiedOffers).where(eq(verifiedOffers.fingerprint, fingerprint)).limit(1))[0];
  const response = (row: Pick<typeof verifiedOffers.$inferSelect, "id" | "price" | "createdAt">, deduplicated: boolean) => ({
    // O ID privado não pode ser confundido com um ID de /api/prices (inclusive DELETE).
    id: null, _verifiedOfferId: row.id,
    productId: proof.productId, marketId: proof.marketId, price: row.price, source: "promo", priceType: proof.condition,
    normalizedPrice: null, normalizedUnit: null, promoValidUntil: null, publicFlyerStartsOn: null, publicFlyerEndsOn: null,
    publicFlyerProduct: null, publicFlyerMarket: null, createdAt: row.createdAt,
    ...(deduplicated ? { _deduplicated: true } : {}),
  });
  const existing = await findExisting();
  if (existing && normalizeText(existing.product.name) === normalizeText(proof.product.name) &&
      normalizeText(existing.market) === normalizeText(proof.market)) return response(existing, true);

  const [catalog] = await db.select({ name: products.name, brand: products.brand }).from(products)
    .where(eq(products.id, proof.productId)).limit(1);
  if (!catalog || normalizeText(catalog.name) !== normalizeText(proof.product.name) ||
      (catalog.brand && proof.product.brand && normalizeText(catalog.brand) !== normalizeText(proof.product.brand))) {
    return { error: "Verified product does not match productId" };
  }
  const [branch] = await db.select({ name: markets.name }).from(markets).where(eq(markets.id, proof.marketId)).limit(1);
  if (!branch || normalizeText(branch.name) !== normalizeText(proof.market)) {
    return { error: "Verified branch does not match marketId" };
  }

  const product = { ...proof.product, packageKey };
  const [inserted] = await db.insert(verifiedOffers).values({ ...proof, product, fingerprint })
    .onConflictDoNothing({ target: verifiedOffers.fingerprint }).returning(columns);
  const row = inserted ?? await findExisting();
  if (!row) return { error: "Private verified offer is no longer available" };
  return response(row, !inserted);
}
