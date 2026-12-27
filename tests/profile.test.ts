import { describe, expect, it } from "vitest";
import { applyPreset, defaultProfile, parseProfile, profileFromHash, profileToHash } from "../src/lib/profile.ts";

describe("profile", () => {
  it("defaults to Austin, Texas and the Central Texas preset without personal medical data", () => {
    const profile = defaultProfile();
    expect(profile.location.name).toBe("Austin, Texas");
    expect(profile.location.latitude).toBe(30.2672);
    expect(profile.location.longitude).toBe(-97.7431);
    expect(profile.allergens.some((a) => a.id === "mountain-cedar")).toBe(true);
    const blob = JSON.stringify(profile);
    expect(blob).not.toMatch(/sharan|sprakas|lab report|ige/i);
    expect(blob.toLowerCase()).not.toContain("cedar park");
    expect(blob).not.toContain("78613");
  });

  it("round-trips through a URL hash", () => {
    const profile = defaultProfile();
    const restored = profileFromHash(profileToHash(profile));
    expect(restored?.stationId).toBe(profile.stationId);
    expect(restored?.allergens?.map((a) => a.id)).toEqual(profile.allergens.map((a) => a.id));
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
