import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { GET } from "@/app/api/recomendacoes/route";

const { session, load } = vi.hoisted(() => ({ session: vi.fn(), load: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: session } } }));
vi.mock("@/lib/load-recommendations", () => ({ loadRecommendations: load }));

const route = "/api/recomendacoes";
const scopedKey = "somente-recomendacoes-de-teste-0";
const generalKey = "chave-geral-de-teste-com-32-caracteres";
const scoped = { authorization: `Bearer ${scopedKey}` };
const general = { authorization: `Bearer ${generalKey}` };
const cookie = { cookie: "better-auth.session_token=valor-opaco" };
const request = (path = route, headers: Record<string, string> = {}, method = "GET") =>
  new NextRequest(`https://julius.example.test${path}`, { headers: { origin: "https://outra-origem.example.test", ...headers }, method });

function expectPrivate(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("access-control-allow-origin")).toBeNull();
}

describe("fronteira de leitura de recomendações", () => {
  beforeEach(() => {
    vi.stubEnv("JULIUS_RECOMENDACOES_KEY", scopedKey);
    vi.stubEnv("JULIUS_API_KEY", generalKey);
    vi.stubEnv("JULIUS_PRIVATE_USER_IDS", "dono");
    session.mockResolvedValue(null);
    load.mockResolvedValue({ versao: 1, dia: "2026-12-18", mercados: ["A"], itens: [] });
  });
  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it("recusa ausência, chave geral, chave errada, sessão inválida e parâmetros de URL antes da leitura", async () => {
    for (const req of [request(), request(route, general), request(route, { authorization: "Bearer corta" }),
      request(route, cookie), request(`${route}?key=${scopedKey}`)]) {
      expectPrivate(await proxy(req), 401);
      expectPrivate(await GET(req), 401);
    }
    expect(load).not.toHaveBeenCalled();
  });

  it("só reconhece a chave no GET exato, no proxy e no handler", async () => {
    for (const [path, method] of [[route, "HEAD"], [route, "OPTIONS"], [route, "POST"],
      [`${route}/extra`, "GET"], [`${route}/`, "GET"], ["/api/mcp", "GET"], ["/api/receipts", "GET"]]) {
      const req = request(path, scoped, method);
      expectPrivate(await proxy(req), 401);
      expectPrivate(await GET(req), 401);
    }
    expect(load).not.toHaveBeenCalled();
    expect((await proxy(request("/api/receipts", general))).status).toBe(200);
  });

  it("permite chave escopada ou sessão ativa de dono, sem CORS e com no-store", async () => {
    expect(scopedKey).toHaveLength(32);
    expect((await proxy(request(route, scoped))).status).toBe(200);
    const response = await GET(request(route, scoped));
    expectPrivate(response, 200);
    expect(await response.json()).toEqual({ versao: 1, dia: "2026-12-18", mercados: ["A"], itens: [] });
    expect(session).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(1);

    session.mockResolvedValue({ user: { id: "outra-conta" } });
    expectPrivate(await GET(request(route, cookie)), 401);
    session.mockResolvedValue({ user: { id: "dono" } });
    expect((await proxy(request(route, cookie))).status).toBe(200);
    expectPrivate(await GET(request(route, cookie)), 200);
    expect(session).toHaveBeenLastCalledWith(expect.objectContaining({ query: { disableCookieCache: true, disableRefresh: true } }));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("falha fechada com configuração ausente/igual à chave geral ou validação de sessão indisponível", async () => {
    for (const key of ["", generalKey, "x".repeat(31), "x".repeat(32) + " x"]) {
      vi.stubEnv("JULIUS_RECOMENDACOES_KEY", key);
      const usingConfigured = { authorization: `Bearer ${key}` };
      expectPrivate(await proxy(request(route, usingConfigured)), 401);
      expectPrivate(await GET(request(route, usingConfigured)), 401);
    }
    session.mockRejectedValue(new Error("erro fictício de sessão"));
    expectPrivate(await GET(request(route, cookie)), 401);
    expect(load).not.toHaveBeenCalled();
  });

  it("não retorna a exceção da consulta", async () => {
    load.mockRejectedValue(new Error("detalhe privado de teste"));
    const response = await GET(request(route, scoped));
    expectPrivate(response, 500);
    expect(await response.text()).not.toContain("detalhe privado de teste");
  });
});
