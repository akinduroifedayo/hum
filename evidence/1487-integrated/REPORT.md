# Report: the after-restore web on the merged service (#1487)

Product `08d3bb493e10636d2c5cf57e80a4ceeefd253840` on `claude/operator-task-guidelines-jgp0mo`. Every check under "Checks" ran on that commit with a clean tree.

## Result

| Item | Result | Where |
| --- | --- | --- |
| 1. Merge | Pass | `b53ffc5` (service `cff4fcd85`) and `d57d62b` (service `f4510c0b3`), both normal merge commits |
| 2. `Open` goes to the right site | Pass | `integrated.txt`, items 2 and `roles` |
| 3. Setup for a local model still on | Pass | `integrated.txt`, item 3; `local-model.txt` |
| 4. Settle is not dismiss | Pass | `integrated.txt`, item 4 |
| 5. Nothing accidentally active | Pass for what Hum has | `server.txt` and `integrated.txt`, item 5; `local-model.txt` |
| 6. Three comments | Pass | `08d3bb4` holds none of the three; code around them unchanged |
| 7. Nothing sent to a local model without its token | Pass | `local-model.txt` |

## Checks

| Check | Result | Exit |
| --- | --- | --- |
| `pnpm lint` | clean | 0 |
| `pnpm typecheck` | clean | 0 |
| `pnpm build` | built | 0 |
| `pnpm test:changed 551b19f73…` (complete) | 20,672 tests passed, 0 failed, 0 skipped | 0 |
| sync-model `--touches 551b19f73…` | 12 covered files, all from the service side | 0 |
| sync-model `--touches f4510c0b3…` | none, so this branch adds none | 0 |
| `integrated.mjs` | 74 of 74 | 0 |
| `server.mjs` | 24 of 24 | 0 |
| `local-model.mjs` | 30 of 30 | 0 |
| `earlier/first-round` | 50 of 50 | 0 |
| `earlier/destinations` | 121 of 121 | 0 |

The drivers were run more than once while their own mistakes were fixed. The files hold the last run of each, on the final commit.

## What the merge needed beyond the two import lines

- The service side passed `onFullExport` to six settings pages. This branch had replaced that prop with one shared row that also carries the count. The shared row stays. It skipped the unsaved-changes check of Request links, so it now goes through both leave checks. Proved in the browser, item 1.
- When a held first check answered while someone was starting an export, the arriving list took the `Starting…` panel away. The panel now stays until the start has ended.
- The second merge had no conflicts. It changed the answer for a local model without its token: `mode` is `local`, the saved setup is null and the status is `unavailable`.

## Item 2

- `Open` for mail and AI goes to the open site while it is listed, or else to the first listed site where this person is Admin. The list and the roles are read again after the leave checks, and once more when the switch ends.
- One `Open` with a switch reads that site's list once and the overview once.
- Unsaved changes: no screen in Hum shows unsaved edits beside the list. Settings forms are pages, and leaving one asks. So the case is proved twice. REAL: type at the open site, go towards the list, `Keep editing`, then leave, then `Open`. FORCED: the test puts a leave check in the slot where Request links puts its own, while the list shows, then presses `Open`. Staying switched nothing then or later, after another read of the list. Leaving landed on Nordhall's Mail service, filled in, with one read of its list.
- Back: Hum's settings pages add no history entry, so the browser's Back leaves for the page loaded before the list. That is the same with a switch, without one, and in `e88eaa334`.
- A site hidden after the list was read (SEEDED): Hum falls back to another site's ordinary page. A toast there says `You no longer have access to time sheets.` That wording is not from this work.

## Item 3 and item 7

What the web changed for the new answer:

- `Open` goes to setup from the settings themselves, even when the restore answer can't be read.
- The earlier server is filled in only while no setup is saved, the restore answer names it and this Hum offers it. Before this, a late answer could fill it in over a setup someone had just saved.
- The overview said `AI provider couldn’t be reached`, with `Try again`. Hum had not called that server, and trying again could not help. It now says `AI provider must be set up again`, without the button. This is one new line of words in an existing place.
- If someone types a token before the late answer comes, the server is not filled in beside it. They choose it.

What was proved with the fake, which keeps path, time and whether an authorization header came:

- Zero requests at every site until Save, through: Ask Hum, report drafts, backlog questions, week drafts, PM drafts, similar fixes and nameplate reading by API; the AI settings and Ask Hum in the browser; a feature off and on; AI off and on; import previews; a server restart; two rounds of the AI sweep.
- The sweep had real work. PMs with three finished cycles were waiting for an AI look (SEEDED, as only time makes them), and the sweep marked both as looked at each time.
- A failed check: one `/check`, nothing settled, no request after it from a feature.
- Save without a token and with one, each on its own copy: one `/check`, then the marker is gone and the count is down by one. One report draft then makes one `/ask`. `Open` goes to the next listed site.

Two notes. Ask Hum's own answers use Hum's figures, so the report draft is the feature that shows a real request. In `wait`, the site's mode was set back to `local` in the database after the off-and-on step, so the restart and sweeps ran on the state a restore leaves.

## Item 5

- Before the export, an agent key, a phone and a web session, an invite link and a reset link each worked. After the restore the first three get 401. Both links read `used_or_unknown` and set no password.
- Each server wrote down every address it looked up or connected to. In over a minute, with two rounds of every sweep, the untouched server reached nothing but its database. Mail and a push device had been waiting in the source. After an Admin set AI up again, the same recorder did see the provider.
- **Imports.** Code found and tested: `imports.ts`, `import-routes.ts`, `import-plan.ts` and `import-undo.ts` in `apps/server/src`, and the Import pages in `apps/web/src`. A restored batch that could be undone before now shows why it can't and has no Undo button. The server refuses both ways of asking with 409.
- **Doesn't exist yet, so not claimed as passed:** webhooks, automation rules, saved column matching (a batch keeps its headers and its identifying column only, and matching starts from nothing each time), and any AI request by an import. Previews ran at the sites with AI off, and nothing was sent.
- After the second merge no local model that had a token is active either. The site stays on `Local model`, unavailable.

## Access, on the real server

| Who | Overview | Off at own site | Off at another site | Close |
| --- | --- | --- | --- | --- |
| Company Admin | 200 | 200 | 200 | 200 |
| Admin of one site | 404 | 200 | 404 | 404 |
| Planner, Technician | 404 | 403 | 404 | 404 |
| Contractor guest | 404 | 404 | 404 | 404 |
| Agent key, Admin at that site | 403 | 403 | 403 | 403 |
| Signed out | 401 | 401 | 401 | 401 |

Role loss was tried with the list open, during a held answer, and between `Open` and the end of the switch. Nothing of the new site showed.

## The two earlier drivers

`first-round` 50 of 50. No expectation changed. Its mocked list gained `sites`, which the page now requires. The two builds are served by `preview.mjs` instead of `vite preview`.

`destinations` 121 of 121. Changed expectations:

| Check | Before | Now | Why |
| --- | --- | --- | --- |
| `limit`, Open Mail at a site with none | Its ordinary, empty page | Home Plant's settings, filled in | `Open` goes to the first listed site |
| `limit`, Open AI at a site with none | Its ordinary page | Home Plant's provider setup | The same |

After each, the driver switches back to Open Yard, because `Open` now leaves it.

This round's own expectations about the local model were rewritten after `f4510c0b3`: before it, the model was still called.

## Not REAL

- MOCKED: a listed site that is hidden (the real server leaves it out), a list that is behind, a failed first check of the restore, a server no longer offered.
- SEEDED: hiding a site, because Hum has no way to; the PMs waiting for the sweep.
- FORCED: a leave check beside the list.

## The first full test run

`checks/earlier-commits/first-run-without-initdb.txt` is the raw run with `not ok 24 - after a restore (#1487)`. Its 84 failed tests all give the same cause: `PostgreSQL binaries (initdb, pg_ctl) not found`. I stopped that run, so it ends with 143. With `HUM_PG_BIN` set, which is the repo's own setting for this, that file passed alone, 34 of 34 (`own-postgres-after-restore-full.txt`). The complete run is above.

## Server faults

None found.

## Gaps

- The phone's AI summary still says a provider couldn't be reached for this case. It is not part of this web job.
- 200% zoom is a 640-pixel-wide window, not the browser's own zoom.
- The sync-model check lists 12 covered files, all from the service side. Their comparison with the model belongs to that branch.
