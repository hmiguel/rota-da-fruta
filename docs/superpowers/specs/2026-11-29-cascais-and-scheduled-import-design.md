# Cascais trees and scheduled data updates

## Why
Grow Rota da Fruta beyond Lisbon to other Portuguese councils that publish open tree data, starting with Cascais, and keep the data fresh without manual imports.

## Goals
- Show Cascais fruit trees (edible or possibly edible) on the same map as Lisbon.
- A weekly job refreshes data from all sources and opens a pull request for review.

## Non-goals
- Cities outside Portugal. Porto, Oeiras, Braga, Coimbra (later, one source at a time).
- Per-city routes or city picker.

## Anti-goals
- Never publish toxic, protected or inedible-ornamental species (cherry laurel, oleander, yew, *Pyrus calleryana*, *Prunus serrulata*, *Phoenix canariensis*).
- A broken upstream export must never reach the live site unreviewed.

## Approaches (scheduling)
1. **Weekly GitHub Action opens a PR** (chosen): reviewable, cheap, deterministic.
2. Weekly Action commits to main: no review, bad data goes live.
3. Scheduled Claude cloud agent: could suggest species, but costlier and less predictable.

## Design
- **Sources list** in `scripts/sources/`: each source has `id`, `name`, licence/attribution, a `fetch()` and a `toTreeFeature()` mapping. Lisbon = existing ArcGIS code moved here. Cascais = CKAN GeoJSON export (`geocascais-arvore`), fields `nome_cientifico`, `rua`, `freguesia`, `numero_registo`. Resolve the current GeoJSON URL via CKAN `package_show` (filenames are timestamped).
- **IDs** prefixed per source (`cascais:3961`) to avoid collisions. `source` prop becomes the source id.
- **Per-source bbox** filter; a per-source minimum count guard (Lisbon 500, Cascais 1000). If one source fails, the import fails and nothing is overwritten.
- **Output** unchanged format in `static/trees.json`; `meta.json` gains `by_source` counts.
- **Map bounds**: `geo.ts` exports a service-area bbox covering Lisbon and Cascais; map and geolocate use it.
- **Species**: Cascais matches existing species first. Missing ones (cherry plum *Prunus cerasifera*, strawberry tree *Arbutus unedo*, others) are added only with art, notes in pt and en, and harvest months; until then they are dropped. Genus-only entries ("Citrus sp.", "Prunus sp.", "Morus sp.") are dropped unless a generic species entry already matches. Excluded species go in `x_excluded`.
- **Attribution**: credit Câmara Municipal de Cascais (CC BY) in the about/credits text, pt and en.
- **Workflow** `.github/workflows/import.yml`: cron weekly (Monday 06:00 UTC) plus manual dispatch; runs `npm ci`, `npm run import`, `npm test`; if `static/` changed, opens or updates a PR on branch `data/auto-import` with per-source and per-species count diffs in the body, using `peter-evans/create-pull-request`.
- **Tests**: unit tests for Cascais mapping (field mapping, exclusions, bbox, id prefix), source failure handling, and meta summary; e2e still green.

## Left to the builder
- Exact service-area bbox values; PR body formatting; which existing species entries cover genus-only rows.

## Assumption to confirm
- Merging to main triggers the site deploy.
