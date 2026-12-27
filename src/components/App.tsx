import { useEffect, useEffectEvent, useState } from "react";
import { formatDailyDigest } from "../lib/alerts.ts";
import { apiCounts, apiForecast, apiStations, apiWeather } from "../lib/client-api.ts";
import { buildDashboardRows, windRiskFor } from "../lib/dashboard.ts";
import { localDate } from "../lib/dates.ts";
import { nearestStations } from "../lib/geo.ts";
import { seedStations } from "../lib/nab.ts";
import { STORAGE_KEY, defaultProfile, mergeProfile, parseProfile, profileFromHash } from "../lib/profile.ts";
import type { AllergyProfile, GoogleDayForecast, NabStation, StationSnapshot, WeatherSnapshot } from "../lib/types.ts";
import { PersonalReadings, PollenForecast, PollenNow } from "./Readings.tsx";
import { AlertDialog, AllergensDialog, LocationDialog } from "./Settings.tsx";
import { WeatherForecast, WeatherNow } from "./Weather.tsx";
import { Icon } from "./ui.tsx";

function savedProfile(): AllergyProfile {
  if (typeof window === "undefined") return defaultProfile();
  let base = defaultProfile();
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) base = parseProfile(JSON.parse(stored));
  } catch {
    // Private browsing may block storage. The list can still be edited in memory.
  }
  return base;
}

function readLink() {
  if (typeof window === "undefined") return undefined;
  const { hash, search } = window.location;
  const params = new URLSearchParams(hash.slice(1));
  if (params.has("profile") || params.has("a")) return profileFromHash(hash);
  if (new URLSearchParams(search).has("profile")) return profileFromHash(search);
  return undefined;
}

function loadProfile(base: AllergyProfile) {
  const link = readLink();
  return { profile: link ? mergeProfile(base, link) : base, link };
}

function storeProfile(profile: AllergyProfile): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

export default function App() {
  const [{ profile, link }, setState] = useState(() => loadProfile(savedProfile()));
  const [storageError, setStorageError] = useState(false);
  function save(next: AllergyProfile) {
    setState({ profile: next, link: undefined });
    setStorageError(!storeProfile(next));
  }

  const onNavigation = useEffectEvent(() => {
    const next = loadProfile(profile);
    if (next.link !== undefined) setState(next);
  });

  useEffect(() => {
    const onHashChange = () => onNavigation();
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    if (link === undefined) return;
    if (link && !storeProfile(profile)) queueMicrotask(() => setStorageError(true));
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }, [link, profile]);

  // Discard the previous city's weather and reports immediately when changing locations.
  return (
    <Dashboard key={`${profile.location.latitude},${profile.location.longitude}`}
      profile={profile} save={save} storageError={storageError} invalidLink={link === null} />
  );
}

function Dashboard({ profile, save, storageError, invalidLink }: {
  profile: AllergyProfile;
  save: (next: AllergyProfile) => void;
  storageError: boolean;
  invalidLink: boolean;
}) {
  const [dialog, setDialog] = useState<"location" | "allergens" | "alert" | null>(null);
  const [stations, setStations] = useState<NabStation[]>();
  const [report, setReport] = useState<{ id: string; snapshot: StationSnapshot | null }>();
  const [weather, setWeather] = useState<WeatherSnapshot | null>();
  const [forecast, setForecast] = useState<GoogleDayForecast[]>([]);
  const [attempt, setAttempt] = useState(0);
  const { latitude, longitude } = profile.location;

  const resolveStation = useEffectEvent((stationId: string) => save({ ...profile, stationId }));
  useEffect(() => {
    if (stations?.length && !stations.some(s => s.id === profile.stationId)) {
      resolveStation(stations[0].id);
    }
  }, [stations, profile.stationId]);

  useEffect(() => {
    let cancelled = false;
    // The current weather, optional forecast and station can finish independently.
    void apiWeather(latitude, longitude)
      .catch(() => null)
      .then(data => { if (!cancelled) setWeather(data); });
    void apiForecast(latitude, longitude)
      .then(data => { if (!cancelled) setForecast(data.days); });
    void apiStations(latitude, longitude)
      .catch(() => nearestStations(seedStations(), latitude, longitude, 8))
      .then(nearby => { if (!cancelled) setStations(nearby); });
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

      {invalidLink && !loading && <p role="alert" className="mb-4 text-rust">This profile link is invalid. Your list hasn’t changed.</p>}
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
        <p>Counts from {snapshot?.source === "georgetown-clinic" ? "the Georgetown clinic" : "the National Allergy Bureau"}{weather && ` · Weather from ${weather.source === "nws" ? "the National Weather Service" : "Open-Meteo"}`}</p>
        <p>Local readings can vary across your area.</p>
      </footer>
    </div>
  );
}
