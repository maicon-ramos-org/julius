import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const session = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: session } } }));

describe("acesso ao painel privado", () => {
  beforeEach(() => {
    vi.stubEnv("JULIUS_PRIVATE_USER_IDS", "pessoa-autorizada");
    vi.stubEnv("JULIUS_API_KEY", "credencial-ficticia-do-teste");
  });
  afterEach(() => {
    session.mockReset();
    vi.unstubAllEnvs();
  });

  const request = (path: string, headers: Record<string, string> = {}) =>
    new NextRequest(`https://julius.example.test${path}`, { headers });
  const browser = { cookie: "__Secure-better-auth.session_token=valor-opaco-de-teste" };

  it("não confunde um cookie com uma sessão válida", async () => {
    session.mockResolvedValue(null);
    expect((await proxy(request("/api/receipts", browser))).status).toBe(401);
    expect((await proxy(request("/painel", browser))).status).toBe(307);
  });

  it("requer conta da lista e conferência da sessão no banco", async () => {
    session.mockResolvedValue({ user: { id: "outra-conta" } });
    expect((await proxy(request("/api/needs", browser))).status).toBe(401);
    session.mockResolvedValue({ user: { id: "pessoa-autorizada" } });
    expect((await proxy(request("/api/needs", browser))).status).toBe(200);
    expect(session).toHaveBeenLastCalledWith(expect.objectContaining({ query: { disableCookieCache: true, disableRefresh: true } }));
  });

  it("mantém a integração de serviço e as rotas públicas sem consultar sessão", async () => {
    expect((await proxy(request("/api/prices", { authorization: "Bearer credencial-ficticia-do-teste" }))).status).toBe(200);
    expect((await proxy(request("/"))).status).toBe(200);
    expect((await proxy(request("/ofertas/embutido"))).status).toBe(200);
    expect(session).not.toHaveBeenCalled();
  });
});