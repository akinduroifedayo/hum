# #1734: the direct job on iPhone, and the merges with #1771, #1776 and #1778

**Newest head: `664d439214d136d9bddeaad5a914da55871fa125`**, a merge of `e60730542` and main `affeff959`. Section 7 covers it. Sections 1 to 6 describe `e60730542`, and the direct job is unchanged since.

PR branch head `e60730542f90a6a9f7c22288166aa815ea5e834a`, a merge of `099c3e0a8186bc1d9ae715d8bd0210b597964951` (this branch) and `d6ce2e88d` (main, #1771). It also carries `32563e205`, the failing tests. No device was used.

## 1. The direct job

**What it does.** On an iPhone, a job opened from a report's Records, or from an asset's stop sheet, is drawn in the app's own window at the tap. The sheets are removed in the same update and leave over it. It waits on no window event. There is no slide on open and no slide-down on Back.

**Why late events can't hurt.** The sheets that would hear `onDismiss` are gone at the tap, so a late one has nothing to act on.

**What is removed.** The wait chain in Records, the stop sheet and Link. The other `useWindowLeave` users are unchanged.

**Only this route.** `layer` is set in two places in `PhoneShell.tsx`, and only when a sheet says it is leaving. Android, the asset page's own link and the other ways to a job keep the window. Combined records keep it too.

### Taps: an assumption, not a proof

UIKit is taken to keep its transition container over the app until a sheet has gone. So a finger that reaches the job, or Back, finds the way clear. Taps have no guard, wait or swallowed press. The comment is at `onJobLayer` in `apps/mobile/src/work-orders/job-layer.ts`.

The fake keeps touches off while a sheet leaves. The test named `ASSUMPTION` lets them through and shows what would break: Records after Back, or the job's sheet, is refused and never shows.

### Windows nobody taps for, in the half second after the tap

| Window | Can it fire? | What happens |
| --- | --- | --- |
| Pressed notification while a job's sheet is up | Yes | Dropped, as before. Tested. |
| Pressed notification in the half second after the tap | Only by pressing a banner that fast | **Left alone.** iOS could refuse its window, and it would stay hidden until the app restarts. No `onDismiss` can arrive any more, and waiting for a touch would hold up ordinary presses. |
| An Inbox record opening once its sync lands | Only if it was pressed just before | **Left alone**, with the same result. Main has this risk over Records already. |
| Ask Hum | No | It closes on a page change and comes back as a strip that needs a tap. |
| Purchase or transfer window | No | Only from a press. |
| A sheet of the job itself | No | This route asks for none. |
| Native alerts | Yes | They have a window of their own. |

### What a person would notice on an iPhone

- The job is there as the sheets leave, and Back shows Records or the asset page with no slide.
- If the job leaves the phone while it is open, the job and Records both close, with "This record is no longer available at this site." Bringing Records back by itself could be refused.
- A rejection on such a job counts as seen from the first touch. Reading it without touching doesn't count.
- VoiceOver goes to the job's title, and back to the row it was opened from.
- Android: nothing.

### What the tests can't show

- That UIKit keeps touches off the app while a sheet leaves, for a finger and for VoiceOver.
- That VoiceOver lands on the title after React Native's own focus restore. The view it restores to is hidden by then.
- How the handoff looks.

### DESIGN.md

Added under *Phones (`144-20` to `144-32`)*: "On an iPhone, a job opened from a report's Records or an asset's stop is there as the sheets leave, with no slide, and Back returns with no slide-down (Ife, 2026-12-30, #1734)." No rule contradicted it. The verify-hum guides don't describe this arrival, so none changed.

## 2. The merge with #1771

### Conflicts

| File | Settled |
| --- | --- |
| `InboxTab.tsx` | All three conditions kept. `asset_downtime`: the stop's own rows. `checklist_signoff`: none. An entry on a refused follow-up: main's list. |
| `inbox/copy.ts` | Both refusals kept. The stop one answers only `asset_downtime`, and the finding one only finding answers and `checklist_finding_…` details. |
| `device/store.ts` | Both SQL conditions and both reasons kept. Two `?` in order: the sites, then the held changes. The stop condition has none. |
| `audit.ts` | Both tables in both lists. |
| Four upgrade tests | 0257, 0258, 0260 in that order. |
| `late-migration.test.ts` | One list, sorted, in all seven places. Two install orders added. |
| `restore-states.test.ts`, `restore-trigger-review.md` | Measured counts, below. |
| `api-changelog.md` | Both notes. The two API files were rebuilt by the script. |

### Two errors Git's merge hid

- `timeZone` was merged into `InboxTab` twice. One is gone.
- A stop recorded on a refused follow-up would have shown "What you entered" twice, once from each side. It now shows once, in the stop form's words. The new Inbox test fails without the fix.

### Migrations

0240, 0257, 0258 and 0260 are byte for byte as on their own sides. 0258 and 0257/0260 replace no function, trigger or constraint in common, so no new migration is needed.

### Counts, measured on freshly migrated databases

| File | Total | Main | Branch | Measured |
| --- | --- | --- | --- | --- |
| `restore-states.test.ts`, `restore-trigger-review.md` | triggers | 954 | 955 | **961** |
| the same | tables with a trigger | 175 | 175 | **176** |
| `restore-trigger-review.md` | rows in its list | 175 | 175 | **176** |
| the same | tables guarded against an undone work order | 35, plus 1 in words | 35, plus 1 in words | **35 at 0227, 37 now** |
| none (not written down) | all public tables | 196 | 196 | **197** |
| none (not written down) | tables with an audit trigger | 153 | 153 | **154** |

"175 public tables" counted tables that have a trigger. The 35 is right for 0227, so it stays and the text now adds that there are 37. Base was 948 triggers: #1771 adds 6 and this branch 7.

`schema-contract.test.ts`, `registry.test.ts` and the restore fixtures hold lists, not totals. Both tables are in each. `full-export.md` has no such total.

### Upgrades

New test `stops-and-findings-upgrade-1734.test.ts`. A fresh install, one with the findings that takes 0258, and one with the stops that takes 0257 and 0260 all end with the same functions, triggers and constraints. Every record of both kinds and its audit entries survive.

### One Inbox with both

New test `stop-and-finding-inbox-1734.test.ts`: a refused stop, its restart, a finding answer, a follow-up, and time and a stop on that follow-up. Each has its own words, record and actions. Discarding one leaves the others, before and after the site is lost.

After the site is lost, a refused finding answer goes with it, as on main. The stops and what is on the follow-up stay.

### What a person would notice from the merge

- **Both phones:** main's findings and the move to another job work beside the stops. A stop on a refused follow-up shows its times in the stop form's words, and names the asset.
- **Web:** both features side by side, nothing else.

## 3. Sync model

`touches-after.txt` lists 12 files on the merged head. Before the merge commit it also listed `checklists.ts` and `sync/work-orders.ts`, which are now exactly main's. I read those too. **No effect: the model and its script are unchanged, so it wasn't run.**

| Files | Result |
| --- | --- |
| `device/store.ts` | The merged line decides which refused changes stay on a phone that lost the site. The model covers discards only while the author has access, so this is outside it. A moved entry is a resend, which #1771 listed as outside. No queue, send or receipt step changed. |
| `sync.ts`, `sync/work-orders.ts`, `protocol.ts` | A finding answer and a stop are each one insert under the client's id with an ordinary receipt. `accepted_id` and `downtime_id` only add a field to it. |
| `checklists.ts`, `work-orders.ts` | A follow-up can be refused for one more reason. That is the modelled refusal. |
| `access.ts`, `auth.ts`, `people.ts`, `assets.ts`, `sync/assets.ts` | This branch's stop permission and stop reads. No modelled role or session step changed. |
| `SignedIn.tsx`, `inbox/model.ts`, `review.ts` | What shows and in which words. |

The transition commit touches none of these files.

## 4. Runs

| Run | Result |
| --- | --- |
| `stop-handoff-1734` at `32563e205` (`failing-run.log`) | 84 tests, 57 pass, **27 fail** |
| `stop-handoff-1734` on the merge (`handoff-after.log`) | 294 tests, **294 pass** |
| `stop-and-finding-inbox-1734` (`inbox-both.log`) | 5 pass |
| Upgrades and late migrations (`upgrades.log`) | 30 pass |
| Whole phone suite, four parts | 12,524 pass, 0 fail |
| Whole db suite | 426 pass, 0 fail |
| Whole sync suite | 120 pass, 0 fail |
| Whole session and i18n suites | 2,696 pass, 0 fail |
| Server, 158 files: inbox, requests, stops, checklists, findings, sync, audit, export, restore, upgrades, reports | 1,795 pass, 0 fail |
| Web, 106 files: downtime, checklists, inbox, reports and others | 1,543 pass, 0 fail |
| API docs tests, and a rebuild that changes nothing | 27 pass |
| Lint, typecheck, build | pass |

The first whole phone run, on the transition alone, failed. PostgreSQL was off, two shell tests had no stand-in for the new helpers, and three tests matched old source text. I fixed those before the merge. The transition alone wasn't run whole again; the merged run covers it.

## 5. Gaps

- Everything under "What the tests can't show".
- A notification pressed within half a second of the row.
- A restart recorded with no signal for a stop on a refused follow-up doesn't move with that stop. It stays under Needs review. Main has this already.
- The whole server and web suites weren't run here, only the files listed. CI runs them.

## 6. Device recheck

1. **The assumption.** Open a job from Records. While the sheets are still moving, tap the job's Back and then its status button. Nothing should answer until they have gone. Repeat with VoiceOver on. If either answers early and then nothing opens, stop: Hum needs a guard.
2. Link a stop to a job, then tap the job at once. It is there as the sheets leave.
3. The same with a stop already linked, a Records row straight to its job, and an asset's stop.
4. Tap a job just as Restart, Correct and Unlink close.
5. Press Back as soon as it answers. Records returns to the same rows and scroll. Open the same row again.
6. With VoiceOver, focus lands on the job's title, and on the row after Back.
7. On the job: a rejection, a message at the bottom, light to dark, the keyboard, the safe areas, Reduce Motion.
8. Right after the sheets leave, open status, hold and Ask Hum.

## 7. The merge with #1776 and #1778 (`664d43921`)

One merge of main `affeff959`, which contains both. #1776 was first merged alone and checked, then dropped before a commit.

### Conflicts

| File | Settled |
| --- | --- |
| `audit.ts`, seven places | `stop_observation` and `pm_coverage_exception` in every list, and both `case` branches with their own words and #1734's comment. |
| `restore-imports.test.ts` | Both tables, in alphabetical order. |
| `restore-states.test.ts` | Both names, and measured totals. |
| `restore-trigger-review.md` | Measured totals through 0261, both sides' text, a row for each table. |
| `comments-from-keys-order-1473.test.ts` | 0258, then 0261. Both need 0169's link check, and the comment says so. |
| `late-migration.test.ts` | 0257, 0258, 0260, 0261. Every older case is kept and two are added: 0258 and 0261 in either order. Only the case that lacks 0169 needs 0261, as on main. |

### Counts, measured on a freshly migrated database

| Total | Main | Branch | Measured |
| --- | --- | --- | --- |
| triggers | 960 | 961 | **967** |
| tables with a trigger | 176 | 176 | **177** (Git merged 176 without a conflict) |
| rows in the document's list | 176 | 176 | **177**, the same names as the database |
| tables guarded against an undone work order | 36 | 37 | **37** (35 at 0227) |
| all public tables (not written down) | 197 | 197 | **198** |
| tables with an audit trigger (not written down) | 154 | 154 | **155** |

The last two rows and main's guard count of 36 are worked out from the measured total, not measured on main.

### What Git merged alone

Each of the other files both sides changed holds exactly both sides' lines, with none doubled or missing. The API reference rebuilds with no difference. The wrong "176 tables" was the only silent error.

### Migrations

0240, 0257, 0258, 0260 and 0261 are byte for byte. 0261 makes only its own table, function and triggers, so it replaces nothing of 0258's. `stops-and-findings-upgrade-1734` now also takes 0261 before and after 0258, and keeps every record.

PM coverage reads no downtime, so a stop with no work order can't affect it.

### Sync

The same 12 files are listed. Of those, only `work-orders.ts` changed: #1776's similar-fixes read, which is no modelled step. The model wasn't run.

### Runs

| Run | Result |
| --- | --- |
| Server, 77 files (`server-files-1778.txt`): restore, upgrades, export, audit, permissions, undo, stops, findings, and #1776's and #1778's own | 1,177 pass, 0 fail |
| db: late migrations, upgrades, schema contract, comment order | 90 pass, 0 fail |
| Phone: handoff, both Inbox kinds, and #1776's three | 457 pass, 0 fail |
| API docs and session | 40 pass, 0 fail |
| Web: the two import files that read the web catalog. #1778 has no web test of its own. | 111 pass, 0 fail |
| Lint, typecheck | pass |

In an earlier run, `cited-repair-1695` failed two tests with lint, typecheck and three other test runs going at once. It passed alone, as root and as `postgres`, and in the final run. The likely cause is its PDF reading running out of time under load; I didn't confirm that.

No whole suite and no build ran on this head.
