import { describe, expect, it } from "vitest";
import { collectDigestItems, formatDailyDigest } from "../src/lib/alerts.ts";
import { buildDashboardRows, summarizeReadings } from "../src/lib/dashboard.ts";
import { GEORGETOWN_STATION_ID } from "../src/lib/constants.ts";
import { DEFAULT_LOCATION, defaultProfile } from "../src/lib/profile.ts";
import { effectiveThreshold, meetsThreshold } from "../src/lib/severity.ts";
import { calculateWindRisk } from "../src/lib/wind-risk.ts";
import type { AllergyProfile, NormalizedCount, StationSnapshot } from "../src/lib/types.ts";

function count(
  partial: Pick<NormalizedCount, "canonicalId" | "count" | "severity"> & Partial<NormalizedCount>,
): NormalizedCount {
  return {
    nabName: partial.nabName ?? partial.canonicalId ?? "unknown",
    commonName: partial.commonName ?? "",
    nabCategory: partial.nabCategory ?? "TREE",
    unit: "grains/m³",
    familyMatch: false,
    ...partial,
  };
}

function snapshot(counts: NormalizedCount[]): StationSnapshot {
  return {
    station: {
      id: GEORGETOWN_STATION_ID,
      name: "Allergy & Asthma Center of Georgetown",
      displayCity: "Austin Area (Georgetown)",
      city: "Georgetown",
      state: "TX",
      country: "US",
      latitude: 30.61,
      longitude: -97.68,
      isOnMap: true,
      displayType: "ALL",
      distanceMiles: 11,
    },
    countedOn: "2026-12-23",
    fetchedAt: "2026-12-27T00:00:00.000Z",
    source: "aaaai-graphql",
    counts,
    scales: [],
  };
}

const profile: AllergyProfile = {
  ...defaultProfile(),
  location: DEFAULT_LOCATION,
  allergens: [
    { id: "mountain-cedar", sensitivity: "strong" },
    { id: "oak", sensitivity: "moderate" },
    { id: "grass", sensitivity: "mild" },
    { id: "dust-mites", sensitivity: "moderate" },
  ],
  alertThreshold: "moderate",
};

describe("personalized filtering", () => {
  it("distinguishes a detection, a measured zero, and an allergen at home", () => {
    const rows = buildDashboardRows(
      profile,
      snapshot([
        count({ canonicalId: "mountain-cedar", count: 201, severity: "high", nabCategory: "TREE" }),
        count({ canonicalId: "oak", count: 0, severity: "none", nabCategory: "TREE" }),
        count({ canonicalId: "grass", count: 0, severity: "none", nabCategory: "GRASS" }),
      ]),
    );
    expect(rows.find((r) => r.allergen.id === "mountain-cedar")?.bucket).toBe("detected");
    expect(rows.find((r) => r.allergen.id === "oak")?.bucket).toBe("undetected");
    expect(rows.find((r) => r.allergen.id === "dust-mites")?.bucket).toBe("indoor");
    expect(rows.find((r) => r.allergen.id === "dust-mites")?.count).toBeNull();
  });

  it("keeps missing measurements distinct from measured zeros", () => {
    const rows = buildDashboardRows(profile, snapshot([count({ canonicalId: "oak", count: 0, severity: "none" })]));
    expect(rows.find(r => r.allergen.id === "mountain-cedar")).toMatchObject({ bucket: "unreported", count: null });
    expect(rows.find(r => r.allergen.id === "oak")).toMatchObject({ bucket: "undetected", count: 0 });
    expect(summarizeReadings(rows).detail).toMatch(/missing|no reading/i);
    expect(summarizeReadings(buildDashboardRows(profile, null)).title).toMatch(/no readings/i);
  });

  it("describes levels in order without treating a positive count as high", () => {
    const rows = buildDashboardRows(profile, snapshot([
      count({ canonicalId: "oak", count: 4, severity: "low" }),
      count({ canonicalId: "grass", count: 8, severity: "moderate" }),
      count({ canonicalId: "mountain-cedar", count: 201, severity: "high" }),
    ]));
    expect(summarizeReadings(rows)).toEqual({
      title: "Mountain cedar was high.",
      detail: "Grass pollen was moderate. Oak was low.",
    });
  });

  it("reports one grass measurement even when several grasses are tracked", () => {
    const rows = buildDashboardRows({
      ...profile,
      allergens: [{ id: "grass", sensitivity: "mild" }, { id: "bermuda", sensitivity: "strong" }],
    }, snapshot([
      count({ canonicalId: "grass", nabName: "Poaceae", count: 2, severity: "low" }),
      count({ canonicalId: "bermuda", nabName: "Poaceae", count: 2, severity: "low", familyMatch: true }),
    ]));
    expect(summarizeReadings(rows)).toEqual({ title: "Grass pollen was low.", detail: "" });
  });

  it("ranks High mountain cedar above Low mold even when mold's raw count is larger", () => {
    const rows = buildDashboardRows(
      {
        ...profile,
        allergens: [
          { id: "mountain-cedar", sensitivity: "strong" },
          { id: "total-mold", sensitivity: "mild" },
        ],
      },
      snapshot([
        count({ canonicalId: "mountain-cedar", count: 201, severity: "high", nabCategory: "TREE" }),
        count({ canonicalId: "total-mold", count: 4076, severity: "low", nabCategory: "MOLD" }),
      ]),
    );
    expect(rows[0]?.allergen.id).toBe("mountain-cedar");
    expect(rows[1]?.allergen.id).toBe("total-mold");
  });

  it("never includes allergens the user did not select", () => {
    const rows = buildDashboardRows(
      profile,
      snapshot([count({ canonicalId: "ragweed", count: 80, severity: "high", nabCategory: "WEED" })]),
    );
    expect(rows.map((r) => r.allergen.id)).not.toContain("ragweed");
  });
});

describe("alert formatting", () => {
  it("includes only selected allergens at or above the effective threshold", () => {
    const snap = snapshot([
      count({ canonicalId: "mountain-cedar", count: 201, severity: "high", nabCategory: "TREE" }),
      count({ canonicalId: "oak", count: 4, severity: "low", nabCategory: "TREE" }),
      count({ canonicalId: "grass", count: 12, severity: "moderate", nabCategory: "GRASS" }),
    ]);
    const items = collectDigestItems(profile, snap);
    expect(items.map((i) => i.label)).toEqual(["Mountain cedar"]);
  });

  it("strong sensitivity alerts one band earlier", () => {
    expect(effectiveThreshold("moderate", "strong")).toBe("low");
    expect(meetsThreshold("low", "low")).toBe(true);
    const lowered: AllergyProfile = {
      ...profile,
      allergens: [{ id: "oak", sensitivity: "strong" }],
    };
    const items = collectDigestItems(
      lowered,
      snapshot([count({ canonicalId: "oak", count: 4, severity: "low", nabCategory: "TREE" })]),
    );
    expect(items).toHaveLength(1);
  });

  it("writes an honest digest with the exact count date", () => {
    const snap = snapshot([
      count({ canonicalId: "mountain-cedar", count: 201, severity: "high", nabName: "Cupressaceae" }),
    ]);
    const digest = formatDailyDigest({
      profile,
      snapshot: snap,
      wind: calculateWindRisk({
        windGustMph: 28,
        precipitationMm: 0,
        humidityPct: 20,
        hasActiveOutdoorPollen: true,
      }),
      today: "2026-12-27",
    });
    expect(digest.empty).toBe(false);
    expect(digest.text).toContain("Dec 23, 2026");
    expect(digest.text).toContain("Mountain cedar — High (201 grains/m³)");
    expect(digest.text).toContain("gusts up to 28 mph");
    expect(digest.text).toContain("dust mites");
    expect(digest.text).not.toContain("Oak —");
  });

  it("says so when nothing meets the threshold", () => {
    const digest = formatDailyDigest({
      profile,
      snapshot: snapshot([count({ canonicalId: "oak", count: 0, severity: "none" })]),
      wind: calculateWindRisk({
        windGustMph: 8,
        precipitationMm: 0,
        humidityPct: 50,
        hasActiveOutdoorPollen: false,
      }),
      today: "2026-12-27",
    });
    expect(digest.empty).toBe(true);
    expect(digest.text).toMatch(/no readings reached your alert levels/i);
  });
});
