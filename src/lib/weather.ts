import { OPEN_METEO_FORECAST, OPEN_METEO_GEOCODE } from "./constants.ts";
import type { GeoLocation, WeatherSnapshot } from "./types.ts";

interface GeocodeResult {
  results?: Array<{
    name: string;
    latitude: number;
    longitude: number;
    admin1?: string;
    country?: string;
    timezone?: string;
    population?: number;
  }>;
}

export async function searchLocations(query: string, count = 6): Promise<GeoLocation[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = new URL(OPEN_METEO_GEOCODE);
  url.searchParams.set("name", q);
  url.searchParams.set("count", String(count));
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
  if (!res.ok) throw new Error(`Open-Meteo geocoding HTTP ${res.status}`);
  const json = (await res.json()) as GeocodeResult;
  return (json.results ?? []).map((r) => ({
    name: [r.name, r.admin1, r.country].filter(Boolean).join(", "),
    latitude: r.latitude,
    longitude: r.longitude,
    admin1: r.admin1,
    country: r.country,
    timezone: r.timezone,
  }));
}

export async function fetchWeather(latitude: number, longitude: number): Promise<WeatherSnapshot> {
  const url = new URL(OPEN_METEO_FORECAST);
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set(
    "current",
    "weather_code,is_day,temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_gusts_10m",
  );
  url.searchParams.set(
    "daily",
    "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max,relative_humidity_2m_mean",
  );
  url.searchParams.set("forecast_days", "6");
  url.searchParams.set("wind_speed_unit", "mph");
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("timezone", "auto");

  const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
  if (!res.ok) throw new Error(`Open-Meteo forecast HTTP ${res.status}`);
  const json = (await res.json()) as {
    timezone: string;
    current: {
      time: string;
      temperature_2m: number;
      weather_code?: number;
      is_day?: number;
      relative_humidity_2m: number;
      precipitation: number;
      wind_speed_10m: number;
      wind_gusts_10m: number;
    };
    daily: {
      time: string[];
      weather_code?: number[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      precipitation_sum: number[];
      wind_gusts_10m_max: number[];
      relative_humidity_2m_mean: number[];
    };
  };

  return validateWeather({
    source: "open-meteo",
    current: {
      time: json.current.time,
      weatherCode: json.current.weather_code,
      isDay: json.current.is_day === undefined ? undefined : json.current.is_day === 1,
      temperatureF: json.current.temperature_2m,
      humidityPct: json.current.relative_humidity_2m,
      precipitationMm: json.current.precipitation,
      windSpeedMph: json.current.wind_speed_10m,
      windGustMph: json.current.wind_gusts_10m,
      timezone: json.timezone,
    },
    daily: json.daily.time.map((date, i) => ({
      date,
      weatherCode: json.daily.weather_code?.[i],
      tempMaxF: json.daily.temperature_2m_max[i],
      tempMinF: json.daily.temperature_2m_min[i],
      precipitationMm: json.daily.precipitation_sum[i],
      windGustMaxMph: json.daily.wind_gusts_10m_max[i],
      humidityMeanPct: json.daily.relative_humidity_2m_mean[i],
    })),
  });
}

export function validateWeather(weather: WeatherSnapshot): WeatherSnapshot {
  const { current, daily } = weather;
  if (!current || !Number.isFinite(Date.parse(current.time)) ||
      ![current.temperatureF, current.windSpeedMph, current.humidityPct].every(Number.isFinite) ||
      !Array.isArray(daily) || !daily.length ||
      daily.some(day => !Number.isFinite(Date.parse(day.date)) ||
        !Number.isFinite(day.tempMinF) || !Number.isFinite(day.tempMaxF))) {
    throw new Error("Incomplete weather report");
  }
  return weather;
}
