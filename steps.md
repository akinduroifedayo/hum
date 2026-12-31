# Steps and results

## Setup

- Separate fresh checkouts and databases for each commit, launched with verify-hum. Doctor exited 0 for all three before driving and again before cleanup; it checks that the served source is the recorded revision with no tracked change.
- Head ran twice, each on a fresh database. Items 1 to 4 ran on the first. Images, item 5, the accessibility tree and the recording ran on the second, so its records match the other builds.
- Headless Chromium. Close-out requirements were switched off at the sample site through the settings API. Work, results and other people's answers went through the API; the person under test used the page.
- An earlier head launch was discarded before any driving: installing another checkout touched files shared by the pnpm store, which restarted the server and changed the process Doctor expected.

## The merge

- `git show --remerge-diff 80b0cc20` prints nothing, and `git merge-tree --write-tree` of the parents gives the head's own tree, a5514dda.
- `apps/web/src/work-orders`, `checklist-model.ts`, `checklist.css`, `work-orders-{api,copy,model}.ts`, `packages/session/src/findings.ts`, `apps/server/src/{findings,checklists}.ts` and all of `packages/db/migrations` have the same git hash on ac96ecbb and the head.
- Every web file that changed is main's version exactly.
- `requests.css` only adds rules, each under a `.req-help-line` or `.req-similar` class that no finding screen uses.
- `api-call.ts` adds one path to the reads sent as POST. Run with a stand-in fetch on both builds, the finding response path still counts as a write when answered and as nothing when its reply is lost. Only the matches path changed.
- `Shell.tsx` and `WorkSheet.tsx` pass one flag to the asset report. The catalog only adds keys.
- Computed styles and sizes of the step and both dialogs were compared between ac96ecbb and the head at 1440 and 390, light and dark. The dialogs have no difference. The step differs only in the width of the label holding the time (21:08 and 21:12).

## Items 1 to 4: Priya Nair, 1440x900 light; Dana Reyes, 390x844 dark

Results were the same for both. After each save the page, API and database agreed, the Fail result, sign-off and Complete status were unchanged, and all of it was the same after a reload.

| Case | Result | Rows |
|---|---|---|
| 1 link, Cancel | closes, focus on Link existing work order | 0 |
| 1 link, nothing chosen | "Choose a work order.", no request | 0 |
| 1 link, saved | linked, Responsible: Marco Vélez, focus on the step in view | 1 link |
| 2 reason, Cancel | closes, focus on No action needed | 0 |
| 2 blank, then only spaces | "Say why no action is needed.", no request, focus on the field | 0 |
| 2 reason, saved | reason, person and time under the Fail, focus on the step | 1 reason |
| 3 link, reply lost, offline | Hum answered 201; dialog says it may be saved; Link waits | 1 link |
| 3 link, reconnected | closes as saved in about 0.4 s, focus on the step | 1 link |
| 3 reason, reply lost, offline | as for the link | 1 reason |
| 3 reason, reconnected | closes as saved in about 0.6 s, focus on the step | 1 reason |
| 4 stale link after another person's reason | refused, choice kept, Link off, focus on Cancel; the reason stands | 1 reason |
| 4 the same link by API | 409 checklist_finding_decided | 1 reason |

Items 2 and 3 (reason) stopped on the first try because the script could not get back to the list while an order was open. They were rerun after fixing the script.

## Item 5: a staff report with similar requests

Priya at 1440 light and Dana at 390 dark on the head; Priya at 1440 light on main, for comparison.

- The link appears, the list shows two requests, one opens, Back to similar requests puts focus on it, and Back to report keeps the draft with focus on the link. Nothing was sent.
- Then, without a page load, to the inspection: the step's computed styles were the same as before the report was opened, and a link saved as usual (1 row, focus on the step). The report opened again afterwards.
- Two console messages, neither from this merge: a duplicate React key on the asset pages, also on 072fc00c, and a PressResponder warning on work order pages, also on ac96ecbb and 072fc00c. No request failed apart from ones the page itself cancelled on leaving.
- The first try was refused because a Requester can't send from the app at this site; the sample requests were sent by staff instead.

## Views

- 1440x900 and 390x844, light and dark: step, link dialog, reason dialog. No overflow, clipping or control outside its dialog.
- 200%: Chromium's own page zoom, set in the profile, in a 1440x913 window. Width became 720 CSS px. No overflow; the dialogs fill the window with their buttons in view.
- `data/accessibility.txt` has the tree and Tab order. They match the 9aa1b924 record.

## Not run here

- Carried over from 9aa1b924: reduced motion. From 15561aff: 320 px, long titles, and access removed with the dialog open. Between those heads and this one the dialog, checklist and stylesheet files are the same; in the work order folder only the similar past fixes card's key changed, which was reviewed at ac96ecbb. `packages/session/src/findings.ts` and `apps/server/src/findings.ts` changed after 15561aff, in how the order of answers is decided, which was rechecked at 9aa1b924.
- Full test suite (CI), other browsers, phones and a real screen reader. Paper boards can't be reached from the cloud; DESIGN.md and the shipped checklist were used.
