# Cascais Trees and Scheduled Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Cascais open-data fruit trees to the map and a weekly GitHub Action that refreshes all sources via a reviewed PR.

**Architecture:** A new `scripts/sources/cascais.ts` fetches the Cascais CKAN GeoJSON and maps it to `TreeFeature`. `import-city.ts` runs Lisbon and Cascais, guards each with a minimum count, merges into the unchanged `trees.json` format, and adds `by_source` to `meta.json`. The map uses a service-area bbox covering both councils.

**Tech Stack:** TypeScript (Node 22, run directly), Vitest, SvelteKit, GitHub Actions, `peter-evans/create-pull-request@v7`.

**Spec:** `docs/superpowers/specs/2026-11-29-cascais-and-scheduled-import-design.md`

## Global Constraints

- Both `pt.json` and `en.json` get every key; European Portuguese; no em/en dashes, no emojis.
- Never output toxic, protected, or ornamental-only species; unmatched species are dropped.
- Do not hand-edit `static/trees.json` / `static/meta.json`.
- `npm test`, `npm run check`, `npm run e2e` must pass. Conventional Commits.
- Deviations from spec (builder calls): Lisbon code stays in `import-lib.ts` (not moved); `TreeProps.source` stays `'city'` (id prefix distinguishes councils) to avoid UI changes.

## Review Focus

- Cascais `nome_cientifico` with hybrids like `Citrus x sinensis` must map to orange (test in Task 2).
- Cascais rows flagged felled (`abate = 'Sim'`) must be dropped (test in Task 2).
- Cascais CKAN resource URL is timestamped: resolve via `package_show`, fail clearly if no GeoJSON resource (test in Task 2).
- One source failing or under its minimum must abort without writing files (test in Task 3).
- Geolocate inside Cascais must zoom to user (bbox test in Task 1).

---

### Task 1: Service-area bbox

**Files:**
- Modify: `src/lib/geo.ts`, `src/lib/map/MapView.svelte:29,184`, `src/lib/ui/MapApp.svelte:27`
- Test: `src/lib/geo.test.ts` (create if missing)

**Interfaces:**
- Produces: `CASCAIS_BBOX = [-9.49, 38.67, -9.3, 38.79] as const`, `SERVICE_BBOX = [-9.49, 38.67, -9.085, 38.8] as const` (union of Lisbon and Cascais). `LISBON_BBOX` kept.

- [ ] **Step 1:** Test `inBBox([-9.42, 38.70], SERVICE_BBOX)` true (Cascais), `inBBox([-9.14, 38.72], SERVICE_BBOX)` true, `inBBox([-8.61, 41.15], SERVICE_BBOX)` false.
- [ ] **Step 2:** `npm test -- geo` fails (no export).
- [ ] **Step 3:** Add exports; replace `LISBON_BBOX` with `SERVICE_BBOX` in MapView and MapApp.
- [ ] **Step 4:** `npm test` and `npm run check` pass.
- [ ] **Step 5:** `git commit -m "feat(map): cover Lisbon and Cascais service area"`

### Task 2: Cascais source

**Files:**
- Create: `scripts/sources/cascais.ts`, `scripts/sources/cascais.test.ts`
- Modify: `data/species.json` (add `"citrus x sinensis"` to orange `match`)

**Interfaces:**
- Consumes: `TreeFeature` from `scripts/import-lib.ts`, `matchSpecies`, `inBBox`, `CASCAIS_BBOX`.
- Produces:
  - `CASCAIS_PACKAGE = 'https://dadosabertos.cascais.pt/api/3/action/package_show?id=geocascais-arvore'`
  - `toCascaisFeature(f: { geometry: {type:'Point', coordinates:[number,number]} | null; properties: Record<string, unknown> }, list: Species[]): TreeFeature | null` using `nome_cientifico` (species), `numero_registo` (id as `cascais:<n>`), `rua` (address), `freguesia` (parish), `source: 'city'`; drops `abate === 'Sim'`, excluded/unmatched species, outside `CASCAIS_BBOX`, bad coords. Coords rounded to 6 decimals like Lisbon.
  - `fetchAllCascais(fetchFn: typeof fetch): Promise<Feature[]>`: get package, pick resource with `format` GeoJSON (case-insensitive) or url ending `.geojson`, fetch it, return `features`. Throws `Error('Cascais: no GeoJSON resource')` or on non-ok status.

- [ ] **Step 1:** Tests: Ficus carica at `[-9.42, 38.70]` with `numero_registo: 3961` → `{ id: 'cascais:3961', species: 'fig', address: 'Rua X', parish: 'U.F. Cascais e Estoril', source: 'city' }`; `Citrus x sinensis` → `orange`; `Prunus cerasifera`, `Nerium oleander`, `Prunus laurocerasus`, `Pyrus calleryana var. chanticleer`, `Phoenix canariensis` → null; `abate: 'Sim'` → null; Lisbon coords → null; null geometry → null. `fetchAllCascais` with stub fetch returning package then FeatureCollection returns features; package without GeoJSON throws `/no GeoJSON/`; 500 response throws.
- [ ] **Step 2:** `npm test -- cascais` fails.
- [ ] **Step 3:** Implement; edit species.json.
- [ ] **Step 4:** `npm test` passes.
- [ ] **Step 5:** `git commit -m "feat(data): add Cascais open data source"`

### Task 3: Multi-source import

**Files:**
- Modify: `scripts/import-city.ts`, `scripts/import-lib.ts` (`summarize`)
- Create: `scripts/import-run.ts` (testable core), `scripts/import-run.test.ts`

**Interfaces:**
- Produces: `interface Source { id: string; min: number; load(fetchFn: typeof fetch): Promise<TreeFeature[]> }`; `SOURCES: Source[]` = lisbon (min 500, existing fetch + `toTreeFeature`), cascais (min 1000); `runImport(sources: Source[], fetchFn): Promise<{ trees: TreeFeature[]; meta }>` throws if any source throws or returns `< min` (message names the source). `summarize(features, bySource: Record<string, number>)` adds `by_source`.
- `import-city.ts` calls `runImport(SOURCES, fetch)`, writes files only on success, exits 1 on error.

- [ ] **Step 1:** Tests: two stub sources → merged trees and `meta.by_source = { a: 2, b: 1 }`; source under min rejects `/b.*min/`; throwing source rejects.
- [ ] **Step 2:** Fails.
- [ ] **Step 3:** Implement; update existing `summarize` test.
- [ ] **Step 4:** `npm test`; then `npm run import` live and check `static/meta.json` shows `by_source.cascais` roughly 1,500 to 3,500.
- [ ] **Step 5:** `git commit -m "feat(data): import trees from Lisbon and Cascais"` (include regenerated `static/`).

### Task 4: Credits

**Files:** `src/lib/i18n/pt.json`, `src/lib/i18n/en.json`, and the text `fruit.where_text`.

- [ ] **Step 1:** Update `about.credit` and `about.source`: pt `"Dados: Câmara Municipal de Lisboa (CC0) e Câmara Municipal de Cascais (CC BY 4.0), Dados Abertos."`; en `"Data: Câmara Municipal de Lisboa (CC0) and Câmara Municipal de Cascais (CC BY 4.0), open data."` (`about.source` same without the prefix). Change `fruit.where_text` "pela Câmara Municipal" to "pelas câmaras municipais" and the en equivalent.
- [ ] **Step 2:** Update any test or e2e asserting old text; `npm test`, `npm run check`, `npm run e2e` pass.
- [ ] **Step 3:** `git commit -m "docs(i18n): credit Cascais open data"`

### Task 5: Weekly import workflow

**Files:** Create `.github/workflows/import.yml`.

- On `schedule: cron '0 6 * * 1'` and `workflow_dispatch`; `permissions: contents: write, pull-requests: write`.
- Steps: checkout, setup-node 22 with npm cache, `npm ci`, `npm run import`, `npm test`, a step writing the per-source/per-species diff of `static/meta.json` vs `HEAD` (`git diff --unified=0 static/meta.json`) into the PR body, then `peter-evans/create-pull-request@v7` with `branch: data/auto-import`, `title: "chore(data): weekly tree import"`, `commit-message: "chore(data): weekly tree import"`, `add-paths: static/trees.json static/meta.json`. No PR when nothing changed (action default).

- [ ] **Step 1:** Write workflow; validate YAML with `npx --yes yaml-lint .github/workflows/import.yml` or equivalent parse.
- [ ] **Step 2:** `git commit -m "ci(data): weekly import opens a pull request"`
- [ ] **Step 3:** After push, trigger with `gh workflow run import.yml` (user approval) and confirm a PR or "no changes".
