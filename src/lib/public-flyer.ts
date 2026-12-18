const brazilDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric", month: "2-digit", day: "2-digit",
});

export function todayInSaoPaulo(now = new Date()): string {
  const parts = Object.fromEntries(brazilDay.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function civilDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

// Optional provenance, never inferred from the generic `promo` default or a calculated expiry.
export function publicFlyerWindow(item: {
  source?: unknown; publicFlyer?: unknown; promoStart?: unknown;
  promoEnd?: unknown; promoValidUntil?: unknown; validUntil?: unknown;
}): { startsOn: string | null; endsOn: string } | null {
  if (item.source !== "promo" || item.publicFlyer !== true) return null;
  const endsOn = civilDate(item.promoEnd ?? item.promoValidUntil ?? item.validUntil);
  const startsOn = civilDate(item.promoStart);
  if (!endsOn || (item.promoStart != null && !startsOn) || (startsOn && startsOn > endsOn)) return null;
  return { startsOn, endsOn };
}