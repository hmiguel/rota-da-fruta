# Review board

How the Jira board for reviewing what people send works. The job is `worker/board.ts`. Every minute it copies decisions from the board to the database, then makes cards for new items, up to 10 at a time.

**Once an item has a card, decide on the board.** A status changed in Supabase can be overwritten by the card's column.

## Setting it up

1. In Jira, create a project with the key `FRUTA`, the **Task** type and the columns below. Each column's status must have the same name.
2. Create an [API token with scopes](https://id.atlassian.com/manage-profile/security/api-tokens) for Jira: `read:jira-work` and `write:jira-work`. It lasts a year at most, so note when it expires.
3. Find the site's cloud ID: open `https://<site>.atlassian.net/_edge/tenant_info`.
4. In the Worker's **Variables and Secrets**, add these as **Secret**:

   | Name         | Value                                          |
   | ------------ | ---------------------------------------------- |
   | `JIRA_URL`   | `https://api.atlassian.com/ex/jira/<cloud ID>` |
   | `JIRA_EMAIL` | The email of the account that made the token   |
   | `JIRA_TOKEN` | The token                                      |

The job does nothing until all three are there. If a run fails, the Worker's logs say why, without what people wrote. Items wait in the database, and it tries each one again after 5 minutes.

## Columns

| Column        | Database status | Meaning                             |
| ------------- | --------------- | ----------------------------------- |
| **New**       | `tracked`       | The job just created the card       |
| **In review** | `tracked`       | Someone is checking it              |
| **Approved**  | `approved`      | Live on the map or on the tree      |
| **Rejected**  | `rejected`      | Spam, wrong or abusive; never shown |
| **Done**      | `archived`      | Finished, and no longer shown       |

`pending` has no column: those items don't have a card yet. Star ratings without a note never get one: they count straight away.

## How cards move

- **Reports and written reviews:** New → In review → Approved or Rejected.
- **Ideas and problems:** New → In review → Done or Rejected. Approving one counts as Done, because the database keeps feedback private.
- In review is optional. It helps when several people review.

The stars of a written review count from the start, whatever the column, until it's Rejected or Done. Only the note waits.

**Moving an approved card to Done takes it off the site.** A review disappears, stars included, and so does the warning on a tree reported as gone. Trees themselves never leave the map: they're the councils' data. Leave these cards in Approved, and move one to Done only to undo its effect, or when the council's data no longer has the tree.

Approved keeps growing, so hide older cards from the board without changing their status.

## What a card shows

- **Title:** type, fruit and city, such as "Não está aqui: Azeitona, Porto".
- **Details:** note, rating, suggested fruit (`actual_species`), date and language.
- **Links:** the tree in the app, and its location on a map.
- **Labels:** the category (`report`, `review` or `feedback`) and the type (such as `ripe` or `tree_review`).
- **Submission ID** ("Envio"): to match the card to its row. The row keeps the card's key in `external_ref`.

The card leaves out `sender`. It's only for the daily limit, and the board would keep a copy after the database erases it.

The board must be private: cards hold text nobody has approved.

Don't delete cards: the item would wait forever. Move them to Rejected or Done. If someone asks for their text to be removed, delete both the row and the card, the row first.
