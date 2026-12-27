import type { NabStation } from "./types.ts";

const EARTH_MILES = 3958.8;

export function haversineMiles(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function isValidCoord(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

export function nearestStations(
  stations: NabStation[],
  latitude: number,
  longitude: number,
  limit = 8,
): NabStation[] {
  const byDistance = stations
    .filter((s) => isValidCoord(s.latitude, s.longitude))
    .map((s) => ({
      ...s,
      distanceMiles: haversineMiles(latitude, longitude, s.latitude, s.longitude),
    }))
    .sort((a, b) => a.distanceMiles - b.distanceMiles);

  if (!byDistance.length) return [];

  // Public map stations are the ones NAB actually publishes for patients.
  // Inactive / test sites are still listed, but never auto-selected first.
  const onMap = byDistance.filter((s) => s.isOnMap);
  const primary = onMap[0] ?? byDistance[0];
  const unique: NabStation[] = [];
  const seen = new Set<string>();
  for (const s of [primary, ...onMap, ...byDistance]) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    unique.push(s);
    if (unique.length >= limit) break;
  }
  return unique;
}

export function formatDistance(miles: number | undefined): string {
  if (miles === undefined || !Number.isFinite(miles)) return "";
  if (miles < 0.1) return "<0.1 mi";
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

export function stationLabel(station: Pick<NabStation, "name" | "displayCity" | "city" | "state">): string {
  const place = station.displayCity || station.city;
  const region = station.state ? `${place}, ${station.state}` : place;
  return `${station.name} (${region})`;
}
