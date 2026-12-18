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
  it("só lê comprovação vigente em SP, prioriza snapshots e cruza notas sem vazar dados", async () => {
    execute.mockImplementation((statement) => {
      const query = new PgDialect().sqlToQuery(statement);
      const input = `
        BEGIN;
        SET LOCAL TIME ZONE 'Asia/Tokyo';
        SET LOCAL DateStyle TO 'SQL, DMY';
        INSERT INTO products (id, name, brand, category, unit, unit_type, unit_quantity)
          VALUES (200, 'Café Teste 500g', 'Teste', 'Cafés', 'un', 'g', 500);
        INSERT INTO markets (id, name) SELECT g, 'Cadastro editável ' || g FROM generate_series(200,214) g;
        INSERT INTO needs (id, name, category, keywords, target_price, target_unit, notes, active) VALUES
          (200,'Café','Cafés','["cafÉ"]',25,'500g','privado',true), (201,'Café','Cafés','[]',40,'500g','privado',false);
        INSERT INTO product_needs (product_id, need_id) VALUES (200,200), (200,201);
        INSERT INTO prices (product_id, market_id, price, normalized_price, normalized_unit, price_type,
          public_flyer_starts_on, public_flyer_ends_on, public_flyer_product, public_flyer_market, promo_valid_until, created_at, source) VALUES
          (200,200,16,32,'kg','regular',null,'2026-12-18','Café Teste 500g','Encarte hoje','2026-12-18','2026-12-11','promo'),
          (200,200,22,44,'kg','regular','2026-12-10','2026-12-18','Café Teste 500g','Encarte hoje',null,'2026-12-10','promo'),
          (200,201,8,16,'kg','regular','2026-12-12','2026-12-18','Café Teste 500g','Legado conflitante','2026-12-18','2026-12-17','promo'),
          (200,202,10,20,'kg','regular','2026-12-19','2026-12-21','Café Teste 500g','Futuro','2026-12-21','2026-12-14','promo'),
          (200,203,10,20,'kg','regular','2026-12-12','2026-12-17','Café Teste 500g','Vencido','2026-12-21','2026-12-14','promo'),
          (200,204,11,22,'kg','regular',null,null,null,null,'2026-12-21 13:26:13','2026-12-14 13:26:16','promo'),
          (200,205,12,24,'kg','regular',null,null,null,null,null,'2026-12-14','promo'),
          (200,206,12,24,'kg','bulk',null,'2026-12-21','Café Teste 500g','Atacado','2026-12-21','2026-12-15','promo'),
          (200,207,12,24,'kg','regular',null,null,null,null,'2026-12-21 03:00:00','2026-12-15','promo'),
          (200,208,15,30,'kg','loyalty',null,'2026-12-20','Café Teste 500g','Clube antigo','2026-12-20','2026-12-15','promo'),
          (200,209,13,26,'kg','regular',null,'2026-12-23','Café Teste 500g','Criado no futuro','2026-12-23','2026-12-20','promo'),
          (200,210,30,60,'kg','regular',null,'2026-12-20','Café Teste 500g','Sem oportunidade','2026-12-20','2026-12-15','promo'),
          (200,211,11,22,'kg','regular',null,null,null,null,'2026-12-20','2026-12-14 00:00:03','promo'),
          (200,212,12,24,'kg','regular',null,null,null,null,'2026-12-18','2026-12-15','receipt');
        INSERT INTO prices (product_id, market_id, price, normalized_price, normalized_unit, price_type, verified_offer, created_at)
          SELECT 200, market, price, price * 2, 'kg', condition,
            jsonb_build_object('startsOn', starts, 'endsOn', ends, 'product', 'Café Teste 500g', 'market', label,
              'condition', condition, 'reference', 'fixture-lote-01-p2'), ts::timestamp
          FROM (VALUES
            (201, 18, 'regular', '2026-12-11','2026-12-18','Coletor','2026-12-11 19:00:00'),
            (213, 16, 'loyalty', '2026-12-13','2026-12-20','Clube comprovado','2026-12-13'),
            (214, 12, 'regular', '2026-12-19','2026-12-22','Coletor futuro','2026-12-13')
          ) v(market, price, condition, starts, ends, label, ts);
        INSERT INTO receipts (id, market_id, total, date) VALUES
          (200,200,25,'2026-11-18'), (201,200,25,'2026-11-28'), (202,200,25,'2026-12-08'), (203,200,50,'2026-12-19');
        INSERT INTO receipt_items (receipt_id, product_id, quantity, unit_price, total_price, product_snapshot) VALUES
          (200,200,1,25,25,'{"name":"Café Teste 0,5 kg","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}'),
          (201,200,1,25,25,'{"name":"Café Teste 500 g","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}'),
          (202,200,1,25,25,'{"name":"Café Teste 500g","brand":"Teste","unit":"un","unitType":null,"unitQuantity":null}'),
          (203,200,1,50,50,null);
        PREPARE calc AS ${query.sql};
        EXECUTE calc(${query.params.map((value) => `'${String(value).replaceAll("'", "''")}'`).join(", ")});
        ROLLBACK;
      `;
      const stdout = execFileSync("docker", ["exec", "-i", container, "psql", "-XqAt", "-F", "\t", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "julius_test"], { input, encoding: "utf-8" });
      const [offers, links, purchases] = stdout.trim().split("\t").map((value) => JSON.parse(value));
      const lastDay = query.params[0] === "2026-12-18";
      expect(offers).toHaveLength(4);
      expect(links).toHaveLength(1);
      expect(purchases).toHaveLength(lastDay ? 3 : 4);
      expect(offers).not.toContainEqual(expect.objectContaining({ market: "Legado conflitante" }));
      if (lastDay) expect(offers).toContainEqual(expect.objectContaining({ market: "Coletor", price: 18, endsOn: "2026-12-18" }));
      return { rows: [{ offers, links, purchases }] };
    });
    const result = await loadRecommendations(new Date("2026-12-19T02:59:59Z"));
    expect(result).toEqual({
      versao: 1, dia: "2026-12-18", mercados: ["Clube comprovado", "Coletor", "Encarte hoje", "Sem oportunidade"],
      itens: [{ produto: "Café Teste 500g", mercado: "Encarte hoje", preco: 16, validade: "2026-12-18",
        condicao: "regular", janela: "hoje", motivo: "reposicao", economia: 36, unidade: "500 g" }],
    });
    const nextDay = await loadRecommendations(new Date("2026-12-19T03:00:00Z"));
    expect(nextDay.dia).toBe("2026-12-19");
    expect(nextDay.mercados).toEqual(["Clube comprovado", "Coletor futuro", "Futuro", "Sem oportunidade"]);
    expect(nextDay.itens[0]).toMatchObject({ preco: 10, validade: "2026-12-21", janela: "hoje", economia: 60 });
  });
});