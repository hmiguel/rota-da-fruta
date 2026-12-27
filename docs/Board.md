# Review board

How a Jira-style board should be set up to review what people send. **Not built yet:** until then, items are reviewed in the Supabase table editor (see [supabase/README.md](../supabase/README.md)).

A worker will create a card for each new item, then copy decisions made on the board back to the database.

## Columns

| Column        | Database status | Meaning                             |
| ------------- | --------------- | ----------------------------------- |
| **New**       | `tracked`       | The worker just created the card    |
| **In review** | `tracked`       | Someone is checking it              |
| **Approved**  | `approved`      | Live on the map or on the tree      |
| **Rejected**  | `rejected`      | Spam, wrong or abusive; never shown |
| **Done**      | `archived`      | Finished, and no longer shown       |

`pending` has no column: those items don't have a card yet. Star ratings without a note never get one: they count straight away.

## How cards move

- **Reports and written reviews:** New → In review → Approved or Rejected.
- **Ideas and problems:** New → In review → Done or Rejected. They can't be approved: the database keeps feedback private.
- In review is optional. It helps when several people review.

The stars of a written review count from the start, whatever the column, until it's Rejected or Done. Only the note waits.

**Moving an approved card to Done takes it off the site.** A review disappears, stars included, and a tree reported as gone comes back on the map. Leave these cards in Approved, and move one to Done only to undo its effect, or when the council's data no longer has the tree.

Approved keeps growing, so hide older cards from the board without changing their status.

## What a card shows

- **Title:** type, fruit and city, such as "Não está aqui: Azeitona, Porto".
- **Details:** note, rating, suggested fruit (`actual_species`), date and language.
- **Link:** the tree's location on a map.
- **Labels:** the category (`report`, `review` or `feedback`) and the type (such as `ripe` or `tree_review`).
- **Submission ID:** to match the card to its row. The row keeps the card's ID in `external_ref`.

Leave out `sender`. It's only for the daily limit, and the board would keep a copy after the database erases it.

The board must be private: cards hold text nobody has approved.
