import { ALLERGEN_BY_ID, PRESETS } from "./allergens.ts";
import { isValidCoord } from "./geo.ts";
import { GEORGETOWN_STATION_ID } from "./constants.ts";
import type { AllergyProfile, GeoLocation, SelectedAllergen, Sensitivity, Severity } from "./types.ts";

export const PROFILE_VERSION = 1 as const;
export const STORAGE_KEY = "allergy-radar:profile:v1";

export const DEFAULT_LOCATION: GeoLocation = {
  name: "Austin, Texas",
  latitude: 30.2672,
  longitude: -97.7431,
  admin1: "Texas",
  country: "United States",
  timezone: "America/Chicago",
};

const TEXAS_PRESET = PRESETS.find((p) => p.id === "central-texas")!;

export function defaultProfile(): AllergyProfile {
  return {
    version: PROFILE_VERSION,
    location: { ...DEFAULT_LOCATION },
    stationId: GEORGETOWN_STATION_ID,
    allergens: TEXAS_PRESET.allergenIds.map((id) => ({
      id,
      sensitivity: id === "mountain-cedar" ? "strong" : "moderate",
    })),
    alertThreshold: "moderate",
    timezone: "America/Chicago",
  };
}

export function isSeverity(value: unknown): value is Severity {
  return value === "none" || value === "low" || value === "moderate" || value === "high" || value === "very-high";
}

export function isSensitivity(value: unknown): value is Sensitivity {
  return value === "mild" || value === "moderate" || value === "strong";
}

export function parseProfile(raw: unknown): AllergyProfile {
  const fallback = defaultProfile();
  if (!raw || typeof raw !== "object") return fallback;
  const obj = raw as Record<string, unknown>;
  const loc = obj.location && typeof obj.location === "object" ? (obj.location as Record<string, unknown>) : {};
  const defaults = loc.latitude == null && loc.longitude == null ? fallback.location : undefined;
  const location: GeoLocation = {
    name: typeof loc.name === "string" && loc.name.trim() ? loc.name : fallback.location.name,
    latitude: num(loc.latitude, fallback.location.latitude),
    longitude: num(loc.longitude, fallback.location.longitude),
    admin1: typeof loc.admin1 === "string" ? loc.admin1 : defaults?.admin1,
    country: typeof loc.country === "string" ? loc.country : defaults?.country,
    timezone: typeof loc.timezone === "string" ? loc.timezone : defaults?.timezone,
  };

  const allergens: SelectedAllergen[] = [];
  if (Array.isArray(obj.allergens)) {
    for (const item of obj.allergens) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const id = typeof row.id === "string" ? row.id : "";
      if (!Object.hasOwn(ALLERGEN_BY_ID, id)) continue;
      allergens.push({
        id,
        sensitivity: isSensitivity(row.sensitivity) ? row.sensitivity : "moderate",
      });
    }
  }

  return {
    version: PROFILE_VERSION,
    location,
    stationId: typeof obj.stationId === "string" && obj.stationId ? obj.stationId : null,
    allergens,
    alertThreshold: isSeverity(obj.alertThreshold) && obj.alertThreshold !== "none" ? obj.alertThreshold : "moderate",
    timezone: typeof obj.timezone === "string" ? obj.timezone : location.timezone,
  };
}

function num(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function profileToHash(profile: AllergyProfile): string {
  const params = new URLSearchParams();
  params.set("lat", String(profile.location.latitude));
  params.set("lon", String(profile.location.longitude));
  params.set("city", profile.location.name);
  const zone = profile.location.timezone ?? profile.timezone;
  if (zone) params.set("tz", zone);
  if (profile.stationId) params.set("station", profile.stationId);
  params.set("th", profile.alertThreshold);
  const flags = { mild: "m", moderate: "o", strong: "s" };
  params.set("a", profile.allergens.map((a) => `${a.id}:${flags[a.sensitivity]}`).join(","));
  return `#${params.toString()}`;
}

const SENS_CHAR: Record<string, Sensitivity> = { m: "mild", o: "moderate", s: "strong" };

function parseCompactLink(params: URLSearchParams) {
  const list = params.get("a");
  if (list === null || (!list && !params.has("lat"))) return null;
  const allergens = list ? list.split(",").map(part => {
    const [id, flag = "o", ...extra] = part.split(":");
    return { id, sensitivity: !extra.length && Object.hasOwn(SENS_CHAR, flag) ? SENS_CHAR[flag] : null };
  }) : [];

  const lat = params.get("lat");
  const lon = params.get("lon");
  const timezone = params.get("tz") ?? undefined;
  const location = lat !== null || lon !== null ? {
    latitude: lat?.trim() ? Number(lat) : NaN,
    longitude: lon?.trim() ? Number(lon) : NaN,
    name: params.get("city") ?? `${lat}, ${lon}`,
    timezone,
  } : undefined;
  if (!location && params.has("city")) return null;
  return {
    allergens, location, timezone,
    stationId: params.get("station") ?? undefined,
    alertThreshold: params.get("th") ?? undefined,
  };
}

function decodeProfile(value: string): unknown {
  if (value.trimStart().startsWith("{")) return JSON.parse(value);
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/").replaceAll(" ", "+"));
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binary, c => c.charCodeAt(0))));
}

// Validate the entire selection before replacing a saved list. The more permissive
// parseProfile is also used by the notification service and may discard unknown IDs.
export function profileFromHash(hash: string): Partial<AllergyProfile> | null {
  try {
    const params = new URLSearchParams(hash.replace(/^[#?]/, ""));
    if (new Set(params.keys()).size !== params.size) return null;
    const raw = params.has("profile") ? decodeProfile(params.get("profile")!) : parseCompactLink(params);
    if (!raw || typeof raw !== "object") return null;
    const { version, location, allergens, alertThreshold, stationId, timezone } = raw as Partial<AllergyProfile>;
    if (version !== undefined && version !== PROFILE_VERSION) return null;
    if (!Array.isArray(allergens)) return null;
    const ids = new Set<string>();
    for (const item of allergens) {
      if (!item || typeof item.id !== "string" || !Object.hasOwn(ALLERGEN_BY_ID, item.id)
          || ids.has(item.id) || !isSensitivity(item.sensitivity)) return null;
      ids.add(item.id);
    }
    if (alertThreshold !== undefined && (!isSeverity(alertThreshold) || alertThreshold === "none")) return null;
    if (stationId != null && (typeof stationId !== "string" || !/^[\w-]+$/.test(stationId))) return null;
    if (location !== undefined && (!location || typeof location.name !== "string" || !location.name.trim()
        || (location.admin1 !== undefined && typeof location.admin1 !== "string")
        || (location.country !== undefined && typeof location.country !== "string")
        || !isValidCoord(location.latitude, location.longitude))) return null;
    const zone = location?.timezone ?? timezone;
    if (zone !== undefined) {
      if (typeof zone !== "string") return null;
      new Intl.DateTimeFormat("en", { timeZone: zone });
    }
    const parsed = parseProfile(raw);
    const patch: Partial<AllergyProfile> = { version: PROFILE_VERSION, allergens: parsed.allergens };
    if (location) {
      patch.location = { ...parsed.location, timezone: zone };
      patch.stationId = stationId ?? null;
    } else if (stationId !== undefined) patch.stationId = stationId;
    if (zone) patch.timezone = zone;
    if (alertThreshold) patch.alertThreshold = alertThreshold;
    return patch;
  } catch {
    return null;
  }
}

export function mergeProfile(base: AllergyProfile, patch: Partial<AllergyProfile>): AllergyProfile {
  return {
    version: PROFILE_VERSION,
    location: patch.location ?? base.location,
    stationId: patch.stationId !== undefined ? patch.stationId : base.stationId,
    allergens: patch.allergens ?? base.allergens,
    alertThreshold: patch.alertThreshold ?? base.alertThreshold,
    timezone: patch.timezone ?? (patch.location ? patch.location.timezone : base.timezone),
  };
}

export function applyPreset(profile: AllergyProfile, presetId: string): AllergyProfile {
  const preset = PRESETS.find((p) => p.id === presetId);
  if (!preset) return profile;
  const previous = new Map(profile.allergens.map((a) => [a.id, a.sensitivity]));
  return {
    ...profile,
    allergens: preset.allergenIds.map((id) => ({
      id,
      sensitivity: previous.get(id) ?? "moderate",
    })),
  };
}
