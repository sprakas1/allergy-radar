import stationsSeed from "../data/nab-stations.json";
import { GEORGETOWN_CLINIC, AAAAI_GRAPHQL, GEORGETOWN_STATION_ID } from "./constants.ts";
import { freshnessNote } from "./dates.ts";
import { haversineMiles, isValidCoord } from "./geo.ts";
import { matchSpecies } from "./matching.ts";
import { DEFAULT_SCALES, severityFromCount } from "./severity.ts";
import type {
  NabCategory,
  NabScale,
  NabStation,
  NormalizedCount,
  StationSnapshot,
} from "./types.ts";

const STATIONS_QUERY = `{
  stations(limit: 250, offset: 0) {
    id name displayCity city state country latitude longitude isOnMap displayType postalCode
  }
}`;

const STATION_QUERY = `query Station($id: ID) {
  station(id: $id) {
    id name displayCity city state country latitude longitude isOnMap displayType postalCode
    scaleSet { scales { category range1Begin range2Begin range3Begin range4Begin } }
  }
}`;

const COLLECTIONS_QUERY = `query Counts($filter: String) {
  allergenCollectionSets(limit: 1, order: "date desc", filter: $filter) {
    id date comment isCommentPublic weatherNotes
    allergenCollections {
      value
      allergen { id name commonName category type family }
    }
  }
}`;

export async function graphqlPublic<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch(AAAAI_GRAPHQL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      origin: "https://pollen.aaaai.org",
      referer: "https://pollen.aaaai.org/",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) {
    throw new Error(`AAAAI GraphQL HTTP ${res.status}`);
  }
  const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (json.errors?.length) {
    throw new Error(json.errors.map((e) => e.message).join("; "));
  }
  if (!json.data) throw new Error("AAAAI GraphQL returned no data");
  return json.data;
}

export function seedStations(): NabStation[] {
  return (stationsSeed as NabStation[]).filter((s) => isValidCoord(s.latitude, s.longitude));
}

export async function fetchStations(): Promise<NabStation[]> {
  try {
    const data = await graphqlPublic<{ stations: NabStation[] }>(STATIONS_QUERY);
    const live = (data.stations ?? []).filter((s) => isValidCoord(s.latitude, s.longitude));
    return live.length ? live : seedStations();
  } catch {
    return seedStations();
  }
}

export function attachDistance(stations: NabStation[], lat: number, lon: number): NabStation[] {
  return stations.map((s) => ({
    ...s,
    distanceMiles: haversineMiles(lat, lon, s.latitude, s.longitude),
  }));
}

interface RawCollection {
  value: number;
  allergen: {
    name: string;
    commonName: string;
    category: NabCategory;
    type: string;
  };
}

export function normalizeCollections(
  collections: RawCollection[],
  scales: NabScale[] = DEFAULT_SCALES,
): NormalizedCount[] {
  const rows: NormalizedCount[] = [];
  for (const item of collections) {
    if (!Number.isFinite(item.value) || item.value < 0) continue;
    const matches = matchSpecies(item.allergen.name, item.allergen.commonName);
    const unit = item.allergen.type === "SPORE" || item.allergen.category === "MOLD" ? "spores/m³" : "grains/m³";
    const severity = severityFromCount(item.value, item.allergen.category, scales);

    if (!matches.length) {
      rows.push({
        canonicalId: null,
        nabName: item.allergen.name.trim(),
        commonName: item.allergen.commonName,
        nabCategory: item.allergen.category,
        count: item.value,
        unit,
        severity,
        familyMatch: false,
      });
      continue;
    }

    for (const match of matches) {
      rows.push({
        canonicalId: match.allergen.id,
        nabName: item.allergen.name.trim(),
        commonName: item.allergen.commonName,
        nabCategory: item.allergen.category,
        count: item.value,
        unit,
        severity,
        familyMatch: match.familyMatch,
        matchNote: match.note,
        groupLabel: match.groupLabel,
      });
    }
  }
  return rows;
}

function asStation(raw: NabStation, origin?: { lat: number; lon: number }): NabStation {
  return {
    ...raw,
    distanceMiles: origin ? haversineMiles(origin.lat, origin.lon, raw.latitude, raw.longitude) : undefined,
  };
}

export async function fetchStationSnapshot(
  stationId: string,
  origin?: { lat: number; lon: number },
): Promise<StationSnapshot> {
  try {
    return await fetchGraphqlSnapshot(stationId, origin);
  } catch (err) {
    if (stationId === GEORGETOWN_STATION_ID) {
      return fetchClinicFallback(origin);
    }
    throw err;
  }
}

async function fetchGraphqlSnapshot(
  stationId: string,
  origin?: { lat: number; lon: number },
): Promise<StationSnapshot> {
  const [{ station }, collections] = await Promise.all([
    graphqlPublic<{ station: NabStation & { scaleSet?: { scales: NabScale[] } } }>(STATION_QUERY, {
      id: stationId,
    }),
    graphqlPublic<{
      allergenCollectionSets: Array<{
        date: string;
        comment: string;
        isCommentPublic: boolean;
        weatherNotes: string;
        allergenCollections: RawCollection[];
      }>;
    }>(COLLECTIONS_QUERY, { filter: `station.id=="${stationId}"` }),
  ]);

  if (!station) throw new Error(`Unknown NAB station ${stationId}`);
  const set = collections.allergenCollectionSets[0];
  if (!set) throw new Error(`No NAB counts published yet for ${station.displayCity || station.name}`);

  const scales = station.scaleSet?.scales?.length ? station.scaleSet.scales : DEFAULT_SCALES;
  return {
    station: asStation(station, origin),
    countedOn: set.date.slice(0, 10),
    fetchedAt: new Date().toISOString(),
    comment: set.isCommentPublic ? set.comment : undefined,
    weatherNotes: set.weatherNotes || undefined,
    source: "aaaai-graphql",
    counts: normalizeCollections(set.allergenCollections, scales),
    scales,
  };
}

interface ClinicBody {
  dated: string;
  trees?: { count: number; label: string; types: string[] };
  weeds?: { count: number; label: string; types: string[] };
  grass?: { count: number; label: string; types: string[] };
  mold?: { count: number; label: string; types: string[] };
}

function parseClinicType(entry: string): { name: string; count: number } | null {
  const match = entry.trim().match(/^(.*?)[\s]+([\d,]+(?:\.\d+)?)$/);
  if (!match) return null;
  return { name: match[1].trim(), count: Number(match[2].replace(/,/g, "")) };
}

export async function fetchClinicFallback(origin?: { lat: number; lon: number }): Promise<StationSnapshot> {
  const res = await fetch(GEORGETOWN_CLINIC, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Georgetown clinic HTTP ${res.status}`);
  const json = (await res.json()) as { body?: ClinicBody } | ClinicBody;
  const body = "body" in json && json.body ? json.body : (json as ClinicBody);
  if (!body?.dated) throw new Error("Georgetown clinic payload missing dated field");

  const seed = seedStations().find((s) => s.id === GEORGETOWN_STATION_ID);
  const station: NabStation = seed
    ? asStation(seed, origin)
    : {
        id: GEORGETOWN_STATION_ID,
        name: "Allergy & Asthma Center of Georgetown",
        displayCity: "Austin Area (Georgetown)",
        city: "Georgetown",
        state: "TX",
        country: "US",
        latitude: 30.6141866,
        longitude: -97.6811797,
        isOnMap: true,
        displayType: "ALL",
        distanceMiles: origin ? haversineMiles(origin.lat, origin.lon, 30.6141866, -97.6811797) : undefined,
      };

  const groups: Array<{ key: keyof ClinicBody; category: NabCategory; type: "POLLEN" | "SPORE" }> = [
    { key: "trees", category: "TREE", type: "POLLEN" },
    { key: "grass", category: "GRASS", type: "POLLEN" },
    { key: "weeds", category: "WEED", type: "POLLEN" },
    { key: "mold", category: "MOLD", type: "SPORE" },
  ];

  const collections: RawCollection[] = [];
  for (const group of groups) {
    const block = body[group.key] as ClinicBody["trees"] | undefined;
    if (!block) continue;
    const parsed = (block.types ?? []).map(parseClinicType).filter((x): x is { name: string; count: number } => x !== null);
    if (parsed.length) {
      for (const row of parsed) {
        collections.push({
          value: row.count,
          allergen: { name: row.name, commonName: row.name, category: group.category, type: group.type },
        });
      }
    } else if (Number.isFinite(block.count)) {
      collections.push({
        value: Math.round(block.count),
        allergen: {
          name: group.category === "MOLD" ? "Other Fungi" : group.category === "GRASS" ? "Poaceae" : group.key,
          commonName: block.label,
          category: group.category,
          type: group.type,
        },
      });
    }
  }

  return {
    station,
    countedOn: body.dated.slice(0, 10),
    fetchedAt: new Date().toISOString(),
    source: "georgetown-clinic",
    counts: normalizeCollections(collections, DEFAULT_SCALES),
    scales: DEFAULT_SCALES,
  };
}

export function snapshotFreshness(snapshot: StationSnapshot, today?: string): string {
  const distance = snapshot.station.distanceMiles;
  const dist = distance !== undefined ? ` · ${distance < 10 ? distance.toFixed(1) : Math.round(distance)} mi away` : "";
  return `${snapshot.station.displayCity || snapshot.station.city}${dist}. ${freshnessNote(snapshot.countedOn, today)}`;
}
