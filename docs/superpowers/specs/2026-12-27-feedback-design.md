# Feedback, reviews and tree reports

Status: approved by the maintainer on 2026-12-27, including the item types. Built in order: database, then forms
and map, then the board.

Items marked *(my call)* were not decided by the maintainer and are open to correction.


> **Update, 2026-12-27:** items now go through an API on the site (`/api`), with a bot check and a limit of
> 10 a day per connection. The browser no longer talks to Supabase, and visitors can no longer insert rows
> directly. Star ratings count straight away; only notes and reports wait for approval. Where this document says otherwise, `docs/openapi.yml` and `supabase/README.md` are right.

## Intent

Let people send feedback, review a tree, and report that a tree isn't there, without an account.
Everything is stored in Supabase and waits for the maintainer's approval. This is a trial: it should be cheap to
build, safe to leave running, and easy to change once we see whether people use it.

This replaces the Supabase parts of `2026-11-02-fruta-lisboa-design.md` (data model, Edge Functions,
automatic hiding, flags).

## Goals

1. Send general feedback from the menu.
2. From a tree: report "ripe now", "already picked", "not there", "wrong fruit" or "not public", or
   leave a review.
3. Nothing is public until approved.
4. Spam cannot grow the database without bound.
5. Accounts can be added later without rebuilding the table.

## Non-goals

- Accounts, photos, votes, replies, notifications to the maintainer, an admin page.
- The board and its worker. They come next, once the platform is chosen (see Approving).
- Moving trees into Supabase. They stay in `static/trees.json`.
- The form for adding a missing tree with a pin, and showing such trees on the map. The database accepts
  them already; until the form exists people can describe the tree in general feedback.
- Reviews on the fruit pages (`/fruta/<fruit>`). Reviews store the fruit, so this can come later. *(my call)*

## Anti-goals

- The map failing or loading slower because Supabase is slow, paused or down.
- Unapproved text, or any general feedback, being readable by the public.
- Telling someone their report was received when it wasn't.

## Approaches considered

| | How rows get in | Trade-off |
|---|---|---|
| **A (picked)** | Browser writes directly; Postgres rules and limits protect the table | No server code. A spammer can use up the daily limit. |
| B | Supabase Edge Function | Per-person limits and a bot check, but more to build and it handles IP addresses. |
| C | Supabase anonymous sign-in | Best path to accounts, but creates a user for every sender. |

A was picked because approval already keeps junk off the map, and the limits keep the database small.
If spam blocks real reports, move to B with Cloudflare Turnstile: same table and forms, direct inserts
switched off.

## Data

One table, `submissions`, created by a SQL migration in `supabase/migrations/`.

| Column | Set by | Notes |
|---|---|---|
| `id` | database | uuid |
| `type` | sender | see Item types |
| `category` | database | `report`, `review` or `feedback`, worked out from `type` |
| `tree_id` | sender | id from `trees.json`, up to 100 characters; see Item types for when it's required |
| `species` | sender | species id, up to 40 characters; required for reports and reviews, empty for feedback |
| `lng`, `lat` | sender | only for `missing_tree`, required there; must fall within Portugal, islands included |
| `rating` | sender | 0.5 to 5, in halves; required for `tree_review`, empty otherwise |
| `note` | sender | up to 500 characters; required (not blank) for feedback, optional otherwise |
| `actual_species` | sender | optional, only for `wrong_species`: the fruit it really is; visitors can't read it |
| `lang` | sender | `pt` or `en` |
| `status` | database | `pending` (default), `tracked`, `approved`, `rejected`, `archived`; an enum, so the dashboard offers a list |
| `created_at` | database | when it was sent |
| `status_changed_at` | database | set by a trigger whenever `status` changes |
| `external_ref` | worker | the card's ID or link on the board; empty until tracked |
| `user_id` | database | always empty for now; for future accounts |

There is no foreign key to trees, because they aren't in the database. The maintainer sees odd IDs at review.

### Item types

| Category | Type | Tree | Location | Effect when approved |
|---|---|---|---|---|
| `report` | `ripe` | required | empty | "Ripe (reported)" for 14 days |
| | `picked` | required | empty | "Already picked" for 14 days |
| | `gone` | required | empty | Hides the tree |
| | `wrong_species` | required | empty | Hides the tree; `species` is the one the map shows, `actual_species` is what it really is, if known |
| | `not_public` | required | empty | Hides the tree: it's on private or closed land |
| | `missing_tree` | empty | required | None yet; `species` is what the sender says it is |
| `review` | `tree_review` | required | empty | Shows on the tree |
| `feedback` | `idea`, `problem`, `other` | empty | empty | None; can never be approved |

`missing_tree` is in the database from the start. Its form, with a pin on the map, comes later.

### Access rules

- Row level security is on. Visitors have no update or delete.
- Visitors may insert only the sender columns (column grants), so they cannot set `status`,
  `created_at`, `status_changed_at`, `external_ref` or `user_id`.
- Visitors may read only rows that are `approved` and not in the `feedback` category, and only the columns the app
  needs: `id`, `type`, `category`, `tree_id`, `species`, `lng`, `lat`, `rating`, `note`, `created_at`.
- The public key ships in the browser, which is how Supabase is meant to be used. The service key is
  never in the repo or the site.

### Limits

A trigger checks these before each insert, so calling the API directly does not avoid them:

- **50 submissions a day in total**, from everyone together, by Lisbon date (the maintainer's number).
- **200 undecided at once**, counting `pending` and `tracked` *(my call: four full days of backlog)*.

- **One item per request** from visitors, so a single request cannot use up the day.

The trigger must count all rows, including those visitors cannot see, and take a lock so simultaneous
inserts cannot slip past. It returns a recognisable error so the app can show the right message.

At about 3 KB a row, a full backlog is under 1 MB. Even 50 a day, all kept, is about 55 MB a year
against the free plan's 500 MB. Deleting spam also frees that day's limit.

## Approving

> **Update:** the board is Jira, and the job is built. [docs/Board.md](../../Board.md) replaces what this section says about it.

Decisions will be made on a Jira-style board (platform not chosen yet). A scheduled worker will copy new
items to the board and copy decisions back. This is two pieces of work:

1. **Now:** the table, the forms and the map. The maintainer decides in the Supabase table editor.
2. **Once the platform is chosen:** the worker and the board, with their own short design.

The table has what the worker needs from the start, so step 2 changes neither the table nor the app.
`supabase/README.md` holds the setup steps and saved queries: list undecided (oldest first), and delete
items rejected over 30 days ago.

### Statuses

| Status | Set by | Meaning | Public? | Counts towards the 200? |
|---|---|---|---|---|
| `pending` | database | Just arrived | No | Yes |
| `tracked` | worker | Has a card on the board | No | Yes |
| `approved` | person | Checked and live | Yes | No |
| `rejected` | person | Spam, wrong or abusive | No | No |
| `archived` | person | Was valid, now finished | No | No |

```
pending --> tracked --> approved --> archived
   |           |
   |           +------> rejected
   |           +------> archived   (feedback, once dealt with)
   +--> any decision directly, while there is no board
```

- "In review" is a column on the board, not a status here. The item stays `tracked`, because nothing
  changes for the app until there is a decision. *(my call)*
- `feedback` can never be `approved`; the database refuses it. It goes to `archived` or `rejected`.
- Archive a `gone`, `wrong_species` or `not_public` report once the council data is corrected or the tree is back.
- `ripe` and `picked` stop having an effect after 14 days by themselves; no need to archive them.
- Mistakes can be corrected: an item can move from any status to any other.
- Only `rejected` items are ever deleted, by running the saved query.

### What the worker will have to respect (step 2)

- If the board is down, the item stays `pending` and is retried on the next run.
- A retry must not create a second card for the same item.
- The board is private: cards hold unapproved text. The privacy note must mention the board's provider.
- It runs outside the site, with the service key kept as a secret.
- Approvals reach the map after its next run, so it must run often enough for "ripe now" to be useful.

### Effect of approving

| Approved type | Effect on the map |
|---|---|
| `ripe` | Tree shows "Ripe (reported)" for 14 days from when it was **sent** |
| `picked` | Tree shows "Already picked" for the same 14 days |
| `gone` | Tree is hidden |
| `wrong_species` | Tree is hidden, since the map would promise the wrong fruit |
| `not_public` | Tree is hidden, so nobody is sent onto private land |
| `missing_tree` | None yet |
| `tree_review` | Rating, note and month appear on the tree |

If a tree has both `ripe` and `picked`, the newest sent wins. To undo anything, set it to `rejected` or
`archived`.
Counts and lists on the prerendered fruit pages still come from the static data, so they include
hidden trees. *(my call for the trial)*

"Not ripe yet" from the November design is left out: `seasonStatus` currently displays it as
"Already picked", which would be wrong. *(my call)*

## In the app

Tree sheet, below Directions:

```
[        Directions        ]

Seen this tree?
[ Ripe now ]  [ Already picked ]
[ Not there ] [ Wrong fruit    ]
[ On private land ]
[ Write a review ]

Reviews
4/5 · December 2026
"Sweet, low branches."
```

Choosing any of them opens a small form in the same sheet:

```
< Not there
Anything to add? (optional)
[                          ]
Please don't include personal details.
[ Send ]
```

- A review asks for half a star to five, with the stars: one tap is a full star, a second a half, a third none. The stars sit right under
  the fruit's name; tapping them there starts the review with that rating.
- "Wrong fruit" has a searchable list of the map's fruits to pick from, starting at "I don't know".
- General feedback asks whether it's an idea, a problem or something else.
- The menu's "Send feedback" opens a form as a menu panel instead of an email link. The email address
  stays visible there as another way to get in touch.

After sending: "Thanks for your help!" For general feedback:
"Thank you. We read everything."

If it fails, the text stays in the form and the message says why:

- Offline: "You're offline. Try again when you have a connection."
- Limit reached: "We can't take more today. Try again tomorrow or email us."
  (For a full backlog: "We can't take more right now. Email us instead.")
- Anything else: "That didn't send. Try again or email us."

Nothing is queued for later. *(my call)*

The About panel gets a short privacy note: what is stored, that there is no account, that approved
reports and reviews are public, and how to ask for removal. It must not claim that IP addresses are
never processed, because the hosting provider may log them.

### Loading

- The map draws from `trees.json` first. Approved `ripe`, `picked`, `gone`, `wrong_species` and `not_public` rows are
  fetched separately, then applied. If that fails, the map stays as it is today.
- Only `ripe` and `picked` rows from the last 14 days are requested.
- Reviews for a tree are fetched when its sheet opens, newest first, at most 20.
- If a tree is hidden while its sheet is open, the sheet closes.

## How it's built

- Plain `fetch` calls to Supabase's REST API in one module under `src/lib/`; no new runtime
  dependency. `supabase-js` can come with accounts. *(my call)*
- Reports feed the existing `Report` type and `seasonStatus` through `enrich`.
- `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_KEY` are build settings. Without them the forms are not
  shown and the menu keeps the email link, so forks and local builds still work.
- The Supabase project should be in an EU region.
- Free Supabase projects can be paused when inactive. The map keeps working; sending shows the error.

## Tests

- **Database:** run the migration in an in-process Postgres (PGlite, dev dependency) and check that a
  visitor cannot read pending rows or any feedback, set `status`, update or delete; that rejected and
  archived rows are not public; that feedback cannot be approved; that each
  type accepts only its own fields; that `status_changed_at` is set; that bad
  rows are refused; and that the 51st of a day and the 201st undecided are refused.
- **Unit:** report expiry, newest wins, hidden trees, and mapping errors to messages.
- **Browser:** Supabase is mocked. Send each type that has a form, offline and limit errors keep the text, approved
  reports change the map, and the map works with Supabase down. Axe stays green on the new forms.
- `e2e/map.spec.ts` expects a mailto feedback link and must be updated.

## Needed from the maintainer

1. Create the Supabase project in an EU region and run the migration.
2. Add the two public settings to Cloudflare Pages.

## Left to the builder

Component split, exact wording in both languages (European Portuguese, no dashes), and visual detail
within the existing field notebook style.
