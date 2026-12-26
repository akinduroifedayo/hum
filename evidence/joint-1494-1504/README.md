# #1494 and #1504 together: evidence

Never merge this branch. Every person, plant and record is invented. Nothing was sent outside Hum.

| Build | Commit |
| --- | --- |
| Joint head, `claude/automation-joint-1494-1504` | `61e51a977ef899bb7930137b9a368c6cdb151a49` |
| First merge: #1504 `f5fbca382` + #1494 `c9f49c3b9` | `d1bdc3610` |
| Second merge: `main` `dbe357296` | `ce5fbc056` |
| Before, for Settings and the Inbox | `main` `dbe357296` |
| Before, for the rule that does nothing | #1494 alone, `c9f49c3b9` |

Each build ran in its own worktree and its own new database, started with the verify-hum launcher, which runs `pnpm dev`. No script drove the rules. Chromium on Linux: `light` and `dark` are 1280 × 900, `narrow` is 390 × 844, and `zoom200` is a 1280 × 900 window at 200%.

This is evidence, not a verdict. It holds no visual PASS.

## The rule that did nothing

Same steps on both builds: Priya (Planner) builds `Line 3 breakdowns`, switches it on, and raises a breakdown on a Line 3 motor. The rule tells Dana (Technician).

| | #1494 alone, `c9f49c3b9` | Joint |
| --- | --- | --- |
| After the breakdown | 20 seconds later the row shows no run | `ran once this week` |
| `Show what it did` | `This rule hasn’t done anything yet.` | One line, the breakdown |
| Dana’s notices | None | Exactly one. It opens that work order |
| Hum restarted | | Still one run and one notice |
| Another breakdown | | A second run and notice, for that one only |
| Paused, breakdown raised, resumed | | Nothing more: the paused one is never told |

The restart and the pause were driven on `4ca4a0ae3`, before the preview warning and the narrow `Manage` link below were added. `automation-server-1504.test.ts` repeats all of it on the joint head, over HTTP, on a server started with `node src/index.ts`. With the engine’s timer removed, that test fails with `events are still waiting`.

- `recording-1-planner.webm`: switch on, breakdown raised, `Show what it did`.
- `recording-2-told.webm`: Dana on a narrow window: the notice, the record it opens, `Back to list`.

## The pictures

`before-main-*` is `main`, `before-1494-*` is #1494 alone, `after-*` is the joint head, each after the same steps. `state-*` is the joint head with the reviewer fixture.

| Pictures | What they show | Themes and sizes |
| --- | --- | --- |
| `before-main-settings`, `after-settings` | Ada’s Settings. `Automation rules` is new, after `Approval rules` | All four |
| `before-main-inbox`, `after-inbox` | Dana’s Inbox after the breakdown | All four |
| `before-1494-list`, `after-list` | The rule’s row, 38 minutes and one minute after its breakdown | Light, dark, narrow; after also at 200% |
| `before-1494-did`, `after-did` | `Show what it did` | Light, narrow; after also dark and 200% |
| `before-1494-inbox` | Dana’s Inbox on #1494 alone | Light, narrow |
| `before-1494-manage`, `after-manage` | Priya’s `Manage` on a narrow window, without and with the way on. `before-1494-list-narrow` was opened wide, then narrowed | Narrow |
| `after-paused`, `after-resumed` | Priya pauses and resumes the rule (`4ca4a0ae3`) | Light |
| `state-list` | Every rule. `state-list-tall` shows all ten rows (`4ca4a0ae3`) | All four |
| `state-inbox`, `state-pauses`, `state-pauses-opens` | Dana’s six rule notices, Ada’s two pause notices, and the rule one opens | All four |
| `state-orphan`, `state-gone` | A rule whose author can’t build rules, and one naming an archived crew | Light |
| `state-restored`, `state-restored-admin` | After a restore, for Priya and for Ada | Light; narrow, dark |
| `state-empty`, `state-loading`, `state-failed`, `state-offline`, `state-no-permission` | No rules, loading, failed, offline, and Dana’s `Manage` | Light; empty and offline also narrow |

## One rule for “gone”

An undone import removes some records and keeps others hidden. Since `main`’s 0171 it can keep a location too. Both now count as gone, for assets and locations, in the engine, the preview, the choices and `… is gone` text, `Show what it did`, the Inbox, push and email. The delivery log keeps the name of a kept asset, without a link, as it does for a removed one.

`facts` and `places` on an event are copies from when it happened, and an undo refuses while anything outside the import is under a place, so no condition lookup needed a change.

Each fix was taken out in turn; the tests failed, and the file was put back:

| Taken out | Tests that fail |
| --- | --- |
| Engine: hidden records | 3 |
| Engine: removed records | 3 |
| Engine: locations | 3 |
| Preview: hidden locations | 1 |
| Choices: hidden locations | 1 |
| `Show what it did`: hidden locations | 2 |
| Inbox and email: hidden locations | 2 |
| Delivery log: hidden assets | 1 |

**Locks**, checked against `import-undo.ts` as it is on `main`. The engine takes the event’s mark, the site, the rule authors, then the record (`FOR KEY SHARE`). An undo locks its import, then asset rows, then location rows, and takes only foreign-key locks on the site. It never waits for a lock the engine takes before the record, so there is no cycle, for locations either. A test races six undos, each keeping a location and removing one, against a running server.

## Migrations

- A database with every `main` migration, 0195 included, takes 0189, 0190, 0193 and 0205 late and ends with the same tables, constraints, triggers and functions as a new one (`late-migration.test.ts`).
- A copy of the live `main` database above: 172 → 176 migrations. Its 5 work orders, 20 events and 107 audit entries are unchanged, and no old event waits for the engine.

## Design preflight (#1630)

**Task.** A Planner, Manager or Admin has Hum tell the right people when something happens at their site, sees what a rule did, and learns when Hum paused one. The person told opens the record from the notice.

**References.** `DESIGN.md` *Automation rules (#412)* and *Notifications (#409)*, `visual-review.md`, `docs/design/m6-visual-review.md`. The design says it has no boards.

**Fixed here, because the merged design settles it**

1. On the web, a notice that Hum paused a rule opened the list. It now opens that rule.
2. The preview had no warning for a rule that would run too often. It now says `Would have run 101 times in one hour on 26 Dec. Hum pauses a rule at 100.`
3. Below 768 px and at 200% zoom, a Planner could not reach the page: Asset types hid its `Manage` link. The link now stays. This also shows it to others with settings, so it is one for Ife to see.

**For Ife to decide. Nothing was changed for these**

- The rule’s own page doesn’t say why Hum paused it. The list and the notice do.
- The page says `They tell people when something happens.` The design’s fuller words name filling gaps, which isn’t built.
- A preview line ends with who would be told, for example `Viewer`.
- The delivery log names no record for a notice about a location, a PM or a rule.
- On a narrow window the `Manage` link stands after `‹ Asset types`.

**On `main` already.** The browser’s own Back button leaves Hum after opening a work order from a list or a notice, because opening one adds no history entry.

**Not built here.** The phone’s rule pages (#1518). `Describe a rule`. Every action except `Tell people`. The meter reading condition. The warning for two rules that fill the same field.

## What iPhone and Android people see

From the code; no device was used. Both run the same code.

| Where | What is new |
| --- | --- |
| Inbox, a rule’s notice | The record’s code and title, then for example `Location changed · rule “Paint Bay changes”`, from `Hum`, with the automation icon |
| Tapping it | Opens the work order, asset, location (Assets tab, at the place) or PM (its page, with Back to `Inbox`). Locations and PMs are new here. Before the record has synced, the waiting text says `Location` or `PM` |
| Inbox, Hum paused a rule | `Hum paused “…”. It ran more than 100 times in an hour.` or `… can’t build rules here any more.` |
| Tapping it | Marks it read and opens nothing (#1518) |
| Push | On by default for a rule’s notice, which opens its record. Off by default for a pause; its push opens the Inbox |
| Settings › Notifications | Two new rows: `Automation rule` and `Automation rule paused by Hum` |
| People & roles, what each role may do | `Build, switch on and pause automation rules` |
| A record’s Activity | `Notice raised by rule “…”`, with no link |

## verify-sync-model

`--touches origin/main` lists `apps/server/src/people.ts` and `packages/db/src/records.ts`. **No effect on the model.**

- `people.ts`: ending access still raises the generation and ends every session in the same transaction, and role changes write what they did. New beside them: the site’s key is locked first, and the person’s rules are paused in that transaction.
- `records.ts`: a read-only field on an audit entry, and one setting naming the rule behind a change. How a change is stamped, kept or rolled back is the same.

Neither the model nor its script changed, so it was not run.

## Checks

All on `61e51a977`, against `main` `dbe357296`.

| Check | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass |
| Automation suites (13 files) | 189 pass, 0 fail |
| Notifications, email, push, imports and undo (23 files) | 331 pass, 0 fail |
| People, agents, export, sync (15 files) | 267 pass, 0 fail |
| Migrations | 16 pass, 0 fail |
| `pnpm test:changed origin/main` | Still running when this was pushed; the result follows in a later commit |

## Starting the states yourself

`.agents/skills/verify-hum/features/automation-rules.md`, *Every state, ready to look at*, on the joint branch. `HUM_FIXTURE=automation` on the launcher makes them.

