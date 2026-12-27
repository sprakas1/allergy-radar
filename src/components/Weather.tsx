import type { GeoLocation, WeatherSnapshot } from "../lib/types.ts";
import { parseIsoDate } from "../lib/dates.ts";
import { Icon } from "./ui.tsx";

// Open-Meteo weather codes, shared by current conditions and daily forecasts.
function condition(code?: number) {
  if (code === undefined || code === null) return "";
  if (code === 0) return "Clear";
  if (code === 1) return "Mostly clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 55) return "Drizzle";
  if ([56, 57, 66, 67].includes(code)) return "Freezing rain";
  if (code >= 61 && code <= 65) return "Rain";
  if (code >= 80 && code <= 82) return "Showers";
  if (code >= 71 && code <= 86) return "Snow";
  if (code >= 95) return "Thunderstorms";
  return "";
}

function ForecastIcon({ code }: { code?: number }) {
  const label = condition(code);
  if (!label || code === undefined) return null;
  return (
    <svg viewBox="0 0 32 32" width="30" height="30" role="img" aria-label={label}
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <title>{label}</title>
      {code <= 2 && (
        <g stroke="#c57b19" transform={code === 0 ? undefined : "translate(0 -1) scale(.8)"}>
          <circle cx="16" cy="16" r="6.5" fill="#ffd983" />
          <path d="M16 3v3m0 20v3M3 16h3m20 0h3M7 7l2 2m14 14 2 2M7 25l2-2M23 9l2-2" />
        </g>
      )}
      {code > 0 && (
        <g stroke="#587988" fill="#e6f0f2" transform={code <= 2 ? "translate(6 8) scale(.82)" : undefined}>
          <path d="M9 22a5.5 5.5 0 1 1 0-11 8 8 0 0 1 15 2 4.5 4.5 0 0 1 0 9Z" />
          {label === "Fog" && <path d="M6 26h19M10 29h9" />}
          {label === "Snow" && <path d="M9 26v1m7-1v1m7-1v1" strokeWidth="3" />}
          {code >= 95 && <path d="m17 18-4 7h5l-3 5" stroke="#ba7010" fill="none" />}
          {code >= 51 && code < 95 && label !== "Snow" && <path d="m11 25-2 4m8-4-2 4m8-4-2 4" />}
        </g>
      )}
    </svg>
  );
}

export function WeatherNow({ location, weather, chooseCity, retry }: {
  location: GeoLocation;
  weather: WeatherSnapshot | null | undefined;
  chooseCity: () => void;
  retry: () => void;
}) {
  const now = weather?.current;
  const today = weather?.daily[0];
  const city = location.name.replace(/, United States$/, "");
  const night = now?.isDay === false;
  const clear = now?.weatherCode != null && now.weatherCode <= 2;
  return (
    <section className={`weather-now ${night ? "night" : ""} ${clear ? "clear" : ""}`}>
      <div className="relative">
        <p className="font-semibold opacity-85">
          {now ? parseIsoDate(now.time).toLocaleDateString("en-US", {
            weekday: "long", month: "long", day: "numeric", timeZone: "UTC",
          }) : "Today"}
        </p>
        <h2>
          <button aria-label={`Change location, ${city}`} onClick={chooseCity}
            className="font-display flex min-h-11 max-w-full items-center gap-2 text-left text-[1.75rem] leading-tight hover:underline lg:text-[2.15rem]">
            <span className="min-w-0 wrap-anywhere">{city}</span>
            <Icon name="down" size={22} />
          </button>
        </h2>
        {now ? (
          <>
            <div className="my-3 flex flex-wrap items-center gap-x-5 gap-y-1 sm:my-4">
              <p className="text-[3.75rem] leading-none tracking-[-0.05em] tabular-nums lg:text-[4.5rem]">
                {Math.round(now.temperatureF)}<span className="align-top text-[0.58em] tracking-tight">°F</span>
              </p>
              <div>
                <p className="text-lg font-semibold">{condition(now.weatherCode)}</p>
                {today && <p>High {Math.round(today.tempMaxF)}° · Low {Math.round(today.tempMinF)}°</p>}
              </div>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[0.95rem] font-semibold">
              <span className="inline-flex items-center gap-1.5"><Icon name="wind" /> Wind {Math.round(now.windSpeedMph)} mph</span>
              <span className="inline-flex items-center gap-1"><Icon name="drop" /> {now.humidityPct}% humidity</span>
            </div>
          </>
        ) : (
          <div className="mt-5" role="status">
            {weather === undefined ? "Checking the weather…" : (
              <>Weather is unavailable. <button className="font-semibold underline" onClick={retry}>Try again</button></>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function WeatherForecast({ weather }: { weather: WeatherSnapshot }) {
  return (
    <section className="card">
      <h2 className="section-title">Weather forecast</h2>
      <table className="forecast mt-4 w-full text-right tabular-nums">
        <thead>
          <tr>
            <th className="text-left">Day</th>
            <th><span className="sr-only">Conditions</span></th>
            <th>High</th>
            <th>Low</th>
            <th>Gusts</th>
          </tr>
        </thead>
        <tbody>
          {weather.daily.slice(0, 5).map((day, index) => (
            <tr key={day.date} className="border-t border-line">
              <th scope="row" className="text-left">
                <time dateTime={day.date}>
                  {index === 0 ? "Today" : parseIsoDate(day.date).toLocaleDateString("en-US", {
                    timeZone: "UTC", weekday: "short", month: "short", day: "numeric",
                  })}
                </time>
              </th>
              <td><ForecastIcon code={day.weatherCode} /></td>
              <td className="font-semibold">{Math.round(day.tempMaxF)}°</td>
              <td className="text-ink-soft">{Math.round(day.tempMinF)}°</td>
              <td>{day.windGustMaxMph == null ? <span aria-label="Unavailable">—</span> :
                <>{Math.round(day.windGustMaxMph)} <span className="text-sm text-ink-soft">mph</span></>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
