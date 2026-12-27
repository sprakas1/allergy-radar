import { fetchNwsWeather, mayHaveNwsCoverage } from "./nws.ts";
import { fetchWeather, validateWeather } from "./weather.ts";
import type { WeatherSnapshot } from "./types.ts";

export async function fetchServerWeather(lat: number, lon: number, origin?: string): Promise<WeatherSnapshot> {
  if (mayHaveNwsCoverage(lat, lon)) {
    try {
      return validateWeather(await fetchNwsWeather(lat, lon, origin));
    } catch {
      // NWS does not cover every point inside the bounding boxes.
    }
  }
  return fetchWeather(lat, lon);
}

export async function weatherForRequest(url: string, lat: number, lon: number): Promise<WeatherSnapshot> {
  const { origin } = new URL(url);
  const cache = (globalThis.caches as CacheStorage & { default?: Cache } | undefined)?.default;
  const key = new Request(`${origin}/api/weather?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`);
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit?.ok) return validateWeather(await hit.json() as WeatherSnapshot);
    } catch {
      // A cache miss or an unreadable entry should not prevent a fresh lookup.
    }
  }

  const weather = await fetchServerWeather(lat, lon, origin);
  if (cache) {
    // Cache only a validated snapshot, without any request-specific headers.
    try {
      await cache.put(key, Response.json(weather, { headers: { "Cache-Control": "public, max-age=1200" } }));
    } catch {
      // A failed write still leaves a usable weather report for this request.
    }
  }
  return weather;
}
