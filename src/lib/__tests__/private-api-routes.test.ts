import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));
vi.mock("@/db", () => ({ db: new Proxy({}, {
  get() { throw new Error("Uma chamada não autorizada não pode acessar o banco"); },
}) }));

type Handler = (req: NextRequest, context: {params: Promise<Record<string, string>>}) => Promise<Response>;
const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"] as const;
const privateRoutes = import.meta.glob<Partial<Record<typeof methods[number], Handler>>>([
  "../../app/api/**/route.ts",
  "!../../app/api/auth/**",
], { eager: true });
const handlers = Object.entries(privateRoutes).flatMap(([path, route]) =>
  methods.flatMap((method) => {
    const handle = route[method];
    return handle ? [{ path, method, handle }] : [];
  }));

describe("autorização na entrada de cada operação privada, sem depender do proxy", () => {
  beforeEach(() => {
    vi.stubEnv("JULIUS_PRIVATE_USER_IDS", "dono-de-teste");
    vi.stubEnv("JULIUS_API_KEY", "");
    getSession.mockResolvedValue({ user: { id: "outra-conta" } });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    getSession.mockReset();
  });

  it("inclui as rotas aninhadas e todas as operações existentes", () => {
    expect(Object.keys(privateRoutes)).toHaveLength(17);
    expect(handlers).toHaveLength(37);
  });

  it.each(handlers)("$method $path recusa conta sem permissão", async ({ method, handle, path }) => {
    const pathname = path.replace("../../app", "").replace("/route.ts", "").replace(/\[[^\]]+\]/g, "1");
    const request = new NextRequest(`https://julius.example.test${pathname}`, {
      method,
      headers: { cookie: "better-auth.session_token=sessao-opaca-de-teste" },
    });
    const response = await handle(request, { params: Promise.resolve({ id: "1", productId: "1" }) });
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(getSession).toHaveBeenCalledOnce();
  });
});