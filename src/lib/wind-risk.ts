import type { WindRisk, WindRiskLevel } from "./types.ts";

export const GUST_ELEVATED_MPH = 20;

export function isDryAir(precipitationMm: number | null, humidityPct: number): boolean {
  return precipitationMm !== null && precipitationMm < 0.2 && humidityPct <= 60;
}

export function calculateWindRisk(input: {
  windGustMph: number;
  precipitationMm: number | null;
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
    calm: gusty ? "Gusty winds" : "Light winds",
    watch: "Gusty winds",
    elevated: "Dry, gusty winds",
  };

  const gust = Math.round(input.windGustMph);
  let detail = `Gusts up to ${gust} mph today.`;
  if (level === "elevated") {
    detail = `Dry air and gusts up to ${gust} mph could spread pollen and mold spores today.`;
  } else if (level === "watch") {
    detail = `Expect gusts up to ${gust} mph today.`;
  }

  return { level, label: labels[level], detail, gustMph: gust, dry, activePollen };
}
