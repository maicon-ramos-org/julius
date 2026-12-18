import { expect, it } from "vitest";
import { loginDestination } from "../login-destination";

it("mantém os destinos locais e usa o painel como padrão", () => {
  expect(loginDestination("/produtos?ordem=nome#lista")).toBe("/produtos?ordem=nome#lista");
  for (const url of [null, "/", "/login", "https://outro.test/", "//outro.test/", "/\\outro.test/", "/\t/outro.test/", "/.//outro.test/"]) {
    expect(loginDestination(url)).toBe("/painel");
  }
});