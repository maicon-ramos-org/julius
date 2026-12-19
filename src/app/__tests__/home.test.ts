import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home, { dynamic } from "@/app/page";
import type { EstimatedRecommendation, Recommendations } from "@/lib/recommendations";

const { headers, getSession, loadRecommendations, loadPublicOffers } = vi.hoisted(() => ({
  headers: vi.fn(),
  getSession: vi.fn(),
  loadRecommendations: vi.fn(),
  loadPublicOffers: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));
vi.mock("@/lib/load-recommendations", () => ({ loadRecommendations }));
vi.mock("@/lib/public-offers", () => ({ loadPublicOffers }));

const cookie = "better-auth.session_token=sessao-ficticia-opaca";
const scopedKey = "somente-recomendacoes-de-teste-0";
const generalKey = "chave-geral-ficticia-para-os-testes";
const publicProduct = "Produto público fictício";
const personal: Recommendations = {
  versao: 1,
  dia: "2026-12-18",
  mercados: ["Loja Centro", "Loja Bairro", "Loja examinada sem seleção"],
  fontesRecentes: ["Loja Centro", "Loja Bairro", "Loja com coleta recente"],
  itens: [
    { produto: "Café fictício", preco: 18.90, unidade: "500 g", mercado: "Loja Centro", validade: "2026-12-18", condicao: "regular", janela: "hoje", motivo: "reposicao" },
    { produto: "Arroz fictício", preco: 17.50, unidade: "1 kg", mercado: "Loja Bairro", validade: "2026-12-21", condicao: "loyalty", janela: "semana", motivo: "meta" },
  ],
};
const estimates: EstimatedRecommendation[] = [
  { produto: "Leite fictício", preco: 5.25, unidade: "1 L", mercado: "Loja Centro", validade: "2026-12-18", janela: "hoje", motivo: "reposicao" },
  { produto: "Feijão fictício", preco: 6.30, unidade: "1 kg", mercado: "Loja Bairro", validade: "2026-12-21", janela: "semana", motivo: "historico" },
];
const estimateLabel = "Confira o preço por embalagem e as condições na loja";

async function renderHome(requestHeaders: Record<string, string> = {}) {
  headers.mockResolvedValue(new Headers(requestHeaders));
  const stream = await renderToReadableStream(createElement(Home));
  return new Response(stream).text();
}

describe("recomendações privadas na página inicial", () => {
  beforeEach(() => {
    vi.stubEnv("JULIUS_PRIVATE_USER_IDS", "dono");
    vi.stubEnv("JULIUS_RECOMENDACOES_KEY", scopedKey);
    vi.stubEnv("JULIUS_API_KEY", generalKey);
    getSession.mockResolvedValue({ user: { id: "dono" } });
    loadRecommendations.mockResolvedValue(personal);
    loadPublicOffers.mockResolvedValue([
      { product: publicProduct, market: "Loja Pública", price: "3.25", endsOn: "2026-12-19", type: "regular" },
    ]);
  });

  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([
    ["anônimo", {}],
    ["chave servidor-a-servidor de recomendações", { authorization: `Bearer ${scopedKey}` }],
    ["chave geral do serviço", { authorization: `Bearer ${generalKey}` }],
  ] as const)("preserva a vitrine aberta para %s, sem consultar recomendações", async (_label, requestHeaders) => {
    loadRecommendations.mockResolvedValue({ ...personal, estimativas: estimates });
    const html = await renderHome(requestHeaders);
    expect(html).toContain("Ofertas de hoje");
    expect(html).toContain("Entrar");
    expect(html).toContain(publicProduct);
    expect(html).not.toMatch(/O que comprar|Café fictício|Leite fictício|<details/);
    expect(getSession).not.toHaveBeenCalled();
    expect(loadRecommendations).not.toHaveBeenCalled();
  });

  it.each([null, { user: { id: "outra-conta" } }])("não lê recomendações para sessão recusada (%j)", async (session) => {
    getSession.mockResolvedValue(session);
    loadRecommendations.mockResolvedValue({ ...personal, estimativas: estimates });
    const html = await renderHome({ cookie, authorization: `Bearer ${scopedKey}` });
    expect(getSession).toHaveBeenCalledOnce();
    expect(html).toContain(publicProduct);
    expect(html).not.toMatch(/O que comprar|Café fictício|Leite fictício|<details/);
    expect(loadRecommendations).not.toHaveBeenCalled();
  });

  it("falha fechado se a sessão não puder ser validada", async () => {
    getSession.mockRejectedValue(new Error("falha fictícia de autenticação"));
    const html = await renderHome({ cookie });
    expect(html).toContain(publicProduct);
    expect(html).not.toMatch(/O que comprar|Café fictício|falha fictícia/);
    expect(loadRecommendations).not.toHaveBeenCalled();
  });

  it("mostra a seleção do dono agrupada antes do encarte fechado e não serializa credenciais", async () => {
    const html = await renderHome({ cookie, authorization: `Bearer ${scopedKey}` });
    const [recommendations, flyer] = html.split(/<details[^>]*>/);
    expect(dynamic).toBe("force-dynamic");
    expect(getSession).toHaveBeenCalledWith({
      headers: expect.any(Headers),
      query: { disableCookieCache: true, disableRefresh: true },
    });
    expect(getSession.mock.calls[0][0].headers.get("cookie")).toBe(cookie);
    expect(getSession.mock.calls[0][0].headers.has("authorization")).toBe(false);
    expect(loadRecommendations.mock.calls).toEqual([[]]);
    expect(recommendations).toMatch(/O que comprar[\s\S]*Prioridade hoje[\s\S]*Café fictício[\s\S]*Para esta semana[\s\S]*Arroz fictício/);
    for (const label of ["18,90", "17,50", "500 g", "1 kg", "Loja Centro", "Loja Bairro", "Preço regular", "Preço de clube", "Reposição próxima", "Abaixo da meta"]) {
      expect(recommendations).toContain(label);
    }
    expect(recommendations).toMatch(/<time[^>]+datetime="2026-12-18"[^>]*>[^<]*18\/12\/2026/i);
    expect(recommendations).not.toContain(publicProduct);
    expect(html).toMatch(/<details(?![^>]*\bopen(?:=|\s|>))[^>]*>/);
    expect(flyer).toContain(publicProduct);
    expect(recommendations).toMatch(/Coleta registrada nos últimos 7 dias:[\s\S]*Loja com coleta recente/);
    expect(flyer).not.toContain("Loja com coleta recente");
    for (const privateValue of [cookie, "sessao-ficticia-opaca", scopedKey]) {
      expect(html).not.toContain(privateValue);
    }
  });

  it("separa estimativas privadas de hoje e da semana sem atribuir condição comercial", async () => {
    loadRecommendations.mockResolvedValue({ ...personal, estimativas: estimates });
    const html = await renderHome({ cookie });
    const [privateArea, flyer] = html.split(/<details[^>]*>/);
    const [confirmed, estimated] = privateArea.split("Estimativas de compra");
    expect(confirmed).toMatch(/Prioridade hoje[\s\S]*Café fictício[\s\S]*Preço regular[\s\S]*Para esta semana[\s\S]*Arroz fictício[\s\S]*Preço de clube/);
    expect(confirmed).not.toMatch(/Leite fictício|Feijão fictício/);
    expect(estimated).toBeDefined();
    expect(estimated).toMatch(/Prioridade hoje[\s\S]*Leite fictício[\s\S]*Para esta semana[\s\S]*Feijão fictício/);
    expect(estimated.match(/Confira o preço por embalagem e as condições na loja/g)).toHaveLength(2);
    expect(estimated).not.toMatch(/Preço regular|Preço de clube|Café fictício|Arroz fictício/);
    for (const label of ["5,25", "6,30", "1 L", "1 kg", "Loja Centro", "Loja Bairro", "Validade registrada:", "Pode valer a pena se o preço por embalagem for confirmado"]) {
      expect(estimated).toContain(label);
    }
    expect(privateArea).not.toContain(publicProduct);
    expect(flyer).toContain(publicProduct);
    expect(flyer).not.toContain(estimateLabel);
    expect(loadPublicOffers).toHaveBeenCalledOnce();
  });

  it("mostra estimativas sem dizer que a lista está vazia", async () => {
    loadRecommendations.mockResolvedValue({ ...personal, itens: [], estimativas: estimates });
    const html = await renderHome({ cookie });
    expect(html).toMatch(/Estimativas de compra[\s\S]*Leite fictício/);
    expect(html).not.toContain("Nenhuma recomendação agora");
    expect(html).not.toContain("Não foi possível carregar suas recomendações");
  });

  it("não muda o HTML quando a lista de estimativas está vazia ou ausente", async () => {
    const withoutEstimates = await renderHome({ cookie });
    loadRecommendations.mockResolvedValue({ ...personal, estimativas: [] });
    expect(await renderHome({ cookie })).toBe(withoutEstimates);
    expect(withoutEstimates).not.toContain("Estimativas de compra");
  });

  it.each([
    { state: "vazio", message: "Nenhuma recomendação agora", absent: "Não foi possível carregar suas recomendações" },
    { state: "erro", message: "Não foi possível carregar suas recomendações", absent: "Nenhuma recomendação agora" },
  ])("distingue $state da outra situação sem usar o encarte como fallback", async ({ state, message, absent }) => {
    const errorDetail = "erro privado fictício com dados internos";
    if (state === "erro") loadRecommendations.mockRejectedValue(new Error(errorDetail));
    else loadRecommendations.mockResolvedValue({ ...personal, itens: [] });
    const html = await renderHome({ cookie });
    const [recommendations, flyer] = html.split(/<details[^>]*>/);
    expect(recommendations).toContain("O que comprar");
    expect(recommendations).toContain(message);
    expect(recommendations).not.toContain(absent);
    expect(recommendations).not.toContain(publicProduct);
    expect(recommendations).not.toMatch(/Prioridade hoje|Para esta semana/);
    expect(recommendations).not.toContain(estimateLabel);
    expect(html).not.toContain(errorDetail);
    expect(flyer).toContain(publicProduct);
  });
});
