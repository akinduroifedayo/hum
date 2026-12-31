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
- `import_batch` covers one import. Its `sources` list records each CSV or workbook sheet and its mappings, header row, row split, manual placements, and in `bins` the storeroom bin an Admin chose for opening stock, by its id. For people, `people` has the Admin’s confirmation and merges, each by its rows and never by a name. A parts mapping’s `stock_unit` is the unit given to rows without one. A work order mapping’s `blanks` is the status, priority or work type given to orders without one, and a rule’s `separator` is where a cell naming several people, or several files, splits. Each `import_batch_row` records one outcome. Its `origins` list identifies the source and row number of each contributing row. Use the row’s `kind` (`location`, `asset`, `part`, `person`, `meter`, `pm` or `work_order`) to find its `record_id` in Hum. Older single-file imports have null sources, origins and row kind. Use the batch’s `kind`, `file_name` and mapping and the row’s `rows` instead.
- For opening stock, `part_opening_balance.source_ref` is unique within a site. When two systems use the same part number, the later balance leaves that reference blank. Read the original number from `import_batch_row.source_id` using the batch and part IDs.
- A batch's `continues` names, for each kind in it, the first batch of each system its files continue. An empty list is a system new to Hum. Null is an import from before Hum kept this.
- A system is where files come from, and holds records of every kind. A mapped source in `sources` has `first_import`: the first batch of the system Hum took that file or sheet to be from, or null when it was this batch. One batch can hold files of several systems, and an old number means a record only within its own. In a batch without it, all files of a kind are one.
- `first_system` beside it is the file or sheet that heads that system in its first batch, which can bring in several: the first by name. So `first_import` and `first_system` together name a system. Null is a batch whose files nobody said were apart: they are one system. A batch without it is from before Hum asked, and is never changed: a later source whose `first_import` it is says in its own `first_system` which of that batch's files it continues, or with null that they are all one.
- `first_file` beside it is the file or sheet its old numbers go with, in the batch that first brought its kind in from that system: one whose columns match, directly or through other files. One system can export a kind in several layouts, so an old number is only sure to mean a record among files with the same `first_file`. A record whose row has `origins` in several belongs to each. Null or left out, all of the system's files are together.
- `continues`, `continues_file` and `system` in a source are what the Admin said: the import and the file of it that this one continues, or a null `continues` for a new system. `system` is a key that only means something among the sources of its own batch: those with one key are one system. A source without `continues` came in when there was nothing to ask, or is from before Hum asked.
- `links_by_number` lists the kinds (`location`, `asset` or `meter`) that the file named by old number. It is left out of a batch from before Hum kept it.
- A source in `sources` can have `confirmed_id_column`: the column, counted from 0, that the Admin confirmed holds the same IDs as the file its `continues` and `continues_file` name, under a new heading. It counts for a mapping only where it equals that mapping's `identify`. The batch's `created_by` is who confirmed it. A source without it needed no confirmation, or is from before Hum asked for one.
- `work_order_import` marks each work order an import brought in, with its old number and what the file gave of its dates, people, parts and close-out. `work_order_import_undo` has what undoing a batch’s work orders removed and kept.
- A `refreshed` row wrote a newer file's values onto a record already in Hum. Its `import_batch_refresh` row has what the refresh changed, as it was `before`: a link is the id it had and a blank is null. `undone_at` is when an earlier undo hid it, and `edited_by` and `edited_at` who had last edited it by then. Undoing the batch writes those values back, except on a record changed in Hum since, which stays as it is. For an ordinary work order refresh, `before` holds the earlier planning details. For a Cancelled order the batch brought back, `before` is empty because only its `undone_at` changed. `audit_entry` has a second entry with the batch's id as `source_id` for each one put back. `import_batch_missing` lists each record that earlier files with the same `first_import`, `first_system` and `first_file` gave and these files didn't hold.
- A `left_out` record has no record id and may have no kind. An error keeps the original `cells`, which can hold an email and a labour rate when the row was a person. No other field of a person's row holds either. In `audit_entry`, everything an import made has `source` `import` and the batch’s id as `source_id`. The batch’s `digest` is a checksum of the confirmed preview.
- An undone batch has `undone_at` and `undone_by`, the person’s id. Removed records have `deleted_at`. A removed part’s `part_opening_balance`, `part_bin` and `part_site_cost` records have it too, and keep their amounts. A Retired asset stays, together with any assets and locations from that batch it sits under. These records have `undone_at` set and `deleted_at` null. Each has an `import_batch_kept` row with reason `retired` or `linked`. A person who was invited or signed in before the undo stays unchanged, with reason `invited` and no `undone_at`. A Cancelled work order stays with reason `cancelled`, and the asset, locations, parts and people of that batch it leads to stay as `linked`. Those people and parts have no `undone_at`. In both `csv/assets.csv` and `csv/locations.csv`, a row with `removed_at` or `undone_at` is out of everyday use.
- `import_person` is a person an import brought in, under the id of their `person` record, with the `batch_id` that did. Until they are invited they have no `login`: `email` and `rate` wait here. They are in the package as a login's email and `labour_rate` are, and `[redacted]` in `audit_entry`. Restore loads it after `person` and `import_batch`.
- `work_order_import` marks a work order an import brought in and holds what the old system said of it, as written: its number in `source_id`, its days, `people` and `history`. A day the file lacked is null. `csv/work-orders.csv` has the same facts in the columns that start with `imported_`. For these orders `created_at` is when Hum got them, and so is `status_since` on a Closed one with neither `closed_on` nor `completed_on`. Its hours, parts and people are history: no time, stock movement or cost stands behind them.
- `work_order_import_undo` has one row for each batch whose work orders were undone. `removed` lists the orders that went, which have `deleted_at` and `undone_at`. `kept` lists what stayed and why; a Cancelled order there has `undone_at` set and `deleted_at` null, and is out of everyday use until a later import of its file brings it back. Then `undone_at` is null again, and that batch has an `import_batch_refresh` row for it.
- `import_matches` is the company's saved import choices, one row for each name. `headers` is the file layout a set fits, in order. `mappings` says which field each column goes to, which column holds the old number, and which Hum value each file value becomes; `null` there leaves the record out. `split` is the column that tells kinds of record apart, if there is one. It holds values from imported files, and no credential.
- `import_proposal_set` is one answer from the AI about an import's files. `files` has one entry a file, in order: its `sha256`, the `system` it looks like it came from, and every sheet asked about, with its `header_row`, its number of `rows`, the proposed `kinds` and `split`, the kinds a person had `confirmed` before asking, if any, and the columns that were sent, with the proposed `fields` and `values`, what a listed word may mean for a field. A sheet's `parents` names the column that shows each asset's parent. `types` has the proposed rules for asset types: an equipment word from Hum's own list and the number of a starter type. A rule a person typed that says the same as one offered for that sheet is `accepted` in `import_proposal_decision`. `kinds` and `fields` are `{ "values", "reason" }` and `system` is `{ "name", "reason" }`, or `null` when nothing was proposed. A `reason` is the AI's own words and is in no other table. `split` has none: Hum finds it itself, and `split_found` says so. Hum shows a kept answer's split as the file has it now, and records decisions on that one. An id is a place: `f1s2c3` is the third column of the first file's second sheet. A `heading` is Hum's own word for a heading that was sent. `profile_id` and `profile_label` name the AI destination, `sent_digest` is a checksum of what it was sent, and `request_digest` one of the files and choices asked about. No cell, file name or sheet name is in it.
- `import_proposal_decision` is what an import (`batch_id`) did with one proposal of a set (`set_id`): `accepted`, `edited` or `rejected`, with what was `proposed`, what was `used` and the number of rows it applies to. `about` is `kinds`, `split`, `field`, `value`, `type` or `parents`. The `target` of a value is its place, such as `f1s2c3v4`, and of a type rule its sheet and word, such as `f1s2:pump`. A hierarchy counts every row it was proposed for, one whose parent the person cleared too, and with all of them cleared it is `rejected`. A type or a word that is the company's own shows as `other`. `created_by` decided it. A proposal the import screen no longer shows for a file has none. Files with the same bytes are told apart by the place in the set that the import screen sends for each file it brings in, which Hum takes as it is sent. The set keeps no file name, so when an import brings one of them in without saying its place, none of them has a decision. It stays when the import is undone.
- `approval_rule` is a site's approval rules, in the order of `position`; `approval_rules_on` in `site` says whether the site uses them. A removed rule keeps the `position` it had, so a rule still in the list can have the same one.
- `pm_coverage_exception` is why a machine is left with no PM or route stop: the `reason`, who gave it by their name then (`reason_by_name`) and when (`reason_at`). A withdrawn one has `deleted_at`. At most one per asset has none.
- `first_week_list` is the first Admin's setup list, one row for a company set up since Hum had it. `done` holds the first time each step was really done, by the moment the package holds, as `{at, by_name, record_id}`. It is the one column that can say more than the install's own row: Hum notes a step when the Admin next reads the list, and the package holds the ones not noted yet too, because the sign-in sessions that tell a phone's close from the web's aren't in it. Making the package changes nothing in the install, so the list's own entries in `audit_entry` can say less.
- `work_order_approval` has one row for each time a rule asked someone about a work order, with the rule's name and approvers as they were then. A `waiting` one holds the first start of its work order, unless the work is an Emergency. An `ended` one says why in `end_cause`. `started_event_id` is the `work_order_event` of the first start, when work started before a decision. `asked_order` is the order they were asked in: the highest on a work order is its latest. `resubmitted_from` is the rejected one it was submitted again from. `matched` is what the rule asked for and what the work was then; its `asked_again` has the facts whose change crossed a rule after someone had decided, each before and after that edit.
- `work_order_approval_decision` has one row for each approval someone approved or rejected: who (`created_by`), when, the `reason` of a rejection, and the rule and estimated cost at that moment. `decided_on` is what the work was then. `work_order_approval_told` is who Hum had told of a rejection, and when: a start they made after that can't count as one made before they knew.
- Webhook history covers the 30-day log. `webhook_delivery` holds `id`, `webhook_id`, `event_id` (null for a test), `created_at`, `attempts`, `state`, `skipped` and `stopped_by`. A waiting or retry state describes the moment of export. `webhook_try` holds `delivery_id`, `attempt`, `tried_at`, `manual`, `outcome`, `status`, `person_id` and `refusal`. The package omits claims, leases, retry times, install identities, and whether an automation rule asked for a delivery: the rule’s run says so in `did`.
- `machine_feed` is what one integration sends from machines at a site. `state` is `testing`, `on`, `off` or `restored`. `machine_signal` is each signal with what it means now, and `approved` is the `mapping` an Admin turned on. `machine_mapping` keeps every mapping a signal has had. `machine_event` is each event that reached a turned-on feed, as it came in `sent`, with `observed_at`, `received_at`, its `result` and `reason`, and the mapping it was read with. `machine_event_repeat` counts how often one came again. Its key is its integration’s, so it is withheld with `agent_key`.
- `automation_rule` is a site's automation rules, run in the order of `position`: when `event` happens and all of `conditions` match, Hum takes `actions`. `state` is how the rule was last left and `switch_id` is new at each switch-on, and at each edit of its `event`, `conditions` or `actions` while it is on. `state_seq` is the number, from the same count as `sync_seq`, given when it was added or last switched on. If that isn't above the highest `last_seq` in `sync_era`, the rule was off since a restore, whatever `state` says. A removed rule keeps the `position` it had, so a rule still in the list can have the same one. Its runs, notices and audit entries stay.
- `automation_rule_draft_decision` is what a person decided about a rule AI drafted from their words: `accepted`, `edited` or `rejected`, the parts they changed in `edited`, and the rule it made in `rule_id`, which may have changed or been removed since. The `drafted_…` columns hold what was drafted and `unsettled` what the draft left open. Neither the words typed nor the provider's answer is kept.
- `automation_rule_run` is each time a rule ran: the rule and its `rule_version`, the `hum_event` that started it, that event's record (for a confirmed meter reading, the reading's asset), and in `did` what each action did. For a webhook call, `skipped` is null while nothing stopped it, or says why it wasn’t called. `restore` is the exception: Hum doesn’t know if the call was sent before a restore, and didn’t send it after. A raise a confirmed reading started has that reading in `did` as `reading_id`. An empty `did` is a run that found nothing to do. The rule's name and its author's, as they were then, are in the run's `audit_entry`.
- `caused_by_rule`, in `audit_entry` and `hum_event`, is the `automation_rule` behind a change or an event, also for the steps Hum took inside it. Null means no rule was.
- `rules_on` in `hum_event` holds the `switch_id` of every rule that was on for the event when it was written, so a rule switched on later never runs for it. One edited since runs as it was then: its last `audit_entry` with that `switch_id` has it. `facts` is what conditions are judged on, as it was at that moment: the `record`, its `asset`, and `places`, its location with every one above. Null means nothing was kept, as for events from before Hum had automation rules.
- A `meter_reading` with `source` `api` was sent by an agent or integration. `created_by` is that program, whose name is in `person` and kind in `agent`, even when a person confirmed the reading. A confirmed reading has the `id` of its `agent_proposal`, which says who decided. In `agent_proposal`, `returned_as` is a code for why a confirmed reading went back to waiting.
- A `comment` an agent or integration wrote is that program's: `created_by`, and `author_name` in `comment_version`, are the program's, even when a person confirmed it or changed its words. A version with the `id` of an `agent_proposal` was confirmed: the proposal says who decided, and `edited` in `decision.outcomes` that they changed the words. One without has the grant it was written under in `audit_entry.grant_actions`; a withdrawal needs neither. In `agent_proposal`, `comment_id` is the comment an edit changes, empty for a new comment, and `confirm_reached_at` is when a person's confirm of an edit reached Hum, which must be within 15 minutes of the comment. It is empty for every other proposal. Nobody decided an edit that is `closed`: its `decided_by` is the program, and `closed_as` says why.
- A `request` an agent or integration raised has that program as `created_by`, even when a person confirmed it. A confirmed one has the `id` of its `agent_proposal`, whose `kind` is `request_create`, whose `request_id` is the request, and whose `decided_by` is the person. One sent under a grant has no proposal: its `audit_entry` has `sendAppRequest` in `grant_actions`.
- `sync_era` is where each earlier restore happened: `last_seq` is the last `sync_seq` Hum had given out by then. Two rows with the same `sync_txid` come from one transaction only when the same number of `last_seq` are below the `sync_seq` of each. The file is empty for an install that was never restored.
- `restore_off` is what an earlier restore brought back switched off: an agent, an invitation, a password, a site's mail or a site's AI. `settled_at` says when someone switched it on again. `kept` is the settings to fill in, without the password or key, or when the restore made the agent read-only.

The CSV copies are for people. Their headings are field names. A cell that Excel could run as a formula has a `'` in front, and a cell is cut at 32,000 characters. In `work-orders.csv`, a `title` or `description` that is still the words of a program's request ends with its name, such as `Bearing hot at the outfeed · by Integration Line gateway`; the cut never takes the name. The exact values are in `records/`, with nothing added.

## What is never in it

Passwords, keys, secrets and sign-in sessions, in a record or in a copy of one.

- **Kinds left out:** `webhook_secret`, `webhook_command`, `webhook_event`, `auth_session`, `sync_epoch`, `push_device`, `push_wake`, `mail_queue`, `hum_event_reader`, `hum_event_read`, `api_request`, `api_page`, `import_proposal_claim`, `full_export`, `full_export_part`, `restore_completion`, `machine_test` and `schema_migration`. `about.json` says why for each. `sync_epoch` is the install's identity, and the key behind its requesters' links. Its `base_seq` is the last change a phone downloads only once. A restored install gets its own; this one's is kept in `sync_era`, unless it is 0. `api_request` is receipts for calls made with a key, deleted after 24 hours. They hold saved answers, so the whole table stays out; what each call changed is in the records and the audit trail. `api_page` is the order of a list a key is paging through, deleted after an hour. Their `content_hash` and `list_hash` are checksums of a request and of a list, not credentials. `machine_test` is tests of a machine feed, kept apart for 7 days.
- **Columns withheld:** listed under `records.<type>.withheld`. The settings around them stay: a mail service's host, port, username and sender; a site's AI mode and provider; a webhook's name, events and account; each agent, its grants, and its keys without their hash.
- **Copies.** `audit_entry`, `sync_change`, `sync_conflict`, `hum_event` and every other JSON value are written through the same list. A withheld column reads `[redacted]` at any depth, even in an entry written before Hum knew it was secret. The rest of the value is exact.
- **Events.** `hum_event` is whole, with `made_at` and with `changes`, each record's values before and after. Only who has read each event is left out.
- **Sign-in sessions in the audit trail.** Their entries stay, with who, when, from what and what happened. `before_value` and `after_value` are emptied. The same goes for the other kinds left out, except `full_export` and `restore_completion`.
- **A failed sign-in** keeps the email only when it is a person's. Someone may have typed their password there.

A new table or column stops the tests, and the export itself, until `full-export-records.ts` says which side it is on. The pull request that adds a kind adds it here and to restore.

## For restore (#1487)

1. `checkRestore` checks the format, release, migration names, inventory, counts, sizes and checksums. It refuses unknown migrations. Checksums detect damage. They cannot prove who made the ZIP.
2. Give `loadRestore` that successful check, an idle dedicated database owner connection, a new restore UUID, and a company Admin from the preview with a new password hash. The owner must be separate from the app. The install must be empty and fully migrated. Its registered event readers (`hum_event_reader`) are the one exception: Hum keeps them, and gives them no restored event.
3. One transaction sets the original schema aside as `hum_before_restore`, inaccessible to the app. It runs the server's migration files named in the package, replays verified rows and files, validates relationships and applies the remaining migrations. It compares grants and a fresh full schema before replay, even for older packages, and checks again before commit. See the [trigger review](restore-trigger-review.md). A later import finds a record by its old number in `import_batch_row`, so load the imports too. Keep `import_batch_kept`, the only record of what Undo kept and why. Ordinary triggers stay off during replay so add-only rows keep their authors and a removed asset can still name a removed location. Load every `sync_era` boundary to distinguish repeated transaction IDs. Rebuild file parts using each part’s size and checksum. Whose words a work order holds is worked out from other records each time it is read, so the requests, programs, proposals and audit entries they come from are kept as they are. A program that comes back switched off keeps its name and kind.
4. Only the chosen Admin has a password. Invitations, reset links, sessions, mail that had a password, agents with a live key and their keys come back off. An agent with no live key stays as it was, and so does mail that needs no password. A site using its own AI key or agent comes back off, and remembers which of the two it used. A site on Hum’s AI, a local model or Off stays that way, but Hum sends nothing to a local model that had a token until an Admin sets it up again. Hum removes unused saved keys and agent credentials too. Each feature keeps its saved switch. A site without AI settings gets none, so it follows the Hum it goes into: on for Hum Cloud, off for self-hosted. Every webhook comes back off with no address, because either part of one can hold a token. An Admin enters the address again, then switches it on, which issues its only signing secret. An account made only for a webhook has no key, so it is not made read-only and has no row of its own on the list of what is left. The webhook counts there until it is switched on or removed. A machine feed that was on comes back `Off since the restore` and saves nothing until an Admin turns it on. Its integration needs a new key too. Request links use the new identity. Preparing and ready audit downloads expire. Failed ones stay failed. Old events stay dispatched and interrupted jobs stop. An email that was still queued reads Not sent. One that was being sent (`outcome` `sent`) becomes `failed` with `failure_reason` `interrupted` and `may_have_left` true, because it may have arrived. No other email changes, and Hum sends none of them again.
   Every `automation_rule` is loaded as it was left, and is off: the new `base_seq` is at or above its `state_seq`. An Admin switches each one on again in its site’s list. It has no row in `restore_off`. No event from before the restore starts a rule.
   `restore_off` gets a row for each thing left off that someone can switch on again, and for a local model in use that had a token. That site stays on its local model, with AI unavailable. The saved setting decides that, not this row. It is filled after the remaining migrations, from what the loader read, so a package made before 0200 gets the same rows. A row still unsettled in the package stays unsettled.
5. Hum records the restoring Admin as the person who ran the restore. Hum adds one audit entry and an owner-written `restore_completion` receipt. The receipt’s `records` and `files` are what came in, and `closed_at` is when an Admin closed the list of what is left. It also records the package maxima before later migrations. `restored_audit_id` is the highest audit ID. `restored_sync_seq` is the greater of every row’s `sync_seq` and every `sync_era.last_seq`. Neither includes the new audit entry or boundary. Hum resets sequences, `work_order_approval_asked_order` included, before those migrations can write and again after settlement. Undo stays unavailable if the import was made at or before `undo_cutoff` or its sequence is at or below `restored_sync_seq` or `sync_epoch.base_seq`. The sequence covers a source clock that ran ahead. A database backup restored with a new sync identity has no receipt, and its `base_seq` makes earlier imports unavailable too. After the final schema check Hum rotates `sync_epoch` once. The last sequence issued becomes both the phone baseline and one new era boundary. Hum keeps earlier boundaries even across unused numbers. The restore audit entry uses reserved transaction ID zero, alone in its era, so it cannot join another write.

A company-level Admin reads what is left at `GET /api/full-exports/restored` and closes that list at `POST /api/full-exports/restored/close`. Closing it switches nothing on. The list’s `sites.mail` and `sites.ai` hold the ids of the sites that `remaining.mail` and `remaining.ai` count, by site code. `sites.automations` holds those with the automation rules that `remaining.automations` counts. A person or agent counts once, and only while the People page of a live site lists them for a company-level Admin. Anyone else left off is omitted, and counts again if they are given a role or their site comes back. `GET /api/sites/:siteId/off-since-restore` tells a site's Admin which agents, people and settings on its screens are off because of the restore. No agent's key can use any of the three. Hum settles each one where it is switched on again: a new key for an agent, a new link for an invitation, a password the person sets, saved mail settings, or AI switched to a provider that passes its check or to Hum’s AI. Switching one AI feature, or switching AI off, settles nothing. A new key also ends the read-only the restore set, unless an Admin chose read-only.

After restore, reconnect mail, issue new keys and send new invitations as needed. Set up your own AI provider or agent again before switching it on. A local model needs a matching server on this install. One that had a token stays unavailable until provider setup passes its check, with a new token or, if the server no longer requires one, without. Nothing the restore brings back is sent or decided for you:

- A restore tells nobody about what was already so when it ran, on mail that stayed on as well. The restore stops what was waiting to go out. The sweeps leave the rest alone (`apps/server/src/since-restore.ts`): they compare each record with its audit entries after the restore's own.
  - **Due work:** an order already due stays quiet for the shift the restore fell in, or the one that ended last. A new lead, day or shift, or reopening it, tells people at once. The next shift tells them as usual.
  - **PMs:** a PM already due gets its work order, with no event for making it. So its crew gets no "Assigned to you" or "Parts short", and no daily summary names it. No summary names an order made before the restore either.
  - **Stock:** a part already below its minimum, or taken below it by one of those PM work orders, gets its alert record, with no notification until it recovers and falls again.
- Approvals come back as they were: waiting, decided or ended. An export from before Hum could ask for approvals gets the same check as an upgrade, in the restore itself. Open work a rule applied to, and still matches, waits for approval before anyone can start it, and work already started carries on. The log of the process that restored says how many wait and names any whose history doesn't show enough. Unlike an upgrade, no summary is sent. Approvers find the work under Approvals.
- Webhook deliveries from before the restore stay as history. The log shows only what this install made, so nobody can send an old one again. A call from an automation rule that has no try in the package isn’t made. It may have been sent just before the export, with its answer not yet written down, so Hum doesn’t say it wasn’t called. The webhook worker’s first pass corrects the rule’s run to say `Hum couldn’t confirm the call to Line board. Hum won’t retry it automatically.`, as an audit entry of its own, and the entry that said it was queued stays. A run that already said why its webhook wasn’t called keeps that reason, and a call that had been tried keeps its run as it was. Hum starts collecting events for webhooks at the first new one that a webhook wants.
- Resume report schedules that were due at restore. Future and already-paused schedules keep their dates or pause reason.
- Review pending late entries and agent proposals again. Hum cancels decisions still awaiting finalization, including those inside Undo time. A program's edit of its own comment can then be confirmed only within 15 minutes of the comment.
- Hum skips the PM interval AI check or retry due at restore. No switch is needed. Future retries and later completed cycles follow the usual schedule.

### What a restore changes

Every other value in the restored database is the package's own, stamps and sync versions included. `now` is a time during the restore. A column under *Loaded* never reaches the database as the package had it. *Settled* runs after the remaining migrations, and *Added* writes whole rows. An older package also gets what those migrations add or fill in. `apps/server/test/restore-states.test.ts` and `restore-load.test.ts` fail when this table and the code differ.

<!-- restore-changes -->
| Step | Column | When | Becomes |
| --- | --- | --- | --- |
| Loaded | `login.password_hash`, `login.link_hash` | always; not in the package | null |
| Loaded | `login.link_kind`, `login.link_expires_at`, `login.link_emailed_at` | always | null |
| Loaded | `request.token_hash` | always; not in the package | the hash of the request's link under the new `sync_epoch.id` |
| Loaded | `request.device_hash`, `request.ip_hash` | always; not in the package | random, each row its own |
| Loaded | `agent_key.key_hash` | always; not in the package | random, each row its own |
| Loaded | `site_mail_setting.password_ciphertext` | always; not in the package | null |
| Loaded | `site_mail_setting.host`, `site_mail_setting.port`, `site_mail_setting.security`, `site_mail_setting.username`, `site_mail_setting.password_generation`, `site_mail_setting.from_name`, `site_mail_setting.from_address` | `username` is set | null |
| Loaded | `site_mail_setting.deleted_at` | `username` is set and `deleted_at` is null | now |
| Loaded | `site_ai_setting.secret`, `site_ai_setting.secret_last4` | always; not in the package | null |
| Loaded | `site_ai_setting.mode` | `own_key` or `own_agent` | `off` |
| Loaded | `site_ai_setting.resume_mode` | `mode` is `own_key` or `own_agent` | the package's `mode` |
| Loaded | `site_ai_setting.slot_mode`, `site_ai_setting.profile_id`, `site_ai_setting.profile_label`, `site_ai_setting.secret_replaced_at` | `slot_mode` is `own_key` or `own_agent` | null |
| Loaded | `audit_export.content` | always; not in the package | null |
| Loaded | `webhook.address`, `webhook.address_host` | always; not in the package | null |
| Loaded | `webhook.off_reason` | `deleted_at` is null | `restore` |
| Loaded | `webhook.off_since` | the same | now |
| Loaded | `machine_feed.state` | `on` | `restored` |
| Loaded | `machine_feed.state_since` | `state` is `on` | now |
| Loaded | `machine_feed.state_by` | the same | null |
| Loaded | `webhook_delivery.state` | `waiting` or `retry` | `skipped` |
| Loaded | `webhook_delivery.skipped` | the same | `off` |
| Loaded | `webhook_delivery.stopped_by` | the same | `restore` |
| Loaded | `webhook_delivery.test_epoch` | `event_id` is null; not in the package | an all-zero UUID |
| Loaded | `webhook_delivery.by_rule`, `webhook_delivery.rule_runs` | always; not in the package | `false` and an empty list |
| Settled | `webhook_delivery.rule_runs` | `state` is `skipped` or `failed`, `attempts` is 0, and a run of its event still says in `did` that it called this webhook | those runs, until the webhook worker corrects them |
| Settled | `login.password_hash` | the chosen Admin's live login | the new password's hash |
| Settled | `login.failures_cleared_at` | the chosen Admin's live login is locked | now |
| Settled | `login.failures_cleared_reason` | the same | `new_password` |
| Settled | `agent.read_only_at` | null, and the agent has a key that is neither revoked nor deleted | now |
| Settled | `agent.read_only_by` | the same | the chosen Admin |
| Settled | `agent_key.revoked_at` | null | now |
| Settled | `agent_key.revoked_by` | `revoked_at` is null | the chosen Admin |
| Settled | `hum_event.dispatched_at` | null | now |
| Settled | `mail_delivery.outcome` | null, or `sent` | `not_sent`, or `failed` if it was `sent` |
| Settled | `mail_delivery.failure_reason` | `outcome` is `sent` | `interrupted` |
| Settled | `mail_delivery.may_have_left` | the same | true |
| Settled | `audit_export.state` | `preparing` | `ready` |
| Settled | `audit_export.finished_at` | `preparing`, and null | now |
| Settled | `audit_export.expires_at` | `preparing`, or `ready` and still to expire | now, or the package's value if earlier |
| Settled | `report_export.state` | `preparing` | `cancelled` |
| Settled | `report_export.finished_at` | `state` is `preparing` | now |
| Settled | `time_sheet_export.state` | `preparing` or `counting` | `failed` |
| Settled | `time_sheet_export.finished_at` | the same | now |
| Settled | `report_run.state` | `running` | `cancelled` |
| Settled | `report_run.finished_at` | `state` is `running` | now |
| Settled | `report_schedule.paused` | not deleted, and `next_run_at` is not after now | `person` |
| Settled | `report_schedule.next_run_at` | the same | null |
| Settled | `closeout_draft.state` | `drafting` | `failed` |
| Settled | `closeout_draft.failed_reason` | `state` is `drafting` | `unreachable` |
| Settled | `agent_proposal.pending`, `agent_proposal.decided_by`, `agent_proposal.decided_at`, `agent_proposal.decision`, `agent_proposal.decision_reason`, `agent_proposal.undo_until`, `agent_proposal.undo_held_until`, `agent_proposal.confirm_reached_at` | `pending` is set | null |
| Settled | `sync_conflict.status` | `route` is `review_queue` and `undo_until` is set | `open` |
| Settled | `sync_conflict.resolution`, `sync_conflict.resolved_value`, `sync_conflict.resolved_by`, `sync_conflict.resolved_at`, `sync_conflict.resolved_change_id`, `sync_conflict.reject_reason`, `sync_conflict.undo_until`, `sync_conflict.undo_held_until` | the same | null |
| Settled | `pm_interval_look.cycle_index` | the PM's interval check is due | the PM's last completed cycle |
| Settled | `pm_interval_look.retry_at` | the same | null |
| Settled | `pm_interval_look.tries` | the same, and `cycle_index` was another cycle | 1 |
| Settled | `pm_interval_look.looked_at` | the same, and `cycle_index` was another cycle | now |
| Settled | `restore_off.kept` | an unsettled `agent`, `mail` or `ai` row for something this restore adds a row for | what this restore keeps for it |
| Added | `pm_interval_look` | one for each PM whose check is due and that has no row | `tries` 1, `retry_at` null, `looked_at` now |
| Added | `webhook_event` | one for each event in `webhook_delivery`; the package never holds this table | nobody subscribed, an all-zero `epoch`, and the earliest delivery's `created_at` as `captured_at` |
| Added | `restore_off` | one for each agent with a key that is neither revoked nor deleted, open invitation, other person with a live login, no invitation and access that has not ended, mail setting with a username, and AI setting in use that had a key or token (`mode` = `slot_mode`, and `slot_mode` is `own_key` or `own_agent`, or `secret_replaced_at` is set). The package's rows go first when they are settled, `password`, or the chosen Admin's | `settled_at` null |
| Added | `work_order_approval` | one for each open work order an approval rule applied to that nobody was ever asked about, and that hasn't started; only for work from before Hum could ask | `waiting`, asked by `system:approval-upgrade`, each with its own audit entry |
| Added | `audit_entry` | one | `action` `restore`, `table_name` `restore_completion`, `sync_txid` 0 |
| Added | `sync_era` | one | the last `sync_seq` given out |
| Added | `restore_completion` | one; the package never holds this table | the receipt in step 5 |
| Added | `sync_epoch` | one; the package never holds this table | a new `id`; `base_seq` as in step 5 |
<!-- /restore-changes -->

The other kinds left out of a package (above) come back empty, except `schema_migration`, which lists this server's migrations.

This is a server library. The upload store is available. The isolated process, first-run screens and phone recovery are separate work.

### For the owner process

Claim the upload and record the job in one READ COMMITTED transaction. Give `checkRestore` a `claimedUploadSource(ownerPool, claimId)` with a separate connection available to read parts.

In `beforeCommit(client)`, await `finishClaimedUpload(client, claimId)` and update the job outside `public`. Use that same owner connection and transaction. Replay, migration, validation, settlement, sequence repair, the password, audit entry and receipt are complete but uncommitted. Deleting the claimed upload, expiring other browsers’ uploads and updating the job commit or roll back with them. An ended claim must fail the restore. A throw rolls everything back. Do not change public records or structure, rotate the identity, end the transaction, send anything or wait on this transaction from another connection.

- On success, show the record and file counts. On `busy`, clear competing writes and retry. On `not_clean`, stop. Fix migration, owner or grant refusals before retrying.
- For `admin_not_eligible`, choose an eligible Admin again. For a reader refusal or `invalid_data`, check the package and inputs. Show safe reasons only.
- Treat an abort as cancelled. For other throws, discard the connection and handle the infrastructure failure without exposing error details.
- On `RestoreCommitUnknown` or restart, use `restoreCompleted` on a fresh idle owner connection with the same restore UUID. True means finished. Retry only after false. If the lookup fails, repeat the lookup.
- After rollback, call `releaseClaimedUpload(ownerPool, claimId)` outside the transaction. It waits for the restore. On `released`, the browser can reclaim the same file for 24 hours. On `gone`, check the receipt. A newer claim can also make an older claim disappear.

## Limits and room

A package is kept 7 days, in the database, then deleted. It isn't in the package made after it. A build that fails or is interrupted leaves nothing behind. Until a file goes, it takes its own size in the database and in a `pg_dump` of it; add `--exclude-table-data=full_export_part` to leave it out.

A build reads in one long transaction. It blocks nobody, but PostgreSQL can't reuse the room of rows changed meanwhile until it ends. A restart of the server ends a build as failed.

Measured on the large invented plant (`apps/server/test/import-fixtures/generate.ts`: 50,000 work orders, each with its audit entry) with `node apps/server/test/full-export-volume.ts`, on 26 December 2026. A cloud container with 4 cores and 16 GB ran both Hum and PostgreSQL. `unzip` then unpacked each package, and every file matched its checksum.

| Photos | Package | Time to build | Memory added | Files checked |
| --- | --- | --- | --- | --- |
| 500 of 400 KB | 197 MB | 8.7 s | 206 MB | 660 |
| 12,000 of 400 KB | 4,589 MB | 82.7 s | 302 MB | 12,160 |

Not measured: a package over 5 GB, a plant with years of audit trail, a slow disk, or Hum's own load during a build of this size.
