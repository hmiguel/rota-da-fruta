# Feedback Database Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tested Supabase migration for the `submissions` table: item types, statuses, visitor access and spam limits.

**Architecture:** One SQL migration holds everything. Vitest runs it in an in-process Postgres (PGlite) with Supabase's roles recreated, so no Docker or live project is needed. No app code changes; the forms and map are the next plan, the board worker the one after.

**Tech Stack:** Postgres (Supabase), PGlite (dev only), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-feedback-design.md` (sections Data, Approving, Tests/Database)

## Global Constraints

- Types: `ripe`, `picked`, `gone`, `wrong_species`, `not_public`, `missing_tree`, `tree_review`, `idea`, `problem`, `other`.
- Categories: `report`, `review`, `feedback`. Statuses: `pending`, `tracked`, `approved`, `rejected`, `archived`.
- Limits: 50 a day in total (Lisbon date); 200 undecided (`pending` + `tracked`).
- `note` up to 500 characters, `tree_id` up to 100, `species` up to 40, `rating` 1 to 5.
- PGlite is newer (Postgres 19) than hosted Supabase: use only syntax that works on Postgres 15 and up.
- No runtime dependency, no secret or service key in the repo. No changes to trees data.
- Conventional Commits. `npm test`, `npm run check` and `npm run e2e` must pass at the end.

## Review Focus

1. A required field sent as null: a SQL check that evaluates to null passes, so the row would slip in. Must be refused. (Task 1)
2. A note of only spaces or line breaks as feedback: refused. (Task 1)
3. Many rows in one request: the limit counts rows already added by that request. (Task 3)
4. Items sent just before midnight in Lisbon, in summer time too: they count for the previous day. (Task 3)
5. An approved item set to `archived` or `rejected`: disappears for visitors at once. (Task 2)

## Files

- `supabase/migrations/20261227120000_submissions.sql`: the whole definition. Grows over Tasks 1 to 3; it is not deployed until all are done.
- `supabase/test-db.ts`: test helper. `supabase/submissions.test.ts`: tests.
- `supabase/README.md`: setup, reviewing, saved queries.
- `vite.config.ts`, `package.json`: test include and dev dependency.

---

### Task 1: Table, types and row rules

**Interfaces (produces):** in `supabase/test-db.ts`:

- `createDb(): Promise<PGlite>`: creates roles `anon`, `authenticated` (nologin) and `service_role` (nologin, bypassrls), runs `alter default privileges in schema public grant all on tables to anon, authenticated, service_role` (as Supabase does, so missing revokes show up), then runs the migration file.
- `asVisitor<T>(db: PGlite, fn: () => Promise<T>): Promise<T>`: `set role anon`, runs `fn`, always `reset role`.
- `add(db: PGlite, row: Record<string, unknown>): Promise<void>`: parameterised insert of exactly the given columns, without `returning`.
- `VALID: Record<string, Record<string, unknown>>`: one valid row per type, keyed by type.

- [ ] **Step 1: Set up.** Run `npm i -D @electric-sql/pglite@^0.6.4`. Add `'supabase/**/*.test.ts'` to `test.include` in `vite.config.ts`. Write `supabase/test-db.ts`.

- [ ] **Step 2: Write failing tests** in `supabase/submissions.test.ts`. One database per file; `truncate submissions` before each test. Valid rows use `tree_id: 'porto:1'`, `species: 'fig'`, `lang: 'pt'`; `tree_review` adds `rating: 4`; `missing_tree` has no `tree_id` and adds `lng: -9.14, lat: 38.72`; feedback has only `type`, `lang`, `note: 'Olá'`.

| Test | Assertion |
|---|---|
| accepts every valid type | all 10 insert; `category` is report for the first 6, review for `tree_review`, feedback for the rest; `status` is `pending` |
| refuses a missing required field | `tree_id` null for each tree type; `species` null for each report and review; `rating` null for `tree_review`; `note` null for each feedback type; `lng` null, `lat` null, and both null for `missing_tree`; `lang` null |
| refuses fields of other types | `rating` on `ripe`; `lng`+`lat` on `gone`; `tree_id` on `missing_tree` and `idea`; `species` on `idea` |
| refuses out-of-range values | rating 0 and 6; note of 501 characters; `tree_id` empty and 101; `species` empty and 41; `lang` `fr`; Madrid (-3.70, 40.42) |
| accepts limits | note of 500 characters; Ponta Delgada (-25.67, 37.74); Funchal (-16.91, 32.65) |
| refuses blank feedback | note `'  \n\t '` for `idea` |
| never approves feedback | updating an `idea` to `approved` fails; to `archived` and `rejected` works |
| records status changes | `status_changed_at` is null at first, set after a status change, unchanged when only `external_ref` changes |

Refusals must assert the error code (`23514` check, `23502` not null, `22P02` bad enum), so a typo in the test cannot pass as a refusal.

- [ ] **Step 3: Run** `npx vitest run supabase`. Expected: FAIL, migration file not found.

- [ ] **Step 4: Write the migration.** Enums `submission_type`, `submission_category`, `submission_status`, values in the order above. Table:

```sql
create table public.submissions (
	id uuid primary key default gen_random_uuid(),
	type public.submission_type not null,
	-- A type missing from this list gives null, which is refused: add new types here too.
	category public.submission_category not null generated always as (
		case
			when type in ('ripe', 'picked', 'gone', 'wrong_species', 'not_public', 'missing_tree') then 'report'::public.submission_category
			when type = 'tree_review' then 'review'::public.submission_category
			when type in ('idea', 'problem', 'other') then 'feedback'::public.submission_category
		end
	) stored,
	tree_id text,
	species text,
	lng double precision,
	lat double precision,
	rating smallint,
	note text,
	lang text not null,
	status public.submission_status not null default 'pending',
	external_ref text unique,
	user_id uuid,
	created_at timestamptz not null default now(),
	status_changed_at timestamptz
);
```

Named checks, written with `is null` / `is not null` comparisons so that none can evaluate to null:

- `tree_id_when_needed`: `(tree_id is not null) = (category <> 'feedback' and type <> 'missing_tree')`
- `species_when_needed`: `(species is not null) = (category <> 'feedback')`
- `place_when_needed`: the same form for `lng` and for `lat`, each equal to `type = 'missing_tree'`
- `rating_when_needed`: `(rating is not null) = (type = 'tree_review')`
- `note_when_needed`: `category <> 'feedback' or (note is not null and note ~ '\S')`
- `feedback_stays_private`: `not (category = 'feedback' and status = 'approved')`
- Ranges (null allowed): `rating` 1 to 5; `char_length` of `note` at most 500, `tree_id` 1 to 100, `species` 1 to 40; `lang in ('pt', 'en')`; `lng` -31.4 to -6.1 and `lat` 30.0 to 42.2 (mainland, Azores, Madeira).

Trigger `submissions_status_changed`, before update, sets `status_changed_at = now()` when `status` is distinct from the old one. Index on `created_at`; index on `(status, created_at)`.

- [ ] **Step 5: Run** `npx vitest run supabase`. Expected: PASS.

- [ ] **Step 6: Commit** `feat(db): add submissions table with item types and statuses`

---

### Task 2: Visitor access

**Consumes:** `createDb`, `asVisitor`, `add`, `VALID`.

- [ ] **Step 1: Write failing tests**

| Test | Assertion |
|---|---|
| visitors can send every type | all `VALID` rows insert through `asVisitor` |
| visitors cannot set private columns | inserting `status`, `created_at`, `status_changed_at`, `external_ref`, `user_id` or `id`: `42501` for each |
| visitors cannot change or remove | update, delete and truncate: `42501` |
| visitors see only approved items | with one `ripe` row in each status, exactly the approved one is returned; after changing it to `archived`, then `rejected`, none |
| visitors never see feedback | `idea` rows in `pending` and `archived`: none returned |
| visitors cannot read private columns | selecting `status`, `user_id`, `external_ref`, `lang` or `status_changed_at`: `42501` |
| signed-in role has no access yet | as `authenticated`, select and insert: `42501` |
| the worker can do its job | as `service_role`: read a pending row, set `tracked` with an `external_ref`; a second row with the same `external_ref` fails with `23505` |

- [ ] **Step 2: Run** `npx vitest run supabase`. Expected: the access tests FAIL.

- [ ] **Step 3: Extend the migration.** Enable row level security. `revoke all` on the table from `public`, `anon`, `authenticated`; `grant all` to `service_role`. To `anon`:
  - insert on `type, tree_id, species, lng, lat, rating, note, lang`; policy `with check (status = 'pending')`
  - select on `id, type, category, tree_id, species, lng, lat, rating, note, created_at`; policy `using (status = 'approved' and category <> 'feedback')`

- [ ] **Step 4: Run** `npx vitest run supabase`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(db): let visitors send items and read approved ones only`

---

### Task 3: Spam limits

**Produces for the forms plan:** a refused insert has SQLSTATE `PT429`, which Supabase's REST API returns as HTTP 429, with message `daily_limit` or `backlog_limit`.

- [ ] **Step 1: Write failing tests.** Backdated rows are inserted as the owner.

| Test | Assertion |
|---|---|
| 50 a day | as visitor, 50 inserts work, the 51st fails: `PT429`, `daily_limit` |
| one bulk request | as visitor, one statement inserting 51 rows fails and leaves 0 rows |
| all statuses count today | 50 rows from today set to `rejected`: the next fails; after deleting them it works |
| a new Lisbon day | 50 rows dated one second before today's Lisbon midnight: the next works; dated exactly at midnight: it fails |
| summer time | `submissions_day_start('2026-07-10T23:30:00Z')` is `2026-07-10T23:00:00Z`; for `2026-12-10T23:30:00Z` it is `2026-12-10T00:00:00Z` |
| 200 undecided | 100 `pending` and 100 `tracked` rows from last week: the next fails: `PT429`, `backlog_limit`; after one is `rejected`, it works |

- [ ] **Step 2: Run** `npx vitest run supabase`. Expected: the limit tests FAIL.

- [ ] **Step 3: Extend the migration**

```sql
create function public.submissions_day_start(at timestamptz) returns timestamptz
language sql stable set search_path = ''
as $$ select date_trunc('day', at at time zone 'Europe/Lisbon') at time zone 'Europe/Lisbon' $$;

-- Security definer: it must count rows the visitor cannot see. The lock makes simultaneous inserts
-- queue up, and because the function is volatile each count sees rows added earlier in the same request.
create function public.submissions_limit() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
begin
	perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.submissions'));
	if (select count(*) from public.submissions where created_at >= public.submissions_day_start(now())) >= 50 then
		raise sqlstate 'PT429' using message = 'daily_limit';
	end if;
	if (select count(*) from public.submissions where status in ('pending', 'tracked')) >= 200 then
		raise sqlstate 'PT429' using message = 'backlog_limit';
	end if;
	return new;
end
$$;
```

Attach as `submissions_limit`, before insert, for each row. Revoke execute on all three functions from `public`, `anon` and `authenticated`, so they are not callable through the API (triggers still fire).

- [ ] **Step 4: Run** `npx vitest run supabase`. Expected: PASS. PGlite has a single connection, so simultaneous inserts are covered by the lock, not by a test.

- [ ] **Step 5: Commit** `feat(db): cap submissions at 50 a day and 200 undecided`

---

### Task 4: Setup and reviewing guide

- [ ] **Step 1: Write `supabase/README.md`**, short and plain:
  - Setup: create a project in an EU region; paste the migration into the SQL editor and run it once. Never put the service key in the repo or in a `PUBLIC_` setting.
  - Statuses and which moves are normal (table from the spec), and how to change one in the table editor.
  - Saved queries: undecided items, oldest first; delete items `rejected` with `status_changed_at` over 30 days ago.
  - Changing a limit or adding a type means a new migration file; a new type also goes in the `category` expression.
- [ ] **Step 2: Test the saved queries.** Read both SQL blocks from the README in a test: the first returns only undecided items, oldest first; the second deletes an item rejected 31 days ago and keeps one rejected 29 days ago and an approved one from 31 days ago.
- [ ] **Step 3: Update `AGENTS.md`**: add `supabase/` to Layout.
- [ ] **Step 4: Full check.** Run `npm test` and `npm run check` at the same time, then `npm run e2e` (it builds the site, which writes the same generated files as `check`). Expected: all pass.
- [ ] **Step 5: Commit** `docs(db): explain setup and how to review submissions`

---

### After the plan: check on the real project

Needs the maintainer's Supabase project. Run the migration, then with the public key: send one `idea` (HTTP 201), read `submissions` (empty list), and try to send `status: 'approved'` (refused). Delete the test row in the dashboard.
