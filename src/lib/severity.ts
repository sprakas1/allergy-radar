import type { NabCategory, NabScale, Severity } from "./types.ts";

export const SEVERITY_RANK: Record<Severity, number> = {
  none: 0,
  low: 1,
  moderate: 2,
  high: 3,
  "very-high": 4,
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  none: "None detected",
  low: "Low",
  moderate: "Moderate",
  high: "High",
  "very-high": "Very high",
};

/** NAB master scale (grains or spores per cubic meter). */
export const DEFAULT_SCALES: NabScale[] = [
  { category: "TREE", range1Begin: 0, range2Begin: 15, range3Begin: 90, range4Begin: 1500 },
  { category: "GRASS", range1Begin: 0, range2Begin: 5, range3Begin: 20, range4Begin: 200 },
  { category: "WEED", range1Begin: 0, range2Begin: 10, range3Begin: 50, range4Begin: 500 },
  { category: "MOLD", range1Begin: 0, range2Begin: 6500, range3Begin: 13000, range4Begin: 50000 },
  { category: "UNIDENTIFIED", range1Begin: 0, range2Begin: 15, range3Begin: 90, range4Begin: 1500 },
];

export function scaleFor(category: NabCategory, scales: NabScale[] = DEFAULT_SCALES): NabScale {
  return scales.find((s) => s.category === category) ?? DEFAULT_SCALES[0];
}

/**
 * NAB rangeNBegin is the inclusive start of that band:
 *   range1 = absent/none, range2 = low→moderate boundary, range3 = high, range4 = very high.
 * Counts of 0 are None; 1 through (range2Begin - 1) are Low.
 */
export function severityFromCount(
  count: number,
  category: NabCategory,
  scales: NabScale[] = DEFAULT_SCALES,
): Severity {
  if (!Number.isFinite(count) || count <= 0) return "none";
  const scale = scaleFor(category, scales);
  if (count < scale.range2Begin) return "low";
  if (count < scale.range3Begin) return "moderate";
  if (count < scale.range4Begin) return "high";
  return "very-high";
}

export function meetsThreshold(severity: Severity, threshold: Severity): boolean {
  return SEVERITY_RANK[severity] >= SEVERITY_RANK[threshold] && severity !== "none";
}

/** Strong sensitivity alerts one band earlier; mild waits for High. */
export function effectiveThreshold(base: Severity, sensitivity: "mild" | "moderate" | "strong"): Severity {
  if (sensitivity === "strong") {
    if (base === "very-high") return "high";
    if (base === "high") return "moderate";
    if (base === "moderate") return "low";
    return base;
  }
  if (sensitivity === "mild") {
    if (base === "low") return "moderate";
    if (base === "moderate") return "high";
    return base;
  }
  return base;
}
