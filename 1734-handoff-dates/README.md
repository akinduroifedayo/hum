# #1734: phone handoff, dates and the merge with main

Head `a17382e82`: phone fixes `6c4b5639f` merged with main `e08094a38`. Invented data. No device was used.

| File | What it shows |
| --- | --- |
| `handoff-before.txt`, `handoff-after.txt` | `stop-handoff-1734` on the old source (43 fail, 12 pass) and the new (55 pass) |
| `dates-before.txt`, `dates-after.txt` | `stop-forms-layout-1734` on the old source (84 fail, 477 pass) and the new (562 pass) |
| `upgrade-orders.test.ts`, `upgrades.txt` | 0240 then 0258, 0258 then 0240, and a fresh database: 3 pass |
| `report-dates.test.ts`, `report-dates.txt` | A stop with no work order in rolling and fixed dates, for current and older clients: 3 pass |

The two `.test.ts` probes are not in the branch. Run them from `packages/db/test/` and `apps/server/test/`.

The handoff tests use a strict fake of the iPhone presenter, built from React Native's source. They don't reproduce the freeze on UIKit, and don't show why an already-linked job opened.

## Sync model

Checked again at `8d49473f2`, which merges main `072fc00cd` (#1763) into `a17382e82`. `check.mjs --touches origin/main` lists the same 12 files: `SignedIn.tsx`, `inbox/model.ts` (phone); `access.ts`, `assets.ts`, `auth.ts`, `people.ts`, `sync.ts`, `sync/assets.ts`, `work-orders.ts` (server); `session/src/review.ts`; `sync/src/device/store.ts`, `sync/src/protocol.ts`.

No effect on a modelled step, so the model and its script are unchanged and were not run:

- The phone keeps a stop filed under another one longer, until the stop that took it is on the phone. `PhoneKeepsUntilStored` still holds.
- A sender who lost the site but is still signed in can discard their own refused stop, as they already could a report. It writes nothing into the record. An ended session still can't, so `EndedUploadsNothing` and `DiscardWritesNothing` hold.
- The stop permission is saved in the same transaction as the roles. Roles are read and ended as before.
- The rest adds fields to answers, hides a work order the reader can't open, or changes words.

Since `a17382e82`, one listed file changed: `SignedIn.tsx`, from #1763. It gives a staff report's sheet a way to look up similar requests: two reads that go straight to the server while online. It doesn't touch the sync lane, the device store or the sign-out cleanup, and sending a report is as it was. This branch's own diff in the 12 files is the same as before, so the result is still no effect.
