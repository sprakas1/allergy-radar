import { useEffect, useEffectEvent, useState } from "react";
import { formatDailyDigest } from "../lib/alerts.ts";
import { apiCounts, apiForecast, apiStations, apiWeather } from "../lib/client-api.ts";
import { buildDashboardRows, windRiskFor } from "../lib/dashboard.ts";
import { localDate } from "../lib/dates.ts";
import { nearestStations } from "../lib/geo.ts";
import { seedStations } from "../lib/nab.ts";
import { STORAGE_KEY, defaultProfile, mergeProfile, parseProfile, profileFromHash, profileToHash } from "../lib/profile.ts";
import { fetchWeather } from "../lib/weather.ts";
import type { AllergyProfile, GoogleDayForecast, NabStation, StationSnapshot, WeatherSnapshot } from "../lib/types.ts";
import { PersonalReadings, PollenForecast, PollenNow } from "./Readings.tsx";
import { AlertDialog, AllergensDialog, LocationDialog } from "./Settings.tsx";
import { WeatherForecast, WeatherNow } from "./Weather.tsx";
import { Icon } from "./ui.tsx";

function loadInitialProfile(): AllergyProfile {
  if (typeof window === "undefined") return defaultProfile();
  const fromHash = profileFromHash(window.location.hash);
  let base = defaultProfile();
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) base = parseProfile(JSON.parse(stored));
  } catch {
    // Private browsing may block storage. The list can still be edited in memory.
  }
  return fromHash ? mergeProfile(base, fromHash) : base;
}

export default function App() {
  const [profile, setProfile] = useState(loadInitialProfile);
  const [storageError, setStorageError] = useState(false);
  function save(next: AllergyProfile) {
    setProfile(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
    window.history.replaceState(null, "", profileToHash(next));
  }

  // Discard the previous city's weather and reports immediately when changing locations.
  return (
    <Dashboard key={`${profile.location.latitude},${profile.location.longitude}`}
      profile={profile} save={save} storageError={storageError} />
  );
}

function Dashboard({ profile, save, storageError }: {
  profile: AllergyProfile;
  save: (next: AllergyProfile) => void;
  storageError: boolean;
}) {
  const [dialog, setDialog] = useState<"location" | "allergens" | "alert" | null>(null);
  const [stations, setStations] = useState<NabStation[]>();
  const [report, setReport] = useState<{ id: string; snapshot: StationSnapshot | null }>();
  const [weather, setWeather] = useState<WeatherSnapshot | null>();
  const [forecast, setForecast] = useState<GoogleDayForecast[]>([]);
  const [attempt, setAttempt] = useState(0);
  const { latitude, longitude } = profile.location;

  const resolveStation = useEffectEvent((nearby: NabStation[]) => {
    setStations(nearby);
    if (nearby.length && !nearby.some(s => s.id === profile.stationId)) {
      save({ ...profile, stationId: nearby[0].id });
    }
  });

  useEffect(() => {
    let cancelled = false;
    // The current weather, optional forecast and station can finish independently.
    void fetchWeather(latitude, longitude)
      .catch(() => apiWeather(latitude, longitude))
      .catch(() => null)
      .then(data => { if (!cancelled) setWeather(data); });
    void apiForecast(latitude, longitude)
      .then(data => { if (!cancelled) setForecast(data.days); });
    void apiStations(latitude, longitude)
      .catch(() => nearestStations(seedStations(), latitude, longitude, 8))
      .then(nearby => { if (!cancelled) resolveStation(nearby); });
    return () => { cancelled = true; };
  }, [latitude, longitude, attempt]);

  const id = profile.stationId;
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void apiCounts(id, latitude, longitude)
      .then(({ snapshot }) => { if (!cancelled) setReport({ id, snapshot }); })
      .catch(() => { if (!cancelled) setReport({ id, snapshot: null }); });
    return () => { cancelled = true; };
  }, [id, latitude, longitude, attempt]);

  function retry() {
    if (!weather) setWeather(undefined);
    if (!report?.snapshot) setReport(undefined);
    setAttempt(n => n + 1);
  }

  const snapshot = report?.id === id ? report?.snapshot : !id && stations ? null : undefined;
  const today = weather?.current.time.slice(0, 10) ?? localDate(profile.location.timezone ?? profile.timezone);
  const rows = buildDashboardRows(profile, snapshot ?? null, forecast.filter(day => day.date === today));
  const wind = windRiskFor(weather ?? null, rows);
  const settings = { profile, save, close: () => setDialog(null) };
  const readings = { rows, snapshot, edit: () => setDialog("allergens"), chooseCity: () => setDialog("location") };
  const loading = stations === undefined && weather === undefined && snapshot === undefined;

  return (
    <div className="mx-auto max-w-[72rem] px-4 pb-10 sm:px-6 lg:px-8">
      <header className="flex items-center justify-between gap-2 py-4 sm:py-6">
        <h1 className="font-display flex items-center gap-2 text-xl font-semibold tracking-tight text-sage sm:text-[1.7rem]">
          <img src="/favicon.svg" alt="" className="size-8 sm:size-10" />
          Allergy Radar
        </h1>
        <div className="flex items-center gap-1 sm:gap-4">
          <button className="button" onClick={() => setDialog("alert")} aria-label="Daily alert" title="Daily alert">
            <Icon name="bell" size={20} /> <span className="hidden sm:inline">Daily alert</span>
          </button>
          <button className="button primary" onClick={readings.edit}>
            <span className="hidden sm:block"><Icon name="sliders" /></span> My allergens
          </button>
        </div>
      </header>

      {storageError && <p role="alert" className="mb-4 text-rust">This browser couldn’t save your changes. Download your profile to keep them.</p>}
      {loading ? (
        <main role="status" className="card min-h-60">Checking the weather and local pollen counts…</main>
      ) : (
        <main className="space-y-5">
          <div className="panel grid overflow-hidden md:grid-cols-[0.95fr_1.05fr]">
            <WeatherNow location={profile.location} weather={weather} chooseCity={readings.chooseCity} retry={retry} />
            <PollenNow {...readings} wind={wind} today={today} retry={retry} />
          </div>
          <div className="grid items-start gap-5 md:grid-cols-[1.2fr_1fr]">
            <PersonalReadings {...readings} />
            <div className="space-y-5">
              {!!weather?.daily.length && <WeatherForecast weather={weather} />}
              {!!forecast.length && <PollenForecast days={forecast} />}
            </div>
          </div>
        </main>
      )}

      {dialog === "location" && <LocationDialog {...settings} stations={stations ?? []} />}
      {dialog === "allergens" && <AllergensDialog {...settings} />}
      {dialog === "alert" && (
        <AlertDialog {...settings} digest={snapshot ? formatDailyDigest({ profile, snapshot, wind, today }) : null} />
      )}

      <footer className="mt-7 flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-line pt-4 text-sm text-ink-soft">
        <p>Counts from {snapshot?.source === "georgetown-clinic" ? "the Georgetown clinic" : "the National Allergy Bureau"} · Weather from Open-Meteo</p>
        <p>Local readings can vary across your area.</p>
      </footer>
    </div>
  );
}
