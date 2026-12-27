#!/usr/bin/env tsx
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { formatDailyDigest } from "../src/lib/alerts.ts";
import { buildDashboardRows, windRiskFor } from "../src/lib/dashboard.ts";
import { nearestStations } from "../src/lib/geo.ts";
import { fetchStationSnapshot, fetchStations } from "../src/lib/nab.ts";
import { parseProfile, defaultProfile } from "../src/lib/profile.ts";
import { fetchWeather } from "../src/lib/weather.ts";

async function loadProfile() {
  const path = process.argv[2] || process.env.ALLERGY_PROFILE_PATH || "allergy-profile.json";
  try {
    const raw = await readFile(resolve(path), "utf8");
    return parseProfile(JSON.parse(raw));
  } catch {
    if (process.env.ALLERGY_PROFILE_JSON) {
      return parseProfile(JSON.parse(process.env.ALLERGY_PROFILE_JSON));
    }
    return defaultProfile();
  }
}

const profile = await loadProfile();
const stations = await fetchStations();
const nearest = nearestStations(stations, profile.location.latitude, profile.location.longitude, 3);
const stationId = profile.stationId || nearest[0]?.id;
if (!stationId) {
  console.error("No NAB station found.");
  process.exit(1);
}

const snapshot = await fetchStationSnapshot(stationId, {
  lat: profile.location.latitude,
  lon: profile.location.longitude,
});
const weather = await fetchWeather(profile.location.latitude, profile.location.longitude);
const rows = buildDashboardRows(profile, snapshot, null);
const wind = windRiskFor(weather, rows);
const digest = formatDailyDigest({ profile, snapshot, wind });

console.log(
  JSON.stringify(
    {
      location: profile.location,
      nearest: nearest.map((s: (typeof nearest)[number]) => ({
        id: s.id,
        name: s.name,
        displayCity: s.displayCity,
        distanceMiles: s.distanceMiles,
      })),
      snapshot: {
        station: snapshot.station,
        countedOn: snapshot.countedOn,
        source: snapshot.source,
        counts: snapshot.counts.filter((c) => c.count > 0),
      },
      weather: weather.current,
      wind,
      digest: digest.text,
    },
    null,
    2,
  ),
);
