import { afterEach, describe, expect, it, vi } from "vitest";
import type { WeatherSnapshot } from "../src/lib/types.ts";
import { app } from "../src/api/app.ts";
import { apiWeather } from "../src/lib/client-api.ts";

const austin = "/api/weather?lat=30.2672&lon=-97.7431";
const nws = "https://api.weather.gov";
const grid = `${nws}/gridpoints/EWX/156,91`;
const points = {
  properties: {
    forecastHourly: `${grid}/forecast/hourly`, forecastGridData: grid, observationStations: `${grid}/stations`,
    timeZone: "America/Chicago",
  },
};
const hours = {
  properties: {
    periods: ["2026-12-26T22:00:00-06:00", "2026-12-26T23:00:00-06:00", "2026-12-27T00:00:00-06:00"]
      .map((startTime, i) => ({
        startTime, isDaytime: false, shortForecast: "Partly Cloudy", temperature: 55 - i,
        temperatureUnit: "F", relativeHumidity: { value: 41 }, windSpeed: "5 to 10 mph",
      })),
  },
};
const validTime = "2026-12-27T04:00:00+00:00/PT4H";
const gridData = {
  properties: {
    windGust: { uom: "wmoUnit:km_h-1", values: [{ validTime, value: 40 }] },
    quantitativePrecipitation: { uom: "wmoUnit:mm", values: [{ validTime, value: 8 }] },
    maxTemperature: { uom: "wmoUnit:degC", values: [{ validTime, value: 25 }] },
  },
};

function openMeteo() {
  return Response.json({
    timezone: "America/Chicago",
    current: {
      time: "2026-12-26T22:00", temperature_2m: 58, weather_code: 1, is_day: 0, relative_humidity_2m: 55,
      precipitation: 0, wind_speed_10m: 12, wind_gusts_10m: 23,
    },
    daily: {
      time: ["2026-12-26"], weather_code: [1], temperature_2m_max: [72], temperature_2m_min: [45],
      precipitation_sum: [0], wind_gusts_10m_max: [24], relative_humidity_2m_mean: [46],
    },
  });
}

function installCache() {
  const entries = new Map<string, Response>();
  const cache = {
    match: vi.fn(async (key: Request) => entries.get(key.url)?.clone()),
    put: vi.fn(async (key: Request, value: Response) => { entries.set(key.url, value); }),
  };
  vi.stubGlobal("caches", { default: cache });
  return cache;
}

function installNws() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!new Headers(init?.headers).get("User-Agent")?.includes("AllergyRadar") || !init?.signal) {
      throw new Error("Missing request metadata");
    }
    if (url.startsWith(`${nws}/points/`)) return Response.json(points);
    if (url === grid) return Response.json(gridData);
    if (url === points.properties.forecastHourly) return Response.json(hours);
    if (url === points.properties.observationStations) {
      return Response.json({ features: [{ properties: { stationIdentifier: "KATT" } }] });
    }
    if (url === `${nws}/stations/KATT/observations/latest`) {
      return Response.json({ properties: {
        timestamp: new Date().toISOString(), temperature: { value: 15, unitCode: "wmoUnit:degC" },
        relativeHumidity: { value: 41.8 }, windSpeed: { value: 16, unitCode: "wmoUnit:km_h-1" },
        windGust: { value: null }, precipitationLastHour: { value: null },
      } });
    }
    return new Response(null, { status: 429 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("weather route", () => {
  it("uses NWS observations and forecast days in the local time zone without Cloudflare", async () => {
    const upstream = installNws();
    const response = await app.request(austin);
    expect(response.status).toBe(200);
    const { weather } = await response.json() as { weather: WeatherSnapshot };
    expect(weather.source).toBe("nws");
    expect(weather.current).toMatchObject({ temperatureF: 59, humidityPct: 42, isDay: false, weatherCode: 2 });
    expect(weather.current.windSpeedMph).toBeCloseTo(9.94);
    expect(weather.daily[0]).toMatchObject({ date: "2026-12-26", tempMaxF: 77, tempMinF: 54, precipitationMm: 4 });
    expect(weather.daily[1].date).toBe("2026-12-27");
    expect(weather.daily[0].windGustMaxMph).toBeCloseTo(24.85);
    expect(upstream.mock.calls.every(([url]) => String(url).startsWith(nws))).toBe(true);
  });

  it("handles an NWS redirect in Pages and uses the hourly forecast if observations or gusts are missing", async () => {
    const upstream = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: "/points/30.2672,-97.7431" } }))
      .mockResolvedValueOnce(Response.json({ properties: {
        timeZone: points.properties.timeZone, forecastHourly: points.properties.forecastHourly,
      } }))
      .mockResolvedValueOnce(Response.json(hours));
    vi.stubGlobal("fetch", upstream);
    const res = await app.request(austin);
    expect(res.status).toBe(200);
    const { weather } = await res.json() as { weather: WeatherSnapshot };
    expect(weather.current).toMatchObject({ temperatureF: 55, humidityPct: 41, windSpeedMph: 10, windGustMph: null });
    expect(weather.daily[0].windGustMaxMph).toBeNull();
    expect(upstream.mock.calls.every(([, options]) => options.redirect === "manual")).toBe(true);
  });

  it("reuses a twenty-minute edge entry by rounded coordinates", async () => {
    const cache = installCache();
    const upstream = installNws();
    const original = await app.request(austin);
    const calls = upstream.mock.calls.length;
    const second = await app.request("/api/weather?lon=-97.7432&lat=30.2673");
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await original.json());
    expect(upstream).toHaveBeenCalledTimes(calls);
    expect(cache.put).toHaveBeenCalledOnce();
    expect(cache.put.mock.calls[0][1].headers.get("cache-control")).toContain("max-age=1200");
    await app.request("/api/weather?lat=30.31&lon=-97.75");
    expect(cache.put).toHaveBeenCalledTimes(2);
  });

  it("continues if both Cloudflare cache operations fail", async () => {
    const cache = installCache();
    cache.match.mockRejectedValue(new Error("read"));
    cache.put.mockRejectedValue(new Error("write"));
    installNws();
    expect((await app.request(austin)).status).toBe(200);
  });

  it("skips NWS outside coverage and uses Open-Meteo after an NWS timeout", async () => {
    const upstream = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).startsWith(nws)) throw new DOMException("timeout", "TimeoutError");
      return openMeteo();
    });
    vi.stubGlobal("fetch", upstream);
    const outside = await app.request("/api/weather?lat=51.5072&lon=-0.1276");
    expect(outside.status).toBe(200);
    expect(upstream).toHaveBeenCalledOnce();
    const inside = await app.request(austin);
    expect(await inside.json()).toMatchObject({ weather: { source: "open-meteo" } });
    expect(upstream).toHaveBeenCalledTimes(3);
  });

  it("does not cache failures, empty data or rate limits", async () => {
    const cache = installCache();
    const upstream = vi.fn().mockImplementation(async () => new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", upstream);
    const failed = await app.request(austin);
    expect(failed.status).toBe(502);
    expect(failed.headers.get("cache-control")).toBe("no-store");
    upstream.mockImplementation(async () => Response.json({ error: true }));
    expect((await app.request(austin)).status).toBe(502);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("rejects invalid coordinates before fetching", async () => {
    const upstream = installNws();
    for (const q of ["lat=30", "lat=91&lon=0", "lat=&lon=3", "lat=1&lon=181"]) {
      expect((await app.request(`/api/weather?${q}`)).status).toBe(400);
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([429, 502])("uses the browser fallback when the route returns %i", async status => {
    const upstream = vi.fn().mockResolvedValueOnce(new Response(null, { status })).mockResolvedValueOnce(openMeteo());
    vi.stubGlobal("fetch", upstream);
    expect((await apiWeather(30.2672, -97.7431)).current.temperatureF).toBe(58);
    expect(upstream.mock.calls[0][0]).toBe(austin);
    expect(String(upstream.mock.calls[1][0])).toContain("api.open-meteo.com");
    expect(upstream.mock.calls.every(([, init]) => init.signal instanceof AbortSignal)).toBe(true);
  });
});
