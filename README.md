# VitaminD Explorer

[![mcptry](https://mcptry.com/badge/io.github.JaviMaligno/vitamind)](https://mcptry.com/servers/io.github.JaviMaligno/vitamind)

**Find out if the sun can make vitamin D in your skin today, at what time, and for how many minutes.**

For much of the year, at many latitudes, the sun never gets strong enough
(UV index below 3) to make vitamin D, even on a clear day. "Get some sun"
is not useful advice unless you know whether today counts.
VitaminD Explorer answers that for any city.

**Live:** https://getvitamind.app

[![VitaminD Explorer: pick Sydney, see an open window with UV index 10.9 and about 5 minutes for 1000 IU, switch to swimsuit and the estimate drops to 3 minutes, then the daily curve and the latitude × year chart](docs/images/readme-demo.gif)](https://getvitamind.app)

- **Today's window.** The hours when UV is high enough, the current UV index
  and when the window closes, for any city or your location.
- **Minutes you need.** An estimate for your skin type, age and how much skin
  you expose, toward a daily target (1000 IU by default).
- **Plan ahead.** A forecast of the coming days, a world map, and a
  latitude × year chart showing which months have a window where you live.
- **Reminders.** Push notifications on mornings when there is a window.
  Installable as a PWA that works offline.
- **Ask your AI.** An MCP server with 15 tools, so Claude, ChatGPT and other
  assistants can answer the same questions ([setup](https://getvitamind.app/en/connect)).
- **Six languages:** Spanish, English, French, German, Russian and Lithuanian.

## Stack

Next.js (App Router) · next-intl (es/en/fr/de/ru/lt) · Tailwind CSS v4 · D3 ·
Supabase (auth, profiles, city search, push subscriptions) · Web Push ·
Vercel (hosting + daily cron).

## Development

```bash
npm install
cp .env.example .env.local   # fill in values
npm run dev                  # localhost:3000
```

Quality gate (all must pass, enforced by CI on every push/PR):

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

## Docs

- [`AGENTS.md`](./AGENTS.md) — architecture, deployment runbook, operational
  gotchas and incident history (`CLAUDE.md` imports it).
- [`docs/PRODUCTION_READINESS.md`](./docs/PRODUCTION_READINESS.md) —
  production-readiness assessment and the practices that keep it that way.

## License

MIT
