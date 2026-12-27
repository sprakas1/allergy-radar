import { describe, expect, it } from "vitest";
import { applyPreset, defaultProfile, mergeProfile, parseProfile, profileFromHash, profileToHash } from "../src/lib/profile.ts";

describe("profile", () => {
  it("defaults to Austin, Texas and the Central Texas preset without personal medical data", () => {
    const profile = defaultProfile();
    expect(profile.location).toEqual({
      name: "Austin, Texas",
      latitude: 30.2672,
      longitude: -97.7431,
      admin1: "Texas",
      country: "United States",
      timezone: "America/Chicago",
    });
    expect(profile.allergens.some((a) => a.id === "mountain-cedar")).toBe(true);
    expect(Object.keys(profile).sort()).toEqual([
      "alertThreshold", "allergens", "location", "stationId", "timezone", "version",
    ]);
    for (const item of profile.allergens) expect(Object.keys(item).sort()).toEqual(["id", "sensitivity"]);
  });

  it("round-trips through a URL hash", () => {
    const profile = defaultProfile();
    const restored = profileFromHash(profileToHash(profile));
    expect(restored?.stationId).toBe(profile.stationId);
    expect(restored?.allergens).toEqual(profile.allergens);
  });

  it("keeps an empty list empty when shared", () => {
    expect(profileFromHash(profileToHash({ ...defaultProfile(), allergens: [] }))?.allergens).toEqual([]);
  });

  it("ignores unknown allergen ids on import", () => {
    const parsed = parseProfile({
      version: 1,
      location: { name: "Austin, TX", latitude: 30.27, longitude: -97.74 },
      stationId: "abc",
      allergens: [{ id: "not-real", sensitivity: "strong" }, { id: "oak", sensitivity: "mild" }],
      alertThreshold: "high",
    });
    expect(parsed.allergens).toEqual([{ id: "oak", sensitivity: "mild" }]);
    expect(parsed.alertThreshold).toBe("high");
  });

  it("applies a regional preset", () => {
    const next = applyPreset(defaultProfile(), "northeast-spring");
    expect(next.allergens.map((a) => a.id)).toContain("birch");
    expect(next.allergens.map((a) => a.id)).not.toContain("mountain-cedar");
  });
});

describe("profile links", () => {
  it("replaces selections and keeps precise coordinates in the share fragment", () => {
    const example = { ...defaultProfile(), allergens: defaultProfile().allergens.slice(1, 2) };
    example.location.latitude = 30.2672001;
    const hash = profileToHash(example);
    expect(hash.startsWith("#")).toBe(true);
    const imported = mergeProfile(defaultProfile(), profileFromHash(hash)!);
    expect(imported.allergens).toEqual(example.allergens);
    expect(imported.location.latitude).toBe(example.location.latitude);
  });

  it("supports legacy links and encoded profile exports", () => {
    const link = "#lat=30.2672&lon=-97.7431&city=Austin%2C+Texas&th=moderate&a=oak:o";
    const imported = mergeProfile(defaultProfile(), profileFromHash(link)!);
    expect(imported.allergens.map(a => a.id)).toEqual(["oak"]);
    const json = JSON.stringify(defaultProfile());
    for (const payload of [encodeURIComponent(json), Buffer.from(json).toString("base64url")]) {
      expect(profileFromHash(`#profile=${payload}`)).toEqual(defaultProfile());
    }
  });

  it("keeps a shared city's location intact after reloading from storage", () => {
    const link = "#lat=51.5072&lon=-0.1276&city=London&tz=Europe%2FLondon&a=grass:o";
    const profile = mergeProfile(defaultProfile(), profileFromHash(link)!);
    expect(parseProfile(JSON.parse(JSON.stringify(profile))).location).toEqual(profile.location);
  });

  it.each(["#unrelated", "#a=", "#a=oak:bad", "#a=oak:o,unknown:o", "#a=constructor:s", "#a=oak:o,oak:s",
    "#a=oak:o&lat=94&lon=0", "#a=oak:o&lon=", "#a=oak:o&th=unknown", "#profile=%7B", "#profile=e30",
    "#profile=not-a-profile", "#profile=%7B%22allergens%22:%5Bnull%5D%7D",
  ])("rejects invalid links atomically (%s)", hash => {
    expect(profileFromHash(hash)).toBeNull();
  });
});
