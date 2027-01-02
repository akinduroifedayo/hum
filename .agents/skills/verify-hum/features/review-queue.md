# Review queue

A late change is held for a reviewer, who can accept it under the applicable record rules or reject it with a reason.

## Sub-features

Inspect the late edit and timeline, keep a note on a retired asset, reject with a reason, and show the decision to the author.

## How to get to it (user POV)

Web: Sam opens `Conflict Inbox` → `Review queue`, or follows `Open in review queue` on an affected record. iPhone and Pixel: Sam opens `Inbox` → the `Review queue` section. The author sees their entry under `Sent for review` on phone.

## Driving it with the native controls and browser

Preconditions: the fixture has no late entries. Use the seeded leaf asset `Dock Leveller DL-1` in Dock 1. Priya's phone must have downloaded its editable record. Use Ada online to retire it and Sam to review.

1. Disconnect Priya's phone from Hum. Edit the leaf asset’s Model to `Late inspection` and save. In Ada's web session retire that asset with the reason `Verification retirement`. Confirm Retired on web, then reconnect Priya.
2. As Sam open the late entry. Verify its author, proposed Model and the retirement in its timeline. Select `Keep as note (fields unchanged)` on web. After the Undo period, reopen the asset. Verify it stays Retired with the original Model, and its Activity records the decision. As the author, check the decision as well.

### Late stop answers on web (#1736)

Use a sync fixture with a late stop answer, such as the example in `packages/session/test/stop-classification-1736.test.ts`. The phone has no form for sending these answers yet.

1. As a reviewer open **Conflict Inbox → Review queue** and select the late stop. Check **Was** and **Now** under **Why it stopped** (Unknown reason → Mechanical fault) and **Did this machine fail?** (Unknown → Yes). Planning is a separate answer.
2. For **Failed component**, check **Now** says Seal. A blank previous component has no Was row. With a previous component, check its original name appears under Was. Omitted answers have no comparison. No list keys, IDs or revisions should appear.
3. For a late correction, check that the correction explanation stays separate from the stop reason. Compare the same three answer fields before deciding.

### Late evidence about a temporary fix (#1726)

No screen sends these yet, so a script does, through the public routes and the phone's sync push. Start the launcher with `HUM_FIXTURE=late-fixes`, or run `HUM_URL=<api> node scripts/dev-fixture-late-fixes.mjs` once on a live run (`endpoints.api` in `run.json`). It lets corrective work be completed without close-out answers, makes the jobs, sends ten statements too late, fails if the review queue doesn't read back as below, and prints the codes. Sam reviews. Dana sees their own entries under `Sent for review`.

Every job below is Closed and its asset In service. The original jobs of the first two entries are In progress on Drive Motor M-304 and Complete on Cooling Fan F-304: neither may show as the entry's job.

| Author | Job shown, and opened | Asset on the opened job | `Temporary fix` | `Repair job` | `Times reopened` |
| --- | --- | --- | --- | --- | --- |
| Dana | Replace air line and belt | Palletizer PZ-1 | This work resolved it | the code of Clamp leaking air line | no row |
| Dana | Replace air line and belt | Palletizer PZ-1 | This work resolved it | the code of Tape torn infeed belt | no row |
| Dana | Shim dock leveller lip | Dock Leveller DL-1 | This fix was temporary | its own code | no row |
| Mei | Shim dock leveller lip | Dock Leveller DL-1 | Resolved elsewhere, with `Reason` | its own code | no row |
| Priya | Replace cooling hose | Cooling Fan F-304 | Linked to work that will fix it for good | the code of Clamp leaking air line | no row |
| Dana | Wedge loose guard: lasting repair | Palletizer PZ-1 | This work didn’t resolve it | the code of Wedge loose guard | no row |
| Dana | Tie back loose cable: lasting repair | Palletizer PZ-1 | Not sure this work resolved it | the code of Tie back loose cable | no row |
| Dana | Replace gland | Palletizer PZ-1 | This work resolved it | the code of Pack leaking gland | no row |
| Dana | Replace gland | Palletizer PZ-1 | This work resolved it | that code, `after it was reopened` | no row |
| Dana | Replace guide rail | Palletizer PZ-1 | This work resolved it | the code of Shim worn guide rail | the code of Replace guide rail, then ` · 2` |

- **Web:** `Conflict Inbox` → `Review queue`. The sheet says `Arrived after this work order was Closed`, `Open work order` opens the job in the table, and the button reads `Accept & attach (status unchanged)`.
- **iPhone and Pixel:** `Inbox` → `Review queue`. The row reads `Temporary fix · edit to a Closed work order`, the record line opens the job in the table, and the button reads `Accept & attach (status unchanged)`.
- **`Times reopened`** counts the job shown. It has that job’s code, because `Repair job` names another one.
- **Deciding:** after the Undo period the job's status, Activity and finish time are as before, and both clients still show it Closed. Accept Dana's `This fix was temporary` before Mei's `Resolved elsewhere`, or Hum refuses the second: it waits for the first.

An entry whose job is hidden or missing can't be made here. A person opens every job at a site or none of them, so someone who can't open the job doesn't get the entry either. Only undoing an import removes a job, and that isn't scripted. `apps/web/test/review-model.test.ts`, `apps/mobile/test/inbox.test.ts` and `apps/server/test/temporary-fixes-late-1726.test.ts` hold what shows then: no job, no `Open`, and `A work order that isn’t available here`, which also stands in for that job’s code in `Times reopened`.

## Gotchas

The reviewer needs Supervisor, Manager or Admin and must be a different person from the author. An edit made after the phone has learned the asset is Retired cannot produce the required late entry. Retirement/restore changes asset state and history; run this journey only on the disposable fixture.
