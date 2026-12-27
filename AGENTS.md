# AGENTS.md

Guidance for AI coding agents working on Rota da Fruta, a community map of the fruit trees on city streets in Portugal (Lisbon, Porto and Cascais so far) that shows what's in season. Keep app and SEO copy city-neutral, so adding a city needs no copy changes; name cities only as examples or in data credits. Humans: see [README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Stack

- SvelteKit 2 with Svelte 5 (runes), TypeScript, prerendered with `@sveltejs/adapter-static`.
- MapLibre GL with OpenFreeMap tiles. Service worker for offline use (`src/service-worker.ts`).
- Vitest for unit tests, Playwright with axe for browser and accessibility tests.
- Node.js 22 or newer.

## Commands

```sh
npm install
npm run dev -- --port 8080   # dev server
npm test                     # unit tests (Vitest)
npm run check                # type check (svelte-check)
npm run e2e                  # Playwright + axe (run `npx playwright install chromium` once)
npm run build                # static build into build/
npx wrangler dev             # the built site and API in Cloudflare's local runtime
npm run import               # refresh static/trees.json from the city's live data
```

Before calling a change done, `npm test`, `npm run check` and `npm run e2e` must all pass.

## Layout

- `data/species.json`: curated species list (`eat` or `prep`, harvest months, colours, notes). Excluded species go under `x_excluded`.
- `scripts/`: data import (`import-city.ts`, `import-lib.ts`) and asset generators (art, icons, OG images).
- `static/trees.json`, `static/meta.json`: generated data. Do not hand-edit; regenerate with `npm run import`. Compact format is defined in `src/lib/trees-format.ts`.
- `api/`: the site's API, between the forms and the feedback database (`handler.ts`). The contract is `docs/openapi.yml`; change both together. `worker/` connects it to Cloudflare Workers (`wrangler.jsonc`), and `functions/` to Cloudflare Pages until the domain has moved.
- `worker/board.ts`: the timed job between the database and the review board (Jira). See `docs/Board.md`. Its errors and logs never include what people wrote or the board's address.
- `supabase/`: the feedback database (migrations, tests, and how to review items). See `supabase/README.md`.
- `src/lib/cities.ts`: the city registry (names, municipality box, council, licence). Map areas, pan limits, start view and place search are derived from it.
- `src/lib/`: app logic (season, filters, nearby, state, i18n). Unit tests live beside the code as `*.test.ts`.
- `src/lib/ui/kit/`: shared UI pieces (icons, icon button, panel header). Reuse these instead of making new ones.
- `src/lib/i18n/pt.json`, `en.json`: all UI text.
- `src/routes/`: Portuguese routes at the root (`/fruta/<fruit>`), English under `/en` (`/en/fruit/<fruit>`).
- `e2e/`: Playwright specs.

## Adding a city

1. Add an entry to `CITIES` in `src/lib/cities.ts`.
2. Write its importer in `scripts/sources/<id>.ts` (with a test) and register it in `SOURCES` in `scripts/import-run.ts` under the same id.
3. Add its council and licence to `about.credit` and `about.source` in both languages.
4. Check its seasons: north of `NORTH_FROM_LAT` uses the northern calendar; a different climate (Algarve, islands) may need a new region in `src/lib/types.ts` and `data/species.json`.
5. Check local rules on picking from public trees, and run `npm run import`.

Tests fail if a city has no importer or is missing from the credits.

## Rules

- **Phones first.** Check 360px and 390px widths. Touch targets at least 44px.
- **Accessible.** Keep axe (WCAG 2.2 AA) green, keyboard focus visible, buttons labelled.
- **Both languages.** Every text key exists in both `pt.json` and `en.json`. Portuguese is European Portuguese, not Brazilian.
- **Plain writing.** No em or en dashes in app copy (a test enforces this), no emojis. Short sentences.
- **Field notebook look.** Paper, ink, watercolour fruit drawings, handwriting fonts. Match the existing style.
- **Only legal, safe fruit.** Never show species that are toxic, protected or illegal to pick in Portugal (for example stone pine cones, DL 77/2015). Put them in `x_excluded`.
- **Time zone.** Season status is computed for the current month in Lisbon time, not the device's time zone.
- **Tests with changes.** A behaviour change comes with a test that fails without it.
- **Static, except `/api`.** The site is prerendered and must work without the API. Don't add other server-only runtime features. Secrets belong to the API: never in a `PUBLIC_` setting, the repository or `src/`.
- **Conventional Commits.** Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, for example `feat(map): show nearby trees first` or `fix(i18n): add missing pt key`. Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`. Mark breaking changes with `!` or a `BREAKING CHANGE:` footer.
