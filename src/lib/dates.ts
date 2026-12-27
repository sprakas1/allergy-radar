const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
}

export function formatIsoDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

export function todayUtcIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function weekdayUtc(iso: string): string {
  return parseIsoDate(iso).toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
}

export function calendarDaysBetween(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso).getTime();
  const b = parseIsoDate(toIso).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function localDate(timezone?: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      year: "numeric", month: "2-digit", day: "2-digit", timeZone: timezone,
    }).format(now);
  } catch {
    return todayUtcIso(now);
  }
}

export function freshnessNote(countedOn: string, today = todayUtcIso()): string {
  const days = calendarDaysBetween(countedOn, today);
  const date = formatIsoDate(countedOn);
  return days > 1 ? `Last measured ${date} (${days} days old)` : `Last measured ${date}`;
}

export function isLikelyWeekendGap(countedOn: string, today = todayUtcIso()): boolean {
  const days = calendarDaysBetween(countedOn, today);
  const todayDow = parseIsoDate(today).getUTCDay();
  return days >= 1 && days <= 2 && (todayDow === 0 || todayDow === 6);
}
