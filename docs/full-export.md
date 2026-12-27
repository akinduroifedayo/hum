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
- `import_batch` covers one import. Its `sources` list records each CSV or workbook sheet and its mappings, header row, row split, manual placements, and in `bins` the storeroom bin an Admin chose for opening stock, by its id. A parts mapping’s `stock_unit` is the unit given to rows without one. Each `import_batch_row` records one outcome. Its `origins` list identifies the source and row number of each contributing row. Use the row’s `kind` (`location`, `asset` or `part`) to find its `record_id` in Hum. Older single-file imports have null sources, origins and row kind. Use the batch’s `kind`, `file_name` and mapping and the row’s `rows` instead.
- A `left_out` record has no record id and may have no kind. An error keeps the original `cells`. In `audit_entry`, everything an import made has `source` `import` and the batch’s id as `source_id`. The batch’s `digest` is a checksum of the confirmed preview.
- An undone batch has `undone_at` and `undone_by`, the person’s id. Removed records have `deleted_at`. A removed part’s `part_opening_balance`, `part_bin` and `part_site_cost` records have it too, and keep their amounts. A Retired asset stays, together with any assets and locations from that batch it sits under. These records have `undone_at` set and `deleted_at` null. Each has an `import_batch_kept` row with reason `retired` or `linked`. In both `csv/assets.csv` and `csv/locations.csv`, a row with `removed_at` or `undone_at` is out of everyday use.
- `import_matches` is the company's saved import choices, one row for each name. `headers` is the file layout a set fits, in order. `mappings` says which field each column goes to, which column holds the old number, and which Hum value each file value becomes; `null` there leaves the record out. `split` is the column that tells kinds of record apart, if there is one. It holds values from imported files, and no credential.
- `approval_rule` is a site's approval rules, in the order of `position`; `approval_rules_on` in `site` says whether the site uses them. A removed rule keeps the `position` it had, so a rule still in the list can have the same one.
- Webhook history covers the 30-day log. `webhook_delivery` holds `id`, `webhook_id`, `event_id` (null for a test), `created_at`, `attempts`, `state`, `skipped` and `stopped_by`. A waiting or retry state describes the moment of export. `webhook_try` holds `delivery_id`, `attempt`, `tried_at`, `manual`, `outcome`, `status`, `person_id` and `refusal`. The package omits claims, leases, retry times and install identities.
- A `meter_reading` with `source` `api` was sent by an agent or integration. `created_by` is that program, whose name is in `person` and kind in `agent`, even when a person confirmed the reading. A confirmed reading has the `id` of its `agent_proposal`, which says who decided. In `agent_proposal`, `returned_as` is a code for why a confirmed reading went back to waiting.
- A `comment` an agent or integration wrote is that program's: `created_by`, and `author_name` in `comment_version`, are the program's, even when a person confirmed it or changed its words. A version with the `id` of an `agent_proposal` was confirmed: the proposal says who decided, and `edited` in `decision.outcomes` that they changed the words. One without has the grant it was written under in `audit_entry.grant_actions`; a withdrawal needs neither. In `agent_proposal`, `comment_id` is the comment an edit changes, empty for a new comment, and `confirm_reached_at` is when a person's confirm of an edit reached Hum, which must be within 15 minutes of the comment. It is empty for every other proposal. Nobody decided an edit that is `closed`: its `decided_by` is the program, and `closed_as` says why.
- `sync_era` is where each earlier restore happened: `last_seq` is the last `sync_seq` Hum had given out by then. Two rows with the same `sync_txid` come from one transaction only when the same number of `last_seq` are below the `sync_seq` of each. The file is empty for an install that was never restored.

The CSV copies are for people. Their headings are field names. A cell that Excel could run as a formula has a `'` in front, and a cell is cut at 32,000 characters. The exact values are in `records/`.

## What is never in it

Passwords, keys, secrets and sign-in sessions, in a record or in a copy of one.

- **Kinds left out:** `webhook_secret`, `webhook_command`, `webhook_event`, `auth_session`, `sync_epoch`, `push_device`, `push_wake`, `mail_queue`, `hum_event_reader`, `hum_event_read`, `api_request`, `api_page`, `full_export`, `full_export_part` and `schema_migration`. `about.json` says why for each. `sync_epoch` is the install's identity, and the key behind its requesters' links. Its `base_seq` is the last change a phone downloads only once. A restored install gets its own; this one's is kept in `sync_era`, unless it is 0. `api_request` is receipts for calls made with a key, deleted after 24 hours. They hold saved answers, so the whole table stays out; what each call changed is in the records and the audit trail. `api_page` is the order of a list a key is paging through, deleted after an hour. Their `content_hash` and `list_hash` are checksums of a request and of a list, not credentials.
- **Columns withheld:** listed under `records.<type>.withheld`. The settings around them stay: a mail service's host, port, username and sender; a site's AI mode and provider; a webhook's name, events and account; each agent, its grants, and its keys without their hash.
- **Copies.** `audit_entry`, `sync_change`, `sync_conflict`, `hum_event` and every other JSON value are written through the same list. A withheld column reads `[redacted]` at any depth, even in an entry written before Hum knew it was secret. The rest of the value is exact.
- **Events.** `hum_event` is whole, with `made_at` and with `changes`, each record's values before and after. Only who has read each event is left out.
- **Sign-in sessions in the audit trail.** Their entries stay, with who, when, from what and what happened. `before_value` and `after_value` are emptied. The same goes for the other kinds left out, except `full_export`.
- **A failed sign-in** keeps the email only when it is a person's. Someone may have typed their password there.

A new table or column stops the tests, and the export itself, until `full-export-records.ts` says which side it is on. The pull request that adds a kind adds it here and to restore.

## For restore (#1487)

What the restore can rely on, and what it has to settle:

1. Check `format`, then `hum.migrations`: refuse a package that names a migration the server doesn't have. Check every `sha256`, and that no file is missing, before writing anything.
2. Bring an older package forward: build a database with exactly the migrations it names, load it, then apply the rest.
3. Load rows as they are, ids, versions and audit entries included. A later import finds a record by its old number in `import_batch_row`, so load the imports too, `import_batch_kept` with them: it is the only record of what an undo kept and why. Keep ordinary triggers off while rows load. With them on, `created_by` of an add-only row such as `import_batch_kept` is overwritten, and a removed asset in a removed location is refused. Load `sync_era` too: it is what tells apart restored rows that share a `sync_txid`. Set `hum_sync_seq` past the highest `sync_seq` and the highest `last_seq` in `sync_era`, and the identity of `audit_entry` past its highest `id`.
4. Then, with Hum stopped, give the install a new identity: `UPDATE sync_epoch SET id = gen_random_uuid()`. Do it once the rows, `hum_sync_seq` and every migration are in place, because it also records `hum_sync_seq` as `base_seq`, and adds it to `sync_era` after the ones from the package: a phone downloads the rows up to there once, and a row written later is never taken for part of a restored transaction. The identity the new database began with is not enough. Its `base_seq` doesn't cover the loaded rows, and phones could download them again on every sync.
5. Rebuild bytes from `files/`: `media_part` and `document_part` have the size and checksum of each piece.
6. Fill what was withheld with something nobody can use. A login has no password or link. A request's link hash is made from its id and the install's identity, so make it again after step 4, with ordinary triggers off, because `request` refuses a changed hash; its device and address hashes can't be.
7. Bring back switched off: agents and keys, invitations, mail, and AI with an own key (rule 31).
8. An `audit_export` comes back expired. Its file is made again from the audit trail.
9. Send nothing. `hum_event` and `notification` are history, not work to do: load events with no reader registered, so none is handed to one.
10. Restore webhooks switched off, with no address:
    - `webhook`: `address` and `address_host` are withheld, because either can hold a token, a host in one of its labels. (The comment in migration 0183 says an export holds the address. It can't be changed, and 0206 replaces it.) Load both as null, and in the same insert set `off_reason` to `restore` and `off_since` to now on every row without `deleted_at`: the database refuses any other row without an address. An Admin enters the address again, then switches the webhook on, which issues its only signing secret.
    - `site_webhook_setting`: load as it is. Hum Cloud ignores it.
    - `webhook_event`: for each distinct non-null `event_id` in the delivery file, make one with empty `subscribed` and `switched_off`, the earliest delivery time as `captured_at` and an all-zero UUID as `epoch`.
    - `webhook_delivery`: use that same UUID as `test_epoch` on test rows only. Leave `claim`, `claimed_until` and `due_at` null. Set waiting and retry rows to `skipped`, with `skipped` as `off` and `stopped_by` as `restore`. The log shows only what the new install made, so nobody can send one of these again.
    - `webhook_try`: load as it is.
    - `agent` rows of kind `webhook` are loaded and made read-only with the others. A webhook only reads as its account, so it still sends.
    - Keep the triggers off while `hum_event` loads. `hum_webhook_subscribers` would register the `webhooks` reader and hand it old events. Hum registers it itself at the first new event a webhook wants.
11. Start with no `api_request` and no `api_page` rows. A new install's keys have made no calls yet.

## Limits and room

A package is kept 7 days, in the database, then deleted. It isn't in the package made after it. A build that fails or is interrupted leaves nothing behind. Until a file goes, it takes its own size in the database and in a `pg_dump` of it; add `--exclude-table-data=full_export_part` to leave it out.

A build reads in one long transaction. It blocks nobody, but PostgreSQL can't reuse the room of rows changed meanwhile until it ends. A restart of the server ends a build as failed.

Measured on the large invented plant (`apps/server/test/import-fixtures/generate.ts`: 50,000 work orders, each with its audit entry) with `node apps/server/test/full-export-volume.ts`, on 26 December 2026. A cloud container with 4 cores and 16 GB ran both Hum and PostgreSQL. `unzip` then unpacked each package, and every file matched its checksum.

| Photos | Package | Time to build | Memory added | Files checked |
| --- | --- | --- | --- | --- |
| 500 of 400 KB | 197 MB | 8.7 s | 206 MB | 660 |
| 12,000 of 400 KB | 4,589 MB | 82.7 s | 302 MB | 12,160 |

Not measured: a package over 5 GB, a plant with years of audit trail, a slow disk, or Hum's own load during a build of this size.
