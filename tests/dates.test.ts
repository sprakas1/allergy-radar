import { describe, expect, it } from "vitest";
import { calendarDaysBetween, freshnessNote, isLikelyWeekendGap } from "../src/lib/dates.ts";

describe("freshness", () => {
  it("never claims a Wednesday count is today on Saturday", () => {
    const note = freshnessNote("2026-12-23", "2026-12-26");
    expect(note).toMatch(/3 days old/);
    expect(note).toMatch(/Dec 23, 2026/);
    expect(note).not.toMatch(/Counted today/);
  });

  it("flags typical weekend publication gaps", () => {
    expect(isLikelyWeekendGap("2026-12-25", "2026-12-26")).toBe(true);
    expect(isLikelyWeekendGap("2026-12-23", "2026-12-24")).toBe(false);
    expect(calendarDaysBetween("2026-12-23", "2026-12-27")).toBe(4);
  });
});
