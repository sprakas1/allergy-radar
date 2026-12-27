# Allergy Radar

**A $0/month personalized pollen dashboard that reads the nearest certified trap — not a weather-app guess.**

Phone weather apps (and most “pollen today” widgets) blend regional models. They miss the thing that actually wrecks a Central Texas December: a **local Mountain Cedar spike** on a dry, gusty day, counted by a human at a National Allergy Bureau station in Georgetown. They also happily show you ragweed in January because the model is generic.

Allergy Radar is the opposite:

- **Physical counts** from [AAAAI National Allergy Bureau](https://pollen.aaaai.org/) certified stations (free GraphQL, no API key).
- **Your allergens only** — a checklist with mild / moderate / strong sensitivity, saved in `localStorage`, shareable as a URL, exportable as `allergy-profile.json`.
- **Honest timestamps.** If Georgetown counted Wednesday, Saturday will say *Wednesday* — never “today.”
- **Wind-gust spike risk** from [Open-Meteo](https://open-meteo.com/) (also free, no key): dry + gusts ≥ 20 mph during an active season = elevated dispersal.
- **Optional** 5-day 1 km species forecast from the [Google Maps Pollen API](https://developers.google.com/maps/documentation/pollen) when you add a key. The UI flags when the model and the trap disagree.
- **Daily alerts** via ntfy.sh, Discord, Slack, Telegram, a generic webhook, or Resend email.

No GitHub Actions. No personal medical data. Demo location is generic **Austin, Texas**, matched to the Austin-area Georgetown NAB station.

---

## Why weather apps miss local spikes

| | Weather-app pollen | Allergy Radar |
|---|---|---|
| Source | Modeled index, often national | Certified rotorod / Burkard trap |
| Species | Usually Tree / Grass / Weed | Cedar, oak, elm, ragweed, mold… |
| Personalization | None | Your checklist + threshold |
| Weekend | Smooths or invents “today” | Prints the actual count date |
| Cost | Bundled, opaque | $0 on Cloudflare’s free tier |

Cedar fever is the canonical failure: a December Cupressaceae reading of 200+ grains/m³ in Georgetown while a national grass/tree widget stays “low.”

---

## Architecture (portable, not locked to Cloudflare)

```
┌─────────────┐     Open-Meteo (browser)      ┌──────────────────┐
│  Astro UI   │◄──────────────────────────────►│  Weather + geo   │
│  (Pages)    │                                └──────────────────┘
│             │     /api/* (same origin or     ┌──────────────────┐
│             │     PUBLIC_API_BASE)           │ AAAAI NAB GraphQL│
└──────┬──────┘───────────────────────────────►│ + clinic fallback│
       │                                       └──────────────────┘
       │  src/lib  (plain TypeScript core)
       ▼
┌─────────────┐  cron 0 12 * * *   ntfy / Discord / Slack / Telegram / Resend
│ Worker or   │─────────────────────────────────────────────────────────────►
│ Node CLI    │
└─────────────┘
```

The same core (`src/lib/`) runs in:

1. **Cloudflare Pages** (static UI) + **Pages Functions** (`functions/api`) or a **Worker** (`worker/` with cron).
2. **Node** — `npm run dev`, `npm run start`, `npm run fetch-once`, `npm run notify`.
3. **Docker** — `docker compose up --build`.

Zero GitHub Actions minutes. Refresh happens in the Worker cron, a VPS crontab, or whenever someone opens the dashboard.

---

## 5-minute $0 Cloudflare deploy

You need a free [Cloudflare](https://dash.cloudflare.com/) account. No API keys required for V1.

### 1. Dashboard (Pages)

```bash
npm install
npm run build
npx wrangler pages project create allergy-radar
npx wrangler pages deploy dist --project-name=allergy-radar
```

Pages Functions in `functions/api/` proxy AAAAI (the GraphQL API is not browser-CORS-open). Open-Meteo is called from the browser directly.

### 2. Daily alerts (Worker + Cron)

```bash
cp allergy-profile.example.json allergy-profile.json
# edit allergens / station, then:
npx wrangler secret put ALLERGY_PROFILE_JSON --config worker/wrangler.toml
# paste the JSON (never commit this file)

npx wrangler secret put DIGEST_API_TOKEN --config worker/wrangler.toml
# long random token; required for HTTP GET /api/digest and POST /api/digest with send:true

npx wrangler secret put NTFY_TOPIC --config worker/wrangler.toml
npx wrangler deploy --config worker/wrangler.toml
```

Cron is `0 12 * * *` (12:00 UTC) in `worker/wrangler.toml`. The scheduled trigger runs **inside the Worker isolate** — it does not call public HTTP and does not need `DIGEST_API_TOKEN`. Point the static site at the Worker only if you skip Pages Functions:

```bash
# at Pages build time
PUBLIC_API_BASE=https://allergy-radar.<account>.workers.dev
```

### Optional Google Pollen forecast

```bash
npx wrangler secret put GOOGLE_POLLEN_API_KEY --config worker/wrangler.toml
# and/or Pages → Settings → Environment variables
```

Free tier is 5,000 requests/month. The app works fully without it.

---

## Self-host (VPS / Docker, still $0)

```bash
cp allergy-profile.example.json allergy-profile.json
cp .env.example .env          # set NTFY_TOPIC or a webhook
npm install
npm run build
npm start                     # http://localhost:4321  (static + /api)
```

Cron the digest:

```cron
0 12 * * *  cd /opt/allergy-radar && npm run notify >> /var/log/allergy-radar.log 2>&1
```

`npm run fetch-once` prints JSON (station, counts, wind, digest) without sending.

Docker:

```bash
docker compose up --build
```

### Optional named profiles

Set `NAMED_PROFILES_JSON` on the server handling `/api/profile`. Use an [encrypted Pages secret](https://developers.cloudflare.com/pages/functions/bindings/#secrets) with the raw JSON object, or pass it as an environment variable to the self-hosted server. See [`.env.example`](.env.example) for a fictional Austin profile. Keep real values out of Git and client-side configuration.

Open `/?user=alex` to load the example. Handles are case-sensitive. Each entry can supply part or all of a profile. Omitted fields use the Austin defaults and an explicit allergen list replaces the default list. The app clears the handle from the address bar and saves successful imports in this browser. A failed lookup leaves the saved profile intact.

**Anyone who knows the handle can read the profile.** Use a long, random handle. Query strings can appear in request logs. For restricted access, protect both the site and the API with authentication.

---

## Notification channels

Configure any combination via env / Worker secrets:

| Env | Channel |
|---|---|
| `NTFY_TOPIC` | [ntfy.sh](https://ntfy.sh) — free, no signup |
| `DISCORD_WEBHOOK_URL` | Discord incoming webhook |
| `SLACK_WEBHOOK_URL` | Slack incoming webhook |
| `WEBHOOK_URL` | Generic `POST { title, text }` |
| `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | Telegram bot |
| `RESEND_API_KEY` + `RESEND_FROM` + `RESEND_TO` | Email |

The in-app **Daily Alert Preview** formats the exact message in the browser from the loaded station count — it never reads `ALLERGY_PROFILE_JSON` and never sends notifications. `POST /api/digest` with a client-supplied profile and `send: false` is the same public preview over HTTP. `GET /api/digest` and `send: true` require `Authorization: Bearer <DIGEST_API_TOKEN>` (see Privacy).

Alerts include **only selected allergens at or above your threshold** (default: moderate). Strong sensitivity alerts one band earlier; indoor items are listed as year-round reminders, never as trap counts.

---

## Data sources

- **AAAAI NAB** — `POST https://pollen.aaaai.org/graphql/public`  
  Default Austin-area station: Allergy & Asthma Center of Georgetown (`a5373fe8-6339-4b24-ae91-a983904e6f45`). Clinic summary fallback: `GET https://e9nh75af82.execute-api.us-east-1.amazonaws.com/stage`.
- **Open-Meteo** — geocoding + forecast, no key, CORS open.
- **Google Maps Pollen API** — optional `forecast:lookup`, 5 days, ~1 km.

Severity bands follow the NAB master scale (grains or spores / m³): trees 15 / 90 / 1500, grasses 5 / 20 / 200, weeds 10 / 50 / 500, mold 6500 / 13000 / 50000.

This project is not affiliated with AAAAI, NAB, or the Georgetown clinic. It is not medical advice.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Astro + local `/api` proxy |
| `npm run build` | Static production build |
| `npm start` | Serve `dist` + `/api` on port 4321 |
| `npm run fetch-once` | Print today’s snapshot |
| `npm run notify` | Format + send the digest |
| `npm test` | Vitest (matching, NAB normalize, wind, alerts) |
| `npm run lint` / `typecheck` | ESLint + `astro check` + `tsc` |

---

## Privacy

This is a **public** repo. There is no lab report, no patient name, ZIP, suburb, or real IgE panel in git. The default profile is a generic **Austin, Texas** Central Texas checklist, pinned to the public Georgetown NAB station.

**Edits stay in the browser.** The dashboard saves changes in `localStorage` (`allergy-radar:profile:v1`). Shared links can include a profile in the URL hash. [Named profiles](#optional-named-profiles) load a copy from the server. Edits do not update that copy. The dashboard formats the Daily Alert Preview locally.

**Self-hosted personal profiles do not belong in git.** Put a real `allergy-profile.json` next to the app (the file is gitignored) or store it as the encrypted Cloudflare Worker secret `ALLERGY_PROFILE_JSON`. Do not paste a real profile into issues, PRs, or `allergy-profile.example.json`.

**Digest HTTP is fail-closed.** Any request that reads `ALLERGY_PROFILE_JSON` or actually sends notifications — `GET /api/digest` and `POST /api/digest` with `send: true` — requires `Authorization: Bearer <DIGEST_API_TOKEN>` compared in constant time. If `DIGEST_API_TOKEN` is unset or does not match, the API returns `403`. Cloudflare’s scheduled cron trigger runs internally and does not need public HTTP access.
