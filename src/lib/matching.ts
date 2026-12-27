import { ALLERGENS, ALLERGEN_BY_ID, normalizeName } from "./allergens.ts";
import type { AllergenDefinition } from "./types.ts";

export { normalizeName };

export interface SpeciesMatch {
  allergen: AllergenDefinition;
  familyMatch: boolean;
  groupLabel?: string;
  note?: string;
}

function direct(id: string): SpeciesMatch {
  return { allergen: ALLERGEN_BY_ID[id], familyMatch: false };
}

// The common name on a combined NAB row often lists examples. None of them
// has an individual count unless it also appears on a separate row.
function shared(ids: string[], groupLabel: string, note: string): SpeciesMatch[] {
  return ids.map(id => ({ allergen: ALLERGEN_BY_ID[id], familyMatch: true, groupLabel, note }));
}

const species = [
  { id: "arizona-ash", parent: "ash", genus: "fraxinus", label: "Ash" },
  { id: "virginia-live-oak", parent: "oak", genus: "quercus", label: "Oak" },
  { id: "american-elm", parent: "elm", genus: "ulmus", label: "Elm" },
  { id: "short-ragweed", parent: "ragweed", genus: "ambrosia", label: "Ragweed" },
  { id: "english-plantain", parent: "plantain", genus: "plantago", label: "Plantain" },
];

const grassIds = ALLERGENS.filter(a => a.category === "grass" && a.id !== "grass").map(a => a.id);

function matchesAlias(id: string, text: string) {
  return ALLERGEN_BY_ID[id].aliases.some(alias => ` ${text} `.includes(` ${normalizeName(alias)} `));
}

export function matchSpecies(name: string, commonName = ""): SpeciesMatch[] {
  const taxon = normalizeName(name);
  const common = normalizeName(commonName);
  const text = `${taxon} ${common}`.trim();
  if (!text) return [];

  if (/\b(cupressaceae|cypress family)\b/.test(text)) {
    return shared(["mountain-cedar", "cypress"], "Cypress family pollen",
      "One count covers junipers, including mountain cedar, and cypresses.");
  }
  if (/\b(juniperus ashei|ashe juniper|mountain cedar)\b/.test(text)) return [direct("mountain-cedar")];
  if (/^juniperus (?!spp?$)/.test(taxon) || /^cedrus\b/.test(taxon)) return [];
  if (/\b(juniper|juniperus|cedar)\b/.test(text)) {
    return shared(["mountain-cedar"], "Cedar and juniper pollen", "The station groups cedars and junipers together.");
  }
  if (/\bpinaceae\b|\bpine family\b/.test(text)) {
    return shared(["pine"], "Pine family pollen", "This count includes other trees in the pine family.");
  }
  if (/\b(gramineae|poaceae|grass family|graminales|all grasses)\b/.test(text)
      || /^(grass|grasses|grass pollen)$/.test(taxon || common)) {
    return [direct("grass"), ...shared(grassIds, "Grass pollen", "The station counts all grasses together.")];
  }
  for (const id of grassIds) {
    const botanical = normalizeName(ALLERGEN_BY_ID[id].scientific);
    const genus = botanical.split(" ")[0];
    if (text.includes(botanical) || text.includes(normalizeName(ALLERGEN_BY_ID[id].label))) return [direct(id)];
    if (taxon === genus || taxon === `${genus} spp` || (id === "perennial-rye" && /^(ryegrass|rye grass)$/.test(taxon))) {
      const label = ALLERGEN_BY_ID[id].scientific.split(" ")[0];
      return shared([id], `${label} pollen`, "This count includes related grasses.");
    }
    if (taxon.startsWith(`${genus} `)) return [];
  }
  if (/\b(chenopodiaceae|amaranthaceae|cheno am|cheno amaranth|chenopod(s|ium)? amaranth(s|us)?)\b/.test(text)) {
    return shared(["lambs-quarter", "russian-thistle", "pigweed"], "Chenopod and amaranth pollen",
      "One count covers lamb’s quarters, Russian thistle and related weeds.");
  }
  if (/^(chenopodium|chenopod|goosefoot)( spp?)?$/.test(taxon || common) && !/album|lamb s quarter|lambs quarter/.test(text)) {
    return shared(["lambs-quarter"], "Goosefoot pollen", "This count includes several types of goosefoot.");
  }
  if (/^salsola( spp?)?$/.test(taxon || common) && !/russian thistle/.test(text)) {
    return shared(["russian-thistle"], "Salsola pollen", "This count includes Russian thistle and related weeds.");
  }
  if (/^chenopodium (?!album\b|spp?$)|^salsola (?!(tragus|kali)\b|spp?$)/.test(taxon)) return [];
  if (/\b(aspergillus|asp)\b/.test(text) && /\b(penicillium|pen)\b/.test(text)) {
    return shared(["aspergillus", "penicillium"], "Aspergillus and Penicillium mold",
      "The station counts both molds together.");
  }
  if (/\b(other fungi|total fungi|total mold|unidentified fungi)\b/.test(text) || /^(mold|fungi)$/.test(taxon)) {
    return [direct("total-mold")];
  }

  for (const { id, parent, genus, label } of species) {
    if (matchesAlias(id, text)) return [direct(parent), direct(id)];
    // A different named species (e.g. white oak) cannot stand in for this one.
    if ([genus, parent, `${parent} pollen`, `${genus} spp`].includes(taxon || common)) {
      return [direct(parent), ...shared([id], `${label} pollen`, `The station groups all types of ${label.toLowerCase()} together.`)];
    }
  }

  return ALLERGENS
    .filter(a => !a.indoor && a.id !== "total-mold" && a.id !== "grass" && a.id !== "mountain-cedar")
    .filter(a => matchesAlias(a.id, text))
    .map(a => direct(a.id));
}

export function googlePlantToCanonical(code: string, displayName = ""): string | null {
  const map: Record<string, string | null> = {
    ALDER: "alder",
    ASH: "ash",
    BIRCH: "birch",
    COTTONWOOD: "cottonwood",
    ELM: "elm",
    MAPLE: "maple",
    OAK: "oak",
    PINE: "pine",
    JUNIPER: "mountain-cedar",
    CYPRESS_PINE: "cypress",
    CYPRESS: "cypress",
    RAGWEED: "ragweed",
    MUGWORT: "mugwort",
    GRAMINALES: "grass",
    GRASS: "grass",
    OLIVE: null,
  };
  const upper = code.toUpperCase();
  if (upper in map) return map[upper];
  const matches = matchSpecies(displayName || code);
  return matches[0]?.allergen.id ?? null;
}
