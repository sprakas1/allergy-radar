import { Hono } from "hono";
import { cors } from "hono/cors";
import { formatDailyDigest } from "../lib/alerts.ts";
import { buildDashboardRows, uniqueStationSpecies, windRiskFor } from "../lib/dashboard.ts";
import { nearestStations } from "../lib/geo.ts";
import { attachDistance, fetchStationSnapshot, fetchStations, seedStations } from "../lib/nab.ts";
import { deliverDigest, describeNotifySetup, type NotifyEnv } from "../lib/notify.ts";
import { fetchGoogleForecast } from "../lib/pollen-forecast.ts";
import { parseProfile } from "../lib/profile.ts";
import { fetchWeather, searchLocations } from "../lib/weather.ts";
import type { AllergyProfile } from "../lib/types.ts";

export type ApiEnv = NotifyEnv & {
  GOOGLE_POLLEN_API_KEY?: string;
  ALLERGY_PROFILE_JSON?: string;
  ALERT_THRESHOLD?: string;
};

export const app = new Hono<{ Bindings: ApiEnv }>();

app.use("/api/*", cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"] }));

app.get("/api/health", (c) =>
  c.json({
    ok: true,
    service: "allergy-radar",
    googleForecast: Boolean(c.env?.GOOGLE_POLLEN_API_KEY),
  }),
);

app.get("/api/stations", async (c) => {
  const lat = Number(c.req.query("lat"));
  const lon = Number(c.req.query("lon"));
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  let stations = seedStations();
  const live = await fetchStations().catch(() => null);
  if (live?.length) stations = live;
  if (q) {
    stations = stations.filter((s) =>
      `${s.name} ${s.displayCity} ${s.city} ${s.state}`.toLowerCase().includes(q),
    );
  }
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    stations = nearestStations(stations, lat, lon, q ? 20 : 8);
  } else {
    stations = attachDistance(stations, 30.5052, -97.82029)
      .filter((s) => s.isOnMap)
      .slice(0, 40);
  }
  return c.json({ stations });
});

app.get("/api/counts", async (c) => {
  const stationId = c.req.query("stationId");
  if (!stationId) return c.json({ error: "stationId is required" }, 400);
  const lat = Number(c.req.query("lat"));
  const lon = Number(c.req.query("lon"));
  const origin = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : undefined;
  try {
    const snapshot = await fetchStationSnapshot(stationId, origin);
    return c.json({ snapshot, species: uniqueStationSpecies(snapshot) });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.get("/api/weather", async (c) => {
  const lat = Number(c.req.query("lat"));
  const lon = Number(c.req.query("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return c.json({ error: "lat and lon are required" }, 400);
  }
  try {
    const weather = await fetchWeather(lat, lon);
    return c.json({ weather });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.get("/api/geocode", async (c) => {
  const q = c.req.query("q") ?? "";
  try {
    const results = await searchLocations(q);
    return c.json({ results });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.get("/api/forecast", async (c) => {
  const key = c.env?.GOOGLE_POLLEN_API_KEY;
  if (!key) {
    return c.json({ configured: false, days: [] });
  }
  const lat = Number(c.req.query("lat"));
  const lon = Number(c.req.query("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return c.json({ error: "lat and lon are required" }, 400);
  }
  try {
    const days = await fetchGoogleForecast(lat, lon, key);
    return c.json({ configured: true, days });
  } catch (err) {
    return c.json({ configured: true, error: err instanceof Error ? err.message : String(err), days: [] }, 502);
  }
});

app.get("/api/setup", (c) => c.text(describeNotifySetup()));

function profileFromRequest(c: { env?: ApiEnv; req: { query: (k: string) => string | undefined } }, body?: unknown): AllergyProfile {
  if (body) return parseProfile(body);
  if (c.env?.ALLERGY_PROFILE_JSON) {
    try {
      return parseProfile(JSON.parse(c.env.ALLERGY_PROFILE_JSON));
    } catch {
      return parseProfile(null);
    }
  }
  return parseProfile(null);
}

app.post("/api/digest", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { profile?: unknown; send?: boolean } | null;
  const profile = profileFromRequest(c, body?.profile ?? body);
  if (!profile.stationId) return c.json({ error: "profile.stationId is required" }, 400);
  try {
    const snapshot = await fetchStationSnapshot(profile.stationId, {
      lat: profile.location.latitude,
      lon: profile.location.longitude,
    });
    const weather = await fetchWeather(profile.location.latitude, profile.location.longitude).catch(() => null);
    const rows = buildDashboardRows(profile, snapshot, null);
    const wind = windRiskFor(weather, rows);
    const digest = formatDailyDigest({ profile, snapshot, wind });
    const send = Boolean(body?.send);
    const delivery = send ? await deliverDigest(digest.text, digest.title, c.env ?? {}) : [];
    return c.json({ digest, delivery });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.get("/api/digest", async (c) => {
  const profile = profileFromRequest(c);
  if (!profile.stationId) return c.json({ error: "Configure ALLERGY_PROFILE_JSON or POST a profile" }, 400);
  const snapshot = await fetchStationSnapshot(profile.stationId, {
    lat: profile.location.latitude,
    lon: profile.location.longitude,
  });
  const weather = await fetchWeather(profile.location.latitude, profile.location.longitude).catch(() => null);
  const rows = buildDashboardRows(profile, snapshot, null);
  const wind = windRiskFor(weather, rows);
  const digest = formatDailyDigest({ profile, snapshot, wind });
  return c.json({ digest });
});

app.notFound((c) => c.json({ error: "Not found" }, 404));
