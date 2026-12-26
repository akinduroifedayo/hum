# Round 7: main with undoing an import (#1624) merged in

PR head `48be37ed9c09c440c57ae23588395aff4131b50a`, main `9269127379144d3cf212281c9d88b9df0dc44c90`. Round 6 below describes `9b478bc5` against main `22359053`, and its images are from there.

| | |
| --- | --- |
| `2bfb0ac2`, `e1c453e0` | A stored comment's own type, `StoredValues`, in place of a cast; tests read answers with the app's parsers |
| `36de1ebb` | The restore test's fix, below |
| `662ad422` | Merge of main, parents `36de1ebb` and `92691273`. No conflicts. In the 12 files both sides changed, main's lines are all there and nothing else moved |
| `48be37ed` | Three tests, below |

`git diff origin/main...HEAD` and `git diff origin/main HEAD` are the same.

**Nothing visible changed.** Since `9b478bc5`, `apps/web/src` changes only in the import screens, the asset page, its Activity, and one sentence in Review. No existing words changed, and the API reference's files are the same. So no image was retaken.

## The restore test

CI's newer `pg_restore` sends `SET transaction_timeout = 0`, which PostgreSQL 16 doesn't know. The test writes the whole restore to a file, drops that one line and loads the rest with `ON_ERROR_STOP`. It is still a real `pg_dump -Fc` loaded into a new, empty database, and any other error stops it. Now it also holds an undone import, so `import_batch_kept` has rows and both `hum_undone_link` triggers are compared. No newer client was run here: only CI has one.

## #1624 beside #1473

- **A write Hum tries again.** The first try is one transaction and is rolled back whole. New test: a post, an edit, a withdrawal and two proposals each fail as they save their answer, then run again; each is made, told and answered once. With the second run taken out, it fails (`retry-removed.log`). A comment can't reach that error by itself today: it names only a work order, which never leaves its site.
- **`hum_undone_link`** reads only asset and location links. A comment on a work order has none, so proposals, confirms and direct comments pass. Main's test covers a person's comment on an asset that was taken away.
- **Undo and a waiting comment.** The work order it sits on is a dependent, so the undo is blocked. Read from `import-undo.ts`, not run together.
- **Order.** `comments-from-keys-order-1473.test.ts` now also runs `0169` after `0173`: same schema, same rows.
- **Export.** `docs/full-export.md` and its tests hold both changes.

No bug was found in #1473.

## Sync model

`check.mjs --touches origin/main` lists `comments.ts` and `sync/comments.ts`. #1473's own changes to them are as in round 6. From #1624, `sync.ts` changes only updates to an asset or location an undo removed, `sync/assets.ts` sends an undone asset as deleted, and `comments.ts` hides an undone asset's comments. #1473 uses none of those steps: its comments sit on work orders and never come in by sync. No modelled step changed, so the model was neither changed nor run.

## Checks at `48be37ed`

| | Tests | Exit |
| --- | --- | --- |
| Server, 38 files | 756 pass, 0 fail | 0 |
| Database, 9 files | 87 pass, 0 fail | 0 |
| Web, 16 files | 273 pass, 0 fail | 0 |
| Session, 7 files | 116 pass, 0 fail | 0 |
| Phone, 18 files | 494 pass, 0 fail | 0 |
| `api-docs.test.mjs` | 13 pass, 0 fail | 0 |
| Lint, typecheck, build, i18n, API reference build (no change) and check | | 0 each |

Logs are in `logs-7/`. The full suite is left to CI.

## Seen on main, not fixed

- A person's comment on an asset that races an undo is refused by the database as `comment_record_missing`, which no server code turns into an answer. Read from the code, not run.

# Round 6: export, restore, permissions, and #1473 on main

Final head `9b478bc5645fbb586335806350037f001fbca250`. The base for all evidence here is main `22359053604535e504e3f15d10bcb2d2ab6f5059`, not `97ce252b`: #1472 landed on main as `65abb6254fcb41590b85ba7d317d5c0b90f34613`, and main then moved once more (#1627).

- `contract-1473.md`: the contract for #1474, #1475 and #1525, at this head. Section 7 is new: export and restore.
- `device-plan-1473.md` and `device-seed-1473.mjs`: the device plan, not run on a device. Its seed script was run once against the final head, every step.
- `pr-body-1473.md`: text for the PR.
- `logs-6/`: raw logs. `logs-6/run-6.txt` is what the browser script read, `logs-6/package-lines.txt` the export package's lines.

## Commits since `236f31e`

| | |
| --- | --- |
| `af845ba5` | Merge of `97ce252b15e3457a838c56fb16b3f90e7bd8cd72`, parents `236f31e6` and `97ce252b`. No conflicts |
| `78a16ace` | Export, restore and combined permission tests, one bullet in `docs/full-export.md`, and the order test without its recursive delete |
| `33d94757` | Merge of main `65abb625`, parents `78a16ace` and `65abb625`, with `-s ours`. #1472 landed as a squash, so a plain merge conflicted in 30 files with itself. Main's tree is the same object as `97ce252b`'s, which was already merged, so no file changes |
| `c0f749e7` | Fix 1 below |
| `a1b2dca5` | Merge of main `22359053`, parents `c0f749e7` and `22359053`. #1627 changes three sample-data files, none of them #1473's |
| `9b478bc5` | Fix 2 below |

`git diff origin/main...HEAD` and `git diff origin/main HEAD` are the same. `0172` and `0195` are byte-identical to main. No migration needed an edit, `0173` included.

## Bugs found and fixed

1. **A reading's confirm sent `mentions: []`.** #1473's `ProposalBlock` added the key for every kind. Hum ignored it, but #1472's own test for the warning failed on the merged head. Now only a comment sends it. Red: `t-web-red.log`.
2. **On a narrow screen, who an edit tells sat beside its label, and at 200% zoom on top of it.** Now it's under the label, as for a new comment. Red: `tells-red.log`.

## The reading warning

It still follows each keystroke, with no wait. #1472's test passes on the merged head. In the browser, each key was typed about 40 ms after the last and the page read in the next frame, 5 to 20 ms later: `1254` shows its warning at once, `1212` has none at once, at both sizes. Images `57` and `57b`, and every keystroke in `run-6.txt`.

## Full export

`apps/server/test/full-export.test.ts`, 5 new tests on a real package read back. Attribution, every proposal state, both audit halves and the credentials are exact, joined only from what's in the package. No #1473 column needs an entry in `EXPORT_RECORDS`, `LEFT_OUT` or `NOT_CREDENTIALS`; `full-export-records.test.ts` passes. A comment edit that closed after its confirm keeps no confirmer on its row: only the audit trail says who.

## Restore

`apps/server/test/restored-comments-1473.test.ts`, 6 tests with real `pg_dump` and `pg_restore` into a new, empty database. It is its own file because it needs the server's code, which `packages/db` can't import. Rows are equal, every check of `0173` loads, and the trail, a confirm still in Undo, the 15 minutes and a late withdrawal behave as the brief asks.

`0173` has two functions that call others by bare name, `hum_comment_program_scope` and `hum_comment_version_rules`. Both run only as triggers, and `pg_restore` makes triggers after the rows, so neither runs during a load. Its checks call no function. A `--data-only` load with triggers on would run them, as it would every Hum trigger; the README's steps don't do that.

## Combined permissions

`apps/server/test/key-permissions-1473.test.ts`, 27 tests over HTTP and MCP on PostgreSQL, from a table whose answers come from the role table and the spec. Three deliberate faults were each caught. No bug found. Worth knowing:

- No built-in role records readings but can't comment, so "readings only" is reached only through the header or a grant. An Admin can comment but not record readings, so an Admin's queue counts only comments.
- Where a program has no role, a comment call answers 404 `not_found` and a reading 403 `role_refused` (#1472's).
- A confirm's answer doesn't depend on `X-Hum-Agent-Writes`; only what is listed and opened does.

## Sync model

`check.mjs --touches origin/main` lists `apps/server/src/comments.ts` and `apps/server/src/sync/comments.ts` (`touches.txt`). Compared again with the model:

- `HumAppliesEdit`, for a phone's own comment, is the same step: one insert under the phone's ID, the same receipt, the same answer to a repeat. A program's comment never comes in by sync.
- `sync/comments.ts` adds the program's name, kind and confirmer to a pulled row. Which rows a phone pulls, and when, is unchanged.
- `hum_comment_version_rules` is on the model's own list of checks that no model holds.
- What main brought to covered files since the last comparison (`access.ts`, `meters.ts`, `sync/pms.ts`) touches no step #1473 uses.

No modelled step changed, so the model was neither changed nor run.

## On screen

Two servers from two clean clones: base `22359053` and head `9b478bc5`, same invented data, one integration and one agent key. Hum's `/health` has no version, so `servers.txt` ties each running process to its folder's commit; the head also reports it itself, in the export's `about.json`. `before` is the base, `after` the head. Each image is at 1440 (`-desktop`) and 390, and the pages #1473 changes also at 200% zoom (`-200`). Every image was opened.

| | |
| --- | --- |
| `48` | The queue. The base refuses a comment call, so it has none |
| `49` | A work order's comments |
| `50` | The grants screen |
| `51a`, `51` | The audit trail and one entry. A person's comment is 2 lines and `Unknown record` on the base, 1 line with its words here |
| `52`, `53` | The API reference's Comments part, and the new call |
| `54` | A waiting comment with a mention and its `Tells` row |
| `55` | A comment edit |
| `56a`, `56` | A confirm sent back: the notice, then the proposal with its reason |
| `57`, `57b` | The reading warning, and none |
| `58a` to `58c` | Keyboard only: on Confirm, on Undo, after Undo |
| `59a` to `59d` | A comment, its editing, an edit and the thread at 200% zoom |
| `60` | Full export with a finished package |

The base's raw answer to a key's comment: `403 {"error":"not_yet_for_agents","reason":"Not yet for agents.","message":"Not yet for agents."}`. Its MCP has no tool to write one. The head answers 202 and has three.

- **Sideways scroll:** none at 1440, 390 or 1440 at 200%. At 390 and 200% (195 px) only the API reference scrolls, to 238 px, the same as on the base. The app's header is also tall and cut there, as on the base.
- **Keyboard:** Confirm and Undo both work with Tab and Enter, and each stop shows a ring. After Confirm, focus is on the next proposal's row, or `Inbox` at 390. After Undo at 1440 it falls to the page, and at 390 it goes to the heading. The base does the same with a reading, so #1473 didn't cause it.
- **Console:** no errors but two. Before sign-in, 401 on `/api/session`. After Undo, 409 on `undo-hold`. The base has both.

## Checks

| | Tests | Exit |
| --- | --- | --- |
| Web, 80 files, at `9b478bc5` | 1951 pass, 0 fail | 0 |
| Server, 33 files | 593 pass, 0 fail | 0 |
| Database, 8 files | 74 pass, 0 fail | 0 |
| Session, 9 files | 166 pass, 0 fail | 0 |
| Phone, 17 files | 323 pass, 0 fail | 0 |
| `api-docs.test.mjs` | 13 pass, 0 fail | 0 |
| `agents-fixture.test.ts`, which #1627 reaches | 5 pass, 0 fail | 0 |
| Lint, typecheck, build, API reference check at `9b478bc5`; i18n | | 0 each |

The server, database, session and phone files ran at `33d94757`. After it come only the two web fixes, their tests and #1627's sample data. Left out: the other files of the full suite, which passed at `236f31e` and which nothing here reaches, and the formal model. Not run: phones, simulators, Android, a real push.

## Seen on main, not fixed

- After Undo at 1440, keyboard focus falls to the page.
- `undo-hold` answers 409 after an Undo, which the browser logs as an error.
- The proposal's side panel always says `Can write: Proposals only`.

# Round 5: #1473 with main and #1472 merged in

Final head `236f31e6f816cc409eb44317fc251b2839b11e1e`. Merge `0824cd562b58b5a33098dc02cfef66d41bc18a76`, parents `fbb335486f3d73e692db1ff22b0aada1267a4de6` (this branch), `8529f1012b08a950a9d2aedf89a103f0b7dd9af5` (main) and `c955357d40c78eb97d3dbf53587203bf22423264` (#1472). It was made as asked: base `4c135307`, six files and nine hunks in conflict. `U` below is main and #1472 without #1473.

`contract-1473.md` is the contract for #1474 and #1525. Raw logs are in `logs-5/`, images `32` to `47` in this folder, what the browser script read in `run-5.txt`, the launcher's receipt in `run-236f31e/`.

## Conflicts

| File | Settled as |
| --- | --- |
| `README.md` (2) | #1472's text, with the three comment tools and one sentence on what a key's comment can do |
| `agent-activity.ts` | `GROUP BY` has both `hum_sync_era(e.sync_seq)` and `c.work_order_id` |
| server `agent-proposals.ts` | Both error types |
| web `agent-proposals-model.ts` (2) | Both typed fields. `proposers` stays and `agentChips` is gone. `undoOutcome` stays, and gives #1472's `returnedLine` as the reason |
| `ProposalBlock.tsx` (2) | #1472's reading table, and the comment's `Tells` row |
| `RecordProposals.tsx` | One path: `useProposalUndo` says the outcome, the screens only refresh. My own second line for it, and its words, are gone |

`0172` is byte-identical to `c955357d`, `0173` is the only other migration that differs from `U`, and nothing old came back in `git diff U..HEAD`.

## Bugs found and fixed after the merge

1. **A client that names only `comment` still got `comment_edit` rows** in the queue and the count, and a client refuses a whole list over a kind it doesn't know. Red and green: `header-kinds-*.txt`.
2. **The trail matched a comment's two entries on the transaction ID alone.** It now needs the same `hum_sync_era` too. Red and green: `restore-*.txt`. Ordinary entries were already safe, because they also match on the comment's own ID.
3. **Two shapes for one thing on phones:** comments sent `program: {name, kind}` and readings `program_name`. Comments now send `program_name` and `program_kind`.
4. The comment calls were missing from the API reference: `api-docs-red.txt`.

## Clean merges, checked

- `audit.ts`: one `confirmed_by` case covers readings (`source = 'api'`), comments and their versions. `Confirmed by` and `Edited and confirmed by` are right for both. `created` covers both; for a withdrawal it hides only `Version`, as it does for a person's.
- **Restore.** A post before and one after, with a reused transaction ID, each show once with the right program, grant or confirmer. A comment and an edit confirmed before the restore and saved after it give one version, the right author and confirmer, and the same stamp. No source, grant or confirmer can be lost: the grant is stored on the entry, the confirmer is found by the proposal's own ID.
- **Schema.** `0173` before or after 0164 to 0167, 0176, 0178 and 0185 gives the same functions, triggers and constraints: `schema-order.txt` (7 tests, one on a database with rows), and `schema-dump.txt`, two dumps of 14,300 lines each with no difference. Its lists hold every value 0172 allows.
- **Events.** No new kind, nothing twice, nothing for a refused write:

| | Raised |
| --- | --- |
| A program's comment, granted or confirmed | As a person's: `mentioned` if it mentions anyone, and `work_commented` |
| An edit | `mentioned`, only for people it adds |
| A withdrawal | Nothing |
| A proposal | `agent_proposal_made`, then `agent_proposal_decided` by the person once Undo is over |

- `permissions.ts`, `app.ts`, `mcp.ts`, `key-errors.ts`, `agent-policy.ts` and the inventories: only additions. `route-gate.ts` and the approval rules' routes are as `U` has them.
- `X-Hum-Agent-Writes`: naming only readings gives no comment kind or grant, and the other way round.

## Shared code #1473 changes for the other kinds

- `agent-proposals.ts`: an `already_decided` refusal also says `closed_as`, for every kind. A person who may only comment can now open the queue. `linksOf` adds `comment_id` (null for others). `finalizeDue` also closes edits whose 15 minutes passed. The other cases (`refusalOf`, `savedAnswer`, `confirmableSql`, `finalize`, `propose`, `confirm`, `undo`) gain a comment branch and do as before for the rest.
- `comments.ts`: a person's post runs the same statements in the same order, now inside `save()`.
- `audit.ts`: one line per comment, and an `Under grant` row in the CSV for every direct write.
- `0173`: its proposal trigger runs for every kind, but only keeps `confirm_reached_at` empty and `comment_id` fixed for the others.

Propose, confirm, Undo and return for a work order change, an asset change, a triage and a reading pass in their own test files, unchanged by #1473.

## A program cut off during a confirm

`apps/server/test/agent-revoke-races-1473.test.ts`: separate PostgreSQL connections, order forced by locks, no sleeps. Each case with its audit rows is in `revoke.txt`. "Cut off" is read-only, its role removed, its key revoked, or its grant removed. V1 has no way to remove a program.

| The cut | Comment, edit and reading |
| --- | --- |
| Commits just before the confirm | Confirmed, saved once |
| Is open while the confirm runs, or starts while the confirm holds its locks | Confirmed, saved once. Neither waits for the other |
| Lands during Undo | Saved once |
| Is open while Hum saves, or starts while the save holds its locks | Saved once |

72 cases, and every one leaves the same audit rows: the proposal made by the program, confirmed by the person, the comment with its version (or the edit's version, or the reading) by the program, and the proposal marked saved by the person. No deadlock, no half-written comment, no missing name. This is today's rule: a waiting proposal stays for a person to decide.

A direct write under the grant, 36 cases:

| Order | Read-only | Role removed | Key revoked | Grant removed |
| --- | --- | --- | --- | --- |
| Cut committed first | 403 `agent_read_only` | 404 `not_found` (reading: 403 `role_refused`) | 401 `key_refused` | 202, a proposal |
| Cut open first | Waits, then the same | **Doesn't wait: 200, saved before the cut commits** | Waits, then the same | Waits, then the same |
| Write open first | 200, once, with its grant | the same | the same | the same |

**Open decision.** A role isn't locked by a write, so a role removal that is still open doesn't stop one. That is how every write in Hum works, people's too, and it isn't new here.

## Sync model

`check.mjs --touches origin/main` lists `comments.ts`, `meters.ts`, `sync/comments.ts`, `sync/pms.ts` and session `meters.ts`. The last three and `meters.ts` are #1472's. For #1473:

- `comments.ts`: the modelled step (`HumAppliesEdit`: one insert under its client ID, the same receipt) is unchanged for a phone's comment. A program's comment never comes through sync.
- `sync/comments.ts`: a pulled row carries the program's name. What is pulled, and when, is the same.
- `hum_comment_version_rules` is on the model's list of checks no model holds.

No modelled step changed, so the model isn't changed and wasn't run.

## On screen

At 1440 by 900 and 390 by 844. No page scrolls sideways; long JSON examples scroll inside their own box.

| | |
| --- | --- |
| `32`, `33a`, `33b` | A reading and comments waiting together, the `From` select open, and one program chosen |
| `34`, `35` | A comment, confirmed, then undone |
| `36`, `37`, `38` | An edit, the comment and a reading, each confirmed |
| `39` | The comments on the work order |
| `40a` | The program's audit trail |
| `40`, `41` | A reading's entry: with the grant, with the confirmer |
| `42`, `43` | A comment's entry: with the grant, with the confirmer |
| `44` | The Admin's screen with both grants on |
| `46`, `47` | The API reference: a comment call, and its MCP tool |

## Checks at the final head

| Check | Result |
| --- | --- |
| The tests `pnpm test:changed --list` names, except mobile | 10,842 pass, 0 fail, 0 skipped; every part exits 0 (`tests-final.log.gz`). `key-reads.test.ts` is among them |
| Its mobile tests, 312 files | 9,544 pass, 0 fail, at `d7481c8`, one commit earlier (`test-changed-d7481c8.log.gz`). The last commit only moves an SQL string in `apps/server/src/comments.ts` to a named constant, and no mobile test reads that file |
| The #1473, revoke, restore, schema order and API reference files together | 184 pass, exit 0 (`named-files-final.txt`) |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Exit 0 each. Lint has 599 warnings and no errors |
| `node scripts/i18n-text.mjs` | Exit 0. It failed at `d7481c8` on that SQL string, which is why the last commit exists |
| `node scripts/api-docs.mjs`, twice, then `--check` | Exit 0, nothing changed |

I stopped the one-command `test:changed` run after mobile, when lint failed, and ran the rest of its own list part by part on the fixed commit.

## Seen in main or #1472, not fixed

- The proposal's side panel always says `Can write: Proposals only`, even for a program with grants (`AgentProposalsInbox.tsx`).
- A reading doesn't send its confirmer to phones; a comment does.
- The phone app sends no `X-Hum-Agent-Writes` yet (#1525).
- When Hum itself closes a proposal, the CSV gives its source as `Person`.
- `withActor` doesn't handle a database connection lost in the middle of a transaction.
- Main has moved on to `3ac3ebf990c48fc4cd91579ff44b874bec58c282` (#1603). It isn't merged here.

Not run: a phone, simulator or Android build.

---

The rest of this file is from the earlier rounds.

# Running-Hum evidence for #1473

Taken at `3d9bec477fbd234e6634100beab0f79e92d326e8` (the final head of `claude/issue-1467-implementation-md8mir`) with the verify-hum launcher, its invented fixture and Chromium. Desktop is 1280 by 900, the narrow size 390 by 844. `run.txt` holds what the script read at each step and `run/` the launcher's receipt.

| Step | Desktop | 390 |
| --- | --- | --- |
| New comment waiting, with who it tells | `01-…-desktop` | `01-…-390` |
| Confirmed, with Undo, before anything is posted | `02-…-desktop` | `02-…-390` |
| Editing before confirming | `03-…-desktop` | not taken |
| Posted after the wait | `04-…-desktop` | `04-…-390` |
| Posted after a person edited it | `05-…-desktop` | `05-…-390` |
| Edit proposal: until when, Confirm and Reject only | `06-…-desktop` | `06-…-390` |
| Edit confirmed, with Undo | `07-…-desktop` | not taken |
| Thread after the edit | `08-…-desktop` | not taken |
| Confirm refused because the comment was withdrawn | `09-…-desktop` | `09-…-390` |
| Withdrawn comment in the thread | `10-…-desktop` | `10-…-390` |
| Denied: a Viewer reads the proposal and can't decide it | `11-…-desktop` | `11-…-390` |
| Grant off, then on | `12-…`, `13-…` | `12-…`, `13-…` |
| Never granted, with the work order exception | `14-…-desktop` | `14-…-390` |
| Direct write under the grant | `15-…-desktop` | `15-…-390` |
| Mention notification | `16-…-desktop` | `16-…-390` |
| Audit trail | `17-…-desktop` | `17-…-390` |
| Last activity: why the edit closed | `12-…`, `13-…`, `14-…-desktop` | `18-…-390` |

`12-grant-off-desktop`, `13-grant-on-desktop`, `14-never-granted-desktop` and `18-last-activity-390` were taken again, with the same steps, at `fa070735a034e50a5145d70fab49187181fed297`, after Last activity stopped saying "Closed with the work order" for a withdrawn comment. `run-fa07073/` is that launcher's receipt. Everything else is from `3d9bec4`.

# Follow-up: three corrections

Taken at `d5270b9fe934fa79ee4e08e8b836c06d9c6562a6` with the same launcher and invented data, an agent key (Plant Copilot) and a real integration key (Line Watch). Raw log: `follow-up/run.txt`. Launcher's receipt: `run-d5270b9/`. `16-…` and `17-…` above are older and are replaced by `19-…` and `23-…`.

| Step | Files, each `-desktop` and `-390` |
| --- | --- |
| Mention sentence with its badge: single rows and an opened grouped row, beside a person's | `19-mentions` |
| Confirmed with under 5 seconds left, Undo offered | `20-undo-confirmed-last-seconds`, `20-save-confirmed-last-seconds` |
| Undo pressed after the 15 minutes: closed, nothing posted, a new confirm refused | `21-undone-after-15-minutes` |
| Not undone: posted after the 15 minutes, as the integration's, naming who confirmed | `22-posted-after-15-minutes` |
| Site audit trail: comment, edit, and the person's separate decision (desktop). At 390 it is filtered to Line Watch, so the decision is not listed | `23-audit-trail` |
| The edit's entry opened, with `Confirmed by` | `24-audit-edit-entry` |

## How time was moved

In this run, one `UPDATE` set `comment.created_at` back so that 22 seconds of the 15 minutes were left. It ran as the database owner with `session_replication_role = replica` for that one transaction, because comments are add-only. No clock was changed. The script then really waited until about 5 seconds were left, pressed `Confirm`, and waited past the line. The confirm's stamp and the 15-minute check are the database's own.

| Case | Left when the database stamped the confirm | Result |
| --- | --- | --- |
| Undo, desktop | 4.86 s | closed `comment_edit_window`, 1 version, nobody told |
| Undo, 390 | 4.84 s | the same |
| Save, desktop | 4.67 s | saved 6.4 s after the 15 minutes, 2 versions, Dana told once |
| Save, 390 | 4.56 s | saved 6.7 s after the 15 minutes, 2 versions, Dana told once |

The server tests age a comment the same way, with 5 seconds left, confirm, then really wait past the line, so the database guard runs on both sides. The app's injected clock only ends the Undo time. In the wrong-clock test it runs 10 minutes behind, and the database refuses.

## What is checked again at the save

| Check | Where | If it fails after the 15 minutes |
| --- | --- | --- |
| Decider's roles and site access now | `finalize()` in `agent-proposals.ts` | closed, window reason |
| Not withdrawn; version still the one the person saw | `finalizeComment()`, and the database | closed, withdrawn or window reason |
| Decider can reach the order and comment; order live; author is the program; mentions still valid | `comments.ts`, the normal comment path | closed, window reason |
| Author; not withdrawn; the 15 minutes or the proposal that proves the confirm | `hum_comment_version_rules` in 0173 | closed, window reason |

Not checked again, for any kind of proposal: the program's own role, access to the order, or key. A program set to read only, or whose key is revoked or whose access ended between the confirm and the save, still has its confirmed edit posted. DESIGN.md says its waiting proposals stay for a person to decide. Tests cover all three.

This table is what `d5270b9` did. It gave the window reason for every cause but a withdrawal, which was false. The next section replaces that.

## The same mention elsewhere (words not changed)

| Place | Words |
| --- | --- |
| Push | title `WO-… title`, body `Integration Line Watch mentioned you` |
| Email | `Mentioned you by Integration Line Watch, Technician, at 10:06.` |
| Phone | `Mentioned you`, then `Integration Line Watch, Technician`; in a group, `Integration Line Watch` |

## Caveats

- Corrected: this said the grant wasn't stated for any direct write. The entry panel and the phone's entry did name it. The export did not, and the comment's words were missing from the entry. See the next section.
- Under a narrow table (desktop with the entry open) the trail shows a program's glyph and name without the badge. That is how the trail already worked.
- Phone, push and email words come from code and tests, not from a real device or mailbox.

# Second follow-up: five items

Taken at `fbb335486f3d73e692db1ff22b0aada1267a4de6` with the integration key (Line Watch). Raw log `second-follow-up/run.txt`; launcher's receipt `run-fbb3354/`; the whole export `second-follow-up/audit.csv`; test output before and after each fix in `second-follow-up/red` and `second-follow-up/green`.

| Step | Files, each `-desktop` and `-390` |
| --- | --- |
| Line Watch's trail: one line per post | `25-audit-trail` |
| The site's trail: a person's post, the decision, the closed edits | `25-site-trail` |
| A granted comment, naming the grant | `26-granted-entry` |
| A confirmed comment, naming the person | `27-confirmed-entry` |
| The decision's own entry | `28-decision-entry` |
| Last activity with the real reason | `29-last-activity` |
| The closed edit's entry | `30-closed-entry` |
| Mei confirms in time, loses the role, and the page says why it closed | `31-lost-role-before-save` |

As before, one `UPDATE` made a comment really old; the wait past the 15 minutes was real. Mei's three confirms were stamped with 2.97, 5.82 and 5.83 seconds left.

## 1. Which entry stays

The first **version's** entry (`comment_version`, `post`) is shown. The `comment` entry is left out when that version's entry is there. Only the version holds the words. Last activity already reads the version's entry, and its ID leads to `Confirmed by` and the grant just as the comment's does. `visibleEntries` matches them on ID, transaction, organisation and site, so the list, totals, filters, pages, search, record trail and both exports agree. If the version's entry is missing, the comment's shows. Purchase-order comments keep both. `run.txt` has the stored rows, read from PostgreSQL: both halves are there for each post.

The words were hidden before, because the apps show no fields for a new record. They show now, on phones already installed too, because the server decides it. A message to a requester reads `Message to the requester posted` on the one line that stays.

## 2. Where the grant is named

| Place | Before | Now |
| --- | --- | --- |
| Entry panel, desktop and 390 | `Under grant: Comment on work orders` | the same, with the words |
| Phone's entry screen (code and tests only) | the same line | the same, with the words |
| List row and 390 card | not named, for any kind of write | the same; opening the entry names it |
| Export | not named | one more row in the change: Field `Under grant`, Now `Comment on work orders` |

The export's header and columns are unchanged. **A file someone imports gets one more row for each direct write, of any kind.** Comment posts lose the duplicate row. `Confirmed by` is still a row of the same shape.

## 3. The person is checked at the confirm and again at the save

Test names are `at the confirm of a new comment: …`, `at the confirm of an edit: …`, `between the confirm and the save of a new comment: …` and `between the confirm and the save of an edit: …`, each ending with the words in the last column. None was missing: all passed when first run, so there is no red output for this item. `mutations.txt` shows what fails when checks are taken out. Taking out the confirm's own role check alone fails nothing, because the trial save behind it refuses too.

| Check | At the confirm | At the save | After the save is refused, still in the 15 minutes / after them | Test name ends |
| --- | --- | --- | --- | --- |
| Site access | `accessTo`: 404 | `finalize`: roles read again | waits, `role_refused` / closed `role_refused` | the person's access to the site was removed |
| Role can comment | `mayDecide`, then the trial save: 403 `role_refused` | `finalize` | the same | the person's role can no longer comment |
| Can read the order | `accessTo`: 404 | `finalize` | the same | the person can no longer read the work order |
| Access to Hum | sign-in: 401 `signed_out` | `finalize` | the same | the person's access to Hum ended |
| Order there | `accessTo`: 404 | `targetOf` in `comments.ts` | waits, `not_saved` / closed `not_saved` | the work order was removed |
| Order at that site | `send` answers 404 for another site; the database lets no order move | the same | can't happen | takes no proposal for a work order at another site, and none ever moves |
| Comment not withdrawn (edit) | the withdrawal closes it: 409 | `finalizeComment` | closed `comment_withdrawn` | the comment was withdrawn |
| Comment unchanged (edit) | 409 `proposal_changed` | `finalizeComment` | waits, `not_saved` / closed `comment_changed` | the comment changed |
| Person mentioned can read it | trial save: 409 `mention_refused` | `comments.ts` | waits, `mention_refused` / closed `mention_refused` | a person it mentions lost their access |
| Crew mentioned | the same | the same | the same | a crew it mentions was archived |

The database refuses to remove a work order at all. The test forces it with the triggers off to prove Hum's own check. A new comment has no 15 minutes, so it always goes back to waiting.

If only the program changed (revoked, off, read only), the save still goes ahead, as before. Tests cover it.

## 4. Why a confirmed edit closed

Four values join `closed_as` in 0173. **New sentences for the design lead:**

| `closed_as` | Page, `closed_reason`, audit entry, export | Last activity |
| --- | --- | --- |
| `role_refused` | The person who confirmed this edit can’t save it any more, so it closed. Nothing changed. | Closed because who confirmed it can’t save it any more |
| `mention_refused` | Someone this edit mentions can no longer read the work order, so it closed. Nothing changed. | Closed because someone it mentions can’t read the work order |
| `comment_changed` | The comment changed before this edit was saved, so this can’t be confirmed. Nothing changed. | Closed because the comment changed |
| `not_saved` | Hum couldn’t save this edit, so it closed. Nothing changed. | Closed because Hum couldn’t save it |

Also new: the field name `Why it closed` on a closed comment's audit entry. The export shows it; an entry with one field shows no name. `Under grant` is the export's field name.

- One line covers a lost role, lost site access and ended access. Nobody is told which.
- `comment_edit_window` is left for an edit nobody confirmed in time, a late confirm, and an Undo after the 15 minutes.
- Clients that don't say they read these kinds still get none of them. The phone doesn't say so yet. Web and phone share the parser, which takes the new values.
- **A passing database error.** After a deadlock or a lost connection, the save rolls back whole. The edit stays confirmed with its stamp, and the next `finalizeDue` tries again. It is never closed as out of time. The test causes both faults, then finds one version saved after them.
- **Already in the base:** a connection lost in the middle of any transaction stops the server process, because nothing listens for that connection's `error` event (`withActor` in `packages/db/src/records.ts`). The confirmed edit is kept in PostgreSQL and is saved once the server is back. Not changed here.

## 5. The same thing sent again

Over REST with the same `X-Hum-Request-Id`, and over MCP with the same `call_id`:

| Sent again | Answer |
| --- | --- |
| Post, edit, withdrawal or proposal, also after the 15 minutes | the first answer. One version, one audit line, one notification |
| After the grant was removed: a post or an edit made under it | 403 `grant_ended`. Nothing is made or proposed. With the grant back, the first answer again |
| After the grant was removed: a withdrawal | the first answer, since it used no grant |
| With a revoked key | 401. The program's next key gets the first answer |
| Same ID, other words | 409 `request_id_reused` |
| A proposal, once the grant is given | still that proposal, never a direct post |
| A direct post, once the grant is gone | `grant_ended`, never a proposal |
| A person's confirm, during Undo, after the save or after the 15 minutes | 409 `already_decided`, confirmed, by that person. No new version, Undo time or stamp |
| A person's Undo that worked, after the 15 minutes | 409 `undo_unavailable`. **This was wrong:** it said `undo_too_late`. Fixed |

Hum keeps answers for 24 hours; after that an ID is new again. Only the repeated Undo failed when first run.

# The shared audit hook, for #1472, #1474 and #1475

## What a new kind of program write uses

| Need | Use |
| --- | --- |
| Program and badge | Write as the program: `withActor(pool, agentId, …)`, or `asSystem(tx, name, [agentId], …)` inside a person's transaction, as `writeProgramComment` in `agent-comments.ts` does. The trigger `hum_audit_context` (0162) stores `agent` or `integration` from the actor |
| Grant | Wrap the write in `underGrant(tx, granted, write)` in `agent-proposals.ts`. It sets `hum.grant_actions` for that write only and clears it after a success or a refusal. The trigger stores it in `audit_entry.grant_actions` |
| `Confirmed by` | Save the record with **the proposal's own ID**, and add its table to the `confirmed_by` case in `PAGE_COLUMNS`, `audit.ts` |

## What comes for free

- With the grant stored: `Under grant: …` in the entry panel, on the phone and in the export. Any table, no code. The words come from the grant's row label, so a new grant needs an `agentRowLabel`.
- With the table in `confirmed_by`: the `Confirmed by` row in the panel, on the phone and in the export, and the new record's fields stop being hidden.
- Last activity finds direct writes by `grant_actions`, but its list of tables and labels in `agent-activity.ts` is by name.

## What each ticket adds

- **#1472, meter readings.** `confirmed_by` already names `meter_reading`, only with `source = 'api'`. One audit row per reading, so nothing to fold. The export's grant row arrives by itself. Its fields already show, since a reading's entry is filed under its asset.
- **#1474, status moves.** A direct move updates `work_order` as the program, so `underGrant` is enough. A confirmed move is recorded as the **person's**, so don't add `work_order` to `confirmed_by`. It gets `Proposed by` from the `proposed_by` case when the proposal has the `work_order_id` and is saved in the same transaction.
- **#1475, requests.** A confirmed request is recorded as the **program's**, so add `request` to `confirmed_by` and give the request the proposal's ID. `proposed_by` also names `request`, for triage. Exclude the new kind there, or its entry could name the program twice.
- Any write that stores two rows for one act needs its own rule beside the comment one in `visibleEntries`.

## Lines that conflicted

Settled in this round's merge; see "Round 5" at the top.

## What would make it automatic (not built)

Store who confirmed on the entry itself: a `hum.confirmed_by` setting read by the trigger into a new `audit_entry` column, as `hum.grant_actions` is, set in one place by `finalize`. The list of tables and the shared ID would both go. It needs a migration and a decision on entries already stored.
