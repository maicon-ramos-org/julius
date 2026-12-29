import { describe, expect, it } from "vitest";
import { rankRecordedRecommendations, type RecordedOffer, type RecordedPurchase } from "@/lib/recommendations-recorded";

const day = "2026-12-19";
const offer = (overrides: Partial<RecordedOffer> = {}): RecordedOffer => ({
  skuId: 10, product: "Arroz branco Select pacote 5 kg", brand: null, category: null,
  market: "Morete", unit: null, unitType: null, unitQuantity: null, price: "19.90",
  condition: "desconhecida", endsOn: "2026-12-21", ...overrides,
});
const purchase = (date: string, overrides: Partial<RecordedPurchase> = {}): RecordedPurchase => ({
  skuId: 10, day: date, quantity: "2", price: "25.00", total: "50.00",
  product: "Arroz branco Select pacote 5 kg", brand: "Select", unit: "un", unitType: null, unitQuantity: null, ...overrides,
});
const past = [purchase("2026-10-19"), purchase("2026-11-19")];

describe("recomendações privadas com preços registrados", () => {
  it("usa compras reais comparáveis e escolhe a melhor oferta entre mercados", () => {
    const result = rankRecordedRecommendations(day, [offer({ market: "Atacadão", price: "17.90", endsOn: day }), offer()], [], past, []);
    expect(result).toMatchObject([{ produto: "Arroz branco Select pacote 5 kg", mercado: "Atacadão", preco: 17.9, janela: "hoje" }]);
    expect(result[0]).not.toHaveProperty("condicao");
    expect(result[0]).not.toHaveProperty("economia");
    expect(JSON.stringify(result)).not.toMatch(/registeredOn|unitPrice|skuId|targetPrice/);
  });
  it("não usa histórico de outra apresentação, sem dados originais ou linha inconsistente", () => {
    for (const purchases of [
      past.map(p => ({...p, product: "Arroz branco Select pacote 1 kg"})),
      past.map(p => ({...p, brand:null,unit:null})),
      past.map(p => ({...p, total: "25.00"})),
      past.map(p => ({...p, quantity: "0.5", total: "12.50"})),
    ]) expect(rankRecordedRecommendations(day, [offer()], [], purchases, [])).toEqual([]);
  });
  it("não equipara marcas ou embalagens distintas só pelo tipo e peso", () => {
    const spot = offer({skuId:80,product:"Feijão Carioca Camil 1 kg",price:"5.00"});
    const actual = purchase("2026-11-30",{skuId:81,product:"Feijao Kicaldo Carioca 1kg",brand:"Kicaldo",price:8,total:16});
    expect(rankRecordedRecommendations(day,[spot],[],[actual],[])).toEqual([]);
    const sameLabel = { ...spot, product: "Feijão Kicaldo Carioca 1 kg" };
    expect(rankRecordedRecommendations(day,[sameLabel],[],[actual],[])).toMatchObject([{produto:sameLabel.product,preco:5,motivo:"historico"}]);
    expect(rankRecordedRecommendations(day,[{...sameLabel,brand:"Camil"}],[],[actual],[])).toEqual([]);
    const generic = { product: "Feijão Carioca 1 kg" };
    expect(rankRecordedRecommendations(day,[{...spot,...generic}],[],[{...actual,...generic}],[])).toEqual([]);
    for (const product of ["Feijão Preto Camil 1 kg","Feijão Carioca Cozido Camil 1 kg","Feijão Carioca Camil 500 g","Feijão Carioca ou Preto Camil 1 kg"]) {
      expect(rankRecordedRecommendations(day,[{...spot,product}],[],[actual],[])).toEqual([]);
    }
  });
  it("não compara café tradicional comum com outra variante de mesmo peso", () => {
    const actual = purchase("2026-11-19", {skuId:91,product:"Café Tradicional Marca A 500 g",brand:"Marca A",price:30,total:60});
    for (const product of ["Café Tradicional Marca B sabor baunilha 500 g", "Café Tradicional Marca A com canela 500 g", "Café Tradicional Marca A torra escura 500 g"]) {
      for (const skuId of [91, 92]) {
        expect(rankRecordedRecommendations(day,[offer({skuId,product,price:20})],[],[actual],[])).toEqual([]);
      }
    }
  });
  it("não junta pedaços separados pela medida para comprovar a marca no encarte", () => {
    const product = "Café Bela 500 g Vista";
    const actual = purchase("2026-11-19", { product, brand: "Bela Vista", price: 30, total: 60 });
    expect(rankRecordedRecommendations(day, [offer({ product, price: 20 })], [], [actual], [])).toEqual([]);
  });
  it("não usa o número da medida como parte da marca, mas aceita números realmente escritos na marca", () => {
    for (const product of ["Café Vita 500 g", "Café Vita 500g", "Café Vita 500 G"]) {
      const actual = purchase("2026-11-19", { product, brand: "Vita 500", price: 30, total: 60 });
      expect(rankRecordedRecommendations(day, [offer({ product, price: 20 })], [], [actual], [])).toEqual([]);
    }
    const product = "Café Vita 500 tradicional 500 g";
    const actual = purchase("2026-11-19", { product, brand: "Vita 500", price: 30, total: 60 });
    expect(rankRecordedRecommendations(day, [offer({ product, price: 20 })], [], [actual], [])).toHaveLength(1);
  });
  it("compara nomes e medidas equivalentes entre cadastros, sem rearranjar os qualificadores", () => {
    const spot=offer({skuId:90,product:"Sabonete Dove Neutro 90 g"});
    const actual=purchase("2026-11-19",{skuId:91,product:"Sabonete Dove Neutro 0,09 kg",brand:"Dove"});
    expect(rankRecordedRecommendations(day,[spot],[],[actual],[])).toHaveLength(1);
    expect(rankRecordedRecommendations(day,[spot],[],[{...actual,product:"Sabonete Dove Lavanda 90 g"}],[])).toEqual([]);
    const leite = purchase("2026-11-19", {product:"Leite Marca A zero açúcar com lactose 1 L",brand:"Marca A"});
    expect(rankRecordedRecommendations(day,[offer({product:"Leite Marca A zero lactose com açúcar 1 L"})],[],[leite],[])).toEqual([]);
  });
  it("rejeita pacote ambíguo, quantidade promocional, vencidos, preço inflado e compra recente sem boa economia", () => {
    for (const row of [offer({product:"Arroz Select"}), offer({product:"Arroz branco Select pacote 5 kg leve 3"}), offer({endsOn:"2026-12-18"}), offer({price:"28.00"})]) {
      expect(rankRecordedRecommendations(day, [row], [], past, [])).toEqual([]);
    }
    expect(rankRecordedRecommendations(day, [offer({price:"23.00"})], [], [...past,purchase(day)], [])).toEqual([]);
  });
  it("avalia oferta comprovada com histórico comparável sem tratar a estimativa como preço comprovado", () => {
    const rows = rankRecordedRecommendations(day, [offer({condition:"regular"})], [], past, []);
    expect(rows).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty("condicao");
    expect(rankRecordedRecommendations(day, [offer()], [], past, [{produto:offer().product, mercado:"Tenda", validade:day, preco:19, condicao:"regular", janela:"hoje", motivo:"meta", unidade:"pacote 5 kg"}])).toEqual([]);
  });
  it("considera uma compra recente apenas com desconto maior; ajuste estimado não aumenta meta explícita", () => {
    expect(rankRecordedRecommendations(day,[offer({price:"20.00"})],[],[purchase("2026-11-19")],[])).toHaveLength(1);
    expect(rankRecordedRecommendations(day,[offer({price:"23.00"})],[],[purchase("2026-11-19")],[])).toEqual([]);
    const meta = {skuId:10,needId:4,name:offer().product,category:null,targetUnit:"5 kg",targetPrice:21};
    expect(rankRecordedRecommendations(day,[offer({price:"20.00"})],[meta],past,[])).toEqual([]);
  });
});
