import { describe, expect, it } from "vitest";
import { googlePlantToCanonical, matchSpecies, normalizeName } from "../src/lib/matching.ts";

describe("normalizeName", () => {
  it("strips punctuation and case", () => {
    expect(normalizeName("Gramineae / Poaceae")).toBe("gramineae poaceae");
  });
});

describe("matchSpecies", () => {
  it("maps Cupressaceae / Cedar to mountain cedar", () => {
    const hits = matchSpecies("Cupressaceae", "Juniper family, Cedar");
    expect(hits.map((h) => h.allergen.id)).toContain("mountain-cedar");
    expect(hits.map((h) => h.allergen.id)).not.toContain("cypress");
  });

  it("maps cypress without treating it as mountain cedar", () => {
    const hits = matchSpecies("Taxodium", "Bald Cypress");
    expect(hits.map((h) => h.allergen.id)).toEqual(["cypress"]);
  });

  it("maps oak, elm, pecan, and ragweed by latin or common name", () => {
    expect(matchSpecies("Quercus", "Oak")[0]?.allergen.id).toBe("oak");
    expect(matchSpecies("Ulmus", "Elm")[0]?.allergen.id).toBe("elm");
    expect(matchSpecies("Carya", "Hickory, Pecan")[0]?.allergen.id).toBe("pecan");
    expect(matchSpecies("Ambrosia", "Ragweed")[0]?.allergen.id).toBe("ragweed");
  });

  it("maps Poaceae to general grass and selected grass species as a family match", () => {
    const hits = matchSpecies("Gramineae / Poaceae", "Grass Family, all types");
    const ids = hits.map((h) => h.allergen.id);
    expect(ids).toContain("grass");
    expect(ids).toContain("bermuda");
    expect(hits.find((h) => h.allergen.id === "bermuda")?.familyMatch).toBe(true);
    expect(hits.find((h) => h.allergen.id === "grass")?.familyMatch).toBe(false);
  });

  it("maps Chenopodiaceae group to lamb's quarter, pigweed, and russian thistle", () => {
    const hits = matchSpecies("Chenopodiaceae/Amaranthaceae", "Goosefoot, Lamb's Quarters, Pigweed");
    const ids = hits.map((h) => h.allergen.id).sort();
    expect(ids).toEqual(["lambs-quarter", "pigweed", "russian-thistle"]);
    expect(hits.find((h) => h.allergen.id === "russian-thistle")?.familyMatch).toBe(true);
    expect(hits.find((h) => h.allergen.id === "pigweed")?.familyMatch).toBe(false);
  });

  it("maps Other Fungi to total mold only", () => {
    const hits = matchSpecies("Other Fungi", "Any identified fungi not counted elsewhere");
    expect(hits.map((h) => h.allergen.id)).toEqual(["total-mold"]);
  });

  it("does not invent matches for unidentified pollen", () => {
    expect(matchSpecies("Unidentified Pollen", "All other pollen not identified")).toEqual([]);
  });
});

describe("googlePlantToCanonical", () => {
  it("maps Google plant codes", () => {
    expect(googlePlantToCanonical("JUNIPER")).toBe("mountain-cedar");
    expect(googlePlantToCanonical("GRAMINALES")).toBe("grass");
    expect(googlePlantToCanonical("RAGWEED")).toBe("ragweed");
    expect(googlePlantToCanonical("OLIVE")).toBeNull();
  });
});
