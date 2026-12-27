import { Hono } from "hono";
import { cors } from "hono/cors";
import { formatDailyDigest } from "../lib/alerts.ts";
import { buildDashboardRows, uniqueStationSpecies, windRiskFor } from "../lib/dashboard.ts";
import { isValidCoord, nearestStations } from "../lib/geo.ts";
import { attachDistance, fetchStationSnapshot, fetchStations, seedStations } from "../lib/nab.ts";
import { deliverDigest, describeNotifySetup, type NotifyEnv } from "../lib/notify.ts";
import { fetchGoogleForecast } from "../lib/pollen-forecast.ts";
import { digestTokenAccepted } from "../lib/digest-auth.ts";
import { DEFAULT_LOCATION, PROFILE_VERSION, defaultProfile, mergeProfile, parseProfile } from "../lib/profile.ts";
import { fetchServerWeather, weatherForRequest } from "../lib/server-weather.ts";
import { searchLocations } from "../lib/weather.ts";
import type { AllergyProfile } from "../lib/types.ts";

export type ApiEnv = NotifyEnv & {
  GOOGLE_POLLEN_API_KEY?: string;
  ALLERGY_PROFILE_JSON?: string;
  NAMED_PROFILES_JSON?: string;
  ALERT_THRESHOLD?: string;
  /** Bearer token required to read ALLERGY_PROFILE_JSON or send notifications over HTTP. */
  DIGEST_API_TOKEN?: string;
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

function namedProfile(secret: string | undefined, user: string): AllergyProfile | null {
  if (!secret || !user || user === "prototype" || Object.prototype.hasOwnProperty.call(Object.prototype, user)) {
    return null;
  }
  try {
    const profiles = JSON.parse(secret) as Record<string, Partial<AllergyProfile>>;
    if (!profiles || typeof profiles !== "object" || Array.isArray(profiles)
        || !Object.prototype.hasOwnProperty.call(profiles, user)) return null;

    const patch = profiles[user];
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) return null;
    const { version, location, stationId, allergens, timezone, alertThreshold } = patch;
    if (version !== undefined && version !== PROFILE_VERSION) return null;
    if (location !== undefined && (!location || typeof location.name !== "string" || !location.name.trim()
        || !isValidCoord(location.latitude, location.longitude))) return null;
    if (stationId != null && typeof stationId !== "string") return null;
    if (timezone !== undefined && typeof timezone !== "string") return null;
    if (alertThreshold !== undefined && typeof alertThreshold !== "string") return null;
    if (allergens !== undefined && (!Array.isArray(allergens) || allergens.some(item => typeof item?.id !== "string"))) return null;
    return parseProfile(mergeProfile(defaultProfile(), patch));
  } catch {
    // Never include the secret or JSON parser diagnostics in a response.
    return null;
  }
}

app.get("/api/profile", (c) => {
  c.header("Cache-Control", "no-store, private");
  const users = c.req.queries("user");
  const user = users?.length === 1 ? users[0].trim() : "";
  const profile = namedProfile(c.env?.NAMED_PROFILES_JSON, user);
  if (!profile) return c.json({ error: "Profile not found" }, 404);
  return c.json({ profile });
});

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
    stations = attachDistance(stations, DEFAULT_LOCATION.latitude, DEFAULT_LOCATION.longitude)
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
  const lat = Number(c.req.query("lat")?.trim() || NaN);
  const lon = Number(c.req.query("lon")?.trim() || NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return c.json({ error: "Valid coordinates are required." }, 400);
  }
  try {
    const weather = await weatherForRequest(c.req.url, lat, lon);
    return c.json({ weather });
  } catch {
    c.header("Cache-Control", "no-store");
    return c.json({ error: "Weather is unavailable." }, 502);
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

type DigestBody = { profile?: unknown; send?: boolean };

function digestAuthorized(c: { env?: ApiEnv; req: { header: (name: string) => string | undefined } }): boolean {
  return digestTokenAccepted(c.env?.DIGEST_API_TOKEN, c.req.header("Authorization"));
}

function profileFromSecret(env?: ApiEnv): AllergyProfile {
  if (env?.ALLERGY_PROFILE_JSON) {
    try {
      return parseProfile(JSON.parse(env.ALLERGY_PROFILE_JSON));
    } catch {
      return parseProfile(null);
    }
  }
  return parseProfile(null);
}

/** Client-supplied profile only — never falls back to ALLERGY_PROFILE_JSON. */
function clientProfilePayload(body: unknown): unknown | undefined {
  if (!body || typeof body !== "object") return undefined;
  const obj = body as Record<string, unknown>;
  if ("profile" in obj && obj.profile != null) return obj.profile;
  if ("stationId" in obj || "allergens" in obj || "location" in obj) return body;
  return undefined;
}

async function buildDigestResponse(profile: AllergyProfile, env: ApiEnv | undefined, send: boolean) {
  const snapshot = await fetchStationSnapshot(profile.stationId!, {
    lat: profile.location.latitude,
    lon: profile.location.longitude,
  });
  const weather = await fetchServerWeather(profile.location.latitude, profile.location.longitude).catch(() => null);
  const rows = buildDashboardRows(profile, snapshot, null);
  const wind = windRiskFor(weather, rows);
  const digest = formatDailyDigest({ profile, snapshot, wind });
  const delivery = send ? await deliverDigest(digest.text, digest.title, env ?? {}) : [];
  return { digest, delivery };
}

app.post("/api/digest", async (c) => {
  const body = (await c.req.json().catch(() => null)) as DigestBody | null;
  const send = Boolean(body?.send);
  const clientPayload = clientProfilePayload(body);
  // send:true or missing client profile would read ALLERGY_PROFILE_JSON / fire notifications.
  if ((send || clientPayload === undefined) && !digestAuthorized(c)) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const profile = clientPayload !== undefined ? parseProfile(clientPayload) : profileFromSecret(c.env);
  if (!profile.stationId) return c.json({ error: "profile.stationId is required" }, 400);
  try {
    return c.json(await buildDigestResponse(profile, c.env, send));
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.get("/api/digest", async (c) => {
  if (!digestAuthorized(c)) return c.json({ error: "Forbidden" }, 403);
  const profile = profileFromSecret(c.env);
  if (!profile.stationId) return c.json({ error: "Configure ALLERGY_PROFILE_JSON or POST a profile" }, 400);
  try {
    const { digest } = await buildDigestResponse(profile, c.env, false);
    return c.json({ digest });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.notFound((c) => c.json({ error: "Not found" }, 404));
