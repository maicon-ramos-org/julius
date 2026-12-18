import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));

describe("cache e enquadramento da página inicial", () => {
  it.each([
    ["HTML", "/", { accept: "text/html" }],
    ["RSC", "/?_rsc=ficticio", { rsc: "1" }],
  ] as const)("mantém %s público no proxy, privado para cache e sem enquadramento", async (_format, path, headers) => {
    const result = await proxy(new NextRequest(`https://julius.example.test${path}`, { headers }));
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(result.headers.get("x-frame-options")).toBe("DENY");
    expect(getSession).not.toHaveBeenCalled();
  });

  it("não modifica a política do encarte embutido no proxy", async () => {
    const result = await proxy(new NextRequest("https://julius.example.test/ofertas/embutido"));
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBeNull();
    expect(result.headers.get("x-frame-options")).toBeNull();
    expect(getSession).not.toHaveBeenCalled();
  });
});
