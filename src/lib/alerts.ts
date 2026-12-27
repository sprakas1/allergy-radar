import { ALLERGEN_BY_ID } from "./allergens.ts";
import { formatIsoDate, freshnessNote } from "./dates.ts";
import { stationLabel } from "./geo.ts";
import { effectiveThreshold, meetsThreshold, SEVERITY_LABEL } from "./severity.ts";
import type {
  AllergyProfile,
  DailyDigest,
  DigestItem,
  StationSnapshot,
  WindRisk,
} from "./types.ts";

export function collectDigestItems(profile: AllergyProfile, snapshot: StationSnapshot): DigestItem[] {
  const items: DigestItem[] = [];
  for (const sel of profile.allergens) {
    const def = ALLERGEN_BY_ID[sel.id];
    if (!def || def.indoor) continue;
    const hits = snapshot.counts.filter((c) => c.canonicalId === sel.id);
    const best = hits.reduce<(typeof hits)[0] | undefined>(
      (acc, row) => (!acc || row.count > acc.count ? row : acc),
      undefined,
    );
    if (!best) continue;
    const threshold = effectiveThreshold(profile.alertThreshold, sel.sensitivity);
    if (!meetsThreshold(best.severity, threshold)) continue;
    items.push({
      label: def.shortLabel,
      severity: best.severity,
      count: best.count,
      unit: best.unit,
      note: best.familyMatch ? best.matchNote : undefined,
    });
  }
  items.sort((a, b) => b.count - a.count);
  return items;
}

export function formatDailyDigest(input: {
  profile: AllergyProfile;
  snapshot: StationSnapshot;
  wind: WindRisk | null;
  today?: string;
}): DailyDigest {
  const { profile, snapshot, wind } = input;
  const items = collectDigestItems(profile, snapshot);
  const indoorNotes = profile.allergens
    .map((s) => ALLERGEN_BY_ID[s.id])
    .filter((d) => d?.indoor)
    .map((d) => `${d.shortLabel} (year-round indoor; outdoor traps do not measure this)`);

  const stationName = stationLabel(snapshot.station);
  const freshness = freshnessNote(snapshot.countedOn, input.today);
  const empty = items.length === 0;

  const lines: string[] = [];
  lines.push(`Allergy Radar — ${profile.location.name}`);
  lines.push(`Station: ${stationName}`);
  lines.push(`Counted: ${formatIsoDate(snapshot.countedOn)} · ${freshness}`);
  if (wind) lines.push(`Wind: ${wind.label} (gusts ${wind.gustMph} mph)`);
  lines.push("");
  if (empty) {
    lines.push(
      `None of your selected outdoor allergens met the ${profile.alertThreshold} alert threshold on this count.`,
    );
  } else {
    lines.push("Active for you:");
    for (const item of items) {
      const extra = item.note ? ` — ${item.note}` : "";
      lines.push(`• ${item.label} — ${SEVERITY_LABEL[item.severity]} (${item.count} ${item.unit})${extra}`);
    }
  }
  if (indoorNotes.length) {
    lines.push("");
    lines.push("Indoor / year-round (not in the trap):");
    for (const note of indoorNotes) lines.push(`• ${note}`);
  }
  lines.push("");
  lines.push("Source: AAAAI National Allergy Bureau certified station. Not a medical diagnosis.");

  return {
    title: empty ? "Quiet pollen day for your list" : `Allergy Radar: ${items.length} allergen${items.length === 1 ? "" : "s"} above threshold`,
    locationName: profile.location.name,
    stationName,
    countedOn: snapshot.countedOn,
    freshnessNote: freshness,
    items,
    wind: wind ?? {
      level: "calm",
      label: "Dispersal risk unknown",
      detail: "Weather unavailable.",
      gustMph: 0,
      dry: false,
      activePollen: items.length > 0,
    },
    indoorNotes,
    empty,
    text: lines.join("\n"),
  };
}
