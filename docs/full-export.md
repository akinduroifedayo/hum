# Full export package

`Settings › Full export` makes one ZIP file that holds everything in a Hum install, every site included, as it was at one moment (`specs/hum-v1.md`, Import, export and restore rules 29 to 32). This page is enough to read one without Hum. The code is `apps/server/src/full-export-build.ts`; what is in it is decided in `apps/server/src/full-export-records.ts`.

## Layout

| Path | Holds |
| --- | --- |
| `about.json` | What the package is, and a checksum for every other file |
| `records/<type>.jsonl` | Every record of one type, exactly |
| `csv/<name>.csv` | A copy to open in Excel: `people`, `locations`, `assets`, `meters`, `pms`, `parts`, `work-orders` |
| `files/photos/<id>.jpg`, `files/recordings/<id>.m4a` | A `media` record's bytes |
| `files/documents/<id>.<ending>` | A `document_version` record's bytes. The name a person gave the file is in the record |
| `files/flag-photos/<id>.jpg` | An `equipment_flag_photo` record's bytes |

It is a plain ZIP, with ZIP64 above 4 GB. Text is UTF-8. A reader ignores a file or a field it doesn't know. `format_version` goes up when a change would mislead a reader who doesn't know of it.

## about.json

| Field | Meaning |
| --- | --- |
| `format`, `format_version` | `hum-full-export`, `1` |
| `hum.version` | The Hum release that made it; `0.0.0` for one that isn't a release |
| `hum.migrations` | The name of every database migration it had, in name order. The last one alone says too little: a migration can reach an install after one with a higher number |
| `made_at`, `made_by`, `organisation` | The moment it holds, the Admin who started it, and whose it is |
| `records.<type>` | `path`, `count`, `withheld` (columns left out, with why) and `in_files` (columns whose value is under `files/`) |
| `copies` | Each CSV, its record type and row count |
| `left_out` | Kinds of record that aren't in the package, with why |
| `files` | Every file but this one: `path`, `bytes`, `sha256`, and for a photo or document the `record` it belongs to |

## Records

A record type is a table of Hum's database. `packages/db/migrations` defines each one. A `.jsonl` file has one JSON object to a line, ordered by primary key, with a field for every column, null included.

- Records point at each other by Hum's own ids: `site_id`, `asset_id` and so on.
- Decimals and 64-bit numbers are text, so no reader rounds them: `"stock_value": "900719925474.0990"`. Numbers inside a JSON column are written with every digit they have.
- Times are ISO 8601 in UTC, to the microsecond. Dates are `2026-12-24`.
- `deleted_at` marks a removed record. It is still in the package.
- A recording or photo an Admin deleted has its `media` record, with `purged_at` and `purge_reason`, and no file.
- An upload still on its way has the pieces that had arrived, as `<path>.part-<index>`, and no whole file.
- `import_batch` covers one import. Its `sources` list records each CSV or workbook sheet and its mappings, header row, row split, manual placements, and in `bins` the storeroom bin an Admin chose for opening stock, by its id. For people, `people` has the Admin’s confirmation and merges, each by its rows and never by a name. A parts mapping’s `stock_unit` is the unit given to rows without one. Each `import_batch_row` records one outcome. Its `origins` list identifies the source and row number of each contributing row. Use the row’s `kind` (`location`, `asset`, `part`, `person`, `meter` or `pm`) to find its `record_id` in Hum. Older single-file imports have null sources, origins and row kind. Use the batch’s `kind`, `file_name` and mapping and the row’s `rows` instead.
- For opening stock, `part_opening_balance.source_ref` is unique within a site. When two systems use the same part number, the later balance leaves that reference blank. Read the original number from `import_batch_row.source_id` using the batch and part IDs.
- A batch's `continues` names, for each kind in it, the first batch of each system its files continue. An empty list is a system new to Hum. Null is an import from before Hum kept this.
- A system is where files come from, and holds records of every kind. A mapped source in `sources` has `first_import`: the first batch of the system Hum took that file or sheet to be from, or null when it was this batch. One batch can hold files of several systems, and an old number means a record only within its own. In a batch without it, all files of a kind are one.
- `first_system` beside it is the file or sheet that heads that system in its first batch, which can bring in several: the first by name. So `first_import` and `first_system` together name a system. Null is a batch whose files nobody said were apart: they are one system. A batch without it is from before Hum asked, and is never changed: a later source whose `first_import` it is says in its own `first_system` which of that batch's files it continues, or with null that they are all one.
- `first_file` beside it is the file or sheet its old numbers go with, in the batch that first brought its kind in from that system: one whose columns match, directly or through other files. One system can export a kind in several layouts, so an old number is only sure to mean a record among files with the same `first_file`. A record whose row has `origins` in several belongs to each. Null or left out, all of the system's files are together.
- `continues`, `continues_file` and `system` in a source are what the Admin said: the import and the file of it that this one continues, or a null `continues` for a new system. `system` is a key that only means something among the sources of its own batch: those with one key are one system. A source without `continues` came in when there was nothing to ask, or is from before Hum asked.
- `links_by_number` lists the kinds (`location`, `asset` or `meter`) that the file named by old number. It is left out of a batch from before Hum kept it.
- A source in `sources` can have `confirmed_id_column`: the column, counted from 0, that the Admin confirmed holds the same IDs as the file its `continues` and `continues_file` name, under a new heading. It counts for a mapping only where it equals that mapping's `identify`. The batch's `created_by` is who confirmed it. A source without it needed no confirmation, or is from before Hum asked for one.
- A `refreshed` row wrote a newer file's values onto a record already in Hum. Its `import_batch_refresh` row has what the refresh changed, as it was `before`: a link is the id it had and a blank is null. `undone_at` is when an earlier undo hid it, and `edited_by` and `edited_at` who had last edited it by then. Undoing the batch writes those values back, except on a record changed in Hum since, which stays as it is. `audit_entry` has a second entry with the batch's id as `source_id` for each one put back. `import_batch_missing` lists each record that earlier files with the same `first_import`, `first_system` and `first_file` gave and these files didn't hold.
- A `left_out` record has no record id and may have no kind. An error keeps the original `cells`, which can hold an email and a labour rate when the row was a person. No other field of a person's row holds either. In `audit_entry`, everything an import made has `source` `import` and the batch’s id as `source_id`. The batch’s `digest` is a checksum of the confirmed preview.
- An undone batch has `undone_at` and `undone_by`, the person’s id. Removed records have `deleted_at`. A removed part’s `part_opening_balance`, `part_bin` and `part_site_cost` records have it too, and keep their amounts. A Retired asset stays, together with any assets and locations from that batch it sits under. These records have `undone_at` set and `deleted_at` null. Each has an `import_batch_kept` row with reason `retired` or `linked`. A person who was invited or signed in before the undo stays unchanged, with reason `invited` and no `undone_at`. In both `csv/assets.csv` and `csv/locations.csv`, a row with `removed_at` or `undone_at` is out of everyday use.
- `import_person` is a person an import brought in, under the id of their `person` record, with the `batch_id` that did. Until they are invited they have no `login`: `email` and `rate` wait here. They are in the package as a login's email and `labour_rate` are, and `[redacted]` in `audit_entry`. Restore loads it after `person` and `import_batch`.
- `import_matches` is the company's saved import choices, one row for each name. `headers` is the file layout a set fits, in order. `mappings` says which field each column goes to, which column holds the old number, and which Hum value each file value becomes; `null` there leaves the record out. `split` is the column that tells kinds of record apart, if there is one. It holds values from imported files, and no credential.
- `approval_rule` is a site's approval rules, in the order of `position`; `approval_rules_on` in `site` says whether the site uses them. A removed rule keeps the `position` it had, so a rule still in the list can have the same one.
- `work_order_approval` has one row for each time a rule asked someone about a work order, with the rule's name and approvers as they were then. A `waiting` one holds the first start of its work order, unless the work is an Emergency. An `ended` one says why in `end_cause`. `started_event_id` is the `work_order_event` of the first start, when work started before a decision. `asked_order` is the order they were asked in: the highest on a work order is its latest. `resubmitted_from` is the rejected one it was submitted again from. `matched` is what the rule asked for and what the work was then; its `asked_again` has the facts whose change crossed a rule after someone had decided, each before and after that edit.
- `work_order_approval_decision` has one row for each approval someone approved or rejected: who (`created_by`), when, the `reason` of a rejection, and the rule and estimated cost at that moment. `decided_on` is what the work was then. `work_order_approval_told` is who Hum had told of a rejection, and when: a start they made after that can't count as one made before they knew.
- A `meter_reading` with `source` `api` was sent by an agent or integration. `created_by` is that program, whose name is in `person` and kind in `agent`, even when a person confirmed the reading. A confirmed reading has the `id` of its `agent_proposal`, which says who decided. In `agent_proposal`, `returned_as` is a code for why a confirmed reading went back to waiting.
- A `comment` an agent or integration wrote is that program's: `created_by`, and `author_name` in `comment_version`, are the program's, even when a person confirmed it or changed its words. A version with the `id` of an `agent_proposal` was confirmed: the proposal says who decided, and `edited` in `decision.outcomes` that they changed the words. One without has the grant it was written under in `audit_entry.grant_actions`; a withdrawal needs neither. In `agent_proposal`, `comment_id` is the comment an edit changes, empty for a new comment, and `confirm_reached_at` is when a person's confirm of an edit reached Hum, which must be within 15 minutes of the comment. It is empty for every other proposal. Nobody decided an edit that is `closed`: its `decided_by` is the program, and `closed_as` says why.
- A `request` an agent or integration raised has that program as `created_by`, even when a person confirmed it. A confirmed one has the `id` of its `agent_proposal`, whose `kind` is `request_create`, whose `request_id` is the request, and whose `decided_by` is the person. One sent under a grant has no proposal: its `audit_entry` has `sendAppRequest` in `grant_actions`.
- `sync_era` is where each earlier restore happened: `last_seq` is the last `sync_seq` Hum had given out by then. Two rows with the same `sync_txid` come from one transaction only when the same number of `last_seq` are below the `sync_seq` of each. The file is empty for an install that was never restored.

The CSV copies are for people. Their headings are field names. A cell that Excel could run as a formula has a `'` in front, and a cell is cut at 32,000 characters. In `work-orders.csv`, a `title` or `description` that is still the words of a program's request ends with its name, such as `Bearing hot at the outfeed · by Integration Line gateway`; the cut never takes the name. The exact values are in `records/`, with nothing added.

## What is never in it

Passwords, keys, secrets and sign-in sessions, in a record or in a copy of one.

- **Kinds left out:** `auth_session`, `sync_epoch`, `push_device`, `push_wake`, `mail_queue`, `hum_event_reader`, `hum_event_read`, `api_request`, `api_page`, `full_export`, `full_export_part` and `schema_migration`. `about.json` says why for each. `sync_epoch` is the install's identity, and the key behind its requesters' links. Its `base_seq` is the last change a phone downloads only once. A restored install gets its own; this one's is kept in `sync_era`, unless it is 0. `api_request` is receipts for calls made with a key, deleted after 24 hours. They hold saved answers, so the whole table stays out; what each call changed is in the records and the audit trail. `api_page` is the order of a list a key is paging through, deleted after an hour. Their `content_hash` and `list_hash` are checksums of a request and of a list, not credentials.
- **Columns withheld:** listed under `records.<type>.withheld`. The settings around them stay: a mail service's host, port, username and sender; a site's AI mode and provider; each agent, its grants, and its keys without their hash.
- **Copies.** `audit_entry`, `sync_change`, `sync_conflict`, `hum_event` and every other JSON value are written through the same list. A withheld column reads `[redacted]` at any depth, even in an entry written before Hum knew it was secret. The rest of the value is exact.
- **Events.** `hum_event` is whole, with `made_at` and with `changes`, each record's values before and after. Only who has read each event is left out.
- **Sign-in sessions in the audit trail.** Their entries stay, with who, when, from what and what happened. `before_value` and `after_value` are emptied. The same goes for the other kinds left out, except `full_export`.
- **A failed sign-in** keeps the email only when it is a person's. Someone may have typed their password there.

A new table or column stops the tests, and the export itself, until `full-export-records.ts` says which side it is on. The pull request that adds a kind adds it here and to restore.

## For restore (#1487)

What the restore can rely on, and what it has to settle:

1. Check `format`, then `hum.migrations`: refuse a package that names a migration the server doesn't have. Check every `sha256`, and that no file is missing, before writing anything.
2. Bring an older package forward: build a database with exactly the migrations it names, load it, then apply the rest.
3. Load rows as they are, ids, versions and audit entries included. A later import finds a record by its old number in `import_batch_row`, so load the imports too, `import_batch_kept`, `import_batch_refresh` and `import_batch_missing` with them: they are the only record of what an undo kept and why, what a refresh replaced, and what a file didn't hold. Keep ordinary triggers off while rows load. With them on, `created_by` of an add-only row such as `import_batch_kept` is overwritten, and a removed asset in a removed location is refused. Load `sync_era` too: it is what tells apart restored rows that share a `sync_txid`. Set `hum_sync_seq` past the highest `sync_seq` and the highest `last_seq` in `sync_era`, the identity of `audit_entry` past its highest `id`, and `work_order_approval_asked_order` past the highest `asked_order`. Whose words a work order holds is worked out from other records each time it is read. So keep each `request` with its `id`, `description`, `state`, `work_order_id`, `created_by` and `created_at`, the `person` and `agent` rows of the program, its `agent_proposal` rows and the `audit_entry` rows with their `grant_actions`. A program that comes back switched off keeps its name and kind.
4. Then, with Hum stopped, give the install a new identity: `UPDATE sync_epoch SET id = gen_random_uuid()`. Do it once the rows, `hum_sync_seq` and every migration are in place, because it also records `hum_sync_seq` as `base_seq`, and adds it to `sync_era` after the ones from the package: a phone downloads the rows up to there once, and a row written later is never taken for part of a restored transaction. The identity the new database began with is not enough. Its `base_seq` doesn't cover the loaded rows, and phones could download them again on every sync.
5. Rebuild bytes from `files/`: `media_part` and `document_part` have the size and checksum of each piece.
6. Fill what was withheld with something nobody can use. A login has no password or link. A request's link hash is made from its id and the install's identity, so make it again after step 4, with ordinary triggers off, because `request` refuses a changed hash; its device and address hashes can't be.
7. Bring back switched off: agents and keys, invitations, mail, and AI with an own key (rule 31).
8. An `audit_export` comes back expired. Its file is made again from the audit trail.
9. Send nothing. `hum_event` and `notification` are history, not work to do: load events with no reader registered, so none is handed to one.
10. Start with no `api_request` and no `api_page` rows. A new install's keys have made no calls yet.

## Limits and room

A package is kept 7 days, in the database, then deleted. It isn't in the package made after it. A build that fails or is interrupted leaves nothing behind. Until a file goes, it takes its own size in the database and in a `pg_dump` of it; add `--exclude-table-data=full_export_part` to leave it out.

A build reads in one long transaction. It blocks nobody, but PostgreSQL can't reuse the room of rows changed meanwhile until it ends. A restart of the server ends a build as failed.

Measured on the large invented plant (`apps/server/test/import-fixtures/generate.ts`: 50,000 work orders, each with its audit entry) with `node apps/server/test/full-export-volume.ts`, on 26 December 2026. A cloud container with 4 cores and 16 GB ran both Hum and PostgreSQL. `unzip` then unpacked each package, and every file matched its checksum.

| Photos | Package | Time to build | Memory added | Files checked |
| --- | --- | --- | --- | --- |
| 500 of 400 KB | 197 MB | 8.7 s | 206 MB | 660 |
| 12,000 of 400 KB | 4,589 MB | 82.7 s | 302 MB | 12,160 |

Not measured: a package over 5 GB, a plant with years of audit trail, a slow disk, or Hum's own load during a build of this size.
