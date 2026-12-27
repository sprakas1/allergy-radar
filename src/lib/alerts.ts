import { buildDashboardRows, groupReadings, readingName } from "./dashboard.ts";
import { freshnessNote, localDate } from "./dates.ts";
import { stationLabel } from "./geo.ts";
import { effectiveThreshold, meetsThreshold, SEVERITY_LABEL } from "./severity.ts";
import type { AllergyProfile, DailyDigest, DashboardRow, DigestItem, StationSnapshot, WindRisk } from "./types.ts";

function alertItems(profile: AllergyProfile, rows: DashboardRow[]): DigestItem[] {
  const eligible = rows.filter(row =>
    meetsThreshold(row.severity, effectiveThreshold(profile.alertThreshold, row.sensitivity)),
  );
  const items: DigestItem[] = [];
  for (const group of groupReadings(eligible)) {
    const row = group.find(r => r.familyMatch) ?? group[0];
    if (row.count === null || !row.unit) continue;
    items.push({
      label: readingName(row),
      severity: row.severity,
      count: row.count,
      unit: row.unit,
      note: row.familyMatch ? row.matchNote ?? "The station counts related plants together." : undefined,
    });
  }
  return items;
}

export function collectDigestItems(profile: AllergyProfile, snapshot: StationSnapshot): DigestItem[] {
  return alertItems(profile, buildDashboardRows(profile, snapshot));
}

export function formatDailyDigest(input: {
  profile: AllergyProfile;
  snapshot: StationSnapshot;
  wind: WindRisk | null;
  today?: string;
}): DailyDigest {
  const { profile, snapshot, wind } = input;
  const rows = buildDashboardRows(profile, snapshot);
  const items = alertItems(profile, rows);
  const indoorNotes = rows.filter((r) => r.bucket === "indoor").map((r) => r.allergen.shortLabel);
  const stationName = stationLabel(snapshot.station);
  const freshness = freshnessNote(snapshot.countedOn, input.today ?? localDate(profile.location.timezone ?? profile.timezone));
  const empty = items.length === 0;
  const hasReadings = rows.some((r) => r.count !== null);
  const lines = [`Allergy Radar · ${profile.location.name}`, stationName, freshness, ""];

  if (empty) {
    lines.push(hasReadings
      ? "No readings reached your alert levels."
      : rows.some((r) => !r.allergen.indoor)
        ? "The station has no readings for your list."
        : "You aren’t tracking any pollen or mold.");
  }
  for (const item of items) {
    const extra = item.note ? ` ${item.note}` : "";
    lines.push(`• ${item.label} — ${SEVERITY_LABEL[item.severity]} (${item.count} ${item.unit})${extra}`);
  }
  if (wind) lines.push("", wind.detail);
  if (indoorNotes.length) {
    lines.push("", `Pollen stations don’t measure ${new Intl.ListFormat("en").format(indoorNotes).toLowerCase()}.`);
  }

  return {
    title: empty ? "Allergy Radar · No alerts" : `Allergy Radar · ${items[0].label} — ${SEVERITY_LABEL[items[0].severity]}`,
    locationName: profile.location.name,
    stationName,
    countedOn: snapshot.countedOn,
    freshnessNote: freshness,
    items,
    wind: wind ?? {
      level: "calm",
      label: "Wind data unavailable",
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
