# AGENTS.md

This file provides guidance to AI coding agents (Claude Code, Codex, etc.) when working with code in this repository. It is the canonical instruction file; `CLAUDE.md` only imports it.

## Project Overview

VitaminD Explorer is a solar vitamin D synthesis calculator PWA. It helps users determine when and where they can synthesize vitamin D based on solar elevation angles, UV index, skin type, body exposure, and age. Built with Next.js App Router + next-intl (6 locales), deployed on Vercel. Public URL: https://getvitamind.app

## Development Commands

The Next.js app lives at the **repo root** (there is no `vitamind/` subdirectory).

```bash
npm run dev         # Dev server at localhost:3000 (predev: builds widgets + regenerates public/sw.js)
npm run build       # Production build (prebuild: builds widgets + regenerates public/sw.js)
npm start           # Start production server
npm run lint        # ESLint (flat config)
npm run typecheck   # tsc --noEmit
npm test            # Vitest (unit/component tests)
npm run test:watch  # Vitest watch mode
npm run e2e         # Standalone Playwright install-awareness script (needs BASE_URL)
```

**Quality gate:** `.github/workflows/ci.yml` runs lint + typecheck on draft PRs; ready PRs (including `ready_for_review`) run tests + build as well. All four must pass before deploying. See `docs/PRODUCTION_READINESS.md` for the practices that keep this project production-ready — read it before touching deploys, env vars, Supabase policies, or the push pipeline.

## MCP HTTP 500 with Node 24 and Next's request proxy (27 October 2026)

Glama health checks exposed `Cannot read private member #state` after the
23 October body-limit rollout. Next wraps route requests in a Proxy; native
`new Request(request, { body })` cannot copy its private slots. Construct bounded
requests from `request.url` and explicit method, headers, signal and body, then
carry the verified OAuth identity. The HTTP contract tests reproduce Next's
proxy for initialize, tools/list and an authenticated personal tool. Always
verify the deployed preview: plain synthetic Request tests missed this failure.

## Upstream failures page someone: `docs/ops-alerts.md`

**Incident #88 (2026-11-14):** Explore's year-wide date picker/animation sent
December dates beyond Open-Meteo's 16-day horizon. `lib/weather-dates.ts` now
shares UTC date bounds between the API and `useWeather`: reject invalid API
dates before upstream calls; use the existing model without a weather request
for future days outside the horizon. Keep historical requests working. Full
investigation and evidence limits: `docs/ops-alerts.md`.

Hobby keeps Vercel runtime logs for **one hour** and has no alerts, so upstream
failures (Open-Meteo, today) are written to `ops_events` via `reportOpsEvent` in
`lib/ops-events.ts`, and `.github/workflows/ops-alerts.yml` polls
`/api/ops/alerts` hourly: over threshold it opens an `ops-alert` issue that
@mentions the owner and fails the run; on recovery it comments and closes it.
When adding a new upstream call that the app survives failing, report the
failure the same way — a fallback nobody hears about is how a degraded app
stays degraded. Needs `OPS_ALERT_TOKEN` in Vercel production AND in the repo's
Actions secrets.

## `next dev` 500s on every request: two causes, both outside the source tree

Measured 2026-09-22 on the Windows checkout. Both produce a dev server that says `Ready`
and then 500s on every page, so they read as a code bug and are not one.

**1. A stray `node_modules` in the PARENT directory.** The log is a long Turbopack
resolution trace for `tailwindcss` that walks up and ends in `…/GitHub/node_modules
doesn't exist or is not a directory`. Turbopack infers the workspace root by walking up
for a `node_modules`, and this checkout sits at `…/github/vitamind/vitamind` while
`…/github/vitamind/` collects an empty one every time a tool runs from there — vitest
alone drops `node_modules/.vite/vitest/`. That stray directory becomes the inferred root
and `@import "tailwindcss"` stops resolving.

Look at what is in it before deleting — if it is only cache, delete the directory:

```bash
find ../node_modules -mindepth 1        # expect only .vite/vitest/…
rm -rf ../node_modules
```

**2. Mixing Turbopack and webpack in the same `.next`.** Next 16 defaults to Turbopack;
`next dev --webpack` is the escape hatch. Running one after the other leaves incompatible
artefacts and the first request fails with `ENOENT: no such file or directory` on
`.next/dev/server/app/[locale]/[cityPrefix]/[city]/[month]/page/build-manifest.json`.
Delete `.next` and restart; it is build cache and regenerates.

Neither needs a reinstall, and neither is worth debugging in the app code.

## Architecture

### Next.js App Router (`app/`)

Routes are locale-segmented via next-intl (`es` default without prefix; `en`, `fr`, `de`, `ru`, `lt` prefixed). `proxy.ts` at the repo root is the middleware entry point (Next 16 convention) handling locale detection/redirects; it excludes `/api`.

- **`app/layout.tsx`** — Passthrough root layout (just returns `children`). The real `<html>`/`<body>`, metadata, and PWA manifest link live in `app/[locale]/layout.tsx` (required by the next-intl as-needed i18n, where the default locale has no URL prefix). Service worker registration is **not** here — it's done client-side in `components/UpdateNotice.tsx`.
- **`app/[locale]/page.tsx`** — Home. Other screens: `dashboard/`, `explore/`, `learn/`, `profile/`, `partners/`, `offline/`, `reset-password/`.
- **`app/[locale]/[cityPrefix]/[city]/page.tsx`** — SEO city pages with localized route prefixes AND slugs (`/vitamina-d/madrid` ↔ `/en/vitamin-d/madrid`). `lib/city-routes.ts` + `i18n/metadata.ts` build the hreflang alternates. **Static (`revalidate = false`)** — a pure function of (city, `DOY_REFERENCE_YEAR`).
- **`app/[locale]/_sun-hub/` + six static prefix folders** (`amanecer/`, `sunrise/`, `lever-du-soleil/`, `sonnenaufgang/`, `voskhod/`, `sauletekis/`) — the 240 today hubs (`/amanecer/madrid`). They used to share the `[cityPrefix]/[city]` file with the city pages, which forced ONE `revalidate` on all 678 pages because segment config is per file. A static segment outranks a dynamic sibling, so the hubs now have folders of their own and keep `revalidate = 86400` while the city pages went static. All six folders are thin re-exports of `_sun-hub/hub-route.tsx`. **`app/__tests__/sun-hub-split.test.ts` is load-bearing:** six directory NAMES duplicate six `SUN_PREFIX` values with nothing in the type system connecting them, so it pins the folder set to `SUN_PREFIX`, pins each folder's `PREFIX` literal to its own directory name, and reassembles the 240 hubs **from disk**. Rename or delete a folder and 40 URLs per locale stay in the sitemap and 404.
- **`app/[locale]/[cityPrefix]/[city]/[month]/page.tsx`** — Programmatic sunrise/sunset SEO pages (`/amanecer/madrid/julio` ↔ `/en/sunrise/madrid/july`), 40 starter cities × 12 months × 6 locales = 2,880 pages, **static (`revalidate = false`)** with the day-by-day sun table in the HTML. Routing/slugs in `lib/sun-routes.ts` (shares the `[cityPrefix]` segment with city pages; each validates its own prefix). `SUNRISE_CITIES` is held at 40 for now — see "Fixed scale" under the Vercel limits before growing it.
- **`app/[locale]/connect/page.tsx`** — "Connect your AI" documentation page (`/connect`, in the top nav): the two MCP connector URLs, per-client setup steps and a mocked consent preview rendered from the real `oauth` strings.
- **`app/[locale]/error.tsx`, `app/[locale]/not-found.tsx`, `app/global-error.tsx`** — error boundaries; localized copy under the `errorPage`/`notFoundPage` message keys.
- **`app/api/weather/route.ts`** — Proxies Open-Meteo (UV index, cloud cover). Validates lat/lon/dates, 8s upstream timeout, opaque error responses.
- **`app/api/cities/route.ts`** — Server-side city search against Supabase (localized RPCs with fallbacks).
- **`app/api/events/route.ts`** — Product analytics ingest. Public and unauthenticated by necessity (the events come from browsers), so nothing is trusted: batch capped at 50, names/values truncated, non-scalar props dropped, browser clocks clamped to a plausible window, and an Origin check that keeps other people's pages out. All of that lives in the pure, separately tested `lib/analytics-ingest.ts`; the route is transport only. Writes via `lib/analytics-store.ts` (service role) to `analytics_events`, which has RLS on with no policies. **Custom events are a Pro feature on Vercel Web Analytics and this project is on Hobby**, which is why `track()` is not used — see `docs/analytics.md` for the event catalogue and the queries.
- **`app/api/push/subscribe/route.ts`** — Push subscription CRUD (validates/clamps all input).
- **`app/api/push/notify/route.ts`** — Cron-triggered push broadcaster, invoked once per UTC hour and sending only to the subscriptions whose LOCAL clock is in the morning window (`lib/push-schedule.ts`), at most once per subscriber-local day. Auth: `Authorization: Bearer $CRON_SECRET`. Logs a run summary; returns 500 if every delivery fails so Vercel marks the cron run failed.
- **`app/api/mcp/[transport]/route.ts` + `app/api/mcp-auth/[transport]/route.ts`** — Remote MCP server (`mcp-handler`, stateless Streamable HTTP; no Redis, so no SSE transport), tool set registered once in `lib/mcp-server.ts` and served at TWO endpoints: `/api/mcp/mcp` (public, auth optional — never 401s) and `/api/mcp-auth/mcp` (auth REQUIRED — its 401 is what triggers the client's OAuth flow). 15 tools: nine public (`search_city`, `get_sun_times`, `get_vitamin_d_window` with `atTime`, `get_vitamin_d_year`, `configure_sun_profile`, `get_sun_forecast`, `compare_vitamin_d_year`, `get_current_status`, `estimate_sun_session`) plus six OAuth-scoped personal tools (`get_my_profile`, `get_my_cities`, `update_my_profile`, `get_my_history`, `log_sun_session`, `set_history_location`). Current inventory: `docs/mcp-listing-copy.md`, checked against `lib/mcp-server.ts` and its protocol test. Tool logic is pure and unit-tested in `lib/mcp-tools.ts` / `lib/mcp-personal.ts`; persistent usage in `mcp_call_events` via `lib/mcp-analytics.ts` (tool, time, duration, outcome, environment only; never args or identities), written with `after()`; no routine per-call logs. User docs at `/connect`.
- **`app/api/oauth/*` + `app/.well-known/oauth-*`** — Minimal OAuth 2.1 authorization server for the MCP personal tools (`lib/oauth.ts`): dynamic client registration, PKCE S256 mandatory, single-use hashed codes, hashed opaque tokens (`vd_at_…`) with refresh rotation. Identity = Supabase Auth via the consent page at `/oauth-consent` (namespace `oauth` in messages). Supabase JWTs are never accepted at the MCP endpoint. Tables in `supabase/migrations/20260719_mcp_oauth.sql` (service-role only, RLS with no policies).

State lives in `context/` providers (`AppProvider`, `ThemeProvider`, `InstallProvider`) and `hooks/` — there is no single-page monolith.

### Core Libraries (`lib/`)

- **`solar.ts`** — Solar geometry: declination, elevation, sunrise/sunset, day curves. Pure math.
- **`uv-model.ts`** — UV index model (ozone, Madronich); validated against literature anchors in tests.
- **`vitd.ts`** — Vitamin D synthesis: MED by Fitzpatrick skin type, age factor, minutes needed.
- **`cities.ts`** / **`cities-api.ts`** / **`geonames.ts`** — Built-in city DB, Supabase-backed search client, local cities15000.json fuzzy search.
- **`city-routes.ts`**, **`city-slugs.ts`**, **`city-content.ts`**, **`city-copy.ts`** — City page routing/SEO/content.
- **`storage.ts`** — localStorage persistence (all reads/writes guarded with try/catch).
- **`profile.ts`** — Supabase profile sync for authenticated users.
- **`push-store.ts`** — Supabase push subscription store (service role key; raises on errors — never swallow them, see incident history below). Rows are scoped per Vercel project by `vapid_public_key`.
- **`supabase.ts`** — anon-key client (browser). Never import the service key client-side.

### i18n (`i18n/`, `messages/`)

next-intl with `messages/{es,en,fr,de,ru,lt}.json`. `i18n/routing.ts` defines locales, `i18n/metadata.ts` builds alternates/canonicals, `i18n/legacy-locale-redirect.ts` handles pre-i18n URLs. `messages/__tests__/health-claims.test.ts` guards medical copy across locales — keep it passing when editing translated health content.

### Tests

Vitest (`vitest.config.ts`, jsdom): test files under `lib/__tests__`, `app/api/__tests__`, `components/__tests__`, `i18n/__tests__`, `messages/__tests__`, `app/__tests__`. API route tests mock `lib/push-store` and `global.fetch`. `tests/e2e/` holds standalone Playwright scripts (not `@playwright/test` specs), excluded from the Vitest run — execute them directly with `node` (e.g. `node tests/e2e/sw-update.spec.mjs`, which drives the real service worker in Chromium).

### PWA

- Service worker: `public/sw.js` is **generated at build time** by `scripts/build-sw.mjs` from `scripts/sw.template.js` (runs via the `predev`/`prebuild` npm hooks; `public/sw.js` is gitignored). The template's `__BUILD_VERSION__` placeholder is replaced with the git SHA (or `VERCEL_GIT_COMMIT_SHA` on Vercel), so `CACHE_NAME` changes on every deploy and invalidates the previous cache.
- Fetch strategy: static assets (`_next/static`, icons, `.json`) cache-first; `/api/*` network-only (always fresh); pages network-first with cache fallback, then the `/offline` page.
- Update flow: the new SW does **not** `skipWaiting` automatically — it stays in `waiting`. `components/UpdateNotice.tsx` registers the SW, detects a waiting worker (only when a controller already exists, so the notice never shows on a first install), and runs a **build-version handshake** before deciding what to do: the page's `NEXT_PUBLIC_BUILD_VERSION` (inlined by `next.config.ts` from the git SHA, same value `scripts/build-sw.mjs` stamps into the SW) is compared against the waiting worker's version (SW replies to a `GET_VERSION` message). If they match — the usual case after an online reload, because pages are network-first and the document is already the new build — the worker is activated silently (`SKIP_WAITING` posted, the resulting `controllerchange` deliberately does **not** reload). Only on a mismatch (warm PWA resume, long-lived tab, offline cache fallback — i.e. the page really is stale) does the "new version / Reload" banner appear; tapping Reload posts `{type:'SKIP_WAITING'}`, the SW calls `self.skipWaiting()`, and the resulting `controllerchange` triggers `window.location.reload()` onto the new version. No answer to `GET_VERSION` or a missing page version falls back to showing the banner. Covered by `components/__tests__/UpdateNotice.test.tsx` (unit) and `tests/e2e/sw-update.spec.mjs` (real-SW Playwright).
- Update detection on resume: an in-scope navigation / cold start already runs `register()` → update check, but a **warm** resume (the OS keeps the installed PWA in memory and the user re-opens it without a reload) triggers no navigation and thus no check. To cover that, `UpdateNotice.tsx` calls `registration.update()` on `visibilitychange` when the document becomes `visible` — event-driven (no background polling), one lightweight conditional request at the moment the user re-opens the app. There is no autonomous "every 24h" background check; the 24h rule only cache-busts the SW script once some event triggers a check.
- Manifest at `public/manifest.json` for standalone mobile install.
- Icons generated via `scripts/generate-icons.mjs` (SVG → PNG via Sharp).

## Copy that states a number must be checked against the code that computes it

**Any factual claim in `messages/*.json` is a claim about `lib/`.** Before shipping copy that
names a threshold, an angle, a duration or a criterion, open the module that computes it and
confirm. Never copy a figure from elsewhere on the site — that is how the wrong ones spread.

This is not a hypothetical. Five stale claims shipped to production and lived there for
weeks or months, all found in August 2026, none by the person who wrote them:

| Claim | Where | Reality |
|---|---|---|
| "Umbral 45° (in vitro) / 50°" | site footer, every page, 6 locales | `MIN_UVI = 3`; the elevation reaching it varies ~29–42° with ozone |
| "un ángulo solar superior a 30–35°" | `learn.block1.q4.a` | same |
| synthesis impossible *because* peak elevation | `sunrisePage.proseNone` | it is impossible because UVI never reaches 3; Rome at 38.5° has a window, Oslo at 39.5° does not |
| "cuando el índice UV supera 3" | `sunrisePage.proseSynthesis` | `uvi >= MIN_UVI` includes exactly 3 |
| `20:60`, `13 h 60 min` | every sunrise page | minute rounded without carrying into the hour |

The footer's version was then copied into `/methodology`, so writing a new page propagated
the error rather than catching it.

**What actually works:** when dispatching a review, instruct it explicitly to *read the copy
against the module that computes the figure* — naming the files. That instruction found a
blocker in every one of the three AI-Overview phases. A general "review this" did not.

## A figure that depends on the day cannot live in cached HTML or structured data

ISR gives no upper bound on staleness: after `revalidate` expires, the next request is served the
old copy while it regenerates, so a low-traffic hub can be days or weeks old. Over weeks the drift
is the full seasonal swing (Oslo has a 12:00–16:00 window on 16 Aug and none on 16 Sep), i.e. a
false health claim. So no served string and no JSON-LD (`FAQPage`, `Event` descriptions) may name
today's date **or today's window**: state the criterion, or compute it client-side after mount
(`components/TodayProvider.tsx`, `lib/sun-today.ts`). When a rule like this exists, apply it to
every field that changes for the same reason, not just the one that triggered it. Origin:
2026-08-17, the hub shipped claiming a stale page was "at most an hour off".

## Verifying behaviour that depends on a real user's data

Behaviour that depends on a real user's data (history, calendar, favourites) is verified on that
profile outside the browser, not in a browser profile used for testing:
`PROFILE_JSON=<dump> npx vitest run scripts/diag-real-history.test.ts`. The app merges local and
remote history (`mergeHistory`, remote wins), so test-session `localStorage` silently changes what
the page shows (2026-08-02: a "missing Valencia stretch" in July was Madrid left in localStorage
three changes earlier).

## Measuring SERPs and AI Overviews

Google blocks every automated client: `curl` gets an anti-scraping shell, and headless Chromium
and Chrome with `channel:"chrome"` hit `/sorry/index` on the first query. The only transport that
works is the owner's own Chrome profile through the extension, at ≤10 queries/week, ≥15 s apart,
stopping at the first block (it risks his Google account). "Cited in the AIO" is decided
geometrically (link top vs. overview block bottom), not by DOM containment, which gave a false
positive at 2,088 px (2026-08-10).

## The UV numbers come from two models, and they disagree

`lib/uv-model.ts` (Madronich 2007 on van Heuklon 1979 ozone) answers wherever a
DATE must be computed — the 3,318 prerendered pages, `get_vitamin_d_year`, any
day a forecast does not cover. Open-Meteo answers wherever a day can be
OBSERVED: the dashboard, the forecast row, `get_current_status`.

Measured on 2026-09-22 they disagree by up to a factor of two, and the mechanism
is the ozone column: van Heuklon is a closed-form fit to pre-1979 data with no
day-to-day term. **It is wrong in both directions** — about 69 DU high over
London, 173 DU low over Nairobi — so nudging its baseline cannot repair it, and
`lib/__tests__/uv-model-bias.test.ts` fails anyone who tries.

Two things follow, and both are already done:

- **The live path no longer depends on our ozone.** `getCurrentStatus` takes its
  clear-sky reference from Open-Meteo's own `uv_index_clear_sky` and reads the
  transmission as their cloudy value over their clear-sky value — one source, so
  the quotient is cloud and nothing else. `NowStatus.clearSkySource` says which
  model answered.
- **A forecast's cloud is the median of five models, not Open-Meteo's
  `uv_index`.** `lib/cloud-transmission.ts`: `uv_index_clear_sky` times the
  median of five models' forecast irradiance over clear-sky irradiance. Chosen
  against ground stations in Germany and the US, where `best_match` was the
  worst of the lot; numbers in `docs/cloud-forecast.md`. A failed second
  request falls back to Open-Meteo's own UV, silently and by design.
- **Where the two disagree about today, neither gets a flat verdict.** When the
  forecast gives a window and our model does not, `NowStatus.marginalWindow` makes
  the hero say the UV is borderline. City pages say "not usually possible" only
  where the whole winter is near the threshold (`NEAR_THRESHOLD_UVI` in
  `lib/city-content.ts`, with the measurements); Madrid, Rome and London keep "not
  possible". Origin: 2026-12-25, a window "until 13:40" near Seville, whose page
  said December was impossible.
- **The climatology has a seam.** `ozoneColumn` in `lib/uv-model.ts` reads
  `OZONE_TABLE` (`lib/ozone-table.ts`) and falls back to `ozoneDU`. The table
  ships EMPTY, so today it is van Heuklon exactly — proven cell by cell in
  `lib/__tests__/ozone-fit.test.ts`, with `toBe`, because a last-decimal drift
  would be a content change announced as none.

**A re-base was run on 2026-09-22 and REJECTED.** Three years of Open-Meteo
clear-sky UV, 73 cities: on a held-out year it halved the UV error against the
provider (23.7% -> 11.3%, no city worse) — and it broke all three measured
anchors, giving Boston February and Edmonton and London March.
`docs/ozone-rebase.md` has the numbers. What it taught:

- **`uv-literature.test.ts` was not checking the table.** It read `ozoneDU`, the
  fallback, so it passed a table that failed every anchor. It now reads
  `ozoneColumn`. Those anchors (Webb, Kline & Holick 1988; UK SACN 2016) are the
  only ground truth in this repo, and a table that breaks them is wrong however
  good its residual looks.
- **The provider disagrees with our model in SHAPE, not only in scale.** The
  ratio is U-shaped through the day, higher with a low sun, so a fitted "ozone"
  drops wherever the sun is low — the high-latitude shoulder months the anchors
  are about. The fitted column was 320-370 DU at the equator with an inverted
  seasonal cycle at 65°N: a model-shape correction wearing an ozone label.
- **Open-Meteo stamps an hourly UV reading at the END of the hour it
  describes.** Pair it with anything at the stamp and you compare two different
  half hours — the live path did, and its windows came out ~35 min late. See
  `FORECAST_STAMP_LAG_H` in `lib/vitd.ts`.

Adopting a table moves the figures on all 3,318 pages and costs a `lastmod`
bump. That is a decision, which is why `scripts/ozone-fit.ts` prints the table
instead of writing it.

## Search Console's query table is a sample. Never size a decision with it

**Measured in the 2026-09-22 export, 90 days:** `Consultas.csv` carries 3,467 of the site's
39,863 impressions — **8.7%**. `Páginas.csv` carries 39,133 — **98.2%**. Google truncates the
query table at 1,000 rows and anonymises rare queries; it does not truncate pages the same way.

So counting impressions for a class of query in that table and comparing the total to the
**site's** impressions understates that class by roughly 11×. It is not a sample you can scale
by eye either, because the anonymised tail is not distributed like the visible head.

**This already cost the site 99% of its traffic once.** Commit `b5ef203` (2026-08-15 22:06)
rewrote the metadata and FAQ of all 2,880 month pages to stop competing for clock-time queries,
on the reasoning that those queries "earn 3 clicks on 1738 impressions" in 28 days — about 3% of
traffic on the arithmetic above, and so expendable. They were nearly all of it:

| | 1–15 Aug | 16 Aug – 19 Sep |
|---|---|---|
| Impressions | 1,825/day | **18/day** |
| Average position | ~8 | 12–53 |
| Indexed pages | 3,132 | 3,171 |

Indexation never moved, Googlebot kept crawling (270 K requests in the 90 days to 09-05), and
there was no Google update in the window — the August spam update ran 18–21 August. 987 of the
top 1,000 pages are month pages and they carry **98.0%** of every impression the site gets; 81%
of named queries carry a month and ask for a clock time; **0.1%** mention vitamin D. The change
removed the matching phrasing from the title, the meta description and the FAQ question at once.

Restored on 2026-09-22. `lib/sun-copy.ts` carries the measurement above the FAQ entry, and
`messages/__tests__/sunrise-copy.test.ts` now asserts the clock-time promise is in `metaTitle`
— the inverse of the assertion it shipped with, which required vitamin D to be there instead.

**The rule:** size a query class against the **page** table or against that class's own share of
the query table — never against the site total. And before rewriting copy that ranks, check what
the pages currently rank FOR.

## The client only gets the namespaces it can read

`app/[locale]/layout.tsx` passes `pickClientMessages(messages)`, not `messages`, to
`NextIntlClientProvider` — the list is `CLIENT_NAMESPACES` in `i18n/client-messages.ts`. Seven
namespaces (`learn`, `sunrisePage`, `connect`, `methodology`, `about`, `compass`, `notFoundPage`)
only ever render on the server and are ~45 KB of every response.

**Why this needs care rather than a quick edit: next-intl does not throw on a missing message.**
Its default `onError` is `console.error` and its default `getMessageFallback` joins namespace and
key, so a namespace you forget to add renders the literal string `sunrisePage.eyebrow` into HTML
Google indexes, **with a 200 status**. It is not a crash; it is silently degraded copy on
thousands of SEO pages.

So if you make a server-only component client-side, or add a `useTranslations` anywhere:
`i18n/__tests__/client-messages.test.ts` is the net. It walks the real client module graph and
scans twice — once reading namespaces out of hook calls, and once over **every string literal in
every client-graph module**, because a key can reach the browser without sitting next to a hook
call (handed to a helper, held in a table, passed as a prop). Server components are unaffected:
`getTranslations` resolves against `i18n/request.ts`, which still loads the full file.

## Copy changes to the month and city pages need a revision bump

`app/sitemap.ts` no longer stamps `new Date()` on all 3,612 URLs. The 2,880 month pages and 438
city pages publish a **declared** date from `lib/content-revision.ts`; only the 240 hubs and 54 app
pages still move with the build.

That means a copy fix could ship to 2,880 pages announced as unchanged, so the engines keep
serving the old text — the failure mode the table above documents five times over. The guard is
`lib/content-fingerprint.ts` + `lib/__tests__/content-revision.test.ts`:

```bash
npx vitest run lib/__tests__/content-revision.test.ts   # prints the block to paste
```

Change copy in the `sunrisePage` or `cityPage` namespaces, or any module that determines what
those pages print, and that test fails with the new block. **Read the diff it prints before
pasting it** — it is telling you how far the change reached. Then update `date` too, if the content
really did change: the date answers "when did the CONTENT change", so re-recording a hash because
you fixed the *instrument* is not a content change and must not move it.

`figures` hashes the **source** of the computing modules, not their output. Hashing the computed
numbers was tried and failed CI: floating point is not identical across machines, and rounding
does not fix it — it relocates the problem to a knife edge where one day length formats to a
different minute on Linux than on macOS.

## Key Technical Details

- **Path alias:** `@/*` maps to repo root (`tsconfig.json`)
- **Tailwind CSS v4** with `@tailwindcss/postcss`
- **`web-push`** is in `serverExternalPackages` (`next.config.ts`) to avoid client bundling
- **Security headers** (CSP, HSTS, X-Frame-Options, etc.) are set in `next.config.ts` for every deploy. If a new external origin is needed (script/style/fetch), add it to the CSP there — do not remove the header.
- **Vercel cron:** `vercel.json` — 24 daily entries (`0 0 * * *` … `0 23 * * *`) hit `/api/push/notify`, `10 0 * * *` hits `/api/revalidate-today` (which self-verifies; see "Cron jobs")
- Interactive components use `"use client"`; city pages and layouts are server components for SEO.

## Environments

Both environments live in the single Vercel project `vitamind` (scope `js-projects-98e2a0d2`, the personal account), separated by Vercel environment:

| Env | Git branch | Vercel environment | Public URL | Purpose |
|---|---|---|---|---|
| **Production** | `master` | Production | https://getvitamind.app (alias: `vitamind-six.vercel.app`) | Stable, what users and partners see |
| **Dev / staging** | `dev` | Preview | https://getvitamind-dev.vercel.app | Personal testing (e.g. push notifications). Not for partners. |

The Preview environment has its **own** VAPID keys, `CRON_SECRET` and `PUSH_TEST_ALLOWED_ENDPOINT` (copied from the retired `vitamind-dev` project), so push subscriptions stay isolated between prod and dev — see "Push subscription isolation" below. The old standalone `vitamind-dev` project was deleted on 2026-07-17.

## Vercel plan and usage limits — a deploy is not free

The project is on the **Hobby (free)** plan and is **over** two of its limits. Measured from the
Usage dashboard, 30-day window ending 2026-09-07 (the 2026-08-22 reading in brackets):

| Resource | Used | Hobby limit |
|---|---|---|
| **ISR Reads** | 1,249,585 (950,392) | 1,000,000 — **125%** |
| **Fast Origin Transfer** | 13.25 GB (10.58 GB) | 10 GB — **132%** |
| ISR Writes | 393,378 (362,730) | 200,000 — see below |
| Fast Data Transfer | 7.01 GB (6.5 GB) | 100 GB |
| Edge Requests | 432 K (383 K) | 1 M |
| Edge Request CPU | 2 m 38 s | 1 h |

**Read the writes row as history, not as a rate.** The daily series collapsed on 2026-08-22 and
has run under a thousand a day since; the 393,378 is the 2026-08-12 → 08-21 stretch still sitting
inside the rolling window. Reads are the live problem — see the two subsections below, in this
order: what the writes turned out to cost (answered), then what to re-measure after 2026-09-21.

### What is established

- **The write bill began with the ISR cache class, on a known date.** Commit `71993ce`
  (2026-08-10 17:43) added the first `export const revalidate` in the repo's history. Writes went
  from ~0 to 22 K that same day. For the weeks before it, the same ~3,600 pages were prerendered
  on **every** deploy for **~0 write units**. So a *static* prerender is free; putting routes in
  the ISR class is what started the meter.
- **Fast Origin Transfer is not a separate problem.** (950,392 + 362,730) × 8 KB = 10.7 GB ≈ the
  10.58 GB reported. It is the ISR traffic measured in bytes; nothing else contributes materially.
- **Reads bill statically prerendered routes too.** Between 2026-07-30 and 2026-08-09 the read
  meter was already flat at 30–40 K/day while **zero** routes were in the ISR class. So
  reads ≈ crawled URLs × served HTML bytes, with no dependence on cache class. That is why
  lengthening `revalidate` does nothing for reads, and why **URL count is the read budget**.
- **Three page counts are floating around; they are different things.** 3,612 = sitemap entries.
  3,634 = prerendered routes in `.next/prerender-manifest.json`. Of those, the ISR-class ones
  (`initialRevalidateSeconds: 86400`) were 3,558 before 2026-08-22 and are **240** after. Say
  which one you mean.
- **A sweep of the ISR set cost ~35,500 write units** when it was 3,558 routes. After the
  2026-08-22 work it is 240 hubs at ~1,200–1,400 units. Measured by gzipping every `.html` +
  `.rsc` under `.next/server/app` and dividing by the 8 KB unit — re-measure the same way rather
  than scaling the old number, because the per-page bytes changed too.

### What changed on 2026-08-22, and what it bought

Four changes, all measured in production afterwards:

| | Before | After |
|---|---|---|
| ISR-class routes | 3,558 | **240** (the six hub folders × 40) |
| `/amanecer/madrid/agosto` | 192,292 B | **147,965 B** (−23.1%) |
| `/amanecer/madrid` | 139,761 B | **95,368 B** (−31.8%) |
| `/vitamina-d/madrid` | 246,516 B | **202,183 B** (−18.0%) |
| sitemap URLs re-dated per deploy | 3,612 | **294** |

1. The 2,880 month pages and, via the route split, the 438 city pages left the ISR class — they
   are pure functions of (city, month, `DOY_REFERENCE_YEAR`) and nothing on their render path
   reads a clock.
2. `NextIntlClientProvider` stopped receiving the whole message file. See "The client only gets
   the namespaces it can read" below — that rule is the one with teeth.
3. `app/sitemap.ts` stopped stamping `new Date()` on everything. See "Copy changes to the month
   and city pages need a revision bump" below.
4. `/api/revalidate-today` became falsifiable: it reads three sampled hubs back and fails the run
   when the day they carry is neither today's nor yesterday's (`lib/hub-freshness.ts`). It used to
   return `{revalidated: 240}` unconditionally, because `revalidatePath` returns void.

### The write question, ANSWERED on 2026-09-07 — and neither model won

Two models both fit the write series and predicted different things. They were recorded as an
open question, with a cheap experiment attached; the experiment has now been run and the answer
is that the thing they disagreed about is not what bills:

- **Sweep model:** a pass over the ISR set costs one sweep (~35.5 K), and both a deploy and a day
  of revalidation write one.
- **Request-driven model:** reads and writes are the *same* requests — one document request that
  finds an expired ISR entry bills ~10 read units and ~10 write units. At ~3,200 document
  fetches/day that gives ~32 K reads and ~35 K writes per day, which is why the two meters are
  nearly equal instead of coincidentally equal.

Evidence that neither model absorbs cleanly: the 2026-08-16 deploy *added* 678 ISR pages and
billed only 8 K writes, a third of a zero-deploy day. And the last three days of the window
(no commits on any branch, ISR set at its largest) billed ~2,910/day total — almost exactly the
`/api/revalidate-today` cron's 240 hubs on its own, which is what "identical bytes are not
billed" predicts.

**The experiment, and its result.** The month pages went static (`revalidate = false`) on
2026-08-22; the plan was to read the write series a fortnight later. Read on 2026-09-07 from the
Usage dashboard (window 2026-08-08 → 2026-09-07):

- **The series falls off a cliff on 2026-08-22**, the day the 3,318 routes left the ISR class:
  from 30-56 K/day over 2026-08-12 → 08-21 to **under a thousand**, flat, for the following
  fortnight.
- **2026-09-06, no deploys: 980 write units.**
- **2026-09-07, TWO production deploys and one dev deploy, read ~13 hours in: 762 write units.**

**So a deploy costs no measurable writes, and the sweep model is dead** — a sweep per deploy
would have shown up as ~1,200-1,400 units on top, and instead two deploys came in under a quiet
day. The request-driven model does not win either; what actually governs is the third thing,
already visible in the evidence above: **identical bytes are not billed.** Regenerating a hub
whose content did not change writes nothing, whether a deploy or the cron asked for it.

**The operational consequence: there is no ISR-quota reason to deploy less.** At ~1,000/day the
month projects to ~30 K writes against a 200 K limit. The 393,378 the dashboard shows is history
from the 2026-08-12 → 08-21 stretch, still inside the rolling 30-day window; it is not a rate.
Deploy frequency is now a build-time and alias-correctness question (see `.github/workflows/ci.yml`,
where the deploy jobs queue), not a billing one.

Note that the comment history got the writes wrong once already: "at one hour this project hit the
free ISR write quota within a day" is a misattribution, since `revalidate = 3600` was live for only
15.7 hours (2026-08-16 19:55 → 2026-08-17 11:37) and the 200 K had already been crossed
cumulatively around 2026-08-15.

**What is over the limit now is READS, and they are a different animal** (same reading, 30-day
window): ISR Reads **1,249,585 / 1,000,000 (125%)** and Fast Origin Transfer **13.25 GB / 10 GB
(132%)** — the same traffic counted in bytes. Reads run flat at 30-40 K/day and bill served bytes
regardless of cache class, so the lever is URLs crawled × bytes served, not `revalidate`. The
biggest single client was Googlebot fetching `?_rsc=` prefetch URLs and getting the full HTML
back: 240 K of the 270 K crawl requests in the 90 days to 2026-09-05, at ~200 KB each. `app/robots.ts`
disallowed those on 2026-09-07. **Re-read ISR Reads and Fast Origin Transfer after 2026-09-21** —
that is the open question now, and it is the one that matters, because reads are the meter this
project is actually over.

Before changing anything for "crawl budget", open Search Console → Settings → Crawl stats and read
the split by file type. The indexing report does not say where crawl is spent: on 2026-09-05 the
2,765 "Page with redirect" URLs were 1% of crawl and `?_rsc=` was 89%.

### Facts about the plan itself

- **Hobby has no billing cycle.** The docs are explicit — limits reset by *"waiting until 30 days
  have passed"*, i.e. a rolling window, not a monthly zeroing. The dashboard's date selector
  (e.g. "Jul 23 – Aug 22") is a default 30-day *view*, not a cycle boundary; do not read a reset
  date into it.
- **Exceeding is a stop, not a bill.** There is no overage on Hobby. Sustained overuse leads to a
  paused deployment, at which point production serves `503 DEPLOYMENT_PAUSED`. For 3612 SEO URLs
  mid-indexing that is the expensive failure, not the $20.
- **Hobby is restricted to non-commercial personal use**, defined broadly by Vercel's fair-use
  terms (advertising a product or service, and even donations, count as commercial). The
  `/partners` page and the go-to-market work put this project outside that definition
  independently of any usage number.

### Fixed scale: six locales and 40 sunrise cities

Treat the number of locales and of sunrise cities as **fixed** when analysing usage or proposing
optimizations:

- The six locales (`es`, `en`, `fr`, `de`, `ru`, `lt` in `i18n/routing.ts`) are **not to be cut**.
  This is a product decision, not a metrics one. Pruning `ru`/`lt` from the sunrise surface
  will keep showing up as the single biggest lever on the read meter (~1,040 crawlable URLs, ~29% of
  it, per the 2026-08-22 analysis) — decline it without re-arguing.
- `SUNRISE_CITIES` in `lib/sun-routes.ts` stays at **40** for now; do not grow it toward the planned 73.
  73 cities would put ISR reads at ~1.2 M/month, above the Hobby limit — that is an argument for
  moving to Pro, not for touching the locales.
- Look for savings in **bytes per page** or **deploy cadence** instead.

**Reading the numbers:** the usage REST API (`/v1/usage`) is **Pro-only** — on Hobby it returns
`plan_upgrade_required`, and the CLI has no `usage` command. The only source is the dashboard at
`https://vercel.com/js-projects-98e2a0d2/~/usage` (per-path breakdowns need Observability Plus).

## Deployment (via GitHub Actions)

Deploys are automated in `.github/workflows/ci.yml` and **gated on green CI** (lint + typecheck + test + build):

- Push to `master` → `deploy-prod` job → production deploy of the `vitamind` project → getvitamind.app.
- Push to `dev` → `deploy-dev` job → Preview deploy aliased to the stable https://getvitamind-dev.vercel.app.

**A deploy is not cheap.** It runs the full quality gate and prerenders 3,634 routes — a ~22-minute
build, and a `dev` preview prerenders the identical set, so it costs the same as a production one.
Whether a deploy *also* costs ISR write units is the open question recorded under "Vercel plan and
usage limits" above; either way, batching changes beats pushing every one-line fix.

`NODE_ENV=test` in `vercel.json`'s `buildCommand` is load-bearing. Vercel sets
`NODE_ENV=production` for the build, React then resolves its production bundle where `act` does
not exist, and every component test dies with `React.act is not a function`. It does not
reproduce locally because vitest sets `NODE_ENV=test` when nothing else has (found 2026-07-31
during the account migration).

Both jobs use the `VERCEL_TOKEN` repo secret (GitHub → repo Settings → Secrets → Actions); the org/project IDs are inline in the workflow (not secrets). If a deploy job fails with an auth error, the token expired — create a new one at vercel.com/account/settings/tokens and update the secret.

**Before merging anything that includes a `supabase/migrations/*.sql`:** apply the migration to the shared Supabase project **first** (see "Supabase migrations" below) — the deploy on merge is automatic, so the DB must be ready before the code lands.

> **Shipped 2026-07-20 — sunrise SEO pages (wave 1):** 28 cities × 12 months ×
> 6 locales at `/amanecer/{city}/{month}` (localized prefixes/slugs in
> `lib/sun-routes.ts`, page at `app/[locale]/[cityPrefix]/[city]/[month]/`).
> Further waves are on hold: `SUNRISE_CITIES` stays at 40 (see "Fixed scale" under the
> Vercel limits). Original plan: `docs/plans/2026-07-19-sunrise-seo-pages.md`.

> **Historical release, 2026-07-19/20 — MCP evolution:** initially 10 tools (6 public incl.
> `get_vitamin_d_year` + `estimate_sun_session`, 4 personal via OAuth 2.1),
> live-audited with agent user-simulations, hardened (rate limits, revocation
> UI in profile, lazy cleanup) and documented for users at `/connect`.
> Current inventory: **15 tools (9 public, 6 personal)**; see `docs/mcp-listing-copy.md`.
> Remaining marketing items (MCP directories, announcement) in
> `docs/plans/2026-07-19-mcp-evolution-account-marketing.md`.

> **Done — migration to the personal Vercel account.** The project no longer
> lives under the work-email account: team `js-projects-98e2a0d2` (`j's
> projects`), project id `prj_5Fe55OLq4R3Uk1zz1NCMwsB4jH7t`, with
> `getvitamind.app` attached to it (third-party registrar, Vercel nameservers)
> and `.github/workflows/ci.yml` already carrying that `VERCEL_ORG_ID` inline.
> Verified 2026-08-22 via `vercel project ls` / `vercel domains ls`. Anything
> that still says `javieraguilar-6355s-projects` is stale.

### Manual deploy (fallback)

The CLI link (`.vercel/project.json`) points to the `vitamind` project:

```bash
npx vercel --prod --yes      # manual production deploy → getvitamind.app
```

Note: after a `vercel rollback`, new deploys do **not** take the production domain automatically — promote with `npx vercel promote <deployment-url>`.

**`promote` is the one hole in the quality gate, so know what you are pointing it at.** Everything else that can reach production goes through a build, and `vercel.json`'s `buildCommand` runs lint + typecheck + tests before `next build` — so a red tree cannot produce a deployment, whichever path asks for one. `promote` is different: it takes an **existing** deployment and gives it the production domain **without rebuilding**, so whatever gate that deployment did or did not pass is what production gets. Promote a preview deployment and you have published a build that was never gated as production.

That matters mainly if the gate is ever made conditional on `VERCEL_ENV` (a tempting way to speed up previews). Today the gate is unconditional, so every promotable deployment has passed it and the hole is theoretical — but it is the reason the gate must stay unconditional, and the reason to promote by deployment URL you recognise rather than by picking from a list.

### Vercel project settings

- **Framework Preset:** Next.js (auto-detected on first deploy via `npx vercel --name <project>`; do **not** create the project with `vercel project add` because that creates it with preset "Other" and routes 404)
- **Root Directory:** repo root (the app is no longer in a `vitamind/` subdirectory — if a project still has Root Directory set to `vitamind`, clear it)
- **Build Command:** `npm run build` (also set in `vercel.json`)
- **Output Directory:** `.next` (default)

### Supabase migrations

`supabase/migrations/*.sql` are **not applied automatically**. After adding one, run it against the shared Supabase project (SQL editor or `supabase db push`) **before** deploying code that depends on it. Applied state worth knowing:

- `20260928_mcp_call_events.sql` — **applied 2026-09-28** via Supabase CLI. RLS enabled, zero policies, no anon/authenticated SELECT, service-role INSERT verified. MCP usage analytics; collector deployed and verified in production at 2026-09-28 13:01 UTC (`139dba2`). Events 1 and 2 are deployment probes, not customer usage. SQL and counting semantics in `docs/analytics.md`.

- `20260922_ops_events.sql` — upstream incidents for the hourly ops alerts (`docs/ops-alerts.md`).
  Service role only (RLS, no policies). Rows carry `env` = `VERCEL_ENV`; alerts count `production` only.

- `20260831_analytics_events_host.sql` — **applied 2026-08-31**. Adds `analytics_events.host`,
  filled by the route from the request's Host header. Production and the dev preview share this
  Supabase project, so without it a QA pass on dev is indistinguishable from a real visitor —
  the same problem `push_subscriptions` already solves with `vapid_public_key`. Filter every
  analytics query on `host = 'getvitamind.app'` unless you mean to include preview traffic.
- `20260830_analytics_events.sql` — **applied 2026-08-31** via `supabase db push`. Creates the
  product analytics event stream (`docs/analytics.md`). RLS verified from the outside after
  applying: with the anon key a seeded row returns `[]`, so the key that ships to every browser
  can neither read the stream nor write to it.
- `20260827_push_last_notified_on.sql` — **already applied; this note said PENDING until
  2026-08-31, wrongly.** It adds `push_subscriptions.last_notified_on date`, the once-a-day
  guard the hourly push cron depends on.

**`supabase migration list` is not the source of truth for what is applied.** On 2026-08-31 it
showed 20260719, 20260826 and 20260827 with an empty `remote` column while all three objects
existed in the database — they had been applied through the SQL editor, which records nothing in
`supabase_migrations.schema_migrations`. The bookkeeping was repaired with `supabase migration
repair --status applied`, so `db push` is trustworthy again. **Before trusting either, probe the
object itself** (a `select` on the column or table through PostgREST answers in one request).

That gap was not cosmetic: a `db push` taken at face value would have re-run
`20260826_city_slug_elevation.sql`, whose `DROP FUNCTION` + `CREATE FUNCTION` on
`search_cities_localized` / `search_cities_nearby_localized` would have put city search — and so
`/api/cities` — through a drop-and-recreate on a live site for no reason.
- `20260716_lock_down_anon_access.sql` removes the anon-role RLS policies on `push_subscriptions` (they exposed all subscriber endpoints/locations to anyone with the public anon key) and enables RLS on `city_names`. The app never used anon access to those tables — all server access uses the service role.

### IndexNow (instant indexing for Bing/Yandex/Seznam/Naver)

`deploy-prod` snapshots the live `sitemap.xml` **before** deploying, then after the
deploy submits only the URLs that snapshot lacked (`scripts/indexnow.ts --before`).
Logic and tests in `lib/indexnow.ts`; the key is `INDEXNOW_KEY` there and must stay
byte-identical to `public/<key>.txt` (a test enforces it — drift makes every
submission 403 silently). Google does not participate; its sitemap is resubmitted
manually in Search Console.

Two things worth knowing before touching it:

- The current URL list is generated by importing `app/sitemap.ts` (runs fine under
  `tsx` outside Next), **not** by fetching the deployed sitemap. Query strings are
  not part of the Vercel cache key for that route, so `?cb=` cache-busting does not
  work and a post-deploy read can be stale.
- Only new URLs are submitted. Re-submitting the whole sitemap on every deploy is
  what IndexNow treats as abuse. `--all` exists for the one-time bootstrap.
- The sitemap is deliberately a single file (decided 2026-07-26): an index declares the same
  URLs and the limit is 50,000; its only gain is per-family coverage in GSC. Revisit only if
  per-family measurement is needed or the count nears 50,000.

### Cron jobs

`vercel.json` defines 25 cron entries, all **Production only** (a `dev` preview never schedules them, so dev testing is manual via curl):

- `0 0 * * *` … `0 23 * * *` → `/api/push/notify`, one entry per UTC hour. **Those 24 lines are not a single `0 * * * *` on purpose, and must not be tidied into one:** this account is on Hobby, where any expression that would run more than once a day *fails the deployment* (`Hobby accounts are limited to daily cron jobs`). Several entries on one path is a shape Vercel documents and supports. `app/__tests__/vercel-crons.test.ts` pins both the once-a-day shape and the full 24-hour coverage.

  The push itself is still **once a day per subscriber** — each run sends only to the subscriptions whose own clock reads 09:00–11:59 (`lib/push-schedule.ts`), and claims that subscriber's local date in `push_subscriptions.last_notified_on` before pushing. It used to be one run at 08:00 UTC for everybody, which is 04:00 in New York, 01:00 in Los Angeles and 17:00 in Tokyo.

  The window is three hours wide because Hobby invokes a cron **anywhere inside its hour** (±59 min), so consecutive runs can be 1 h 59 m apart; a narrower window could be stepped over and the subscriber would silently get nothing that day. Hobby also caps cron jobs at 100 per project, so 25 is not near a limit, and 24 invocations a day is ~720/month against a 1 M function-invocation allowance — it does **not** touch the ISR write quota, which is the meter that is over budget.
- `10 0 * * *` → `/api/revalidate-today`, which regenerates the 240 hubs and then **verifies itself**: it fetches three sampled hubs, parses the calendar day out of their JSON-LD `Event` (`lib/hub-freshness.ts`), and returns 500 when the day is neither today's nor yesterday's, so a broken cron shows as a failed invocation instead of a cheerful `{revalidated: 240}`. Two days are allowed on purpose — it makes the verdict independent of the still-unresolved cache mechanism. The sample is `es/madrid`, `en/tokio`, `es/sidney` — three zones in three different relationships to UTC and the date line, so a zone-dependent fault shows in one probe and not the others. (It was originally chosen because the Event nodes dropped on a city's DST transition day and an all-European sample went blind twice a year; `sunEvent` now labels the transition day instead of dropping it, so that hole is closed and the spread is kept for the remaining reason.)

You can check hub freshness yourself without the secret:

```bash
curl -s https://getvitamind.app/en/sunrise/oslo | grep -o '#sunrise-[0-9-]\{10\}'   # should be today
```

The endpoint authorizes via `Authorization: Bearer $CRON_SECRET` header only (set automatically by Vercel cron). The `?secret=` query-string variant was removed because it leaks the secret to logs/history; pass the secret in the header.

**Observability:** each run logs a JSON summary (`[api/push/notify] run finished…`) to the Vercel function logs — check it if pushes stop arriving. A run where *every* delivery fails returns 500, which Vercel surfaces as a failed cron invocation.

### Manual push test

```bash
# Prod (cron behaviour: sends only to subscribers whose LOCAL clock is 09:00-11:59 and
# who have not been notified on their local day yet, and only if UV ≥ 3 with a synthesis
# window. Outside those hours a manual curl reports everyone as `deferred` — that is the
# endpoint working, not failing. Use ?force=true on dev to test delivery at any hour.)
curl -H "Authorization: Bearer $CRON_SECRET_PROD" https://getvitamind.app/api/push/notify

# Dev — same as above, runs against the dev-branch preview (Preview env CRON_SECRET)
curl -H "Authorization: Bearer $CRON_SECRET_DEV" https://getvitamind-dev.vercel.app/api/push/notify
```

### Force-test mode (`?force=true`)

For verifying push delivery end-to-end (without waiting for UV ≥ 3 or a synthesis window), `/api/push/notify` accepts `?force=true`. To prevent broadcasting test pushes to all real subscribers, the flag is gated by an env var:

- `PUSH_TEST_ALLOWED_ENDPOINT` — set in the **Preview environment only** (and **never in Production**) to a single subscription endpoint. When `force=true`, only that endpoint receives the push. Without the env var, the request returns 400. ⚠️ The current Preview value was copied from the retired vitamind-dev project and points at a subscription on the old origin — re-subscribe on https://getvitamind-dev.vercel.app and update it before force-testing.

```bash
# After subscribing on https://getvitamind-dev.vercel.app and setting PUSH_TEST_ALLOWED_ENDPOINT
curl -H "Authorization: Bearer $CRON_SECRET_DEV" \
  "https://getvitamind-dev.vercel.app/api/push/notify?force=true"
```

The push payload uses a fixed test body (`[Test HH:MM:SS] Push activo para <city>`); no attacker-controlled fields, even if `CRON_SECRET` leaks.

### Environment variables (Vercel dashboard, per project)

See `.env.example` for the full list with comments. Summary:

- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` — Web Push VAPID keys (generate with `node scripts/generate-vapid.mjs`). **Production and Preview must each have their own pair** — pushes are isolated by public key.
- `VAPID_CONTACT` — `mailto:` contact push services can use (must be a monitored inbox).
- `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase client credentials (same values in both environments)
- `SUPABASE_SERVICE_ROLE_KEY` — Server-side Supabase operations, keep secret (same value in both environments)
- `CRON_SECRET` — Shared secret to authorize the Vercel cron endpoint. **Production and Preview must each have their own** so dev's secret can't be used to trigger prod.
- `PUSH_TEST_ALLOWED_ENDPOINT` — **Preview environment only.** Single subscription endpoint allowed to receive `?force=true` test pushes. Must NOT be set in Production (its absence is what keeps prod safe from `force=true`).

**Gotcha:** when adding env vars via CLI, always pipe with `printf '%s'` — never `echo`. `echo` appends a literal `\n` (bytes `5c 6e`) that Vercel stores inside the value, silently corrupting any secret that's pasted that way. Two known incidents on prod (`vitamind`):

1. VAPID keys corrupted at setup, broke push notifications for ~53 days before being detected on 2026-04-28.
2. The Supabase trio (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`) was *also* corrupted at setup but the symptom was different: `getAllSubscriptions` and `saveSubscription` in `lib/push-store.ts` were swallowing the supabase-js `{ error }` payloads and returning empty/void, so the cron sent 0 pushes and the subscribe POST returned 200 without persisting anything. Detected and fixed on 2026-05-04 (~58 days corrupted) together with `lib/push-store.ts` raising on errors instead of swallowing them. `vitamind-dev` had the same corruption pattern and was fixed in the same session.

To detect future corruption: `npx vercel env pull --environment=production /tmp/x.env --yes && grep -cF '\n"' /tmp/x.env` should print `0`.

```bash
# Correct
printf '%s' "$VALUE" | npx vercel env add NAME production --force
# Wrong — adds trailing \n
echo "$VALUE" | npx vercel env add NAME production --force
```

## Push subscription isolation

Both projects share the same Supabase `push_subscriptions` table but filter by the `vapid_public_key` column (added in migration `20260428_push_vapid_public_key.sql`). `lib/push-store.ts` writes the current project's `NEXT_PUBLIC_VAPID_PUBLIC_KEY` on every `saveSubscription` and filters on it in `getAllSubscriptions`. As a result, prod's cron only pushes to prod subscriptions and dev's cron only pushes to dev subscriptions, even though they share the table.

**Supabase access model:** browsers never touch `push_subscriptions` or `city_names` directly — everything goes through the API routes using `SUPABASE_SERVICE_ROLE_KEY` (bypasses RLS). RLS on those tables intentionally grants the anon role nothing (read-only for `city_names`). Do not add `using (true)` policies "to make something work" — fix the server path instead.

## Environment Variables (Local)

Copy `.env.example` to `.env.local` and fill in values.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
