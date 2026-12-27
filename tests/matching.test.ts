import { describe, expect, it } from "vitest";
import { searchAllergens } from "../src/lib/allergens.ts";
import { googlePlantToCanonical, matchSpecies, normalizeName } from "../src/lib/matching.ts";

describe("normalizeName", () => {
  it("strips punctuation and case", () => {
    expect(normalizeName("Gramineae / Poaceae")).toBe("gramineae poaceae");
  });
});

describe("matchSpecies", () => {
  it("keeps the Georgetown Cupressaceae group broad even when it names cedar", () => {
    const hits = matchSpecies("Cupressaceae", "Juniper family, Cedar");
    expect(hits.map((h) => h.allergen.id)).toContain("mountain-cedar");
    expect(hits.map((h) => h.allergen.id)).toContain("cypress");
    expect(hits.every(h => h.familyMatch)).toBe(true);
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
    expect(hits.every(h => h.familyMatch)).toBe(true);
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

describe("catalog search and station names", () => {
  it.each([
    ["Mulberry", "Morus", "mulberry"], ["Mesquite", "Prosopis", "mesquite"],
    ["Hackberry", "Celtis", "hackberry"], ["Alder", "Alnus", "alder"],
    ["Pine", "Pinus", "pine"], ["Mountain cedar", "Juniperus ashei", "mountain-cedar"],
    ["Cypress", "Cupressus", "cypress"], ["Arizona Ash", "Fraxinus velutina", "arizona-ash"],
    ["Virginia Live Oak", "Quercus virginiana", "virginia-live-oak"],
    ["American Elm", "Ulmus americana", "american-elm"],
    ["Bahia grass", "Paspalum notatum", "bahia"], ["Johnson grass", "Sorghum halepense", "johnson"],
    ["Perennial rye grass", "Lolium perenne", "perennial-rye"], ["Bermuda grass", "Cynodon dactylon", "bermuda"],
    ["Short ragweed", "Ambrosia artemisiifolia", "short-ragweed"],
    ["Marsh elder", "Iva annua", "marsh-elder"], ["Lamb's Quarter", "Chenopodium album", "lambs-quarter"],
    ["Russian thistle", "Salsola tragus", "russian-thistle"], ["English plantain", "Plantago lanceolata", "english-plantain"],
    ["Penicillium mold", "Penicillium", "penicillium"],
  ])("finds %s by common and scientific names", (common, scientific, id) => {
    for (const term of [common, scientific]) {
      expect(searchAllergens(term).map(a => a.id)).toContain(id);
      expect(matchSpecies(term).some(hit => hit.allergen.id === id && !hit.familyMatch)).toBe(true);
    }
  });

  it.each(["pteronyssinus", "farinae"])("keeps D. %s separate from station counts", species => {
    const term = `Dermatophagoides ${species}`;
    expect(searchAllergens(term).map(a => a.id)).toEqual([`dust-mite-${species}`]);
    expect(matchSpecies(term)).toEqual([]);
  });

  it.each([
    ["Fraxinus", "ash", "arizona-ash"], ["Quercus", "oak", "virginia-live-oak"],
    ["Ulmus", "elm", "american-elm"], ["Ambrosia", "ragweed", "short-ragweed"],
    ["Plantago", "plantain", "english-plantain"],
  ])("keeps %s separate from species counts", (name, parent, species) => {
    const hits = matchSpecies(name);
    expect(hits.find(h => h.allergen.id === parent)?.familyMatch).toBe(false);
    expect(hits.find(h => h.allergen.id === species)?.familyMatch).toBe(true);
  });

  it("does not equate a different species or other fungi with a specific selection", () => {
    expect(matchSpecies("Quercus alba", "White oak").map(h => h.allergen.id)).toEqual(["oak"]);
    expect(matchSpecies("Sorghum bicolor", "Grain sorghum")).toEqual([]);
    expect(matchSpecies("Chenopodium murale")).toEqual([]);
    expect(matchSpecies("Salsola spp.")[0]?.familyMatch).toBe(true);
    expect(matchSpecies("Chenopodium/Amaranthus").map(h => h.allergen.id)).toContain("russian-thistle");
    expect(matchSpecies("Lolium", "Ryegrass")[0]?.familyMatch).toBe(true);
    expect(matchSpecies("Other Fungi").some(h => h.allergen.id === "penicillium")).toBe(false);
    expect(matchSpecies("Pinaceae", "Pine Family with air bladders")[0]?.familyMatch).toBe(true);
  });

  it("labels both molds in a combined count", () => {
    const hits = matchSpecies("Aspergillus/Penicillium");
    expect(hits.map(h => h.allergen.id).sort()).toEqual(["aspergillus", "penicillium"]);
    expect(hits.every(h => h.familyMatch && h.groupLabel?.includes("Penicillium"))).toBe(true);
  });
});
