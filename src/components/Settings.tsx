import { useEffect, useState } from "react";
import { CATEGORY_LABEL, CATEGORY_ORDER, PRESETS, searchAllergens } from "../lib/allergens.ts";
import { apiGeocode, setupUrl } from "../lib/client-api.ts";
import { formatDistance, nearestStations } from "../lib/geo.ts";
import { seedStations } from "../lib/nab.ts";
import { applyPreset, parseProfile, profileToHash } from "../lib/profile.ts";
import { SEVERITY_LABEL } from "../lib/severity.ts";
import type { AllergyProfile, DailyDigest, GeoLocation, NabStation, Sensitivity, Severity } from "../lib/types.ts";
import { searchLocations } from "../lib/weather.ts";
import { CopyButton, Dialog, Field, Icon } from "./ui.tsx";

type SettingsProps = {
  profile: AllergyProfile;
  save: (profile: AllergyProfile) => void;
  close: () => void;
};

export function LocationDialog({ profile, save, close, stations }: SettingsProps & { stations: NabStation[] }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ query: string; places: GeoLocation[] | null }>();
  const station = stations.find(s => s.id === profile.stationId);
  const search = query.trim();
  const searching = search.length >= 2;
  useEffect(() => {
    if (search.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchLocations(search)
        .catch(() => apiGeocode(search))
        .catch(() => null)
        .then(places => { if (!cancelled) setResult({ query: search, places }); });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search]);

  function choose(place: GeoLocation) {
    const [nearest] = nearestStations(seedStations(), place.latitude, place.longitude, 1);
    save({ ...profile, location: place, stationId: nearest?.id ?? null, timezone: place.timezone });
    close();
  }

  return (
    <Dialog title="Location" close={close}>
      <div>
        <Field label="City or ZIP code">
          <span className="relative block">
            <span className="absolute top-3.5 left-3 text-ink-soft"><Icon name="search" /></span>
            <input type="search" className="control w-full pl-10" value={query} placeholder="Search for a city"
              onChange={(e) => setQuery(e.target.value)} />
          </span>
        </Field>
        {searching && (
          <div aria-live="polite" className="mt-2">
            {result?.query !== search ? <p>Searching…</p>
              : !result.places ? <p>Couldn’t search right now. Please try again.</p>
              : !result.places.length ? <p>No matches. Try another city or ZIP code.</p>
              : (
                <ul className="divide-y divide-line">
                  {result.places.map(place => (
                    <li key={`${place.latitude},${place.longitude}`}>
                      <button className="w-full rounded-lg p-3 text-left hover:bg-sage-soft" onClick={() => choose(place)}>
                        {place.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        )}
      </div>
      <div className="border-t border-line pt-4">
        <Field label={`Pollen station for ${profile.location.name}`}>
          <select className="control w-full" value={profile.stationId ?? ""} disabled={!stations.length}
            onChange={(e) => save({ ...profile, stationId: e.target.value })}>
            {!stations.length && <option value="">No stations available</option>}
            {stations.map(s => (
              <option key={s.id} value={s.id}>
                {s.city || s.displayCity}{s.state && `, ${s.state}`} · {formatDistance(s.distanceMiles)}
              </option>
            ))}
          </select>
        </Field>
        {station && <p className="mt-2 text-sm text-ink-soft">{station.name}</p>}
      </div>
      <button className="button primary w-full" onClick={close}>Done</button>
    </Dialog>
  );
}

function ProfileFiles({ profile, save }: Omit<SettingsProps, "close">) {
  const [message, setMessage] = useState("");
  const shareUrl = window.location.origin + window.location.pathname + profileToHash(profile);

  function download() {
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "allergy-profile.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function restore(file: File) {
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data?.allergens) || !data.location?.name) throw new Error();
      save(parseProfile(data));
      setMessage("Profile imported.");
    } catch {
      setMessage("Couldn’t open this file. Choose a profile you downloaded from Allergy Radar.");
    }
  }

  return (
    <details className="border-t border-line pt-2">
      <summary className="text-button w-full justify-between">Save or share your profile <Icon name="down" /></summary>
      <p className="mb-3 text-ink-soft">The file and link include your location, allergens and sensitivities.</p>
      <div className="flex flex-wrap gap-2">
        <button className="button secondary" onClick={download}>Download profile</button>
        <label className="button secondary relative">
          Import profile
          <input className="absolute inset-0 w-full cursor-pointer opacity-0" type="file" accept=".json,application/json"
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) void restore(file);
              e.target.value = "";
            }} />
        </label>
        <CopyButton label="Copy link" text={shareUrl} />
      </div>
      {message && <p className="mt-2" role="status">{message}</p>}
    </details>
  );
}

export function AllergensDialog({ profile, save, close }: SettingsProps) {
  const [region, setRegion] = useState(PRESETS[0].id);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const results = searchAllergens(query);
  const searching = !!query.trim();
  const items = profile.allergens;
  const currentRegion = PRESETS.find(preset => items.length === preset.allergenIds.length &&
    items.every(item => preset.allergenIds.includes(item.id)));
  function toggle(id: string, checked: boolean) {
    save({
      ...profile,
      allergens: checked
        ? [...items, { id, sensitivity: "moderate" }]
        : items.filter(item => item.id !== id),
    });
  }
  function setSensitivity(id: string, sensitivity: Sensitivity) {
    save({ ...profile, allergens: items.map(item => item.id === id ? { ...item, sensitivity } : item) });
  }

  return (
    <Dialog title="My allergens" close={close}>
      <p className="text-ink-soft">
        {currentRegion && `You’re using the ${currentRegion.label} list. `}
        Choose your allergens and sensitivity. Changes are saved in this browser.
      </p>
      <input type="search" aria-label="Search allergens" placeholder="Search common or scientific names"
        className="control w-full" value={query} onChange={e => setQuery(e.target.value)} />
      {!results.length && <p role="status">No matches. Try a different name.</p>}
      <div className="divide-y divide-line border-y border-line">
        {CATEGORY_ORDER.map(cat => {
          const choices = results.filter(a => a.category === cat);
          if (!choices.length) return null;
          const selected = choices.filter(choice => items.some(item => item.id === choice.id));
          const open = searching || openGroup === cat;
          return (
            <section key={cat}>
              <h3>
                {searching ? <span className="block py-2 font-semibold">{CATEGORY_LABEL[cat]}</span> :
                <button className="flex w-full items-center justify-between gap-3 py-3.5 text-left"
                  onClick={() => setOpenGroup(open ? null : cat)} aria-expanded={open}>
                  <span>
                    <span className="block text-lg font-semibold">{CATEGORY_LABEL[cat]}</span>
                    {!open && selected.length > 0 && (
                      <span className="block text-sm text-ink-soft">{selected.map(a => a.shortLabel).join(", ")}</span>
                    )}
                  </span>
                  <span className={open ? "rotate-180" : ""}><Icon name="down" /></span>
                </button>}
              </h3>
              {open && (
                <>
                  <p className="mb-2 text-sm text-ink-soft">
                    {cat === "indoor" ? "Pollen stations don’t measure these allergens."
                      : "The more sensitive you are, the lower the level that triggers an alert."}
                  </p>
                  <ul className="mb-3">
                    {choices.map(a => {
                      const item = items.find(i => i.id === a.id);
                      return (
                        <li key={a.id} className="flex items-center gap-2">
                          <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5">
                            <input className="size-5 shrink-0 accent-sage" type="checkbox" checked={!!item}
                              onChange={e => toggle(a.id, e.target.checked)} />
                            <span className="min-w-0 wrap-anywhere">
                              {a.label}
                              {searching && a.scientific !== a.label &&
                                <span className="block text-sm text-ink-soft">{a.scientific}</span>}
                            </span>
                          </label>
                          {item && (
                            <select aria-label={`${a.label} sensitivity`} value={item.sensitivity}
                              className="min-h-10 rounded-lg border border-line bg-paper px-1.5"
                              onChange={e => setSensitivity(a.id, e.target.value as Sensitivity)}>
                              <option value="mild">Mild</option>
                              <option value="moderate">Moderate</option>
                              <option value="strong">Strong</option>
                            </select>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          );
        })}
      </div>
      <details>
        <summary className="text-button w-full justify-between">Use a regional list <Icon name="down" /></summary>
        <Field label="Region">
          <select className="control w-full" value={region} onChange={e => setRegion(e.target.value)}>
            {PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Field>
        <p className="my-2 text-ink-soft">{PRESETS.find(p => p.id === region)?.blurb}</p>
        <button className="button secondary" onClick={() => {
          save(applyPreset(profile, region));
          setOpenGroup(null);
        }}>Replace my list</button>
      </details>
      <ProfileFiles profile={profile} save={save} />
      <button className="button primary w-full" onClick={close}>Done</button>
    </Dialog>
  );
}

export function AlertDialog({ profile, save, close, digest }: SettingsProps & { digest: DailyDigest | null }) {
  return (
    <Dialog title="Daily alert" close={close}>
      <div>
        <Field label="Include readings at or above">
          <select className="control w-full" value={profile.alertThreshold}
            onChange={e => save({ ...profile, alertThreshold: e.target.value as Severity })}>
            {(["low", "moderate", "high", "very-high"] as const).map(t =>
              <option key={t} value={t}>{SEVERITY_LABEL[t]}</option>)}
          </select>
        </Field>
        <p className="mt-2 text-ink-soft">Your sensitivity settings can change this level for each allergen.</p>
      </div>
      <div>
        <h3 className="font-semibold">Message preview</h3>
        {digest ? (
          <>
            <p className="my-3 rounded-xl bg-paper p-4 whitespace-pre-line">{digest.text}</p>
            <CopyButton label="Copy message" text={digest.text} />
          </>
        ) : <p className="mt-1 text-ink-soft">The preview needs a station reading.</p>}
      </div>
      <p className="border-t border-line pt-4 text-ink-soft">
        This preview doesn’t send alerts.{" "}
        <a href={setupUrl} className="font-semibold text-sage underline" download="allergy-radar-alerts.txt" target="_blank" rel="noreferrer">
          Download the setup guide
        </a>
      </p>
    </Dialog>
  );
}
