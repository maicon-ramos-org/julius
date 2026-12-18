import { describe, expect, it } from "vitest";
import { rankRecommendations, type Offer, type NeedLink, type Purchase } from "@/lib/recommendations";

const today = "2026-12-18";
const offer = (fields: Partial<Offer> = {}): Offer => ({
  skuId: 1, market: "Mercado A", product: "Café Marca A 500g", brand: "Marca A",
  unit: "un", unitType: "g", unitQuantity: 500,
  price: 20, condition: "regular",
  endsOn: "2026-12-22", ...fields,
});
const need = (fields: Partial<NeedLink> = {}): NeedLink => ({
  skuId: 1, needId: 1, name: "Café", targetPrice: 25, targetUnit: "500g", ...fields,
});
const purchases = (dates = ["2026-11-18", "2026-11-28", "2026-12-08"]): Purchase[] => dates.map((day) => ({
  skuId: 1, day, price: 25, quantity: 1, total: 25,
  snapshot: { name: "Café Marca A 0,5 kg", brand: "Marca A", unit: "un", unitType: null, unitQuantity: null },
}));

describe("ranking pessoal v1", () => {
  it("não preenche com o encarte nem expõe necessidades, compras ou IDs; informa todos os mercados examinados", () => {
    const data = rankRecommendations(today, [offer(), offer({ skuId: 2, market: "Mercado B", product: "Chá 500g" })], [need()], []);
    expect(data).toEqual({ versao: 1, dia: today, mercados: ["Mercado A", "Mercado B"], itens: [{
      produto: "Café Marca A 500g", mercado: "Mercado A", preco: 20,
      validade: "2026-12-22", condicao: "regular", janela: "semana", motivo: "meta", economia: 20, unidade: "500 g",
    }] });
  });

  it("usa pacote idêntico, inclusive g/kg equivalentes, sem ratear a meta; detecta quantidade de outra embalagem", () => {
    expect(rankRecommendations(today, [offer()], [need({ targetUnit: "0,5 kg" })], []).itens).toHaveLength(1);
    for (const targetUnit of ["1kg", "lata", "lata 500g", "2 × 250g", "500g + 10g", null]) {
      expect(rankRecommendations(today, [offer()], [need({ targetUnit })], []).itens).toEqual([]);
    }
    for (const row of [offer({ product: "Café Marca A Pack 2x250g" }), offer({ unitQuantity: 250 }),
      offer({ unit: "kg" }), offer({ unit: "500g + 100g" }), offer({ unitType: null })]) {
      expect(rankRecommendations(today, [row], [need()], purchases()).itens).toEqual([]);
    }
  });

  it("aceita lata de tamanho explicitamente identificado e não infere lata em garrafa", () => {
    const row = offer({ product: "Cerveja lata 350mL", unitType: "mL", unitQuantity: 350 });
    const target = need({ name: "Cerveja", targetUnit: "lata 0,35 L" });
    expect(rankRecommendations(today, [row], [target], []).itens[0]?.unidade).toBe("lata 350 mL");
    expect(rankRecommendations(today, [{ ...row, product: "Cerveja garrafa 350mL" }], [target], []).itens).toEqual([]);
  });

  it("não toma um vínculo fuzzy com produto diferente nem uma promoção de outro SKU por relevância", () => {
    expect(rankRecommendations(today, [offer({ product: "Descafeinado 500g" })], [need()], []).itens).toEqual([]);
    expect(rankRecommendations(today, [offer({ skuId: 2 })], [], purchases()).itens).toEqual([]);
  });

  it("não transfere a meta de outra variante pelo sinônimo genérico", () => {
    const decaf = need({ name: "Café descafeinado" });
    const strong = offer({ product: "Café Extra Forte Marca A 500g" });
    const fuzzy = { ...decaf, keywords: ["café", "descafeinado"] };
    expect(rankRecommendations(today, [strong], [fuzzy], []).itens).toEqual([]);
    expect(rankRecommendations(today, [strong], [need({ name: "Café extra forte" })], []).itens).toHaveLength(1);
  });

  it("interpreta a meta explicitamente genérica de café só como café torrado comum da embalagem pedida", () => {
    const generic = need();
    const known = ["Café Tradicional Marca A", "Café Moído Marca A Ex Forte", "Café Torrado e Moído Marca A Extraforte"];
    for (const product of known) {
      const row = offer({ product: `${product} 500 g` });
      expect(rankRecommendations(today, [row], [generic], []).itens).toHaveLength(1);
      expect(rankRecommendations(today, [row], [{ ...generic, targetUnit: "250 g" }], []).itens).toEqual([]);
      expect(rankRecommendations(today, [row], [{ ...generic, name: "Café descafeinado" }], []).itens).toEqual([]);
      expect(rankRecommendations(today, [row], [{ ...generic, name: "Café+" }], []).itens).toEqual([]);
      expect(rankRecommendations(today, [row], [{ ...generic, name: "Café™" }], []).itens).toEqual([]);
      expect(rankRecommendations(today, [row], [{ ...generic, skuId: 2 }], []).itens).toEqual([]);
    }
    for (const product of ["Café Solúvel Marca A", "Café Tradicional ou Extraforte Marca A", "Café Descafeinado Tradicional Marca A",
      "Café Tradicional com Canela Marca A", "Café em Grãos Extraforte Marca A", "Café Forte Marca A", "Cereal Tradicional Marca A"]) {
      expect(rankRecommendations(today, [offer({ product: `${product} 500 g` })], [generic], []).itens).toEqual([]);
    }
  });

  it("não pesa novamente um mesmo preço explícito no mesmo dia", () => {
    const base = purchases().map((p) => ({ ...p, price: 21, total: 21 }));
    const other = base.map((p) => ({ ...p, price: 35, total: 35 }));
    const unique = rankRecommendations(today, [offer()], [], [...base, ...other]);
    expect(unique.itens[0]?.economia).toBe(29);
    expect(rankRecommendations(today, [offer()], [], [...base, ...other, ...base, ...base])).toEqual(unique);
  });

  it("distingue reposição agora e nesta semana, usando mediana das compras do SKU", () => {
    const now = rankRecommendations(today, [offer()], [], purchases()).itens[0];
    expect(now).toMatchObject({ motivo: "reposicao", janela: "hoje", economia: 20 });
    const soon = rankRecommendations(today, [offer()], [], purchases(["2026-11-19", "2026-12-01", "2026-12-13"])).itens[0];
    expect(soon).toMatchObject({ motivo: "reposicao", janela: "semana" });
    const later = rankRecommendations(today, [offer()], [], purchases(["2026-10-19", "2026-11-17", "2026-12-14"])).itens[0];
    expect(later).toMatchObject({ motivo: "historico", janela: "semana" });
    expect(rankRecommendations(today, [offer()], [], purchases([today, today, today])).itens).toEqual([]);
    expect(rankRecommendations(today, [offer()], [], purchases().map((row) => ({ ...row, quantity: 0.5, total: 12.5 }))).itens).toEqual([]);
    expect(rankRecommendations(today, [offer()], [], purchases().map((row) => ({ ...row, total: 50 }))).itens).toEqual([]);
  });

  it("não inventa marca no histórico quando o catálogo só tem uma apresentação genérica", () => {
    const row = offer({ product: "Café 500g", brand: null });
    expect(rankRecommendations(today, [row], [], purchases()).itens).toEqual([]);
    expect(rankRecommendations(today, [row], [need()], purchases()).itens[0]?.motivo).toBe("meta");
  });

  it("não aceita economia marginal, preço atípico ou valores não finitos, nem usa uma meta inflada sobre compras comprovadas", () => {
    for (const price of [0, -1, Infinity, NaN, 2, 24.75, 25, 40]) {
      expect(rankRecommendations(today, [offer({ price })], [need()], []).itens).toEqual([]);
    }
    expect(rankRecommendations(today, [offer({ price: 23.75 })], [need()], []).itens[0]?.economia).toBe(5);
    expect(rankRecommendations(today, [offer({ price: 26 })], [need({ targetPrice: 45 })], purchases()).itens).toEqual([]);
  });

  it("mantém o regular quando o clube não compensa e explicita o clube quando compensa; nunca promove atacado sem condições", () => {
    const regular = offer();
    const club = offer({ market: "Clube", price: 19.5, condition: "loyalty" });
    const bulk = offer({ market: "Atacado", price: 10, condition: "bulk" });
    expect(rankRecommendations(today, [club, bulk, regular], [need()], []).itens[0]?.condicao).toBe("regular");
    expect(rankRecommendations(today, [regular, { ...club, price: 15 }], [need()], []).itens[0]).toMatchObject({ condicao: "loyalty", mercado: "Clube", economia: 40 });
    expect(rankRecommendations(today, [bulk, offer({ product: "Café Marca A 500g a partir de 6" }),
      offer({ product: "Café Marca A 500g c/6" })], [need()], []).itens).toEqual([]);
  });

  it("compara as lojas antes de escolher, resolve empate deterministicamente e limita alternativas da mesma necessidade", () => {
    const rows = [offer(), offer({ market: "Mercado C", price: 18 }),
      offer({ market: "Mercado B", price: 18 }),
      offer({ skuId: 2, product: "Café Marca B 500g", brand: "Marca B", market: "Mercado D", price: 19 })];
    const targets = [need(), need({ skuId: 2 })];
    const result = rankRecommendations(today, rows, targets, []);
    expect(result.itens.map(({ mercado }) => mercado)).toEqual(["Mercado B"]);
    expect(rankRecommendations(today, rows.reverse(), targets.reverse(), [])).toEqual(result);
  });

  it("nega sabor, substring e categoria conflitante e só admite identidade literal", () => {
    const target = need({ category: "Cafés" });
    for (const product of ["Biscoito sabor Café 500g", "Bombom recheio de café 500g", "Bolo de Café 500g", "Cafeína 500g"]) {
      expect(rankRecommendations(today, [offer({ product, category: "Cafés" })], [target], []).itens).toEqual([]);
    }
    expect(rankRecommendations(today, [offer({ category: "Biscoitos" })], [target], []).itens).toEqual([]);
    expect(rankRecommendations(today, [offer({ product: "Marca A Café 500g", category: "CAFÉS" })], [target], []).itens).toHaveLength(1);
    const exact = need({ category: "Café" });
    expect(rankRecommendations(today, [offer({ product: "Descafeinado sabor Café 500g", category: "Café" })], [exact], []).itens).toEqual([]);
    expect(rankRecommendations(today, [offer({ product: "Premium Café Marca A 500g", category: "Café" })], [exact], []).itens).toEqual([]);
  });

  it("usa a menor das metas compatíveis, mesmo se a expressão mais longa pertencer à mais alta", () => {
    const cheap = need({ needId: 3, targetPrice: 22, targetUnit: "0,5 kg" });
    const high = need({ needId: 4, name: "Café Marca A", targetPrice: 40 });
    const incompatible = need({ needId: 5, targetPrice: 12, targetUnit: "1 kg" });
    expect(rankRecommendations(today, [offer()], [high, incompatible, cheap], []).itens[0]).toMatchObject({ economia: 9 });
    expect(rankRecommendations(today, [offer()], [high, { ...cheap, targetPrice: 20 }], []).itens).toEqual([]);
  });

  it("recusa preço comprado com marca/título/unidade de outro produto, mesmo sob o mesmo ID", () => {
    const snapshot = purchases()[0].snapshot!;
    for (const line of [
      { ...snapshot, name: "Café Marca B 500g", brand: "Marca B" },
      { ...snapshot, name: "Café Marca A 250g" },
      { ...snapshot, name: "Café Extra Forte Marca A 500g" },
      { ...snapshot, unit: "kg" },
      { ...snapshot, brand: "Marca B" },
      { ...snapshot, unitType: "g", unitQuantity: 250 },
    ]) {
      expect(rankRecommendations(today, [offer()], [], purchases().map((p) => ({ ...p, snapshot: line }))).itens).toEqual([]);
    }
    expect(rankRecommendations(today, [offer({ product: "Café Marca A" })], [], purchases()).itens[0]?.economia).toBe(20);
    expect(rankRecommendations(today, [offer({ brand: "Outra Marca" })], [], purchases()).itens).toEqual([]);
    expect(rankRecommendations(today, [offer()], [], purchases().map((p) => ({ ...p, day: "2026-11-31" }))).itens).toEqual([]);
  });

  it("ignora notas sem snapshot tanto no preço quanto na cadência", () => {
    const legacy = purchases().map((p) => ({ ...p, snapshot: null, price: 80, total: 80 }));
    expect(rankRecommendations(today, [offer()], [], legacy).itens).toEqual([]);
    expect(rankRecommendations(today, [offer()], [need()], legacy).itens[0]).toMatchObject({ motivo: "meta", janela: "semana", economia: 20 });
  });

  it("nunca ranqueia oferta vinculada a quantidade, ainda que esteja rotulada como regular", () => {
    for (const restriction of ["2 por R$ 20", "2 un por 20", "2/R$20", "2×R$10", "leve 2, pague 1", "mínimo de 3", "segunda unidade", "para 3 ou mais", "cada na compra mínima de 3"]) {
      expect(rankRecommendations(today, [offer({ product: `Café Marca A 500g - ${restriction}` }),
        offer({ unit: restriction })], [need()], []).itens).toEqual([]);
    }
  });

  it("vencimento hoje nem reposição menos urgente derrubam uma alternativa vigente mais barata", () => {
    const expiring = offer({ market: "Mais caro", endsOn: today });
    const cheaper = offer({ market: "Mais barato", price: 19.8 });
    expect(rankRecommendations(today, [expiring, cheaper], [need()], []).itens[0]).toMatchObject({ mercado: "Mais barato", janela: "semana" });
    expect(rankRecommendations(today, [expiring, cheaper], [need()], purchases()).itens[0]).toMatchObject({ mercado: "Mais barato", janela: "hoje", motivo: "reposicao" });
    const differentSku = { ...cheaper, skuId: 2, product: "Café Marca B 500g", brand: "Marca B" };
    expect(rankRecommendations(today, [expiring, differentSku], [need(), need({ skuId: 2 })], purchases()).itens[0]).toMatchObject({ mercado: "Mais barato", janela: "semana" });
    const sharedTargets = [need({ targetPrice: 45 }), need({ skuId: 2, targetPrice: 45 }), need({ skuId: 2, needId: 2, targetPrice: 21 })];
    expect(rankRecommendations(today, [expiring, differentSku], sharedTargets, []).itens.map((item) => item.mercado)).toEqual(["Mais barato"]);
  });

  it("prioriza hoje, aceita o último dia inclusivo e corta só depois de ranquear até 25", () => {
    const rows = Array.from({ length: 28 }, (_, i) => offer({ skuId: i, product: `Item ${i} 500g`,
      price: 20 - i / 10, endsOn: i === 0 ? today : "2026-12-22" }));
    const targets = rows.map(({ skuId }) => need({ skuId, needId: skuId, name: `Item ${skuId}` }));
    const sameSkuAcrossStores = offer({ skuId: 0, product: "Item 0 500g", market: "Duplicado", endsOn: "2026-12-17" });
    const result = rankRecommendations(today, [sameSkuAcrossStores, ...rows], targets, []);
    expect(result.itens).toHaveLength(25);
    expect(result.itens[0]).toMatchObject({ produto: "Item 0 500g", janela: "hoje" });
    expect(result.itens[1]?.produto).toBe("Item 27 500g");
    expect(result.mercados).not.toContain("Duplicado");
  });
});
