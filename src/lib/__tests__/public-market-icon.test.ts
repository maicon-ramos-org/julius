import { expect, it } from "vitest";
import { publicMarketIcon } from "../public-market-icon";

it("mostra o ícone local do Tenda e as marcas de texto dos demais mercados", () => {
  expect(publicMarketIcon("Tenda Atacado — Hortolândia").src).toBe("/mercados/tenda.png");
  expect(publicMarketIcon("ATACADÃO Hortolândia").mark).toBe("A");
  expect(publicMarketIcon("Morete Loja 3").mark).toBe("M");
  expect(publicMarketIcon("Mercado local").mark).toBe("M");
  expect(publicMarketIcon("Outrotenda").src).toBeUndefined();
});