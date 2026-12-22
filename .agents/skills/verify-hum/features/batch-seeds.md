# Batch device check seeds

Extra synthetic records for checks the base fixture can't reach (Batch 10b). They live in [dev-fixture-batch.mjs](../../../../scripts/dev-fixture-batch.mjs) and use the same synthetic password as the base fixture. For report periods and access changes use the [M5 server test fixtures](m5-reports-and-home.md#local-server-checks).

## Start

- **Batch records:** start the launcher with `HUM_FIXTURE=batch` (and `HUM_DEV_FAKE_AI=1` for the draft week) in its environment. `pnpm dev:fixture` then runs the `seed` step after the base fixture. The readiness check is unchanged.
- **Empty Audit trail:** start a separate run with `HUM_FIXTURE=empty-audit`. Use it only for the empty Audit trail and Flags check, and don't change anything there first. A real setup always writes Audit entries (the company, its site, people and starter asset types), so this step deletes every entry of the disposable install. Offline edits read past roles from the trail, so they may be refused on this run.
- **Later steps** run against a live run: `HUM_URL=<api> DATABASE_URL=<database> node scripts/dev-fixture-batch.mjs <step>`, with both values from `run.json` (`endpoints.api`, `endpoints.database`).

## What each seed unlocks

| Seed at D02 | How to use it | Unlocks |
| --- | --- | --- |
| `Checklist arrives later` (lead Dana, no checklist) + step `late-checklist` | 1. Sign in as Dana online and let sync finish. 2. Set the proxy to answer 503 to every `POST /api/sync/pull` whose `cursors` has no entry for D02's site ID. 3. Run `late-checklist`: the order gets three steps and every phone's cursor is refused, so the phone downloads the site again. Its old copy stays shown. 4. Pull to refresh. The redownload pull fails, so the order is open with its checklist not saved: online it shows `Couldn’t load checklist` with `Try again`. 5. Cut the network: the `No connection` note with no `Try again`. 6. Remove the proxy rule and reconnect: the three steps fill in. | #734 items 2 and 3 (#752 checklist online failure and offline) |
| `Documents first open` (lead Dana) | Open it for the first time on this install, with the Documents read delayed by the proxy. Nothing is saved for it yet. | #663 item 1 (first-load skeleton, no saved copy) |
| Long work order on a long asset (titles over 100 characters, at Line 3) | Open both at the largest text size, light and dark. | #676 item 3 |
| `Glycol Pump GP-401` In service, `Case Erector CE-402` Out of service, `Spare Gearbox SG-403` In storage, `Old Labeller LB-404` Retired | Open each asset page. | #674 item 1 (all four state pills) |
| Rosa Lindqvist (`rosa.lindqvist@example.test`, Technician) + step `lock` | Run `lock` right before the check: ten wrong sign-ins lock her for 15 minutes. Open People & roles as Ada. | #647 item 2 (Locked badge) |
| The base fixture's scheduled week, locked by Priya; the next week a draft with `Planner draft week sample` | Start the launcher with `HUM_DEV_FAKE_AI=1` as well: Draft week shows only where AI is ready, and the development fake answers it by placing the open work on the week's first working shift. As Priya, go to each week. On the phone, open the week's menu (More, accessible name `Week options`); on compact web the same items sit under `Week options`, and on wide web they are buttons in the week header. The locked week offers Unlock week and Schedule changes; the draft week offers Draft week and Lock week. | #175 item 1 (Draft week, Lock week) |
| Step `empty-audit` (separate run) | Open Audit trail and Flags as Ada, light and dark. | #659 item 1 |

Every other unverified Batch 10b line needs a driver step or a real iPhone, not a record.
