import { describe, expect, it } from "vitest";
import { publicFlyerWindow, todayInSaoPaulo } from "../public-flyer";

describe("encartes públicos", () => {
  const valido = { source: "promo", publicFlyer: true, promoValidUntil: "2028-02-29" };

  it("aceita apenas encartes declarados com data civil explícita", () => {
    expect(publicFlyerWindow(valido)).toEqual({ startsOn: null, endsOn: "2028-02-29" });
    expect(publicFlyerWindow({ ...valido, promoStart: "2028-02-28" })).toEqual({ startsOn: "2028-02-28", endsOn: "2028-02-29" });
    expect(publicFlyerWindow({ ...valido, promoValidUntil: undefined, promoEnd: "2028-02-29" })?.endsOn).toBe("2028-02-29");
    expect(publicFlyerWindow({ ...valido, promoValidUntil: undefined, validUntil: "2028-02-29" })?.endsOn).toBe("2028-02-29");
  });

  it("exclui notas, ofertas não autorizadas, prazos estimados e datas inválidas", () => {
    for (const overrides of [
      { source: "receipt" }, { source: undefined }, { publicFlyer: undefined }, { publicFlyer: "true" },
      { promoValidUntil: undefined }, { promoValidUntil: "2027-02-29" }, { promoValidUntil: "2028-02-29T00:00:00Z" },
      { promoEnd: "inválido" }, { promoStart: "2028-02-30" }, { promoStart: "2028-03-01" },
    ]) expect(publicFlyerWindow({ ...valido, ...overrides })).toBeNull();
  });

  it("vira a data só à meia-noite de São Paulo", () => {
    expect(todayInSaoPaulo(new Date("2026-12-19T02:59:59Z"))).toBe("2026-12-18");
    expect(todayInSaoPaulo(new Date("2026-12-19T03:00:00Z"))).toBe("2026-12-19");
  });
});