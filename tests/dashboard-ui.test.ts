import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PersonalReadings, PollenNow } from "../src/components/Readings.tsx";
import { WeatherNow } from "../src/components/Weather.tsx";
import { buildDashboardRows } from "../src/lib/dashboard.ts";
import { localDate } from "../src/lib/dates.ts";
import { normalizeCollections, seedStations } from "../src/lib/nab.ts";
import { defaultProfile } from "../src/lib/profile.ts";
import type { AllergyProfile, StationSnapshot } from "../src/lib/types.ts";

const profile = defaultProfile();
const report: StationSnapshot = {
  station: seedStations().find(s => s.id === profile.stationId)!,
  countedOn: "2026-12-23",
  fetchedAt: "2026-12-27T01:00:00Z",
  source: "aaaai-graphql",
  scales: [],
  counts: normalizeCollections([
    { value: 201, allergen: { name: "Cupressaceae", commonName: "Juniper family, Cedar", category: "TREE", type: "POLLEN" } },
    { value: 0, allergen: { name: "Quercus", commonName: "Oak", category: "TREE", type: "POLLEN" } },
  ]),
};

const noop = () => {};
function render(snapshot: StationSnapshot | null | undefined, list: AllergyProfile = profile) {
  const props = {
    rows: buildDashboardRows(list, snapshot ?? null), snapshot, edit: noop, chooseCity: noop,
    wind: null, today: "2026-12-26", retry: noop,
  };
  return {
    summary: renderToStaticMarkup(createElement(PollenNow, props)),
    details: renderToStaticMarkup(createElement(PersonalReadings, props)),
  };
}

describe("daily report", () => {
  it("dates the actual measurement, identifies grouped pollen, and separates unreported allergens from zero", () => {
    const { summary, details } = render(report);
    expect(summary).toContain("Last measured");
    expect(summary).toContain("Dec 23, 2026");
    expect(summary).not.toContain("Dec 27");
    expect(summary).toContain("Cypress family pollen was high.");
    expect(details).toContain("201 grains/m³");
    expect(details).toMatch(/None detected<[^>]+><p[^>]*>Oak<\/p>/);
    expect(details).toContain("No reading from this station");
    expect(details).toContain("Pollen stations don’t measure dust mites.");
  });

  it("keeps scientific abbreviations in both home descriptions", () => {
    const allergens = ["dust-mite-pteronyssinus", "dust-mite-farinae"].map(id => ({ ...profile.allergens[0], id }));
    const { summary, details } = render(report, { ...profile, allergens });
    const sentence = "Pollen stations don’t measure dust mite (D. pteronyssinus) and dust mite (D. farinae).";
    expect(summary).toContain(sentence);
    expect(details).toContain(sentence);
  });

  it("uses a separate zero count ahead of a higher group count and labels a combined mold reading once", () => {
    const snapshot = { ...report, counts: normalizeCollections([
      { value: 75, allergen: { name: "Poaceae", commonName: "Grass family", category: "GRASS", type: "POLLEN" } },
      { value: 0, allergen: { name: "Cynodon dactylon", commonName: "Bermuda grass", category: "GRASS", type: "POLLEN" } },
      { value: 34, allergen: { name: "Aspergillus/Penicillium", commonName: "", category: "MOLD", type: "SPORE" } },
    ]) };
    const item = profile.allergens[1];
    const list = { ...profile, allergens: ["bermuda", "penicillium", "aspergillus"].map(id => ({ ...item, id })) };
    const { summary, details } = render(snapshot, list);
    expect(summary).toContain("Aspergillus and Penicillium mold was low.");
    expect(summary).toContain("No Bermuda grass detected.");
    expect(summary).not.toContain("Pine family");
    expect(details).toContain("The station counts both molds together.");
    expect(details).toMatch(/None detected<[^>]+><p[^>]*>Bermuda grass/);
    expect(details.split("All station readings")[0].match(/34 spores/g)).toHaveLength(1);
  });

  it("does not report a quiet day when a station is loading or unavailable", () => {
    for (const snapshot of [null, undefined]) {
      const { summary, details } = render(snapshot);
      expect(summary + details).not.toMatch(/none detected|last measured/i);
      expect(summary).toContain(snapshot === undefined ? "Checking local" : "Try again");
    }
  });

  it("offers a way to personalize an empty or home-only list", () => {
    for (const allergens of [[], profile.allergens.filter(a => a.id === "dust-mites")]) {
      const { summary } = render(report, { ...profile, allergens });
      expect(summary).toContain("Choose allergens");
      expect(summary).not.toContain("was high");
    }
  });

  it("uses the city’s date even after midnight UTC and shows weather without a station reading", () => {
    expect(localDate("America/Chicago", new Date("2026-12-27T01:00:00Z"))).toBe("2026-12-26");
    const weather = renderToStaticMarkup(createElement(WeatherNow, {
      location: profile.location, chooseCity: noop, retry: noop,
      weather: {
        current: {
          time: "2026-12-26T19:00", timezone: "America/Chicago", temperatureF: 59,
          humidityPct: 40, windSpeedMph: 8, windGustMph: 15, precipitationMm: 0, weatherCode: 2, isDay: false,
        },
        daily: [],
      },
    }));
    expect(weather).toContain("Austin, Texas");
    expect(weather).toContain("Saturday, December 26");
    expect(weather).toContain("Partly cloudy");
    expect(weather).toContain("Wind 8 mph");
    expect(weather).toContain("40% humidity");
  });
});
