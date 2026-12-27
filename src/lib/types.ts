export type AllergenCategory = "tree" | "grass" | "weed" | "mold" | "indoor";

export type Severity = "none" | "low" | "moderate" | "high" | "very-high";

export type Sensitivity = "mild" | "moderate" | "strong";

export type NabCategory = "TREE" | "GRASS" | "WEED" | "MOLD" | "UNIDENTIFIED";

export interface AllergenDefinition {
  id: string;
  category: AllergenCategory;
  label: string;
  shortLabel: string;
  scientific: string;
  aliases: string[];
  /** Kept on the personal list, outside the station readings. */
  indoor: boolean;
  notes?: string;
}

export interface SelectedAllergen {
  id: string;
  sensitivity: Sensitivity;
}

export interface GeoLocation {
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  country?: string;
  timezone?: string;
}

export interface AllergyProfile {
  version: 1;
  location: GeoLocation;
  stationId: string | null;
  allergens: SelectedAllergen[];
  alertThreshold: Severity;
  timezone?: string;
}

export interface NabStation {
  id: string;
  name: string;
  displayCity: string;
  city: string;
  state: string;
  country: string;
  latitude: number;
  longitude: number;
  isOnMap: boolean;
  displayType: string;
  postalCode?: string;
  distanceMiles?: number;
}

export interface NabScale {
  category: NabCategory;
  range1Begin: number;
  range2Begin: number;
  range3Begin: number;
  range4Begin: number;
}

export interface NormalizedCount {
  canonicalId: string | null;
  nabName: string;
  commonName: string;
  nabCategory: NabCategory;
  count: number;
  unit: "grains/m³" | "spores/m³";
  severity: Severity;
  familyMatch: boolean;
  groupLabel?: string;
  matchNote?: string;
}

export interface StationSnapshot {
  station: NabStation;
  countedOn: string;
  fetchedAt: string;
  comment?: string;
  weatherNotes?: string;
  source: "aaaai-graphql" | "georgetown-clinic";
  counts: NormalizedCount[];
  scales: NabScale[];
}

export interface CurrentWeather {
  time: string;
  temperatureF: number;
  weatherCode?: number;
  isDay?: boolean;
  humidityPct: number;
  precipitationMm: number | null;
  windSpeedMph: number;
  windGustMph: number | null;
  timezone: string;
}

export interface DailyWeather {
  date: string;
  tempMaxF: number;
  weatherCode?: number;
  tempMinF: number;
  precipitationMm: number | null;
  windGustMaxMph: number | null;
  humidityMeanPct: number | null;
}

export interface WeatherSnapshot {
  source?: "nws" | "open-meteo";
  current: CurrentWeather;
  daily: DailyWeather[];
}

export type WindRiskLevel = "calm" | "watch" | "elevated";

export interface WindRisk {
  level: WindRiskLevel;
  label: string;
  detail: string;
  gustMph: number;
  dry: boolean;
  activePollen: boolean;
}

export interface GooglePlantForecast {
  date: string;
  plantCode: string;
  displayName: string;
  inSeason: boolean;
  upi: number | null;
  category: string | null;
  canonicalId: string | null;
}

export interface GoogleDayForecast {
  date: string;
  types: Array<{
    code: string;
    displayName: string;
    inSeason: boolean;
    upi: number | null;
    category: string | null;
  }>;
  plants: GooglePlantForecast[];
}

export interface DashboardRow {
  allergen: AllergenDefinition;
  sensitivity: Sensitivity;
  bucket: "detected" | "undetected" | "unreported" | "indoor";
  unit?: NormalizedCount["unit"];
  count: number | null;
  severity: Severity;
  nabName?: string;
  familyMatch: boolean;
  groupLabel?: string;
  matchNote?: string;
  forecast?: GooglePlantForecast | null;
}

export interface DigestItem {
  label: string;
  severity: Severity;
  count: number;
  unit: string;
  note?: string;
}

export interface DailyDigest {
  title: string;
  locationName: string;
  stationName: string;
  countedOn: string;
  freshnessNote: string;
  items: DigestItem[];
  wind: WindRisk;
  indoorNotes: string[];
  empty: boolean;
  text: string;
}

export interface NotifyTargetResult {
  channel: string;
  ok: boolean;
  detail: string;
}
