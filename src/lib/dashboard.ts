import { ALLERGEN_BY_ID } from "./allergens.ts";
import { SEVERITY_RANK } from "./severity.ts";
import { calculateWindRisk } from "./wind-risk.ts";
import type {
  AllergyProfile,
  DashboardRow,
  GoogleDayForecast,
  StationSnapshot,
  WeatherSnapshot,
  WindRisk,
} from "./types.ts";

export function buildDashboardRows(
  profile: AllergyProfile,
  snapshot: StationSnapshot | null,
  forecast?: GoogleDayForecast[] | null,
): DashboardRow[] {
  const todayForecast = forecast?.[0];
  const rows: DashboardRow[] = [];
  for (const sel of profile.allergens) {
    const allergen = ALLERGEN_BY_ID[sel.id];
    if (!allergen) continue;
    if (allergen.indoor) {
      rows.push({
        allergen,
        sensitivity: sel.sensitivity,
        bucket: "indoor",
        count: null,
        severity: "none",
        familyMatch: false,
        matchNote: allergen.notes,
        forecast: null,
      });
      continue;
    }
    const hits = (snapshot?.counts ?? []).filter((c) => c.canonicalId === sel.id);
    const best = hits.reduce<(typeof hits)[0] | undefined>((acc, row) => {
      if (!acc) return row;
      return row.count > acc.count ? row : acc;
    }, undefined);
    const count = best?.count ?? 0;
    rows.push({
      allergen,
      sensitivity: sel.sensitivity,
      bucket: count > 0 ? "active-outdoor" : "out-of-season",
      count,
      severity: best?.severity ?? "none",
      nabName: best?.nabName,
      familyMatch: best?.familyMatch ?? false,
      matchNote: best?.matchNote ?? allergen.notes,
      forecast: todayForecast?.plants.find((p) => p.canonicalId === sel.id) ?? null,
    });
  }
  const bucketRank = { "active-outdoor": 0, indoor: 1, "out-of-season": 2 } as const;
  return rows.sort((a, b) => {
    if (bucketRank[a.bucket] !== bucketRank[b.bucket]) {
      return bucketRank[a.bucket] - bucketRank[b.bucket];
    }
    const sev = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sev !== 0) return sev;
    return (b.count ?? 0) - (a.count ?? 0);
  });
}

export function windRiskFor(
  weather: WeatherSnapshot | null,
  rows: DashboardRow[],
): WindRisk | null {
  if (!weather) return null;
  const hasActiveOutdoorPollen = rows.some((r) => r.bucket === "active-outdoor");
  const today = weather.daily[0];
  return calculateWindRisk({
    windGustMph: Math.max(weather.current.windGustMph, today?.windGustMaxMph ?? 0),
    precipitationMm: weather.current.precipitationMm + (today?.precipitationMm ?? 0),
    humidityPct: weather.current.humidityPct,
    hasActiveOutdoorPollen,
  });
}

export function uniqueStationSpecies(snapshot: StationSnapshot) {
  const seen = new Set<string>();
  const rows = [];
  for (const count of snapshot.counts) {
    const key = `${count.nabName}|${count.nabCategory}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(count);
  }
  return rows.sort((a, b) => b.count - a.count);
}
