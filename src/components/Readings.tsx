import { groupReadings, readingName, summarizeReadings, uniqueStationSpecies } from "../lib/dashboard.ts";
import { calendarDaysBetween, formatIsoDate, parseIsoDate } from "../lib/dates.ts";
import { formatDistance } from "../lib/geo.ts";
import { disagreement } from "../lib/pollen-forecast.ts";
import type { DashboardRow, GoogleDayForecast, StationSnapshot, WindRisk } from "../lib/types.ts";
import { Icon, Level } from "./ui.tsx";

type ReportProps = {
  rows: DashboardRow[];
  snapshot: StationSnapshot | null | undefined;
  edit: () => void;
  chooseCity: () => void;
};

function names(rows: DashboardRow[], labelFor = (row: DashboardRow) => row.allergen.shortLabel) {
  const labels = rows.map(labelFor);
  return new Intl.ListFormat("en").format(labels.map((label, index) =>
    index === 0 || /^(American|Arizona|Bahia|Bermuda|English|Johnson|Russian|Timothy|Virginia) /.test(label) ? label : label[0].toLowerCase() + label.slice(1),
  ));
}

function Summary({ rows, snapshot, edit, chooseCity, retry }: ReportProps & { retry: () => void }) {
  const outside = rows.filter((r) => !r.allergen.indoor);
  if (!outside.length) {
    return (
      <>
        <h2>{rows.length ? "You’re tracking allergens at home" : "What are you allergic to?"}</h2>
        <p>{rows.length ? `Pollen stations don’t measure ${names(rows).toLowerCase()}.` : "Choose the pollen and mold you want to follow."}</p>
        <button className="text-button" onClick={edit}>Choose allergens</button>
      </>
    );
  }
  if (snapshot === undefined) return <p role="status">Checking local pollen and mold counts…</p>;
  if (!snapshot) {
    return (
      <>
        <h2>Station readings unavailable</h2>
        <div className="flex flex-wrap gap-x-5">
          <button className="text-button" onClick={retry}>Try again</button>
          <button className="text-button" onClick={chooseCity}>Change station</button>
        </div>
      </>
    );
  }

  const { title, detail } = summarizeReadings(outside);
  return (
    <>
      <h2>{title}</h2>
      {detail && <p>{detail}</p>}
      {outside.every(row => row.count === null) && <button className="text-button" onClick={chooseCity}>Change station</button>}
    </>
  );
}

export function PollenNow(props: ReportProps & { wind: WindRisk | null; today: string; retry: () => void }) {
  const { snapshot, wind, rows } = props;
  const age = snapshot ? calendarDaysBetween(snapshot.countedOn, props.today) : 0;
  const elevatedForecast = rows.filter(row => row.forecast?.category?.match(/high|moderate/i));
  return (
    <section className="flex flex-col justify-center gap-4 p-5 sm:p-8 lg:px-10" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="flex items-center gap-2 font-semibold text-sage"><Icon name="leaf" /> Pollen &amp; mold</p>
        {snapshot && (
          <p className="text-sm text-ink-soft">
            Last measured <time dateTime={snapshot.countedOn}>{formatIsoDate(snapshot.countedOn)}</time>
            {age >= 7 && ` (${age} days old)`}
          </p>
        )}
      </div>
      <div className="summary">
        <Summary {...props} />
        {elevatedForecast.length > 0 && (
          <p><strong>Today’s forecast</strong> · {elevatedForecast.map(r =>
            `${r.allergen.shortLabel} (${r.forecast?.category?.toLowerCase()})`).join(", ")}</p>
        )}
      </div>
      {wind && wind.level !== "calm" && (
        <p className="flex items-start gap-3 border-t border-line pt-4 text-ink-soft">
          <span className="mt-0.5 text-sage"><Icon name="wind" size={22} /></span>{wind.detail}
        </p>
      )}
    </section>
  );
}

function StationReport({ snapshot }: { snapshot: StationSnapshot }) {
  const counts = uniqueStationSpecies(snapshot);
  return (
    <details className="border-t border-line pt-2">
      <summary className="text-button justify-between">
        All station readings <Icon name="down" />
      </summary>
      <p className="mb-3 text-sm text-ink-soft">
        {snapshot.station.name} · {formatIsoDate(snapshot.countedOn)}.
        {" "}Counts are per cubic meter of air.
      </p>
      {counts.length === 0 && <p>The station hasn’t published any counts for this date.</p>}
      <ul className="divide-y divide-line">
        {counts.map(row => (
          <li key={`${row.nabName}-${row.nabCategory}`} className="flex justify-between gap-3 py-3">
            <div className="min-w-0 wrap-anywhere">
              <p className="font-semibold">{row.commonName || row.nabName}</p>
              <p className="text-sm text-ink-soft">
                {row.nabCategory[0]}{row.nabCategory.slice(1).toLowerCase()}
                {row.commonName && row.commonName !== row.nabName && ` · ${row.nabName}`}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <Level severity={row.severity} />
              <p className="text-sm text-ink-soft">{row.count.toLocaleString("en-US")} {row.unit}</p>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ReadingGroup({ title, entries }: { title: string; entries: DashboardRow[] }) {
  if (!entries.length) return null;
  return (
    <div className="py-3.5">
      <h3 className="font-semibold">{title}</h3>
      <p className="text-ink-soft">{names(entries)}</p>
    </div>
  );
}

export function PersonalReadings({ rows, snapshot, edit, chooseCity }: ReportProps) {
  const station = snapshot?.station;
  const detected = groupReadings(rows.filter(r => r.bucket === "detected"));
  const indoor = rows.filter(r => r.allergen.indoor);
  const quiet = groupReadings(rows.filter(r => r.bucket === "undetected"));
  const quietGroups = quiet.filter(group => group.some(row => row.familyMatch));
  const forecasts = rows.filter(r => r.forecast?.category || r.forecast?.upi != null);
  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="section-title">Your allergens</h2>
        <button onClick={edit} className="text-button"><Icon name="edit" size={16} /> Edit list</button>
      </div>
      {station && snapshot && (
        <button onClick={chooseCity} className="mb-2 flex min-h-10 items-center gap-1.5 text-left text-sm text-ink-soft hover:underline">
          <Icon name="pin" size={16} />
          <span>
            {station.city || station.displayCity}{station.state && `, ${station.state}`}
            {station.distanceMiles != null && ` · ${formatDistance(station.distanceMiles)} away`}
            {" · "}<time dateTime={snapshot.countedOn}>{formatIsoDate(snapshot.countedOn)}</time>
          </span>
          <Icon name="down" size={16} />
        </button>
      )}
      <div className="divide-y divide-line">
        {!rows.length && <p className="py-4 text-ink-soft">Your list is empty.</p>}
        {!snapshot && rows.some(r => !r.allergen.indoor) && (
          <ReadingGroup title="Pollen and mold you track" entries={rows.filter(r => !r.allergen.indoor)} />
        )}
        {snapshot && detected.map(group => {
          const reading = group[0];
          const family = group.find(r => r.familyMatch);
          return (
            <div key={reading.allergen.id} className="py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <h3 className="text-lg font-semibold">{family ? readingName(family) : names(group)}</h3>
                <Level severity={reading.severity} />
              </div>
              <p className="text-ink-soft">
                {reading.count?.toLocaleString("en-US")} {reading.unit}
                {family && ` · ${family.matchNote ?? "This count includes related plants."}`}
              </p>
              {family && <p className="text-sm text-ink-soft">On your list · {names(group)}</p>}
            </div>
          );
        })}
        {snapshot && (
          <>
            {quiet.length > 0 && (
              <div className="py-3.5">
                <h3 className="font-semibold">None detected</h3>
                <p className="text-ink-soft">{names(quiet.map(group => group[0]), readingName)}</p>
                {quietGroups.map(group => {
                  const family = group.find(row => row.familyMatch)!;
                  return (
                    <p key={family.allergen.id} className="mt-1 text-sm text-ink-soft">
                      {readingName(family)} · You track {names(group.filter(row => row.familyMatch))}.
                    </p>
                  );
                })}
              </div>
            )}
            <ReadingGroup title="No reading from this station" entries={rows.filter(r => r.bucket === "unreported")} />
          </>
        )}
        {indoor.length > 0 && (
          <div className="py-3.5">
            <h3 className="flex items-center gap-2 font-semibold"><Icon name="home" size={17} /> At home</h3>
            <p className="text-ink-soft">Pollen stations don’t measure {names(indoor).toLowerCase()}.</p>
          </div>
        )}
        {forecasts.length > 0 && (
          <div className="py-3.5">
            <h3 className="font-semibold">Today’s pollen forecast</h3>
            {forecasts.map(({ allergen, forecast, severity, count, familyMatch }) => forecast && (
              <p key={allergen.id} className="text-ink-soft">
                {allergen.shortLabel} · {forecast.category ?? `Pollen index ${forecast.upi}`}
                {forecast.category && forecast.upi !== null && ` (pollen index ${forecast.upi})`}
                {count !== null && !familyMatch && disagreement(severity, forecast.category) && (
                  <span className="block text-sm text-rust">The forecast differs from the last reading.</span>
                )}
              </p>
            ))}
          </div>
        )}
      </div>
      {snapshot && <StationReport snapshot={snapshot} />}
    </section>
  );
}

export function PollenForecast({ days }: { days: GoogleDayForecast[] }) {
  return (
    <section className="card">
      <h2 className="section-title">Pollen forecast</h2>
      <p className="mt-1 text-ink-soft">Google’s estimates for your area</p>
      <ul className="mt-3 divide-y divide-line">
        {days.map(day => (
          <li key={day.date} className="flex flex-wrap gap-x-4 py-3">
            <time className="w-24 font-semibold" dateTime={day.date}>
              {parseIsoDate(day.date).toLocaleDateString("en-US", {
                weekday: "short", month: "short", day: "numeric", timeZone: "UTC",
              })}
            </time>
            <div className="flex-1 basis-40">
              {!day.types.length && <p>No forecast available</p>}
              {day.types.map(t => (
                <p key={t.code}>{t.displayName} · {t.category ?? (t.upi == null ? "No estimate" : `Pollen index ${t.upi}`)}</p>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
