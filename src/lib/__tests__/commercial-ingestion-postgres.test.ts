import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postPrice } from "@/app/api/prices/route";
import { POST as postReceipt } from "@/app/api/receipts/route";

const { query, session } = vi.hoisted(() => ({ query: vi.fn(), session: vi.fn() }));
vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return { db: drizzle((...args) => query(...args)) };
});
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: session } } }));

const container = process.env.JULIUS_TEST_PG_CONTAINER ?? "";
const validContainer = /^julius-recomendacoes-test-[a-z0-9-]+$/.test(container);
const serviceKey = "fixture-servico-julius";
const scopedKey = "fixture-so-leitura-recomendacoes-000";
const headersService = { authorization: `Bearer ${serviceKey}` };
const headersSession = { cookie: "better-auth.session_token=fixture" };
const batch = randomUUID().slice(0, 8);
const productName = `Café Teste ${batch} 500g`;
const marketName = `Rede Fictícia ${batch} - Filial Centro`;
const proof = {
  source: "promo", productName, marketName, price: 18, unitType: "g", unitQuantity: 500, unit: "un", brand: "Teste",
  priceType: "regular", promoStart: "2028-02-22", promoEnd: "2028-02-29", verifiedOffer: { reference: "encarte-028-p3" },
};

function psql(input: string) {
  if (!validContainer) throw new Error("Missing disposable PostgreSQL container");
  return execFileSync("docker", ["exec", "-i", container, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "julius_test"], {
    input, encoding: "utf-8",
  }).trim();
}
const literal = (value: unknown) => value == null ? "NULL" : `'${String(value).replaceAll("'", "''")}'`;
function select(statement: string) {
  return JSON.parse(psql(`SELECT coalesce(json_agg(r), '[]') FROM (${statement}) r;`));
}
function req(path: string, data: unknown, headers: Record<string, string> = headersService) {
  return new NextRequest(`https://julius.example.test/api/${path}`, {
    method: "POST", body: JSON.stringify(data), headers: { "content-type": "application/json", ...headers },
  });
}

// A fronteira de autorização e as rotas são reais; só trocamos o transporte Neon pelo PostgreSQL local.
describe.runIf(validContainer)("ingestão real no PostgreSQL descartável", () => {
  beforeEach(() => {
    vi.stubEnv("JULIUS_API_KEY", serviceKey);
    vi.stubEnv("JULIUS_RECOMENDACOES_KEY", scopedKey);
    vi.stubEnv("JULIUS_PRIVATE_USER_IDS", "fixture-dono");
    session.mockResolvedValue({ user: { id: "fixture-dono" } });
    query.mockImplementation(async (text: string, params: unknown[], method: string) => {
      const statement = text.replace(/\$(\d+)\b/g, (_, n) => literal(params[Number(n) - 1]));
      if (method === "execute" && !/^(?:select|with)\b/i.test(statement) && !/\breturning\b/i.test(statement)) {
        psql(`${statement};`);
        return { rows: [] };
      }
      const rows = JSON.parse(psql(`WITH r AS (${statement}) SELECT coalesce(json_agg(r), '[]') FROM r;`));
      return { rows: method === "all" ? rows.map((row: object) => Object.values(row)) : rows };
    });
  });
  afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });

  it("só aceita comprovação da chave de escrita e valida termos/datas sem baixar uma prova inválida para legado", async () => {
    const fromOwner = await postPrice(req("prices", [{ ...proof, verifiedOffer: undefined }, proof], headersSession));
    expect(fromOwner.status).toBe(403);
    const fromReader = await postPrice(req("prices", proof, { authorization: `Bearer ${scopedKey}` }));
    expect(fromReader.status).toBe(401);
    const bad = [
      { verifiedOffer: true }, { verifiedOffer: null }, { verifiedOffer: { reference: "ref", startsOn: "2028-02-20" } },
      { promoStart: undefined }, { promoStart: "2028-03-01" }, { promoEnd: "2027-02-29" }, { promoEnd: "2028-02-29T00:00:00Z" },
      { promoValidUntil: "2028-02-28" }, { promoEnd: undefined, validUntil: "2028-02-29" },
      { priceType: undefined }, { priceType: "bulk" }, { source: "receipt" }, { marketName: "" }, { productName: "" },
      { verifiedOffer: { reference: "https://fixture.invalid/p?token=fake" } }, { verifiedOffer: { reference: "x".repeat(121) } },
      { price: "2 por R$20" }, { productName: `${productName} - 2 por R$ 20` },
    ];
    const response = await postPrice(req("prices", bad.map((entry) => ({ ...proof, ...entry }))));
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual(bad.map(() => ({ error: expect.any(String) })));
    expect(query).not.toHaveBeenCalled();
  });

  it("preserva atacado numa filial com clube, deduplica provas e não promove ingestão privada à vitrine", async () => {
    psql(`INSERT INTO markets (name,has_loyalty) VALUES (${literal(marketName.split(" - ")[0])},true);`);
    const id = Number(psql(`INSERT INTO markets (name,has_loyalty) VALUES (${literal(marketName)},true) RETURNING id;`));
    const { data: [bulk, legacy, verified] } = await (await postPrice(req("prices", [
      { ...proof, marketId: id, priceType: "bulk", verifiedOffer: undefined },
      { ...proof, marketId: id, priceType: "loyalty", verifiedOffer: undefined },
      proof,
    ]))).json();
    expect(bulk).toMatchObject({ marketId: id, priceType: "bulk" });
    expect(legacy).toMatchObject({ marketId: id, priceType: "loyalty" });
    expect(verified).toMatchObject({ marketId: id, priceType: "regular", publicFlyerEndsOn: null });
    expect(verified).not.toHaveProperty("verifiedOffer");

    const { data: [dup, other, published, badBranch] } = await (await postPrice(req("prices", [
      { ...proof, promoEnd: undefined, promoValidUntil: proof.promoEnd },
      { ...proof, priceType: "loyalty", marketId: id, verifiedOffer: { reference: "encarte-028-p4" } },
      { ...proof, price: 19, marketId: id, priceType: "bulk", publicFlyer: true, verifiedOffer: undefined },
      { ...proof, marketId: id, marketName: `${marketName} Outra` },
    ]))).json();
    expect(dup).toMatchObject({ id: verified.id, _deduplicated: true });
    expect(dup).not.toHaveProperty("verifiedOffer");
    expect(other).toMatchObject({ marketId: id, priceType: "loyalty", publicFlyerEndsOn: null });
    expect(published).toMatchObject({ priceType: "bulk", publicFlyerEndsOn: "2028-02-29", publicFlyerProduct: productName, publicFlyerMarket: marketName });
    expect(badBranch).toEqual({ error: "Verified branch does not match marketId" });

    const rows = select(`SELECT id, price_type, public_flyer_ends_on, verified_offer FROM prices WHERE market_id = ${literal(id)} ORDER BY id`);
    expect(rows).toEqual([
      { id: bulk.id, price_type: "bulk", public_flyer_ends_on: null, verified_offer: null },
      { id: legacy.id, price_type: "loyalty", public_flyer_ends_on: null, verified_offer: null },
      { id: verified.id, price_type: "regular", public_flyer_ends_on: null, verified_offer: {
        startsOn: proof.promoStart, endsOn: proof.promoEnd, product: productName, market: marketName, condition: "regular", reference: "encarte-028-p3",
      } },
      { id: other.id, price_type: "loyalty", public_flyer_ends_on: null, verified_offer: expect.objectContaining({ condition: "loyalty", reference: "encarte-028-p4" }) },
      { id: published.id, price_type: "bulk", public_flyer_ends_on: "2028-02-29", verified_offer: null },
    ]);
    const logs = select(`SELECT details FROM insertion_logs WHERE action = 'price_insert' AND strpos(summary, ${literal(marketName)}) > 0`);
    expect(logs).toHaveLength(2);
    expect(JSON.stringify(logs)).not.toContain("encarte-028-p3");
  }, 30_000);

  it("captura a identidade da linha da nota, deixa ID sozinho sem snapshot e não altera a resposta", async () => {
    const catalog = `Café do Cadastro ${batch} 250g`;
    const productId = Number(psql(`INSERT INTO products (name,brand,unit_type,unit_quantity) VALUES (${literal(catalog)},'Outra','g',250) RETURNING id;`));
    const marketId = Number(psql(`INSERT INTO markets (name) VALUES (${literal(`Nota fictícia ${batch}`)}) RETURNING id;`));
    const name = "Café da Linha Teste 0,5 kg";
    const response = await postReceipt(req("receipts", { marketId, total: 50, date: "2026-11-18", items: [
      { productId, productName: name, brand: "Teste", unit: "un", unitType: "kg", unitQuantity: "0,5", unitPrice: 25 },
      { productId, unitPrice: 25 },
    ] }));
    expect(response.status).toBe(200);
    const { receipt, items } = await response.json();
    expect(items).toHaveLength(2);
    expect(items[0]).not.toHaveProperty("productSnapshot");
    psql(`UPDATE products SET name='Cadastro editado',brand='Alterada' WHERE id=${literal(productId)};`);
    expect(select(`SELECT product_snapshot FROM receipt_items WHERE receipt_id=${literal(receipt.id)} ORDER BY id`)).toEqual([
      { product_snapshot: { name, brand: "Teste", unit: "un", unitType: "kg", unitQuantity: 0.5 } }, { product_snapshot: null },
    ]);
  }, 30_000);
});
