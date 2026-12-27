import { describe, expect, it } from "vitest";
import { calculateWindRisk, GUST_ELEVATED_MPH } from "../src/lib/wind-risk.ts";

describe("calculateWindRisk", () => {
  it("flags dry + gusty + active pollen as elevated", () => {
    const risk = calculateWindRisk({
      windGustMph: 28,
      precipitationMm: 0,
      humidityPct: 20,
      hasActiveOutdoorPollen: true,
    });
    expect(risk.level).toBe("elevated");
    expect(risk.gustMph).toBe(28);
    expect(risk.dry).toBe(true);
  });

  it("uses 20 mph as the gust threshold", () => {
    expect(GUST_ELEVATED_MPH).toBe(20);
    const justUnder = calculateWindRisk({
      windGustMph: 19.4,
      precipitationMm: 0,
      humidityPct: 40,
      hasActiveOutdoorPollen: true,
    });
    expect(justUnder.level).toBe("calm");
  });

  it("is watch when gusty but wet", () => {
    const risk = calculateWindRisk({
      windGustMph: 25,
      precipitationMm: 4,
      humidityPct: 80,
      hasActiveOutdoorPollen: true,
    });
    expect(risk.level).toBe("watch");
  });

  it("does not elevate when the user's outdoor allergens are all zero", () => {
    const risk = calculateWindRisk({
      windGustMph: 30,
      precipitationMm: 0,
      humidityPct: 30,
      hasActiveOutdoorPollen: false,
    });
    expect(risk.level).toBe("watch");
    expect(risk.activePollen).toBe(false);
  });
});
