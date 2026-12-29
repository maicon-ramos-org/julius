import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { NeonQueryFunction } from "@neondatabase/serverless";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getPrices, POST as postPrice } from "@/app/api/prices/route";
import { GET as getOffers } from "@/app/api/offers/route";
import { GET as getHistory } from "@/app/api/prices/history/[productId]/route";
import { POST as postReceipt } from "@/app/api/receipts/route";
import { GET as getRecommendations } from "@/app/api/recomendacoes/route";
import { loadRecommendations } from "@/lib/load-recommendations";

const { query, session } = vi.hoisted(() => ({ query: vi.fn(), session: vi.fn() }));
vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/neon-http");
  return { db: drizzle({ client: query as unknown as NeonQueryFunction<false, false> }) };
});
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: session } } }));

const container = process.env.JULIUS_TEST_PG_CONTAINER ?? "";
const validContainer = /^julius-recomendacoes-test-[a-z0-9-]+$/.test(container);
const serviceKey = "fixture-servico-julius";
const scopedKey = "fixture-so-leitura-recomendacoes-000";
const headersService = { authorization: `Bearer ${serviceKey}` };
const headersSession = { cookie: "better-auth.session_token=fixture" };
const fixedToday = "2026-12-18";
const batch = randomUUID().slice(0, 8);
const productName = `Café Teste ${batch}`; // tamanho vem da captura estruturada, não do título
const marketName = `Rede Fictícia ${batch} - Filial Centro`;
const terms = { reference: "encarte-028-p3", priceBasis: "per_unit", minQuantity: 1 };
const proof = {
  source: "promo", productName, marketName, price: 18, unitType: "g", unitQuantity: 500, unit: "un", brand: "Teste",
  priceType: "regular", promoStart: "2028-02-22", promoEnd: "2028-02-29", verifiedOffer: terms,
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
function req(path: string, data?: unknown, headers: Record<string, string> = headersService) {
  return new NextRequest(`https://julius.example.test/api/${path}`, {
    method: data === undefined ? "GET" : "POST", body: JSON.stringify(data), headers: { "content-type": "application/json", ...headers },
  });
}

// A fronteira de autorização e as rotas são reais; só trocamos o transporte Neon pelo PostgreSQL local.
describe.runIf(validContainer)("ingestão real no PostgreSQL descartável", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${fixedToday}T15:00:00Z`));
    vi.stubEnv("JULIUS_API_KEY", serviceKey);
    vi.stubEnv("JULIUS_RECOMENDACOES_KEY", scopedKey);
    vi.stubEnv("JULIUS_PRIVATE_USER_IDS", "fixture-dono");
    session.mockResolvedValue({ user: { id: "fixture-dono" } });
    query.mockImplementation(async (text: string, params: unknown[], { arrayMode }: { arrayMode: boolean }) => {
      const statement = text.replace(/\$(\d+)\b/g, (_, n) => literal(params[Number(n) - 1]));
      if (!arrayMode && !/^(?:select|with)\b/i.test(statement.trim()) && !/\breturning\b/i.test(statement)) {
        psql(`${statement};`);
        return { rows: [] };
      }
      // Preserve colunas de mesmo nome em JOINs antes de converter para objetos JS.
      const row = arrayMode ? `(SELECT json_agg(j.value ORDER BY j.n)
        FROM json_each(row_to_json(r)) WITH ORDINALITY AS j(key,value,n))` : "r";
      const rows = JSON.parse(psql(`WITH r AS (${statement}) SELECT coalesce(json_agg(${row}), '[]') FROM r;`));
      return { rows };
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); vi.unstubAllEnvs(); });

  it("exige chave de escrita e recusa provas incompletas, contraditórias ou condicionais antes do banco", async () => {
    const valid = { ...proof, productId: 123, marketId: 456 };
    const fromOwner = await postPrice(req("prices", [{ ...valid, verifiedOffer: undefined }, valid], headersSession));
    expect(fromOwner.status).toBe(403);
    const fromReader = await postPrice(req("prices", valid, { authorization: `Bearer ${scopedKey}` }));
    expect(fromReader.status).toBe(401);
    const invalid = [
      { verifiedOffer: true }, { verifiedOffer: null }, { verifiedOffer: { reference: terms.reference } },
      { verifiedOffer: { ...terms, priceBasis: "by_weight" } }, { verifiedOffer: { ...terms, minQuantity: 3 } },
      { verifiedOffer: { ...terms, minQuantity: "1" } }, { verifiedOffer: { ...terms, otherCondition: "app" } },
      { promoStart: undefined }, { promoStart: "2028-03-01" }, { promoEnd: "2027-02-29" }, { promoEnd: "2028-02-29T00:00:00Z" },
      { promoValidUntil: "2028-02-28" }, { promoEnd: undefined, validUntil: "2028-02-29" },
      { verifiedOffer: { ...terms, observedOn: fixedToday } },
      { promoStart: undefined, verifiedOffer: { ...terms, observedOn: "2026-12-19" } },
      { promoStart: undefined, promoEnd: "2026-12-17", verifiedOffer: { ...terms, observedOn: fixedToday } },
      { priceType: undefined }, { priceType: "bulk" }, { source: "receipt" }, { publicFlyer: true }, { marketName: "" }, { productName: "" },
      { productId: "123abc" }, { marketId: undefined }, { unitQuantity: undefined }, { unitType: undefined },
      { verifiedOffer: { ...terms, reference: "https://fixture.invalid/p?token=fake" } },
      { verifiedOffer: { ...terms, reference: "x".repeat(121) } }, { price: "2 por R$20" }, { price: "1.001" }, { price: true },
      ...["2 por R$ 20", "para 3 ou mais", "cada na compra mínima de 3"].flatMap((rule) => [
        { productName: `${productName} - ${rule}` }, { unit: rule },
      ]),
      { productName: `${productName} 250g` },
    ];
    const response = await postPrice(req("prices", invalid.map((entry) => ({ ...valid, ...entry }))));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect((await response.json()).data).toEqual(invalid.map(() => ({ error: expect.any(String) })));
    expect(query).not.toHaveBeenCalled();
  });

  it("isola provas de rotas e logs legados, deduplica reenvios e lê o snapshot após edição do cadastro", async () => {
    const productId = Number(psql(`INSERT INTO products (name,brand) VALUES (${literal(productName)},'Teste') RETURNING id;`));
    const marketId = Number(psql(`INSERT INTO markets (name,has_loyalty) VALUES (${literal(marketName)},true) RETURNING id;`));
    const id = Number(psql(`INSERT INTO needs (name,target_unit,target_price) VALUES (${literal(`Café ${batch}`)},'500g',25) RETURNING id;`));
    psql(`INSERT INTO product_needs (product_id,need_id) VALUES (${productId},${id});`);
    const valid = { ...proof, productId, marketId };
    const legacy = { productId, marketId, price: 27, priceType: "bulk", source: "promo", promoEnd: "2027-01-01" };
    const { data: [future, legacyResult, dup, observed, badBranch, badProduct] } = await (await postPrice(req("prices", [
      valid,
      legacy,
      { ...valid, unitType: "kg", unitQuantity: 0.5, price: "18,00", promoEnd: undefined, promoValidUntil: proof.promoEnd,
        verifiedOffer: { ...terms, reference: "outro-arquivo-mesma-prova" } },
      { ...valid, promoStart: undefined, verifiedOffer: { ...terms, observedOn: fixedToday } },
      { ...valid, marketName: "Só a rede, sem filial" },
      { ...valid, productName: "Outro produto" },
    ]))).json();
    expect(legacyResult).toMatchObject({ marketId, priceType: "bulk" });
    expect(future).toMatchObject({ id: null, _verifiedOfferId: expect.any(Number), marketId, priceType: "regular", promoValidUntil: null, publicFlyerEndsOn: null });
    expect(future).not.toHaveProperty("verifiedOffer");
    expect(dup).toMatchObject({ _verifiedOfferId: future._verifiedOfferId, _deduplicated: true, createdAt: future.createdAt });
    expect(observed._verifiedOfferId).not.toBe(future._verifiedOfferId);
    expect(badBranch).toEqual({ error: "Verified branch does not match marketId" });
    expect(badProduct).toEqual({ error: "Verified product does not match productId" });
    expect(select(`SELECT id, price_type FROM prices WHERE product_id = ${productId}`)).toEqual([{ id: legacyResult.id, price_type: "bulk" }]);
    expect(select(`SELECT id, product, reference, observed_on, starts_on, ends_on, price_basis, min_quantity FROM verified_offers WHERE product_id = ${productId} ORDER BY id`)).toEqual([
      { id: future._verifiedOfferId, product: { name: productName, brand: "Teste", unit: "un", unitType: "g", unitQuantity: 500, packageKey: '[null,"kg","500.000000"]' },
        reference: terms.reference, observed_on: null, starts_on: proof.promoStart, ends_on: proof.promoEnd, price_basis: "per_unit", min_quantity: 1 },
      expect.objectContaining({ id: observed._verifiedOfferId, observed_on: fixedToday, starts_on: null, ends_on: proof.promoEnd }),
    ]);
    const logs = select(`SELECT market_name, item_count, promo_valid_until, (details #>> '{}')::jsonb AS details
      FROM insertion_logs WHERE (details #>> '{}')::jsonb->'insertedPrices' @> '[{"productId": ${productId}}]'`);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ market_name: null, promo_valid_until: null, item_count: 1, details: { totalRequested: 1, duplicates: 0, errors: 0 } });
    expect(JSON.stringify(logs)).not.toContain(terms.reference);
    expect(select(`SELECT unit_type, unit_quantity FROM products WHERE id = ${productId}`)).toEqual([{ unit_type: null, unit_quantity: null }]);
    for (const response of [await getPrices(req("prices?activeOnly=true")), await getOffers(req("offers"))]) {
      expect(response.status).toBe(200);
      expect((await response.json()).filter((row: { marketName: string }) => row.marketName === marketName)).toEqual([
        expect.objectContaining({ id: legacyResult.id, price: "27" }),
      ]);
    }
    const history = await getHistory(req(`prices/history/${productId}`), { params: Promise.resolve({ productId: String(productId) }) });
    expect((await history.json()).history).toEqual([expect.objectContaining({ id: legacyResult.id, price: "27" })]);

    // Faça o relógio de leitura determinístico e simule edição posterior de todos os campos relevantes.
    psql(`UPDATE verified_offers SET created_at='2026-12-18T14:00:00Z' WHERE product_id=${productId};
      UPDATE products SET name='Editado',brand='Outra',unit='kg',unit_type='g',unit_quantity=250 WHERE id=${productId};
      UPDATE markets SET name='Mercado editado' WHERE id=${marketId};`);
    const replay = await postPrice(req("prices", valid));
    expect((await replay.json()).data).toEqual([expect.objectContaining({ _verifiedOfferId: future._verifiedOfferId, _deduplicated: true })]);
    psql(`UPDATE products SET name=${literal(productName)},brand='Teste' WHERE id=${productId};`);
    const novoMercado = { ...valid, marketName: "Mercado editado", promoStart: undefined, verifiedOffer: { ...terms, observedOn: fixedToday } };
    const { data: [corrected, replayCorrected, smaller] } = await (await postPrice(req("prices", [
      novoMercado, novoMercado, { ...novoMercado, unitQuantity: 250, price: 12 },
    ]))).json();
    expect(corrected._verifiedOfferId).toEqual(expect.any(Number));
    expect(corrected._verifiedOfferId).not.toBe(observed._verifiedOfferId);
    expect(replayCorrected).toMatchObject({ _verifiedOfferId: corrected._verifiedOfferId, _deduplicated: true });
    psql(`UPDATE verified_offers SET created_at='2026-12-18T14:15:00Z' WHERE id=${corrected._verifiedOfferId};
      UPDATE verified_offers SET created_at='2026-12-18T14:30:00Z' WHERE id=${smaller._verifiedOfferId};`);
    const recommendations = await getRecommendations(req("recomendacoes", undefined, { authorization: `Bearer ${scopedKey}` }));
    expect(recommendations.status).toBe(200);
    expect(recommendations.headers.get("Cache-Control")).toBe("private, no-store");
    expect((await recommendations.json()).itens).toContainEqual(expect.objectContaining({
      produto: productName, mercado: "Mercado editado", preco: 18, validade: fixedToday, condicao: "regular", janela: "hoje", unidade: "500 g", motivo: "meta",
    }));
    expect((await loadRecommendations(new Date("2026-12-19T03:00:00Z"))).mercados).not.toContain(marketName);
  }, 30_000);

  it("não comprova compra com quantidade/total omitidos, malformados ou inferidos", async () => {
    const productId = Number(psql(`INSERT INTO products (name,brand,unit_type,unit_quantity) VALUES ('Cadastro 250g','Outra','g',250) RETURNING id;`));
    const marketId = Number(psql(`INSERT INTO markets (name) VALUES (${literal(`Nota fictícia ${batch}`)}) RETURNING id;`));
    const name = "Café da Linha Teste 0,5 kg";
    const line = { productId, productName: name, brand: "Teste", unit: "un", unitType: "kg", unitQuantity: "0,5", unitPrice: 25,
      quantity: 1, totalPrice: 25 };
    const invalid = [{ quantity: undefined }, { totalPrice: undefined }, { quantity: "1 un" }, { totalPrice: "25,50" },
      { quantity: true }, { totalPrice: 24 }, { unit: "kg" }, { unit: "0,5 kg" }, { brand: undefined }, { productName: undefined }];
    const response = await postReceipt(req("receipts", { marketId, total: 250, date: "2026-11-18", items: [line,
      ...invalid.map((overrides) => ({ ...line, ...overrides })),
    ] }));
    expect(response.status).toBe(200);
    const { receipt, items } = await response.json();
    expect(items).toHaveLength(1 + invalid.length);
    expect(items[0]).not.toHaveProperty("productSnapshot");
    expect(items[1]).toMatchObject({ quantity: "1", totalPrice: "25" });
    expect(items[2]).toMatchObject({ quantity: "1", totalPrice: "25" });
    psql(`UPDATE products SET name='Cadastro editado',brand='Alterada' WHERE id=${productId};`);
    expect(select(`SELECT product_snapshot FROM receipt_items WHERE receipt_id=${receipt.id} ORDER BY id`)).toEqual([
      { product_snapshot: { name, brand: "Teste", unit: "un", unitType: "kg", unitQuantity: 0.5 } },
      ...invalid.map(() => ({ product_snapshot: null })),
    ]);
  }, 30_000);
});
