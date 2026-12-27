import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATEGORY_LABEL, CATEGORY_ORDER, PRESETS, allergensByCategory } from "../lib/allergens.ts";
import { formatDailyDigest } from "../lib/alerts.ts";
import { apiCounts, apiDigest, apiForecast, apiGeocode, apiStations, apiWeather } from "../lib/client-api.ts";
import { describeNotifySetup } from "../lib/notify.ts";
import { disagreement } from "../lib/pollen-forecast.ts";
import { buildDashboardRows, uniqueStationSpecies, windRiskFor } from "../lib/dashboard.ts";
import { formatIsoDate, isLikelyWeekendGap } from "../lib/dates.ts";
import { formatDistance, nearestStations, stationLabel } from "../lib/geo.ts";
import { seedStations } from "../lib/nab.ts";
import {
  STORAGE_KEY,
  applyPreset,
  defaultProfile,
  mergeProfile,
  parseProfile,
  profileFromHash,
  profileToHash,
} from "../lib/profile.ts";
import { SEVERITY_LABEL } from "../lib/severity.ts";
import { fetchWeather, searchLocations } from "../lib/weather.ts";
import type {
  AllergyProfile,
  DailyDigest,
  GeoLocation,
  GoogleDayForecast,
  NabStation,
  Sensitivity,
  Severity,
  StationSnapshot,
  WeatherSnapshot,
} from "../lib/types.ts";
import { Card, Field, SeverityBadge } from "./ui.tsx";

const THRESHOLDS: Severity[] = ["low", "moderate", "high", "very-high"];

function loadInitialProfile(): AllergyProfile {
  if (typeof window === "undefined") return defaultProfile();
  const fromHash = profileFromHash(window.location.hash);
  const stored = window.localStorage.getItem(STORAGE_KEY);
  const base = stored ? parseProfile(JSON.parse(stored)) : defaultProfile();
  return fromHash ? mergeProfile(base, fromHash) : base;
}

export default function App() {
  const [profile, setProfile] = useState<AllergyProfile>(loadInitialProfile);
  const [stations, setStations] = useState<NabStation[]>(() =>
    nearestStations(seedStations(), profile.location.latitude, profile.location.longitude, 8),
  );
  const [snapshot, setSnapshot] = useState<StationSnapshot | null>(null);
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [forecast, setForecast] = useState<{ configured: boolean; days: GoogleDayForecast[] }>({
    configured: false,
    days: [],
  });
  const [digest, setDigest] = useState<DailyDigest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadKey = `${profile.location.latitude},${profile.location.longitude},${profile.stationId ?? ""}`;
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const loading = readyKey !== loadKey;
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<GeoLocation[]>([]);
  const [searching, setSearching] = useState(false);
  const [showAllSpecies, setShowAllSpecies] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const persist = useCallback((next: AllergyProfile) => {
    setProfile(next);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    const hash = profileToHash(next);
    window.history.replaceState(null, "", `${window.location.pathname}${hash}`);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loc = profile.location;
    const key = `${loc.latitude},${loc.longitude},${profile.stationId ?? ""}`;

    const weatherPromise = fetchWeather(loc.latitude, loc.longitude)
      .catch(() => apiWeather(loc.latitude, loc.longitude))
      .catch(() => null);

    const stationPromise = apiStations(loc.latitude, loc.longitude).catch(() =>
      nearestStations(seedStations(), loc.latitude, loc.longitude, 8),
    );

    void Promise.all([stationPromise, weatherPromise, apiForecast(loc.latitude, loc.longitude)])
      .then(async ([st, wx, fc]) => {
        if (cancelled) return;
        setStations(st);
        setWeather(wx);
        setForecast(fc);
        const stationId = profile.stationId && st.some((s) => s.id === profile.stationId) ? profile.stationId : st[0]?.id;
        if (stationId && stationId !== profile.stationId) {
          persist({ ...profile, stationId });
        }
        if (!stationId) throw new Error("No nearby NAB station found.");
        const counts = await apiCounts(stationId, loc.latitude, loc.longitude);
        if (cancelled) return;
        setSnapshot(counts.snapshot);
        setError(null);
        setReadyKey(key);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setReadyKey(key);
      });

    return () => {
      cancelled = true;
    };
    // Re-fetch when location or station changes, not on every allergen toggle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.location.latitude, profile.location.longitude, profile.stationId]);

  const liveSnapshot = snapshot && snapshot.station.id === profile.stationId ? snapshot : null;
  const rows = useMemo(
    () => buildDashboardRows(profile, liveSnapshot, forecast.days),
    [profile, liveSnapshot, forecast.days],
  );
  const wind = useMemo(() => windRiskFor(weather, rows), [weather, rows]);
  const liveDigest = useMemo(() => {
    if (!liveSnapshot || !wind) return digest;
    return formatDailyDigest({ profile, snapshot: liveSnapshot, wind });
  }, [profile, liveSnapshot, wind, digest]);

  useEffect(() => {
    if (!liveSnapshot) return;
    void apiDigest(profile)
      .then(setDigest)
      .catch(() => setDigest(liveDigest));
  }, [profile, liveSnapshot, liveDigest]);

  async function onSearch(value: string) {
    setQuery(value);
    if (value.trim().length < 2) {
      setPlaces([]);
      return;
    }
    setSearching(true);
    try {
      const results = await searchLocations(value).catch(() => apiGeocode(value));
      setPlaces(results);
    } finally {
      setSearching(false);
    }
  }

  function pickPlace(place: GeoLocation) {
    const nearby = nearestStations(seedStations(), place.latitude, place.longitude, 1);
    persist({
      ...profile,
      location: place,
      stationId: nearby[0]?.id ?? profile.stationId,
      timezone: place.timezone ?? profile.timezone,
    });
    setQuery("");
    setPlaces([]);
  }

  function toggleAllergen(id: string) {
    const exists = profile.allergens.some((a) => a.id === id);
    persist({
      ...profile,
      allergens: exists
        ? profile.allergens.filter((a) => a.id !== id)
        : [...profile.allergens, { id, sensitivity: "moderate" }],
    });
  }

  function setSensitivity(id: string, sensitivity: Sensitivity) {
    persist({
      ...profile,
      allergens: profile.allergens.map((a) => (a.id === id ? { ...a, sensitivity } : a)),
    });
  }

  function exportProfile() {
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "allergy-profile.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function importProfile(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        persist(parseProfile(JSON.parse(String(reader.result))));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not read that JSON file.");
      }
    };
    reader.readAsText(file);
  }

  async function copy(text: string, key: string) {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    window.setTimeout(() => setCopied(null), 1800);
  }

  const active = rows.filter((r) => r.bucket === "active-outdoor");
  const idle = rows.filter((r) => r.bucket === "out-of-season");
  const indoor = rows.filter((r) => r.bucket === "indoor");
  const hero = active[0];
  const station = liveSnapshot?.station ?? stations.find((s) => s.id === profile.stationId) ?? stations[0];
  const allSpecies = liveSnapshot ? uniqueStationSpecies(liveSnapshot) : [];
  const setup = describeNotifySetup();

  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 pt-8 sm:px-6 lg:px-8">
      <header className="mb-8 flex flex-col gap-6 sm:mb-10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-sage">Open source · $0 / month</p>
          <h1 className="font-display mt-2 text-4xl font-medium tracking-tight text-ink sm:text-5xl">Allergy Radar</h1>
          <p className="mt-3 max-w-xl text-lg leading-relaxed text-ink-soft">
            Phone weather apps model pollen. This dashboard reads the nearest certified NAB trap — and only the
            allergens you actually care about.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-full border border-line bg-card px-4 py-2 text-sm font-semibold"
            onClick={() => setAlertOpen(true)}
          >
            Daily alert preview
          </button>
          <button type="button" className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper" onClick={exportProfile}>
            Export profile
          </button>
        </div>
      </header>

      {error && (
        <p className="mb-4 rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(20rem,0.9fr)]">
        <div className="space-y-5">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl">Today for you</h2>
                <p className="mt-1 text-sm text-ink-soft">{profile.location.name}</p>
              </div>
              {loading ? (
                <span className="text-sm text-ink-soft">Refreshing counts…</span>
              ) : hero ? (
                <SeverityBadge severity={hero.severity} />
              ) : (
                <SeverityBadge severity="none" />
              )}
            </div>

            <p className="font-display mt-5 text-3xl leading-tight sm:text-4xl">
              {loading
                ? "Loading the trap count…"
                : hero
                  ? `${hero.allergen.shortLabel} is ${SEVERITY_LABEL[hero.severity].toLowerCase()}`
                  : "Quiet outdoor day for your list"}
            </p>
            <p className="mt-3 text-ink-soft">
              {hero
                ? `${hero.count} ${hero.nabName ? `· reported as ${hero.nabName}` : ""}`
                : "None of your selected outdoor allergens are above zero on the latest physical count."}
              {hero && active.length > 1
                ? ` · ${active.length - 1} other selected allergen${active.length === 2 ? "" : "s"} also above zero`
                : ""}
            </p>

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <HeroStat label="Active outdoor" value={String(active.length)} hint="Selected & > 0 today" />
              <HeroStat label="Out of season (0)" value={String(idle.length)} hint="On your list, count is zero" />
              <HeroStat label="Indoor / year-round" value={String(indoor.length)} hint="Not measured by outdoor traps" />
            </div>
          </Card>

          {liveSnapshot && station && (
            <div className="rounded-2xl border border-sky/15 bg-sky/5 px-5 py-4 text-sm leading-relaxed">
              <p className="font-semibold text-sky">Certified count — not a weekday disguised as today</p>
              <p className="mt-1 text-ink">
                {stationLabel(station)}
                {station.distanceMiles !== undefined ? ` · ${formatDistance(station.distanceMiles)} from you` : ""}.
                Counted <strong>{formatIsoDate(liveSnapshot.countedOn)}</strong>
                {isLikelyWeekendGap(liveSnapshot.countedOn) ? " (weekend stations often pause)" : ""}. Source:{" "}
                {liveSnapshot.source === "aaaai-graphql" ? "AAAAI NAB GraphQL" : "Georgetown clinic summary"}.
              </p>
            </div>
          )}

          {wind && weather && (
            <div
              className={`rounded-2xl border px-5 py-4 ${
                wind.level === "elevated"
                  ? "border-rust/20 bg-rust/5"
                  : wind.level === "watch"
                    ? "border-line bg-paper-deep/60"
                    : "border-sage/15 bg-sage-soft/40"
              }`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold">{wind.label}</p>
                <p className="text-sm text-ink-soft">
                  {Math.round(weather.current.temperatureF)}°F · {weather.current.humidityPct}% RH · gusts {wind.gustMph}{" "}
                  mph
                </p>
              </div>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">{wind.detail}</p>
              <ol className="mt-4 grid gap-2 text-sm sm:grid-cols-5">
                {weather.daily.slice(0, 5).map((d) => (
                  <li key={d.date} className="rounded-xl bg-card/80 px-3 py-2">
                    <p className="text-xs uppercase tracking-wide text-ink-soft">
                      {new Date(`${d.date}T12:00:00`).toLocaleDateString("en-US", {
                        weekday: "short",
                        month: "numeric",
                        day: "numeric",
                      })}
                    </p>
                    <p className="font-semibold">
                      {Math.round(d.tempMaxF)}° / {Math.round(d.tempMinF)}°
                    </p>
                    <p className="text-xs text-ink-soft">gust {Math.round(d.windGustMaxMph)} mph</p>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-2xl">Your allergens</h2>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={showAllSpecies}
                  onChange={(e) => setShowAllSpecies(e.target.checked)}
                />
                Show every station species
              </label>
            </div>

            <ul className="mt-4 divide-y divide-line">
              {rows.map((row) => (
                <li key={row.allergen.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold">{row.allergen.label}</p>
                    <p className="text-sm text-ink-soft">
                      {row.bucket === "indoor"
                        ? row.matchNote
                        : row.bucket === "out-of-season"
                          ? "Out of season on this count (0)"
                          : `${row.count} ${row.nabName ? `· ${row.nabName}` : ""}`}
                      {row.familyMatch && (row.count ?? 0) > 0 ? " · family-level match" : ""}
                    </p>
                    {row.forecast && (
                      <p className="text-xs text-ink-soft">
                        Modeled today: {row.forecast.category ?? (row.forecast.inSeason ? "in season" : "out of season")}
                        {row.forecast.upi !== null ? ` (UPI ${row.forecast.upi})` : ""}
                        {disagreement(row.severity, row.forecast.category)
                          ? " — modeled forecast disagrees with the local trap."
                          : ""}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs uppercase tracking-wide text-ink-soft">{row.sensitivity}</span>
                    {row.bucket === "indoor" ? (
                      <span className="rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-semibold">Year-round</span>
                    ) : (
                      <SeverityBadge severity={row.severity} />
                    )}
                  </div>
                </li>
              ))}
              {!rows.length && <li className="py-6 text-ink-soft">Select allergens in My Allergens to personalize this list.</li>}
            </ul>

            {showAllSpecies && (
              <div className="mt-6 overflow-x-auto">
                <table className="w-full min-w-[28rem] text-left text-sm">
                  <thead>
                    <tr className="text-xs uppercase tracking-wide text-ink-soft">
                      <th className="pb-2 font-semibold">Species</th>
                      <th className="pb-2 font-semibold">Category</th>
                      <th className="pb-2 font-semibold">Count</th>
                      <th className="pb-2 font-semibold">Severity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allSpecies.map((row) => (
                      <tr key={`${row.nabName}-${row.nabCategory}`} className="border-t border-line">
                        <td className="py-2">
                          <span className="font-medium">{row.commonName || row.nabName}</span>
                          <span className="block text-xs text-ink-soft">{row.nabName}</span>
                        </td>
                        <td className="py-2 capitalize">{row.nabCategory.toLowerCase()}</td>
                        <td className="py-2">
                          {row.count} {row.unit}
                        </td>
                        <td className="py-2">
                          <SeverityBadge severity={row.severity} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {forecast.configured && forecast.days.length > 0 && (
            <Card>
              <h2 className="font-display text-2xl">5-day modeled forecast</h2>
              <p className="mt-1 text-sm text-ink-soft">
                Google Maps Pollen API (1 km). When this disagrees with the NAB trap, trust the trap for yesterday and
                the model for days the station has not counted yet.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-5">
                {forecast.days.map((day) => (
                  <div key={day.date} className="rounded-xl bg-paper-deep/70 p-3">
                    <p className="text-xs uppercase tracking-wide text-ink-soft">
                      {new Date(`${day.date}T12:00:00`).toLocaleDateString("en-US", {
                        weekday: "short",
                        month: "numeric",
                        day: "numeric",
                      })}
                    </p>
                    <ul className="mt-2 space-y-1 text-sm">
                      {day.types.map((t) => (
                        <li key={t.code}>
                          {t.displayName}: {t.category ?? (t.inSeason ? "in season" : "—")}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>

        <aside className="space-y-5">
          <Card as="aside">
            <h2 className="font-display text-2xl">Location</h2>
            <p className="mt-1 text-sm text-ink-soft">Search a city or ZIP. We match the nearest NAB station.</p>
            <div className="relative mt-4">
              <input
                value={query}
                onChange={(e) => void onSearch(e.target.value)}
                placeholder="Cedar Park, Austin, 78613…"
                className="w-full rounded-xl border border-line bg-paper px-3 py-2.5 outline-none ring-sage/30 focus:ring-2"
              />
              {searching && <p className="mt-1 text-xs text-ink-soft">Searching…</p>}
              {places.length > 0 && (
                <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-line bg-card shadow-lg">
                  {places.map((p) => (
                    <li key={`${p.latitude}-${p.longitude}`}>
                      <button
                        type="button"
                        className="w-full px-3 py-2 text-left text-sm hover:bg-paper-deep"
                        onClick={() => pickPlace(p)}
                      >
                        {p.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Field label="NAB station">
              <select
                className="mt-0 w-full rounded-xl border border-line bg-paper px-3 py-2.5"
                value={profile.stationId ?? ""}
                onChange={(e) => persist({ ...profile, stationId: e.target.value })}
              >
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.displayCity}
                    {s.state ? `, ${s.state}` : ""} — {formatDistance(s.distanceMiles)} 
                  </option>
                ))}
              </select>
            </Field>
          </Card>

          <Card as="aside">
            <h2 className="font-display text-2xl">My allergens</h2>
            <p className="mt-1 text-sm text-ink-soft">Saved in this browser. Share the URL, or export JSON for cron.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="rounded-full border border-line px-3 py-1 text-xs font-semibold hover:bg-paper-deep"
                  onClick={() => persist(applyPreset(profile, preset.id))}
                  title={preset.blurb}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <Field label="Alert when severity reaches">
              <select
                className="w-full rounded-xl border border-line bg-paper px-3 py-2.5"
                value={profile.alertThreshold}
                onChange={(e) => persist({ ...profile, alertThreshold: e.target.value as Severity })}
              >
                {THRESHOLDS.map((t) => (
                  <option key={t} value={t}>
                    {SEVERITY_LABEL[t]}
                  </option>
                ))}
              </select>
            </Field>
            <div className="mt-4 space-y-4">
              {CATEGORY_ORDER.map((cat) => (
                <div key={cat}>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">{CATEGORY_LABEL[cat]}</p>
                  <ul className="mt-2 space-y-1">
                    {allergensByCategory(cat).map((allergen) => {
                      const selected = profile.allergens.find((a) => a.id === allergen.id);
                      return (
                        <li key={allergen.id} className="flex items-center gap-2">
                          <input
                            id={allergen.id}
                            type="checkbox"
                            checked={Boolean(selected)}
                            onChange={() => toggleAllergen(allergen.id)}
                          />
                          <label htmlFor={allergen.id} className="flex-1 text-sm">
                            {allergen.label}
                          </label>
                          {selected && (
                            <select
                              className="rounded-lg border border-line bg-paper px-1.5 py-1 text-xs"
                              value={selected.sensitivity}
                              onChange={(e) => setSensitivity(allergen.id, e.target.value as Sensitivity)}
                              aria-label={`${allergen.label} sensitivity`}
                            >
                              <option value="mild">Mild</option>
                              <option value="moderate">Moderate</option>
                              <option value="strong">Strong</option>
                            </select>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="rounded-full border border-line px-3 py-1.5 text-sm" onClick={exportProfile}>
                Download JSON
              </button>
              <button
                type="button"
                className="rounded-full border border-line px-3 py-1.5 text-sm"
                onClick={() => fileRef.current?.click()}
              >
                Import JSON
              </button>
              <button
                type="button"
                className="rounded-full border border-line px-3 py-1.5 text-sm"
                onClick={() => void copy(window.location.href, "link")}
              >
                {copied === "link" ? "Link copied" : "Copy share link"}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) importProfile(file);
                }}
              />
            </div>
          </Card>
        </aside>
      </div>

      {alertOpen && (
        <div className="fixed inset-0 z-20 flex items-end justify-center bg-ink/40 p-4 sm:items-center" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-card p-5 shadow-2xl sm:p-7">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl">Daily alert preview</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  This is the exact digest a cron job would send today for the current profile.
                </p>
              </div>
              <button type="button" className="rounded-full px-3 py-1 text-sm" onClick={() => setAlertOpen(false)}>
                Close
              </button>
            </div>
            <pre className="mt-4 whitespace-pre-wrap rounded-xl bg-paper p-4 text-sm leading-relaxed">
              {liveDigest?.text ?? "Load a station count first."}
            </pre>
            <button
              type="button"
              className="mt-3 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper"
              onClick={() => liveDigest && copy(liveDigest.text, "digest")}
            >
              {copied === "digest" ? "Copied" : "Copy message"}
            </button>
            <h3 className="font-display mt-6 text-xl">Deploy this alert</h3>
            <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-paper p-4 text-sm leading-relaxed">{setup}</pre>
          </div>
        </div>
      )}

      <footer className="mt-12 border-t border-line pt-6 text-sm text-ink-soft">
        <p>
          Counts: AAAAI National Allergy Bureau certified stations (public GraphQL). Weather: Open-Meteo. Optional
          forecast: Google Maps Pollen API. This is not medical advice and ships with a demo Cedar Park, TX location —
          never anyone's lab report.
        </p>
      </footer>
    </div>
  );
}

function HeroStat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl bg-paper-deep/80 px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</p>
      <p className="font-display mt-1 text-3xl">{value}</p>
      <p className="text-xs text-ink-soft">{hint}</p>
    </div>
  );
}
