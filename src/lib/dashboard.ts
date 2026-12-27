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
      if (row.familyMatch !== acc.familyMatch) return row.familyMatch ? acc : row;
      return row.count > acc.count ? row : acc;
    }, undefined);
    const count = best?.count ?? null;
    rows.push({
      allergen,
      sensitivity: sel.sensitivity,
      bucket: count === null ? "unreported" : count > 0 ? "detected" : "undetected",
      unit: best?.unit,
      count,
      severity: best?.severity ?? "none",
      nabName: best?.nabName,
      familyMatch: best?.familyMatch ?? false,
      groupLabel: best?.groupLabel,
      matchNote: best?.matchNote ?? allergen.notes,
      forecast: todayForecast?.plants.find((p) => p.canonicalId === sel.id) ?? null,
    });
  }
  const bucketRank = { detected: 0, undetected: 1, unreported: 2, indoor: 3 } as const;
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
  const hasActiveOutdoorPollen = rows.some((r) => r.bucket === "detected");
  const today = weather.daily[0];
  if (weather.current.windGustMph == null && today?.windGustMaxMph == null) return null;
  return calculateWindRisk({
    windGustMph: Math.max(weather.current.windGustMph ?? 0, today?.windGustMaxMph ?? 0),
    precipitationMm: today?.precipitationMm == null ? null : (weather.current.precipitationMm ?? 0) + today.precipitationMm,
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

// A station may report one reading for several entries on the list, such as all grasses.
export function readingName(row: DashboardRow): string {
  if (row.groupLabel) return row.groupLabel;
  if (row.allergen.category === "grass" && (row.familyMatch || row.allergen.id === "grass")) return "Grass pollen";
  return row.allergen.shortLabel;
}

// Keep every tracked name, but display a shared measurement only once.
export function groupReadings(rows: DashboardRow[]) {
  const groups = new Map<string, DashboardRow[]>();
  for (const row of rows) {
    const key = row.nabName || row.allergen.id;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return Array.from(groups.values());
}

// Only common names lose their initial capital in the middle of a sentence.
export function inlineName(name: string) {
  if (/^(American|Arizona|Bahia|Bermuda|English|Johnson|Russian|Timothy|Virginia)\b/.test(name)) return name;
  if (/^(Alternaria|Aspergillus|Cladosporium|Penicillium|Salsola|Cynodon|Paspalum|Sorghum|Lolium|Phleum)\b/.test(name)) return name;
  return name.charAt(0).toLowerCase() + name.slice(1);
}

function listNames(names: string[], position: "start" | "inline", type: "conjunction" | "disjunction" = "conjunction") {
  const visible = names.slice(0, 3).map((name, i) => i === 0 && position === "start" ? name : inlineName(name));
  if (names.length > 3) visible.push(`${names.length - 3} more`);
  return new Intl.ListFormat("en", { type }).format(visible);
}

export function summarizeReadings(rows: DashboardRow[]): { title: string; detail: string } {
  const measured = groupReadings(rows.filter(r => r.count !== null)).map(group => group[0]);
  const missing = rows.filter(r => r.bucket === "unreported");
  if (!measured.length) {
    return { title: "No readings for your list", detail: "Another station may cover more of your allergens." };
  }

  const groups = new Map<string, string[]>();
  for (const row of measured) {
    if (row.bucket !== "detected") continue;
    const names = groups.get(row.severity) ?? [];
    names.push(readingName(row));
    groups.set(row.severity, names);
  }
  const sentences = Array.from(groups, ([severity, names]) => {
    const verb = names.length === 1 && names[0] !== "Lamb’s quarters" ? "was" : "were";
    return `${listNames(names, "start")} ${verb} ${severity.replace("-", " ")}.`;
  });
  const quiet = measured.filter(r => r.bucket === "undetected");
  if (quiet.length && quiet.length <= 3) {
    const names = listNames(quiet.map(readingName), "inline", "disjunction");
    sentences.push(`No ${names} detected.`);
  } else if (!sentences.length) {
    sentences.push(missing.length
      ? "No matches in the available readings."
      : "The station didn’t detect any pollen or mold on your list.");
  } else if (quiet.length) {
    sentences.push(quiet.some(r => r.allergen.category === "mold")
      ? "No other pollen or mold on your list was detected."
      : "No other pollen on your list was detected.");
  }
  if (missing.length) {
    sentences.push(missing.length <= 3
      ? `No reading for ${listNames(missing.map(r => r.allergen.shortLabel), "inline")}.`
      : "Some readings are missing from this report.");
  }
  return { title: sentences[0], detail: sentences.slice(1).join(" ") };
}
