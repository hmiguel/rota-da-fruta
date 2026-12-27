# Rota da Fruta

A community map of the fruit trees on city streets in Portugal (Lisbon, Porto, Coimbra and Cascais so far) that shows what's in season right now. Open it on your phone while you're out: search for a fruit or tap one of the chips, and the map shows the trees with fruit to pick this month, each with its harvest months, a picking tip and directions.

**Live:** https://rotadafruta.org · Made in Europe · Free and open source (MIT)

> **Em português:** a Rota da Fruta é um mapa comunitário das árvores de fruto nas ruas das cidades portuguesas (para já Lisboa, Porto, Coimbra e Cascais) que mostra o que está na época. É software livre: qualquer pessoa pode usar, estudar, melhorar e partilhar. Contribuições em português são bem-vindas.

## Where the data comes from

The trees come from the cities' open tree inventories, filtered to species worth picking: Lisbon ([Arvoredo, Câmara Municipal de Lisboa, Dados Abertos](https://dadosabertos.cm-lisboa.pt/dataset/arvoredo), CC0), Cascais (Câmara Municipal de Cascais, CC BY 4.0) Porto (Câmara Municipal do Porto) and Coimbra (Câmara Municipal de Coimbra). Seasons are estimates for each region's climate. Fruit whose collection is forbidden by law (stone pine cones, DL 77/2015) is never shown, and the app reminds people that Lisbon forbids climbing and beating public trees (Regulamento Municipal do Arvoredo, art. 9.º).

## Run it locally

You need Node.js 22 or newer.

```sh
npm install
npm run dev -- --port 8080          # http://localhost:8080
npm run dev -- --port 8080 --host   # also reachable from your phone on the same Wi-Fi
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm run preview` | Static production build in `build/` and a local preview of it |
| `npm test` | Unit tests (Vitest) |
| `npm run e2e` | Browser tests with accessibility checks (Playwright; run `npx playwright install chromium` once) |
| `npm run check` | Type check |
| `npm run import` | Refresh `static/trees.json` from the city's live data |

### Feedback database (optional)

Reports, reviews and feedback go through the site's own API (`api/`, described in [docs/openapi.yml](docs/openapi.yml)) to Supabase (see [supabase/README.md](supabase/README.md)). Without these settings the site works, but the forms are not shown. To turn them on, put them in a `.env` file, which git ignores:

```sh
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
# Cloudflare's public test keys: the bot check always passes. Never use them on the live site.
PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
```

`npm run dev` and `npm run preview` serve the API too.

A local site with these set sends to that real database, so use a test project if you can.

## How it works

- `data/species.json` is the curated list: which species count as fruit (`eat` or `prep`), their harvest months, colours and notes. Ornamental, toxic and protected species are listed under `x_excluded` so they never show.
- `scripts/import-city.ts` pages through the city FeatureServer, keeps edible species inside Lisbon and writes `static/trees.json` (compact format, see `src/lib/trees-format.ts`) and `static/meta.json`. It refuses to overwrite the data if fewer than 500 trees come back.
- The app is SvelteKit, prerendered to static files, with MapLibre and OpenFreeMap tiles. It works out each tree's status for the current month in Lisbon time, filters on the device and works offline once visited.
- Every fruit has its own page (`/fruta/figo`, `/en/fruit/fig`) listing its trees by parish, so the content is readable without JavaScript and by search engines.

## Contributing

Ideas, bug reports, wrong trees and missing species are all welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Support the project

If Rota da Fruta is useful to you, you can [sponsor it on GitHub](https://github.com/sponsors/hmiguel).

## Licence

Code: [MIT](LICENSE). Tree data: Câmara Municipal de Lisboa (CC0), Câmara Municipal de Cascais (CC BY 4.0), Câmara Municipal do Porto and Câmara Municipal de Coimbra. Map: © OpenStreetMap contributors, tiles by OpenFreeMap.
