const base = "https://julius.invalid";

export function loginDestination(requested: string | null): string {
  if (requested?.startsWith("/") && !requested.startsWith("//")) {
    try {
      const url = new URL(requested, base);
      if (url.origin === base && !url.pathname.startsWith("//") && url.pathname !== "/" && url.pathname !== "/login") {
        return url.pathname + url.search + url.hash;
      }
    } catch {
      // Uma referência inválida nunca altera o destino padrão.
    }
  }
  return "/painel";
}