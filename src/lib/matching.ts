import { ALLERGENS } from "./allergens.ts";
import type { AllergenDefinition } from "./types.ts";

const STOP = new Set(["family", "pollen", "all", "types", "with", "air", "bladders", "the", "and"]);

export function normalizeName(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(raw: string): Set<string> {
  return new Set(normalizeName(raw).split(" ").filter((t) => t.length > 1 && !STOP.has(t)));
}

export interface SpeciesMatch {
  allergen: AllergenDefinition;
  familyMatch: boolean;
  note?: string;
}

const GRASS_SPECIES = new Set(["bermuda", "bahia", "johnson", "perennial-rye", "timothy"]);
const CHENO_AMARANTH = new Set(["lambs-quarter", "russian-thistle", "pigweed"]);

/**
 * Map a NAB (or Google / clinic) species name onto zero or more canonical IDs.
 * One station row can legitimately feed several user selections (e.g. Poaceae →
 * General Grass plus a selected grass species, with an honesty note).
 */
export function matchSpecies(name: string, commonName = ""): SpeciesMatch[] {
  const hay = normalizeName(`${name} ${commonName}`);
  const hayTokens = tokens(`${name} ${commonName}`);
  if (!hay) return [];

  const hits: SpeciesMatch[] = [];

  for (const allergen of ALLERGENS) {
    if (allergen.indoor) continue;
    const result = scoreAllergen(allergen, hay, hayTokens, name, commonName);
    if (result) hits.push(result);
  }

  return dedupe(hits);
}

function scoreAllergen(
  allergen: AllergenDefinition,
  hay: string,
  hayTokens: Set<string>,
  name: string,
  commonName: string,
): SpeciesMatch | null {
  const aliases = allergen.aliases.map(normalizeName).filter(Boolean);

  const exact = aliases.some((alias) => hay === alias || hayTokens.has(alias));
  const phrase = aliases.some((alias) => alias.includes(" ") && hay.includes(alias));
  const contained = aliases.some((alias) => alias.length >= 4 && hayTokens.has(alias));

  if (allergen.id === "mountain-cedar") {
    const isCypressOnly =
      /\bcypress\b/.test(hay) && !/\bcedar\b|\bjuniper\b|\bcupressaceae\b/.test(hay);
    if (isCypressOnly) return null;
    if (/\bcupressaceae\b|\bjuniper\b|\bcedar\b|\bjuniperus\b/.test(hay)) {
      const family = /\bcupressaceae\b/.test(hay) && !/\bcedar\b|\bjuniper\b/.test(hay);
      return {
        allergen,
        familyMatch: family,
        note: family
          ? "Station reports Cupressaceae (cedar / juniper / cypress family)."
          : undefined,
      };
    }
    return exact || phrase || contained ? { allergen, familyMatch: false } : null;
  }

  if (allergen.id === "cypress") {
    if (/\bcypress\b|\btaxodium\b|\bcupressus\b/.test(hay)) {
      return { allergen, familyMatch: false };
    }
    if (/\bcupressaceae\b/.test(hay) && !/\bcedar\b|\bjuniper\b/.test(hay)) {
      return {
        allergen,
        familyMatch: true,
        note: "Station reports Cupressaceae family, not cypress specifically.",
      };
    }
    return null;
  }

  if (GRASS_SPECIES.has(allergen.id)) {
    if (exact || phrase || aliases.some((a) => hay.includes(a) && a.length > 4)) {
      return { allergen, familyMatch: false };
    }
    if (/\b(gramineae|poaceae|grass family|graminales)\b/.test(hay) || hay === "grass") {
      return {
        allergen,
        familyMatch: true,
        note: "Station reports grass family, not this species.",
      };
    }
    return null;
  }

  if (allergen.id === "grass") {
    if (/\b(gramineae|poaceae|grass family|graminales)\b/.test(hay) || hay === "grass") {
      return { allergen, familyMatch: false };
    }
    return null;
  }

  if (CHENO_AMARANTH.has(allergen.id)) {
    const specific = aliases.filter((a) => !["chenopodiaceae", "amaranthaceae"].includes(a));
    if (specific.some((a) => hay.includes(a))) {
      return { allergen, familyMatch: false };
    }
    if (/\bchenopodiaceae\b|\bamaranthaceae\b|\bgoosefoot\b/.test(hay)) {
      return {
        allergen,
        familyMatch: true,
        note: "Station reports Chenopodiaceae / Amaranthaceae as a group.",
      };
    }
    return null;
  }

  if (allergen.id === "total-mold") {
    if (/\b(other fungi|total fungi|total mold|unidentified fungi)\b/.test(hay) || hay === "mold" || hay === "fungi") {
      return { allergen, familyMatch: false };
    }
    return null;
  }

  if (allergen.id === "pine") {
    if (/\bpinaceae\b|\bpinus\b|\bpine\b/.test(hay)) return { allergen, familyMatch: /\bpinaceae\b/.test(hay) };
    return null;
  }

  if (!(exact || phrase || contained)) return null;

  if (allergen.id === "oak" && /\bpollen\b/.test(hay) && !/\boak\b|\bquercus\b/.test(hay)) return null;

  void name;
  void commonName;
  return { allergen, familyMatch: false };
}

function dedupe(hits: SpeciesMatch[]): SpeciesMatch[] {
  const seen = new Set<string>();
  const out: SpeciesMatch[] = [];
  for (const hit of hits) {
    if (seen.has(hit.allergen.id)) continue;
    seen.add(hit.allergen.id);
    out.push(hit);
  }
  return out;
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
