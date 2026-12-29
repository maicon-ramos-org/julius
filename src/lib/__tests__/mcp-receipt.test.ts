import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/mcp/route";

vi.mock("@/lib/private-access", () => ({ privateApiDenial: async () => null }));
vi.mock("@/db", () => ({ db: {} }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("registro de cupom pelo MCP", () => {
  it("encaminha a embalagem explícita sem inventar os campos ausentes", async () => {
    const forward = vi.fn(async (_url: URL, _options: RequestInit) => Response.json({ success: true }));
    vi.stubGlobal("fetch", forward);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://julius.example.invalid");
    vi.stubEnv("JULIUS_API_KEY", "chave-local-ficticia");
    const receipt = { marketName: "Loja fictícia", total: 28, date: "2026-12-19", items: [
      { productName: "Café Teste tradicional", brand: "Teste", unit: "UN", unitType: "g", unitQuantity: 500,
        quantity: 1, unitPrice: 23, totalPrice: 23 },
      { productName: "Item sem apresentação", unitPrice: 5 },
    ] };
    const res = await POST(new Request("https://julius.example.invalid/api/mcp", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "register_receipt", arguments: receipt } }),
    }));
    expect(res.status).toBe(200);
    expect(await res.json()).toHaveProperty("result.content.0.text");
    expect(forward).toHaveBeenCalledOnce();
    const [url, params] = forward.mock.calls[0];
    expect(url.href).toBe("https://julius.example.invalid/api/receipts");
    expect(params.method).toBe("POST");
    expect(JSON.parse(String(params.body))).toEqual(receipt);
  });
});
