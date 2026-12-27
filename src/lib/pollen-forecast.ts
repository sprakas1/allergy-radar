import { GOOGLE_POLLEN } from "./constants.ts";
import { googlePlantToCanonical } from "./matching.ts";
import type { GoogleDayForecast } from "./types.ts";

interface GoogleDate {
  year: number;
  month: number;
  day: number;
}

function isoFromGoogleDate(d: GoogleDate): string {
  const m = String(d.month).padStart(2, "0");
  const day = String(d.day).padStart(2, "0");
  return `${d.year}-${m}-${day}`;
}

export async function fetchGoogleForecast(
  latitude: number,
  longitude: number,
  apiKey: string,
): Promise<GoogleDayForecast[]> {
  const url = new URL(GOOGLE_POLLEN);
  url.searchParams.set("key", apiKey);
  url.searchParams.set("location.latitude", String(latitude));
  url.searchParams.set("location.longitude", String(longitude));
  url.searchParams.set("days", "5");
  url.searchParams.set("plantsDescription", "false");
  url.searchParams.set("languageCode", "en");

  const res = await fetch(url);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Google Pollen API HTTP ${res.status}: ${text.slice(0, 180)}`);
  }
  const json = (await res.json()) as {
    dailyInfo?: Array<{
      date: GoogleDate;
      pollenTypeInfo?: Array<{
        code: string;
        displayName: string;
        inSeason?: boolean;
        indexInfo?: { value?: number; category?: string };
      }>;
      plantInfo?: Array<{
        code: string;
        displayName: string;
        inSeason?: boolean;
        indexInfo?: { value?: number; category?: string };
      }>;
    }>;
  };

  return (json.dailyInfo ?? []).map((day) => ({
    date: isoFromGoogleDate(day.date),
    types: (day.pollenTypeInfo ?? []).map((t) => ({
      code: t.code,
      displayName: t.displayName,
      inSeason: Boolean(t.inSeason),
      upi: t.indexInfo?.value ?? null,
      category: t.indexInfo?.category ?? null,
    })),
    plants: (day.plantInfo ?? []).map((p) => ({
      date: isoFromGoogleDate(day.date),
      plantCode: p.code,
      displayName: p.displayName,
      inSeason: Boolean(p.inSeason),
      upi: p.indexInfo?.value ?? null,
      category: p.indexInfo?.category ?? null,
      canonicalId: googlePlantToCanonical(p.code, p.displayName),
    })),
  }));
}

export function disagreement(
  localSeverity: string,
  forecastCategory: string | null,
): boolean {
  if (!forecastCategory) return false;
  const modeled = forecastCategory.toLowerCase();
  const local = localSeverity.toLowerCase().replace("very-high", "very high");
  const highLocal = local === "high" || local === "very high";
  const lowModel = modeled.includes("none") || modeled.includes("very low") || modeled === "low";
  const lowLocal = local === "none" || local === "low";
  const highModel = modeled.includes("high") || modeled.includes("very high");
  return (highLocal && lowModel) || (lowLocal && highModel);
}
