import { isValidCoord } from "./geo.ts";
import { parseProfile, PROFILE_VERSION } from "./profile.ts";
import { fetchWeather, validateWeather } from "./weather.ts";
import type {
  AllergyProfile,
  DailyDigest,
  GeoLocation,
  GoogleDayForecast,
  NabStation,
  StationSnapshot,
  WeatherSnapshot,
} from "./types.ts";

const BASE = (import.meta.env.PUBLIC_API_BASE as string | undefined)?.replace(/\/$/, "") ?? "";

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { signal });
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

export async function apiProfile(user: string, signal: AbortSignal): Promise<AllergyProfile | null> {
  try {
    const params = new URLSearchParams({ user });
    const response = await fetch(`${BASE}/api/profile?${params}`, {
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (!response.ok) return null;
    const { profile } = await response.json() as { profile?: AllergyProfile };
    if (profile?.version !== PROFILE_VERSION || !profile.location?.name?.trim()
        || !isValidCoord(profile.location.latitude, profile.location.longitude)
        || !Array.isArray(profile.allergens)) return null;
    const parsed = parseProfile(profile);
    return parsed.allergens.length === profile.allergens.length ? parsed : null;
  } catch {
    return null;
  }
}

export async function apiStations(lat: number, lon: number, q = ""): Promise<NabStation[]> {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  if (q) params.set("q", q);
  const data = await getJson<{ stations: NabStation[] }>(`/api/stations?${params}`);
  return data.stations;
}

export async function apiCounts(
  stationId: string,
  lat: number,
  lon: number,
): Promise<{ snapshot: StationSnapshot }> {
  const params = new URLSearchParams({
    stationId,
    lat: String(lat),
    lon: String(lon),
  });
  return getJson(`/api/counts?${params}`);
}

export async function apiWeather(lat: number, lon: number): Promise<WeatherSnapshot> {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  try {
    const data = await getJson<{ weather: WeatherSnapshot }>(`/api/weather?${params}`, AbortSignal.timeout(11000));
    return validateWeather(data.weather);
  } catch {
    // A browser request uses a different IP from a rate-limited shared edge.
    return fetchWeather(lat, lon);
  }
}

export async function apiGeocode(q: string): Promise<GeoLocation[]> {
  const data = await getJson<{ results: GeoLocation[] }>(`/api/geocode?q=${encodeURIComponent(q)}`);
  return data.results;
}

export async function apiForecast(lat: number, lon: number): Promise<{ configured: boolean; days: GoogleDayForecast[] }> {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  try {
    return await getJson(`/api/forecast?${params}`);
  } catch {
    return { configured: false, days: [] };
  }
}

export async function apiDigest(profile: AllergyProfile): Promise<DailyDigest> {
  const res = await fetch(`${BASE}/api/digest`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ profile, send: false }),
  });
  const json = (await res.json()) as { digest?: DailyDigest; error?: string };
  if (!res.ok || !json.digest) throw new Error(json.error || "Digest failed");
  return json.digest;
}

export const setupUrl = `${BASE}/api/setup`;
