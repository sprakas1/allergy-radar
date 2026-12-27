import type { WindRisk, WindRiskLevel } from "./types.ts";

export const GUST_ELEVATED_MPH = 20;

export function isDryAir(precipitationMm: number, humidityPct: number): boolean {
  return precipitationMm < 0.2 && humidityPct <= 60;
}

export function calculateWindRisk(input: {
  windGustMph: number;
  precipitationMm: number;
  humidityPct: number;
  hasActiveOutdoorPollen: boolean;
}): WindRisk {
  const dry = isDryAir(input.precipitationMm, input.humidityPct);
  const gusty = input.windGustMph >= GUST_ELEVATED_MPH;
  const activePollen = input.hasActiveOutdoorPollen;

  let level: WindRiskLevel = "calm";
  if (gusty && dry && activePollen) level = "elevated";
  else if (gusty && activePollen) level = "watch";
  else if (gusty && dry) level = "watch";

  const labels: Record<WindRiskLevel, string> = {
    calm: "Dispersal risk low",
    watch: "Dispersal watch",
    elevated: "Elevated dispersal risk",
  };

  const gust = Math.round(input.windGustMph);
  let detail: string;
  if (level === "elevated") {
    detail = `Dry air plus gusts of ${gust} mph during active pollen — grains travel farther than a calm, humid day.`;
  } else if (level === "watch" && gusty && !dry) {
    detail = `Gusts of ${gust} mph, but recent moisture may keep some grains from lofting.`;
  } else if (level === "watch" && gusty && dry && !activePollen) {
    detail = `Dry and gusty (${gust} mph), but today's selected outdoor allergens are at None.`;
  } else {
    detail = `Gusts ${gust} mph. Spike risk rises when it is dry and ≥ ${GUST_ELEVATED_MPH} mph during an active season.`;
  }

  return { level, label: labels[level], detail, gustMph: gust, dry, activePollen };
}
