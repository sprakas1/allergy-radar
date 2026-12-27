import { formatDailyDigest } from "./alerts.ts";
import type { NotifyEnv } from "./notify.ts";
import { deliverDigest } from "./notify.ts";
import { fetchStationSnapshot } from "./nab.ts";
import { parseProfile } from "./profile.ts";
import { fetchServerWeather } from "./server-weather.ts";
import { windRiskFor, buildDashboardRows } from "./dashboard.ts";
import type { AllergyProfile } from "./types.ts";

export interface DailyRunEnv extends NotifyEnv {
  ALLERGY_PROFILE_JSON?: string;
  ALERT_THRESHOLD?: string;
}

export async function runDailyNotify(
  env: DailyRunEnv,
  profileOverride?: AllergyProfile,
): Promise<{ digestText: string; results: Awaited<ReturnType<typeof deliverDigest>> }> {
  const profile = profileOverride ?? parseProfile(env.ALLERGY_PROFILE_JSON ? JSON.parse(env.ALLERGY_PROFILE_JSON) : null);
  if (env.ALERT_THRESHOLD && ["low", "moderate", "high", "very-high"].includes(env.ALERT_THRESHOLD)) {
    profile.alertThreshold = env.ALERT_THRESHOLD as AllergyProfile["alertThreshold"];
  }
  if (!profile.stationId) {
    throw new Error("Allergy profile is missing stationId");
  }

  const snapshot = await fetchStationSnapshot(profile.stationId, {
    lat: profile.location.latitude,
    lon: profile.location.longitude,
  });
  const weather = await fetchServerWeather(profile.location.latitude, profile.location.longitude).catch(() => null);
  const rows = buildDashboardRows(profile, snapshot, null);
  const wind = windRiskFor(weather, rows);
  const digest = formatDailyDigest({ profile, snapshot, wind });
  const results = await deliverDigest(digest.text, digest.title, env);
  return { digestText: digest.text, results };
}
