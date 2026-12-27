# Feedback database

Feedback, reviews and tree reports sent from the site go into one Supabase table, `submissions`. What people write, and what they report, is public only after someone approves it. Star ratings count straight away. The trees themselves stay in `static/trees.json`.

The tests (`npm test`) run the migrations in a small Postgres inside Node, so you don't need Docker or a Supabase account to work on this.

## Setup

1. Create a Supabase project in an EU region.
2. Open the SQL editor, then paste and run the file in `migrations/` once. If there are more, run each one, oldest first.

3. In Cloudflare, create a Turnstile widget (the bot check) for the site's domain, in Managed mode.
4. In Cloudflare, create a Worker from this repository, called `rota-da-fruta` like in `wrangler.jsonc`:

   | Setting                                    | Value                  |
   | ------------------------------------------ | ---------------------- |
   | Build command                              | `npm run build`        |
   | Deploy command                             | `npx wrangler deploy`  |
   | Preview command                            | `npx wrangler preview` |
   | Build variable `PUBLIC_TURNSTILE_SITE_KEY` | Turnstile's site key   |
   | Build variable `NODE_VERSION`              | `22`                   |

5. In the Worker's **Variables and Secrets**, add these, all as **Secret**. A deploy keeps secrets, but deletes plain variables that aren't in `wrangler.jsonc`.

   | Name                       | Value                           |
   | -------------------------- | ------------------------------- |
   | `TURNSTILE_SECRET_KEY`     | Turnstile's secret key          |
   | `SUPABASE_URL`             | `https://<project>.supabase.co` |
   | `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...`            |
   | `SUPABASE_SECRET_KEY`      | `sb_secret_...`                 |

Previews of pull requests get none of these, so they can't reach the real database. Never add them to the `previews` settings. If the API answers 503, the Worker's logs say which setting is missing.

The secret key skips every access rule. Never put it in this repository or in a `PUBLIC_` setting. The API (`api/handler.ts`) uses it only to save new items, and reads with the publishable key, so the database itself keeps unapproved items private.

## Reviewing

Open `submissions` in the table editor and change `status` from its list.

| Status     | Meaning                                                                | Public? |
| ---------- | ---------------------------------------------------------------------- | ------- |
| `pending`  | Just arrived                                                           | No      |
| `tracked`  | Has a card on the [review board](../docs/Board.md) (once there is one) | No      |
| `approved` | Checked and live                                                       | Yes     |
| `rejected` | Spam, wrong or abusive                                                 | No      |
| `archived` | Was valid, now finished                                                | No      |

- Approve or reject reports and reviews. Archive a `gone`, `wrong_species` or `not_public` report when the tree should be back on the map.
- Feedback (`idea`, `problem`, `other`) can't be approved. Archive it once it's dealt with, or reject it.
- Stars without a note arrive as `approved`: there's nothing to check. Stars with a note count at once, but the note stays hidden until approved. To remove a fake rating, reject it.
- Made a mistake? Set another status.

Hiding a tree affects everyone, so check which one it is first: search for the `tree_id` in `static/trees.json`. Its row ends with the address, longitude and latitude.

Read notes before approving: they become public. Don't approve one with personal details.

### Waiting for a decision

```sql
select id, created_at, status, type, tree_id, species, actual_species, rating, note, lng, lat
from public.submissions
where status in ('pending', 'tracked')
order by created_at;
```

### Delete old rejected items

```sql
delete from public.submissions
where status = 'rejected' and status_changed_at < now() - interval '30 days';
```

## Limits

The database takes 10 items a day from one connection and 50 from everyone (Lisbon time), and stops when 200 are waiting for a decision. A connection can rate each tree once a day. The numbers are in `submissions_limit()`. Rejected items still count for the day they were sent. If spam fills the day, delete it to make room.

`sender` holds a code made from the IP address, different every day. Codes from earlier days are erased when a new item is accepted.

## Changing the database

Add a new file to `migrations/`; don't edit one that has already been run.

A new item type takes two files, run one after the other, because Postgres can't use a new type in the same run that adds it:

1. `alter type public.submission_type add value '...'`
2. `alter table public.submissions alter column category set expression as (...)` with the whole list including the new type (needs Postgres 17), plus any change to the rules for which fields it needs.
