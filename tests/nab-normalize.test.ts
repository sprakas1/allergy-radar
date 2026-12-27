import { describe, expect, it } from "vitest";
import { nearestStations } from "../src/lib/geo.ts";
import { normalizeCollections, seedStations } from "../src/lib/nab.ts";
import { GEORGETOWN_STATION_ID } from "../src/lib/constants.ts";
import type { NabCategory } from "../src/lib/types.ts";

function row(name: string, commonName: string, category: NabCategory, value: number, type = "POLLEN") {
  return { value, allergen: { name, commonName, category, type } };
}

describe("normalizeCollections", () => {
  it("keeps the physical count and NAB severity bands", () => {
    const counts = normalizeCollections([
      row("Cupressaceae", "Juniper family, Cedar", "TREE", 201),
      row("Gramineae / Poaceae", "Grass Family, all types", "GRASS", 0),
      row("Other Fungi", "Any identified fungi not counted elsewhere", "MOLD", 4076, "SPORE"),
    ]);
    const cedar = counts.find((c) => c.canonicalId === "mountain-cedar");
    expect(cedar?.count).toBe(201);
    expect(cedar?.severity).toBe("high");
    expect(cedar?.unit).toBe("grains/m³");

    const mold = counts.find((c) => c.canonicalId === "total-mold");
    expect(mold?.count).toBe(4076);
    expect(mold?.severity).toBe("low");
    expect(mold?.unit).toBe("spores/m³");

    const grass = counts.find((c) => c.canonicalId === "grass");
    expect(grass?.count).toBe(0);
    expect(grass?.severity).toBe("none");
  });

  it("preserves unmatched NAB rows so the all-species table can show them", () => {
    const counts = normalizeCollections([row("Unidentified Pollen", "All other pollen", "UNIDENTIFIED", 3)]);
    expect(counts[0]?.canonicalId).toBeNull();
    expect(counts[0]?.count).toBe(3);
    expect(counts[0]?.severity).toBe("low");
  });
});

describe("nearestStations", () => {
  it("selects Georgetown for Cedar Park, TX", () => {
    const nearby = nearestStations(seedStations(), 30.5052, -97.82029, 3);
    expect(nearby[0]?.id).toBe(GEORGETOWN_STATION_ID);
    expect(nearby[0]?.distanceMiles).toBeGreaterThan(5);
    expect(nearby[0]?.distanceMiles).toBeLessThan(20);
  });

  it("prefers a public map station over a closer unpublished site", () => {
    const chicago = nearestStations(seedStations(), 41.85, -87.65, 3);
    expect(chicago[0]?.isOnMap).toBe(true);
    expect(chicago[0]?.displayCity).toMatch(/Melrose Park|Chicago/i);
  });
});
