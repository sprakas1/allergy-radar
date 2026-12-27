import { ALLERGEN_BY_ID, PRESETS } from "./allergens.ts";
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
  const location: GeoLocation = {
    name: typeof loc.name === "string" && loc.name.trim() ? loc.name : fallback.location.name,
    latitude: num(loc.latitude, fallback.location.latitude),
    longitude: num(loc.longitude, fallback.location.longitude),
    admin1: typeof loc.admin1 === "string" ? loc.admin1 : fallback.location.admin1,
    country: typeof loc.country === "string" ? loc.country : fallback.location.country,
    timezone: typeof loc.timezone === "string" ? loc.timezone : fallback.location.timezone,
  };

  const allergens: SelectedAllergen[] = [];
  if (Array.isArray(obj.allergens)) {
    for (const item of obj.allergens) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const id = typeof row.id === "string" ? row.id : "";
      if (!ALLERGEN_BY_ID[id]) continue;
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
  params.set("lat", profile.location.latitude.toFixed(4));
  params.set("lon", profile.location.longitude.toFixed(4));
  params.set("city", profile.location.name);
  if (profile.stationId) params.set("station", profile.stationId);
  params.set("th", profile.alertThreshold);
  const flags = { mild: "m", moderate: "o", strong: "s" };
  params.set("a", profile.allergens.map((a) => `${a.id}:${flags[a.sensitivity]}`).join(","));
  return `#${params.toString()}`;
}

const SENS_CHAR: Record<string, Sensitivity> = { m: "mild", o: "moderate", s: "strong" };

export function profileFromHash(hash: string): Partial<AllergyProfile> | null {
  const trimmed = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!trimmed) return null;
  const params = new URLSearchParams(trimmed);
  if (![...params.keys()].length) return null;

  const out: Partial<AllergyProfile> = { version: PROFILE_VERSION };
  const lat = Number(params.get("lat"));
  const lon = Number(params.get("lon"));
  const city = params.get("city");
  if (params.has("lat") && params.has("lon") && Number.isFinite(lat) && Number.isFinite(lon)) {
    out.location = {
      name: city || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
      latitude: lat,
      longitude: lon,
    };
  }
  const station = params.get("station");
  if (station) out.stationId = station;
  const th = params.get("th");
  if (isSeverity(th) && th !== "none") out.alertThreshold = th;
  const a = params.get("a");
  if (a !== null) {
    out.allergens = a
      .split(",")
      .map((part) => {
        const [id, flag] = part.split(":");
        if (!id || !ALLERGEN_BY_ID[id]) return null;
        const sensitivity = SENS_CHAR[flag] ?? "moderate";
        return { id, sensitivity };
      })
      .filter((x): x is SelectedAllergen => x !== null);
  }
  return out;
}

export function mergeProfile(base: AllergyProfile, patch: Partial<AllergyProfile>): AllergyProfile {
  return {
    version: PROFILE_VERSION,
    location: patch.location ?? base.location,
    stationId: patch.stationId !== undefined ? patch.stationId : base.stationId,
    allergens: patch.allergens ?? base.allergens,
    alertThreshold: patch.alertThreshold ?? base.alertThreshold,
    timezone: patch.timezone ?? base.timezone,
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
