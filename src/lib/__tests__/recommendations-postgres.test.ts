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
  it("usa prova vigente no calendário de SP sem fallback, mesmo com TZ e DateStyle diferentes", async () => {
    execute.mockImplementation((statement) => {
      const query = new PgDialect().sqlToQuery(statement);
      const input = `
        BEGIN;
        SET LOCAL TIME ZONE 'Asia/Tokyo';
        SET LOCAL DateStyle TO 'SQL, DMY';
        ${["products", "markets", "needs", "product_needs", "prices", "verified_offers", "receipts", "receipt_items"].map((table) =>
          `CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING CONSTRAINTS);`).join("\n")}
        INSERT INTO products (id, name, brand, category, unit, unit_type, unit_quantity)
          VALUES (200, 'Cadastro editado 250g', 'Outra marca', 'Não café', 'kg', 'g', 250);
        INSERT INTO markets (id, name) SELECT g, 'Cadastro editado ' || g FROM generate_series(200,209) g;
        INSERT INTO needs (id, name, category, keywords, target_price, target_unit, notes, active) VALUES
          (200,'Café descafeinado','Cafés','["café"]',45,'500g','privado',true),
          (201,'Café extra forte','Cafés','[]',40,'500g','privado',false);
        INSERT INTO product_needs (product_id, need_id) VALUES (200,200), (200,201);
        INSERT INTO prices (product_id, market_id, price, public_flyer_ends_on,
          public_flyer_product, public_flyer_market, promo_valid_until, created_at, source)
          VALUES (200,200,9,'2026-12-20','Café Extra Forte Teste 500g','Encarte público sem condição explícita',
            '2026-12-20','2026-12-14','promo'); -- price_type em default 'regular'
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
        INSERT INTO receipts (id, market_id, total, date) VALUES
          (200,200,25,'2026-11-18'), (201,200,25,'2026-11-28'), (202,200,25,'2026-12-08'),
          (203,200,50,'2026-12-17'), (204,200,50,'2026-12-20');
        INSERT INTO receipt_items (receipt_id, product_id, quantity, unit_price, total_price, product_snapshot) VALUES
          (200,200,1,25,25,'{"name":"Café Extra Forte Teste 0,5 kg","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}'),
          (201,200,1,25,25,'{"name":"Café Extra Forte Teste 500 g","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}'),
          (202,200,1,25,25,'{"name":"Café Extra Forte Teste 500g","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}'),
          (203,200,1,50,50,null),
          (204,200,1,50,50,'{"name":"Café Extra Forte Teste 500g","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}');
        PREPARE calc AS ${query.sql};
        EXECUTE calc(${query.params.map((value) => `'${String(value).replaceAll("'", "''")}'`).join(", ")});
        ROLLBACK;
      `;
      const stdout = execFileSync("docker", ["exec", "-i", container, "psql", "-XqAt", "-F", "\t", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "julius_test"], { input, encoding: "utf-8" });
      const [offers, links, purchases] = stdout.trim().split("\t").map((value) => JSON.parse(value));
      const lastDay = query.params[0] === "2026-12-18";
      expect(offers).toHaveLength(lastDay ? 3 : 2);
      expect(links).toHaveLength(1);
      expect(purchases).toHaveLength(3);
      if (lastDay) expect(offers).toContainEqual(expect.objectContaining({ market: "Coletor", price: 18, endsOn: "2026-12-18" }));
      return { rows: [{ offers, links, purchases }] };
    });
    const result = await loadRecommendations(new Date("2026-12-19T02:59:59Z"));
    expect(result).toEqual({
      versao: 1, dia: "2026-12-18", mercados: ["Clube comprovado", "Coletor", "Observado hoje"],
      itens: [{ produto: "Café Extra Forte Teste 500g", mercado: "Observado hoje", preco: 17, validade: "2026-12-18",
        condicao: "regular", janela: "hoje", motivo: "reposicao", economia: 32, unidade: "500 g" }],
    });
    const nextDay = await loadRecommendations(new Date("2026-12-19T03:00:00Z"));
    expect(nextDay.dia).toBe("2026-12-19");
    expect(nextDay.mercados).toEqual(["Clube comprovado", "Coletor futuro"]);
    expect(nextDay.itens[0]).toMatchObject({ preco: 16, validade: "2026-12-22", janela: "hoje", economia: 36 });
  });
});
