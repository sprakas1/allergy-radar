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

export function freshnessNote(countedOn: string, today = todayUtcIso()): string {
  const days = calendarDaysBetween(countedOn, today);
  const when = `${weekdayUtc(countedOn)} ${formatIsoDate(countedOn)}`;
  if (days === 0) return `Counted today (${when}).`;
  if (days === 1) return `Yesterday's count (${when}) — NAB stations often skip weekends.`;
  if (days > 1) {
    return `Most recent count is ${days} days old (${when}). This is a physical trap reading, not today's modeled guess.`;
  }
  return `Count dated ${when}.`;
}

export function isLikelyWeekendGap(countedOn: string, today = todayUtcIso()): boolean {
  const days = calendarDaysBetween(countedOn, today);
  const todayDow = parseIsoDate(today).getUTCDay();
  return days >= 1 && days <= 2 && (todayDow === 0 || todayDow === 6);
}
