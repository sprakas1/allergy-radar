import { localDate } from "./dates.ts";
import type { DailyWeather, WeatherSnapshot } from "./types.ts";

const NWS = "https://api.weather.gov";
const HOUR = 3_600_000;

type Quantity = { value: number | null; unitCode: string };
type Period = {
  startTime: string;
  temperature: number;
  temperatureUnit: string;
  relativeHumidity?: Quantity;
  windSpeed: string;
  isDaytime: boolean;
  shortForecast: string;
};
type Series = { uom: string; values: { validTime: string; value: number | null }[] };
type Grid = Partial<Record<"maxTemperature" | "minTemperature" | "windGust" | "quantitativePrecipitation", Series>>;
type Point = {
  timeZone: string;
  forecastHourly: string;
  forecastGridData?: string;
  observationStations?: string;
};
type Observation = {
  timestamp: string;
  temperature?: Quantity;
  relativeHumidity?: Quantity;
  windSpeed?: Quantity;
  windGust?: Quantity;
  precipitationLastHour?: Quantity;
  textDescription?: string;
};

// These bounds only skip obvious non-US points. NWS determines coverage near borders.
export function mayHaveNwsCoverage(lat: number, lon: number): boolean {
  return (lat >= 24 && lat <= 50 && lon >= -125 && lon <= -66)
    || (lat >= 51 && lat <= 72 && (lon <= -129 || lon >= 170)) // Alaska
    || (lat >= 18 && lat <= 29 && lon >= -179 && lon <= -154) // Hawaii
    || (lat >= 17 && lat <= 19 && lon >= -68 && lon <= -64) // Puerto Rico and USVI
    || (lat >= 13 && lat <= 21 && lon >= 144 && lon <= 146) // Guam and CNMI
    || (lat >= -15 && lat <= -10 && lon >= -172 && lon <= -168); // American Samoa
}

function fahrenheit(value: number, unit: string): number {
  return unit.endsWith("C") ? value * 1.8 + 32 : value;
}

function mph(value: number, unit: string): number {
  if (unit.includes("km")) return value / 1.609344;
  if (unit.endsWith("m_s-1")) return value * 2.23694;
  if (unit.endsWith("kt")) return value * 1.15078;
  return value;
}

function observed(q?: Quantity, convert?: (n: number, unit: string) => number): number | null {
  if (q?.value == null || !Number.isFinite(q.value)) return null;
  return convert ? convert(q.value, q.unitCode) : q.value;
}

// Match the small set of weather icons the dashboard already renders.
function weatherCode(text = ""): number | undefined {
  if (/thunder/i.test(text)) return 95;
  if (/snow|flurr|sleet/i.test(text)) return 73;
  if (/freezing (rain|drizzle)/i.test(text)) return 66;
  if (/shower/i.test(text)) return 80;
  if (/rain/i.test(text)) return 63;
  if (/drizzle/i.test(text)) return 53;
  if (/fog|mist/i.test(text)) return 45;
  if (/partly|few clouds|scattered/i.test(text)) return 2;
  if (/cloud|overcast/i.test(text)) return 3;
  if (/mostly (clear|sunny)/i.test(text)) return 1;
  if (/clear|sunny|fair/i.test(text)) return 0;
  return undefined;
}

// A grid value can span several hours, including midnight. Split accumulated
// precipitation across those hours and keep gust speeds unchanged.
function gridHours(series?: Series, accumulated = false): Map<number, number> {
  const result = new Map<number, number>();
  for (const { validTime, value } of series?.values ?? []) {
    if (value === null || !Number.isFinite(value)) continue;
    const [start, duration] = validTime.split("/");
    const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?)?$/.exec(duration);
    if (!match) continue;
    const hours = Number(match[1] ?? 0) * 24 + Number(match[2] ?? 0);
    const first = Date.parse(start);
    for (let i = 0; i < Math.min(hours, 192); i++) {
      result.set(first + i * HOUR, accumulated ? value / hours : value);
    }
  }
  return result;
}

function extreme(series: Series | undefined, date: string, zone: string) {
  const entry = series?.values.find(v => localDate(zone, new Date(v.validTime.split("/")[0])) === date);
  return series && entry?.value != null ? fahrenheit(entry.value, series.uom) : undefined;
}

function buildWeather(point: Point, periods: Period[], grid: Grid, observation?: Observation): WeatherSnapshot {
  const first = periods[0];
  if (!first || !point.timeZone) throw new Error("Missing NWS forecast");
  const zone = point.timeZone;
  const gusts = gridHours(grid.windGust);
  const rain = gridHours(grid.quantitativePrecipitation, true);
  const byDate = new Map<string, Period[]>();
  for (const p of periods) {
    // NWS hourly timestamps already carry the forecast location's UTC offset.
    const date = p.startTime.slice(0, 10);
    const hours = byDate.get(date) ?? [];
    hours.push(p);
    byDate.set(date, hours);
  }
  const daily: DailyWeather[] = Array.from(byDate).slice(0, 6).map(([date, hours]) => {
    const temps = hours.filter(h => Number.isFinite(h.temperature)).map(h => fahrenheit(h.temperature, h.temperatureUnit));
    const humidity = hours.map(h => observed(h.relativeHumidity)).filter(h => h !== null);
    const times = hours.map(h => Date.parse(h.startTime));
    const speeds = times.map(t => gusts.get(t)).filter(s => s !== undefined);
    const amounts = times.map(t => rain.get(t)).filter(a => a !== undefined);
    const daylight = hours.filter(h => h.isDaytime);
    const typical = daylight[Math.floor(daylight.length / 2)] ?? hours[0];
    return {
      date,
      weatherCode: weatherCode(typical.shortForecast),
      tempMaxF: extreme(grid.maxTemperature, date, zone) ?? Math.max(...temps),
      tempMinF: extreme(grid.minTemperature, date, zone) ?? Math.min(...temps),
      precipitationMm: amounts.length ? amounts.reduce((sum, n) => sum + n, 0) : null,
      windGustMaxMph: speeds.length ? mph(Math.max(...speeds), grid.windGust!.uom) : null,
      humidityMeanPct: humidity.length ? Math.round(humidity.reduce((sum, n) => sum + n, 0) / humidity.length) : null,
    };
  });

  const obs = observation && Math.abs(Date.now() - Date.parse(observation.timestamp)) < 2 * HOUR
    ? observation : undefined;
  const speed = first.windSpeed?.match(/[\d.]+/g)?.map(Number) ?? [];
  const forecastWind = first.windSpeed === "Calm" ? 0 : mph(Math.max(...speed), first.windSpeed);
  const gust = gusts.get(Date.parse(first.startTime));
  const temperature = observed(obs?.temperature, fahrenheit);
  const humidity = observed(obs?.relativeHumidity) ?? observed(first.relativeHumidity);
  if (humidity === null || (temperature === null && !Number.isFinite(first.temperature))) {
    throw new Error("Incomplete NWS conditions");
  }
  return {
    source: "nws",
    current: {
      time: first.startTime,
      timezone: zone,
      temperatureF: temperature ?? fahrenheit(first.temperature, first.temperatureUnit),
      humidityPct: Math.round(humidity),
      isDay: first.isDaytime,
      weatherCode: weatherCode(obs?.textDescription) ?? weatherCode(first.shortForecast),
      windSpeedMph: observed(obs?.windSpeed, mph) ?? forecastWind,
      windGustMph: observed(obs?.windGust, mph) ?? (gust != null ? mph(gust, grid.windGust!.uom) : null),
      precipitationMm: observed(obs?.precipitationLastHour),
    },
    daily,
  };
}

export async function fetchNwsWeather(lat: number, lon: number, origin?: string): Promise<WeatherSnapshot> {
  const signal = AbortSignal.timeout(5500);
  async function read<T>(url: string, allowRedirect = true): Promise<T> {
    if (new URL(url).origin !== NWS) throw new Error("Unexpected NWS link");
    const response = await fetch(url, {
      signal, redirect: "manual",
      headers: {
        "User-Agent": `AllergyRadar/1.0 (${origin ?? "daily pollen and weather dashboard"})`,
        Accept: "application/geo+json",
      },
    });
    const location = response.headers.get("location");
    if (allowRedirect && location && response.status >= 300 && response.status < 400) {
      return read<T>(new URL(location, url).href, false);
    }
    if (!response.ok) throw new Error(`NWS HTTP ${response.status}`);
    return response.json() as Promise<T>;
  }
  async function latest(stations: string) {
    const list = await read<{ features: { properties: { stationIdentifier: string } }[] }>(stations);
    const id = list.features[0]?.properties.stationIdentifier;
    if (!id) return;
    return (await read<{ properties: Observation }>(`${NWS}/stations/${encodeURIComponent(id)}/observations/latest`)).properties;
  }

  const { properties: point } = await read<{ properties: Point }>(`${NWS}/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
  const [hourly, grid, observation] = await Promise.all([
    read<{ properties: { periods: Period[] } }>(point.forecastHourly),
    point.forecastGridData ? read<{ properties: Grid }>(point.forecastGridData).catch(() => null) : null,
    point.observationStations ? latest(point.observationStations).catch(() => undefined) : undefined,
  ]);
  return buildWeather(point, hourly.properties.periods, grid?.properties ?? {}, observation);
}
