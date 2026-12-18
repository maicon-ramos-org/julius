const normalize = (market: string) => market.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

export function publicMarketIcon(market: string): { src?: string; mark?: string; tone: string } {
  const name = normalize(market);
  if (/\btenda\b/.test(name)) return { src: "/mercados/tenda.png", tone: "bg-slate-900" };
  if (/\batacadao\b/.test(name)) return { mark: "A", tone: "bg-orange-100 text-orange-950" };
  if (/\bmorete\b/.test(name)) return { mark: "M", tone: "bg-blue-100 text-blue-950" };
  return { mark: Array.from(market.trim())[0]?.toLocaleUpperCase("pt-BR") || "•", tone: "bg-slate-100 text-slate-800" };
}