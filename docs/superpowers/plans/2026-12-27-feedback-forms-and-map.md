# Feedback Forms and Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People can report on a tree, review it and send feedback from the site, and approved reports and reviews show on the map.

**Architecture:** One module, `src/lib/submissions.ts`, talks to Supabase's REST API with `fetch`. The map draws from `trees.json` first and applies approved reports when they arrive. One shared form component serves the tree sheet and the menu.

**Tech Stack:** SvelteKit 2, Svelte 5 runes, Vitest, Playwright with axe. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-27-feedback-design.md` (sections Effect of approving, In the app, How it's built, Tests)

## Global Constraints

- Follow `AGENTS.md`: 360px and 390px widths, 44px touch targets, axe WCAG 2.2 AA, every text in both `pt.json` and `en.json`, European Portuguese, no em or en dashes, no emojis, field notebook look, reuse `src/lib/ui/kit/`.
- Database (live, do not change): table `submissions`; limits already enforced there. Inserts must send `Prefer: return=minimal`, one object per request, only the columns `type, tree_id, species, rating, note, lang`. Asking for the row back is refused.
- Readable columns: `id, type, category, tree_id, species, lng, lat, rating, note, created_at`. Never filter on `status`; the database returns approved rows only.
- Refusals: HTTP 429 with JSON `message` `daily_limit` or `backlog_limit`.
- Settings `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_KEY`. Without both, no forms, no requests, and the menu keeps the email link.
- Tests never contact the real Supabase project.
- The map must work exactly as today when Supabase is slow, down or not configured.
- Notes are shown as plain text only. Never use `{@html}`.
- Conventional Commits. `npm test`, `npm run check`, `npm run e2e` pass at the end.

## Review Focus

1. Tapping another tree while a form is open: the draft must not be sent about the new tree. (Task 3)
2. Swiping down in the form, or Escape, closes the sheet and loses the text: a swipe does nothing while a form is open, and Escape goes back one step. (Task 3)
3. Tapping Send twice on a slow connection: one item is sent. (Task 3)
4. Supabase answers after the sheet has moved to another tree: the old tree's reviews must not appear on the new one. (Task 4)
5. The app stays open for days: approved reports refresh and old ones stop counting. (Task 2)

## Files

| File | Responsibility |
|---|---|
| `src/lib/submissions.ts` + `.test.ts` | Settings, sending, loading reports and reviews |
| `src/lib/map/enrich.ts` | Applies reports to trees |
| `src/lib/ui/SendForm.svelte` | One form: note, optional choices, Send, result message |
| `src/lib/ui/TreeActions.svelte` | "Seen this tree?" buttons and their form |
| `src/lib/ui/TreeReviews.svelte` | Approved reviews of one tree |
| `src/lib/ui/FeedbackContent.svelte` | Menu panel for feedback |
| `TreeSheet.svelte`, `Menu.svelte`, `MapApp.svelte`, `AboutContent.svelte`, `trap.ts` | Wiring |
| `e2e/feedback.spec.ts`, `e2e/fixtures.ts` | Browser tests with a fake Supabase |

---

### Task 1: Talking to Supabase

**Files:** create `src/lib/submissions.ts`, `src/lib/submissions.test.ts`; modify `vite.config.ts`, `src/app.d.ts`, `src/lib/site.ts`, `README.md`.

**Interfaces (produces):**

```ts
export type TreeReportType = 'ripe' | 'picked' | 'gone' | 'wrong_species' | 'not_public';
export type FeedbackType = 'idea' | 'problem' | 'other';
export type NewItem =
	| { type: TreeReportType; tree_id: string; species: string; note?: string }
	| { type: 'tree_review'; tree_id: string; species: string; rating: number; note?: string }
	| { type: FeedbackType; note: string };
export type SendResult = 'sent' | 'offline' | 'daily_limit' | 'backlog_limit' | 'failed';
export interface TreeReports { latest: Map<string, Report>; hidden: Set<string> }
export interface Review { id: string; rating: number; note: string | null; at: string }
export interface Backend { url: string; key: string }

export const backend: Backend | null; // from the build settings; null unless both are set
export function toBackend(url: string, key: string): Backend | null; // trims, drops a trailing slash
export function sendItem(b: Backend, item: NewItem, lang: Lang, fetchFn?: typeof fetch): Promise<SendResult>;
export function loadReports(b: Backend, now: Date, fetchFn?: typeof fetch): Promise<TreeReports>; // throws on failure
export function loadReviews(b: Backend, treeId: string, fetchFn?: typeof fetch): Promise<Review[]>; // throws on failure
```

Also `CONTACT_EMAIL = 'ola@rotadafruta.org'` in `src/lib/site.ts` (moved from `Menu.svelte`).

- [ ] **Step 1: Write failing tests**, with a fake `fetchFn` that records the request.

| Test | Assertion |
|---|---|
| toBackend | null if either is empty or blank; `https://x.supabase.co/` becomes `https://x.supabase.co` |
| sends one item | POST to `/rest/v1/submissions` with headers `apikey`, `Content-Type: application/json`, `Prefer: return=minimal`; body is exactly the item plus `lang` |
| note is trimmed | `'  Olá \n'` is sent as `'Olá'`; a blank note is left out of the body |
| results | 201: `sent`; 429 `daily_limit` and `backlog_limit`: the same; 429 with an unknown or non-JSON body, 400, 401, 500: `failed`; fetch throws while `navigator.onLine` is false: `offline`; throws while online or times out: `failed` |
| loads reports | two GETs, each `order=created_at.desc&limit=1000`: `type=in.(ripe,picked)` with `created_at=gte.` 14 days before `now`, and `type=in.(gone,wrong_species,not_public)` |
| newest report wins | rows for one tree `picked` on the 10th and `ripe` on the 12th, in either order: `latest` has `ripe` |
| hides trees | each of the three hiding types puts its `tree_id` in `hidden` |
| one request fails | `loadReports` rejects |
| loads reviews | `type=eq.tree_review`, `tree_id=eq.` with the id URL-encoded (test with `a&b=c`), `order=created_at.desc&limit=20` |

- [ ] **Step 2: Run** `npx vitest run src/lib/submissions`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** In `vite.config.ts`, read the settings with Vite's `loadEnv(mode, process.cwd(), 'PUBLIC_')` and define `__SUPABASE_URL__` and `__SUPABASE_KEY__` (empty string when missing), the way `__COMMIT__` is; declare them in `app.d.ts`. In Vitest they are empty. Requests time out after 15 seconds (`AbortSignal.timeout`). Reuse `REPORT_TTL_DAYS` for the 14 days.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: README.** Under Commands, add the two settings, that they go in a git-ignored `.env`, that the site works without them, and that a local site with them set writes to the real database. Add `.env` to `.gitignore`.
- [ ] **Step 6: Commit** `feat(feedback): send items and load approved ones`

---

### Task 2: Approved reports on the map

**Files:** modify `src/lib/map/enrich.ts`, `enrich.test.ts`, `src/lib/ui/MapApp.svelte`, `playwright.config.ts`, `e2e/fixtures.ts`; create `e2e/feedback.spec.ts`.

**Interfaces:** consumes `TreeReports`, `loadReports`, `backend`. Produces `enrich(fc, now, reports?: TreeReports | null)`; in `e2e/fixtures.ts`, `SUPABASE = 'https://supabase.test'` and `fakeSupabase(page, { rows?, post? })`, where `rows` is what GETs return (filtered by the `type=` and `tree_id=` in the address) and `post` is `{ status, body? }`; it returns the list of posted bodies.

- [ ] **Step 1: Write failing unit tests** in `enrich.test.ts`: a fresh `ripe` on the November fig gives `status: 'ripe'`, `pickable: true` and the fig colour; a fresh `picked` on the persimmon gives `picked` and `OUT_COLOR`; one 15 days old changes nothing; a hidden tree is left out; `null` gives today's result.
- [ ] **Step 2: Run** `npx vitest run src/lib/map`. Expected: FAIL. Implement in `enrich`. Run again: PASS.
- [ ] **Step 3: Browser test setup.** `webServer.env` sets the two settings to `https://supabase.test` and `test-key`. The shared `context` fixture answers every `https://supabase.test/**` request by default (GET `[]`, POST 201, OPTIONS 204, all with CORS headers allowing `apikey, content-type, prefer`), so no test needs the network.
- [ ] **Step 4: Write failing browser tests** in `e2e/feedback.spec.ts` (fixed time 2026-11-15, as in `map.spec.ts`). Take the first olive in `/trees.json` as the reported tree, and expose nothing new on the page: open it through the nearby list or `__openFirstTree`.

| Test | Assertion |
|---|---|
| approved reports change the map | `gone` on one olive: with only olives chosen, the count in `visible-count` for the same view is one lower than without it |
| Supabase down | aborted requests: the map and `visible-count` appear, and there is no page error |
| Supabase slow | GETs never answer: the map and `visible-count` still appear |
| refresh | after 61 minutes (move the clock) and a `visibilitychange`, reports are requested again; after 5 minutes they are not |

- [ ] **Step 5: Run** `npx playwright test feedback`. Expected: the first and last FAIL.
- [ ] **Step 6: Implement in `MapApp.svelte`.** After `trees.json` has loaded, call `loadReports` without waiting for it, keep the result in `$state.raw`, and pass it to `enrich`. On failure keep the previous reports. When the app becomes visible again and the last load is over an hour old, load again and set `now`. A selected tree that becomes hidden drops out of `byId`, which closes its sheet.
- [ ] **Step 7: Run** the unit and browser tests again. Expected: PASS.
- [ ] **Step 8: Commit** `feat(map): show approved reports on the map`

---

### Task 3: Report on a tree

**Files:** create `SendForm.svelte`, `TreeActions.svelte`; modify `TreeSheet.svelte`, both language files, `e2e/feedback.spec.ts`, `e2e/a11y.spec.ts`.

**Interfaces (produces):**

- `SendForm` props: `title: string`, `noteLabel: string`, `noteRequired?: boolean`, `choices?: { legend: string; options: { value: string; label: string }[] }`, `thanks: string`, `send: (note: string, choice: string | null) => Promise<SendResult>`, `onBack?: () => void`, `onDone?: () => void`. When `choices` is given, one must be picked.
- `TreeActions` props: `tree: Feature<Point, EnrichedProps>`, `open: boolean` (bindable: a form is showing).
- Test ids: `report-ripe`, `report-picked`, `report-gone`, `report-wrong_species`, `report-not_public`, `review-open`, `send-form`, `send-note`, `send-submit`, `send-result`, `send-back`.

Copy (both files, exact):

| Key | pt | en |
|---|---|---|
| `report.title` | Viu esta árvore? | Seen this tree? |
| `report.ripe` | Está madura | Ripe now |
| `report.picked` | Já foi colhida | Already picked |
| `report.gone` | Não está aqui | Not there |
| `report.wrong_species` | É outro fruto | Wrong fruit |
| `report.not_public` | Terreno privado | On private land |
| `report.note` | Quer acrescentar algo? (opcional) | Anything to add? (optional) |
| `report.which_fruit` | Que fruto é? (opcional) | Which fruit is it? (optional) |
| `send.privacy` | Não inclua dados pessoais. | Please don't include personal details. |
| `send.submit` | Enviar | Send |
| `send.sending` | A enviar… | Sending… |
| `send.back` | Voltar | Back |
| `send.missing_note` | Escreva uma mensagem primeiro. | Write a message first. |
| `send.missing_choice` | Escolha uma opção primeiro. | Choose an option first. |
| `send.thanks_map` | Obrigado. Lemos tudo antes de aparecer no mapa. | Thank you. We read everything before it appears on the map. |
| `send.thanks` | Obrigado. Lemos tudo. | Thank you. We read everything. |
| `send.offline` | Está sem ligação. Tente de novo quando tiver internet. | You're offline. Try again when you have a connection. |
| `send.daily_limit` | Hoje já não podemos receber mais. Tente amanhã ou escreva para {email}. | We can't take more today. Try again tomorrow or email {email}. |
| `send.backlog_limit` | De momento não podemos receber mais. Escreva para {email}. | We can't take more right now. Email {email} instead. |
| `send.failed` | Não foi possível enviar. Tente de novo ou escreva para {email}. | That didn't send. Try again or email {email}. |

- [ ] **Step 1: Write failing browser tests**

| Test | Assertion |
|---|---|
| each report type | for all five: tap, write a note, Send: one POST with that `type`, the open tree's `tree_id` and `species`, the note and `lang: 'pt'`; `send-result` shows the thank-you text and has focus |
| no note | Send works, and the body has no `note` |
| errors keep the text | for 429 `daily_limit`, 429 `backlog_limit`, 500, and offline (`context.setOffline(true)`): the matching message shows and the note is still there; sending again after it recovers works |
| double tap | with a slow answer, two clicks on Send: one POST |
| another tree | with a draft open, `app` moves to another tree (choose it in the nearby list): the form is gone, and a new report carries the new `tree_id` |
| Escape and swipe | with a form open, Escape returns to the buttons with focus on the one used, and the sheet stays; a second Escape closes it; a downward swipe with a form open does not close it |

Add to `a11y.spec.ts`: axe on the sheet with a form open, on an error, and on the thank-you; at 360px and 390px with the sheet open, no sideways scroll and all buttons at least 44px.

- [ ] **Step 2: Run** `npx playwright test feedback a11y`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.**
  - `TreeActions` goes below Directions, only when `backend` is set, inside `{#key tree.properties.id}` so a new tree starts clean. While a form is open it replaces the rest of the sheet below the fruit's name.
  - `SendForm`: a `<form>` with a labelled `<textarea maxlength="500">`, font size at least 16px so iOS doesn't zoom. Focus moves to the title on opening. While sending, ignore further submits and use `aria-disabled` rather than `disabled`, which would drop focus. Errors use `role="alert"`; the thank-you replaces the form and takes focus.
  - Escape follows the existing rule that a dialog on top (`topLayer()`) goes first, then the form, then the sheet.
- [ ] **Step 4: Run** the same command. Expected: PASS. Also `npm test` (language keys, no dashes).
- [ ] **Step 5: Commit** `feat(feedback): report on a tree from its sheet`

---

### Task 4: Reviews

**Files:** create `TreeReviews.svelte`; modify `TreeActions.svelte`, `TreeSheet.svelte`, language files, `e2e/feedback.spec.ts`, `e2e/a11y.spec.ts`.

**Consumes:** `SendForm` with `choices`, `loadReviews`, `Review`. **Produces:** `TreeReviews` with prop `treeId: string`; test ids `reviews`, `rating-1` to `rating-5`.

| Key | pt | en |
|---|---|---|
| `review.open` | Escrever uma opinião | Write a review |
| `review.rating` | Que nota lhe dá? | How would you rate it? |
| `review.rating_value` | {n} em 5 | {n} out of 5 |
| `review.note` | Como é esta árvore? (opcional) | What is this tree like? (optional) |
| `review.title` | Opiniões | Reviews |

- [ ] **Step 1: Write failing browser tests**

| Test | Assertion |
|---|---|
| send a review | choose 4, write a note: POST has `type: 'tree_review'`, `rating: 4` as a number |
| rating needed | Send without one: `send.missing_choice` shows, nothing is posted |
| keyboard | arrow keys move between ratings |
| shows reviews | two rows: newest first, with "4 em 5", "novembro de 2026" and the note |
| plain text | a note `<img src=x onerror=...>` appears as text and adds no `img`; a 500-letter word does not cause sideways scroll at 360px |
| none or failed | no rows, or an aborted request: no Reviews heading and no error |
| late answer | tree A's reviews answer after moving to tree B: not shown on B |

- [ ] **Step 2: Run** `npx playwright test feedback a11y`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.** Ratings are native radio buttons in a `fieldset`, each with a 44px label. Months use `toLocaleDateString` with `month: 'long', year: 'numeric'` and the `Europe/Lisbon` time zone. Notes use `white-space: pre-line` and `overflow-wrap: anywhere`. Add axe on the review form and list.
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(feedback): write and read tree reviews`

---

### Task 5: Feedback in the menu, privacy note

**Files:** create `FeedbackContent.svelte`; modify `Menu.svelte`, `trap.ts`, `AboutContent.svelte`, language files, `e2e/map.spec.ts`, `e2e/feedback.spec.ts`, `e2e/a11y.spec.ts`, `supabase/README.md`.

| Key | pt | en |
|---|---|---|
| `feedback.kind` | O que nos quer dizer? | What is it about? |
| `feedback.idea` | Uma ideia | An idea |
| `feedback.problem` | Um problema | A problem |
| `feedback.other` | Outra coisa | Something else |
| `feedback.note` | A sua mensagem | Your message |
| `feedback.email` | Também pode escrever para {email}. | You can also email {email}. |
| `about.privacy_title` | Privacidade | Privacy |
| `about.privacy` | Quando envia um relato, uma opinião ou uma sugestão, guardamos o que escreve, a árvore em causa e a data. Não precisa de conta. Os relatos e as opiniões ficam públicos depois de aprovados; as sugestões nunca. Os dados ficam na Supabase, na União Europeia, que pode registar o endereço IP. Para apagar algo, escreva para {email}. | When you send a report, a review or feedback, we store what you write, the tree it's about and the date. You don't need an account. Reports and reviews become public once approved; feedback never does. The data is kept by Supabase in the European Union, which may log IP addresses. To have something removed, email {email}. |

- [ ] **Step 1: Write failing browser tests**

| Test | Assertion |
|---|---|
| send feedback | menu, feedback, choose a problem, write, Send: POST has exactly `type: 'problem'`, `note`, `lang`; thanks is `send.thanks` |
| message needed | only spaces: `send.missing_note`, nothing posted |
| keyboard | Tab stays inside the menu with the textarea included; Escape in the form returns to the menu list with focus on the Feedback row; a left swipe does not close the menu while the form is open |
| email | the panel links to `mailto:ola@rotadafruta.org?subject=...` |
| privacy | About shows the privacy text |

In `map.spec.ts`, update the two tests that expect the feedback row to be a mailto link marked "abre fora da app": it is now a row that opens inside.

- [ ] **Step 2: Run** `npx playwright test feedback a11y map`. Expected: new and updated tests FAIL.
- [ ] **Step 3: Implement.** New menu view `feedback` using `SendForm` with the three choices. Without `backend`, keep today's mailto row. Add `textarea` to the selector in `trap.ts`. The privacy text shows only when `backend` is set.
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Deployment note** in `supabase/README.md`: set both settings in Cloudflare Pages for Production only, so preview builds don't write to the real database.
- [ ] **Step 6: Full check.** `npm run check` first, then `npm test` and `npm run e2e` at the same time. All pass. Build once without the settings and confirm in the browser: no tree buttons, the mailto row is back, and no requests to Supabase.
- [ ] **Step 7: Commit** `feat(feedback): send feedback from the menu, explain privacy`

---

### After the plan (needs the maintainer)

Add the two settings in Cloudflare Pages (Production), merge, then send one report from a phone, approve it in Supabase and see it on the map.
