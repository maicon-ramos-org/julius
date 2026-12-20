import { execFileSync } from "node:child_process";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import { loadRecommendations } from "@/lib/load-recommendations";

const execute = vi.hoisted(() => vi.fn());
vi.mock("@/db", () => ({ db: { execute } }));

const container = process.env.JULIUS_TEST_PG_CONTAINER ?? "";
// Executado somente no contêiner descartável criado para este teste, nunca em DATABASE_URL.
const validContainer = /^julius-recomendacoes-test-[a-z0-9-]+$/.test(container);

describe.runIf(validContainer)("consulta real no PostgreSQL descartável", () => {
  it("separa provas de estimativas reais no calendário de SP mesmo com TZ e DateStyle diferentes", async () => {
    execute.mockImplementation((statement) => {
      const query = new PgDialect().sqlToQuery(statement);
      const input = `
        BEGIN;
        SET LOCAL TIME ZONE 'Asia/Tokyo';
        SET LOCAL DateStyle TO 'SQL, DMY';
        ${["products", "markets", "needs", "product_needs", "prices", "verified_offers", "receipts", "receipt_items"].map((table) =>
          `CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING CONSTRAINTS);`).join("\n")}
        INSERT INTO products (id, name, brand, category, unit, unit_type, unit_quantity, created_at)
          VALUES (200, 'Cadastro editado 250g', 'Outra marca', 'Não café', 'kg', 'g', 250, '2026-11-18'),
                 (210, 'Feijão Carioca Exemplo A 1 kg', 'Exemplo A', 'Feijão', 'un', 'kg', 1, '2026-12-02T12:01:00'),
                 (211, 'Feijão Carioca Exemplo B 1 kg', 'Exemplo B', 'Feijão', 'un', 'kg', 1, '2026-12-17'),
                 (212, 'Feijão Carioca Exemplo C 1 kg', 'Exemplo C', 'Feijão', 'un', 'kg', 1, '2026-12-17'),
                 (213, 'Feijão Carioca Exemplo D 1 kg', 'Exemplo D', 'Feijão', 'un', 'kg', 1, '2026-12-17');
        INSERT INTO markets (id, name) SELECT g, 'Cadastro editado ' || g FROM generate_series(200,209) g;
        INSERT INTO needs (id, name, category, keywords, target_price, target_unit, notes, active) VALUES
          (200,'Café descafeinado','Cafés','["café"]',45,'500g','privado',true),
          (201,'Café extra forte','Cafés','[]',40,'500g','privado',false);
        INSERT INTO product_needs (product_id, need_id) VALUES (200,200), (200,201);
        INSERT INTO prices (product_id, market_id, price, public_flyer_starts_on, public_flyer_ends_on,
          public_flyer_product, public_flyer_market, promo_valid_until, created_at, source)
          VALUES (200,200,9,'2026-12-14','2026-12-20','Café Extra Forte Teste 500g','Encarte público sem condição explícita',
            '2026-12-20','2026-12-14','promo'),
                 (211,209,4.5,'2026-12-18','2026-12-20','Feijão Carioca Exemplo B 1 kg','Encarte dia 18',null,'2026-12-18T14:00:00','promo'),
                 (211,209,3.5,'2026-12-22','2026-12-25','Feijão Carioca Exemplo B 1 kg','Encarte dia 18',null,'2026-12-18T17:00:00','promo'),
                 (212,207,3,null,null,null,null,'2026-12-21T14:00:00','2026-12-18T14:00:00','promo'),
                 (213,208,2,null,null,null,null,'2026-12-25T00:00:00','2026-12-18T00:00:00','promo');
        INSERT INTO verified_offers (product_id, market_id, product, market, category, price, condition, price_basis,
            min_quantity, reference, starts_on, observed_on, ends_on, created_at, fingerprint)
          SELECT 200, market, '{"name":"Café Extra Forte Teste 500g","brand":"Teste","unit":"un","unitType":"g","unitQuantity":500}',
            label, 'Cafés', price, condition, 'per_unit', 1, 'fixture-lote-01-p2', starts::date, observed::date, ends::date, ts::timestamptz, md5(label)
          FROM (VALUES
            (201,18,'regular','2026-12-11',null,'2026-12-18','2026-12-11T19:00:00Z','Coletor'),
            (202,19,'loyalty','2026-12-11',null,'2026-12-20','2026-12-13T15:00:00Z','Clube comprovado'),
            (203,16,'regular','2026-12-19',null,'2026-12-22','2026-12-13T15:00:00Z','Coletor futuro'),
            (204,17,'regular',null,'2026-12-18','2026-12-22','2026-12-18T15:00:00Z','Observado hoje'),
            (205,12,'regular',null,'2026-12-17','2026-12-22','2026-12-17T15:00:00Z','Observado ontem'),
            (206,12,'regular','2026-12-10',null,'2026-12-17','2026-12-13T15:00:00Z','Vencido'),
            (207,12,'regular','2026-12-10',null,'2026-12-22','2026-12-20T15:00:00Z','Escrito no futuro'),
            (208,12,'regular',null,'2026-12-20','2026-12-22','2026-12-13T15:00:00Z','Observação futura')
          ) v(market, price, condition, starts, observed, ends, ts, label);
        INSERT INTO receipts (id, market_id, total, date, created_at) VALUES
          (200,200,25,'2026-11-18','2026-11-18T12:00:00'), (201,200,25,'2026-11-28','2026-11-28T12:00:00'),
          (202,200,25,'2026-12-08','2026-12-08T12:00:00'), (203,200,50,'2026-12-17','2026-12-17T12:00:00'),
          (204,200,50,'2026-12-20','2026-12-20T12:00:00'), (205,200,8,'2026-12-02','2026-12-02T12:00:00');
        INSERT INTO receipt_items (receipt_id, product_id, quantity, unit_price, total_price, product_snapshot) VALUES
          (200,200,1,25,25,'{"name":"Café Extra Forte Teste 0,5 kg","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}'),
          (201,200,1,25,25,'{"name":"Café Extra Forte Teste 500 g","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}'),
          (202,200,1,25,25,'{"name":"Café Extra Forte Teste 500g","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}'),
          (203,200,1,50,50,null),
          (204,200,1,50,50,'{"name":"Café Extra Forte Teste 500g","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}'),
          (205,210,1,8,8,'{"name":"Feijão Carioca Exemplo B 1 kg","brand":"Exemplo B","unit":"un","unitType":"kg","unitQuantity":1}');
        PREPARE calc AS ${query.sql};
        EXECUTE calc(${query.params.map((value) => `'${String(value).replaceAll("'", "''")}'`).join(", ")});
        ROLLBACK;
      `;
      const stdout = execFileSync("docker", ["exec", "-i", container, "psql", "-XqAt", "-F", "\t", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "julius_test"], { input, encoding: "utf-8" });
      const [offers, links, purchases, recordedOffers, recordedPurchases, recentMarkets] = stdout.trim().split("\t").map((value) => JSON.parse(value));
      const lastDay = query.params[0] === "2026-12-18";
      expect(offers).toHaveLength(lastDay ? 3 : 2);
      expect(links).toHaveLength(1);
      expect(purchases).toHaveLength(3);
      if (lastDay) expect(offers).toContainEqual(expect.objectContaining({ market: "Coletor", price: 18, endsOn: "2026-12-18" }));
      expect(recordedOffers).toHaveLength(2);
      expect(recordedOffers[0]).toMatchObject({ condition: "desconhecida", market: "Encarte público sem condição explícita" });
      expect(recordedOffers).toContainEqual(expect.objectContaining({ price: 4.5, market: "Encarte dia 18" }));
      expect(recordedPurchases).toHaveLength(4);
      expect(recentMarkets).toEqual(["Cadastro editado 200", "Cadastro editado 207", "Cadastro editado 208", "Cadastro editado 209"]);
      return { rows: [{ offers, links, purchases, recordedOffers, recordedPurchases, recentMarkets }] };
    });
    const result = await loadRecommendations(new Date("2026-12-19T02:59:59Z"));
    expect(result).toEqual({
      versao: 1, dia: "2026-12-18", mercados: ["Clube comprovado", "Coletor", "Observado hoje"],
      fontesRecentes: ["Cadastro editado 200", "Cadastro editado 207", "Cadastro editado 208", "Cadastro editado 209"],
      itens: [{ produto: "Café Extra Forte Teste 500g", mercado: "Observado hoje", preco: 17, validade: "2026-12-18",
        condicao: "regular", janela: "hoje", motivo: "reposicao", economia: 32, unidade: "500 g" }],
      estimativas:[{ produto: "Feijão Carioca Exemplo B 1 kg", mercado: "Encarte dia 18", preco: 4.5,
        validade: "2026-12-20", janela: "semana", motivo: "historico", unidade: "1 kg" }],
    });
    const nextDay = await loadRecommendations(new Date("2026-12-19T03:00:00Z"));
    expect(nextDay.dia).toBe("2026-12-19");
    expect(nextDay.mercados).toEqual(["Clube comprovado", "Coletor futuro"]);
    expect(nextDay.itens[0]).toMatchObject({ preco: 16, validade: "2026-12-22", janela: "hoje", economia: 36 });
  });
});
