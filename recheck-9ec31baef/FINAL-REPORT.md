# Final report: independent Web visual review of PR #1779

## 1. Web verdict: PASS

- Head `9ec31baef09e7d4be9c7444f7fb2c05e645c7fb8`, base `e4d7aaaf87dba34f4ba1fe76b8423ac772471dc3`. The PR head was still this SHA after the last check.
- The replacement head fixes the undone linked work order: it reads "Not available" for Viewer and Admin, and the step and the no-action reason stay.
- Only `apps/server/src/audit.ts` and `apps/server/test/findings-1701.test.ts` changed since `b12ddff16`.
- The entry scroll problem in section 4 (finding 5) does not change the verdict. The reason is given there.

## 2. Review line

Visual review | Web | PASS | 9ec31baef09e7d4be9c7444f7fb2c05e645c7fb8 | Claude Opus 5.6 (claude-opus-5-6) | https://raw.githubusercontent.com/akinduroifedayo/hum/eaee760791381f7420f20d7259fcff9db83fb7ab/recheck-9ec31baef/shots/after-admin-1440-light-entry-undo-linked.png | https://raw.githubusercontent.com/akinduroifedayo/hum/eaee760791381f7420f20d7259fcff9db83fb7ab/recheck-9ec31baef/shots/recording-head-1440-light.webm

## 3. Coverage

Run on this head, headless Chromium unless a row says otherwise:

| Surface | Viewport | Theme | Zoom | Result |
|---|---|---|---|---|
| Viewer: Activity, All activity, link visible then undone | 1440, 390 | light, dark | 100% | OK |
| Viewer: same screens | 1440 window, 720 CSS px | light, dark | real 200% | OK |
| Admin: Audit trail row, entry, Activity, All activity, both states | 1440, 390 | light, dark | 100% | OK |
| Admin: same screens | 1440 window, 720 CSS px | light, dark | real 200% | OK in Chromium; finding 5 |
| WO-0001: linked WO-0002, step and reason, Viewer and Admin | 1440, 390, zoom | light, dark | 100%, 200% | OK |
| Technician, Planner: All activity | 1440 | light | 100% | OK |
| Browser Back and Forward, head and base | 1440 | light | 100% | Same on both |
| Entry by keyboard, Firefox 162 | 720 x 450 CSS px at 2x | light, dark | 200% layout | OK |
| Entry by keyboard, WebKitGTK 2.52.6 | 720 x 450 CSS px | light | 200% layout | Finding 5 |
| Recordings | 1440 light, 390 dark | | 100% | Frames checked |

The Viewer has no Audit trail and no "Open in audit trail", so cannot reach the entry.

Undo route: import a location, asset and work order (WO-0005), link it to a failed step on WO-0006, cancel it, undo the import. The Viewer then got 404 for WO-0005. The Viewer was made through the people and invite routes. No direct database writes.

- The old code, title and UUID are gone from the text, accessibility tree and HTML of the row, entry, Activity and All activity in all 12 runs.
- Raw history responses for five roles: the linked field is the only value that changed; 210 other compared entries are identical. The audit CSV also says "Not available" there.
- Separate matter: WO-0005's own audit records still carry its code, title and ID. Admin sees them in the Audit trail; the other roles can read them only by API with the ID. Base does the same.
- Regression: "Part issued" still shows `WO-0001 Replace bearing on M-304` for Technician and Planner, and "Follow-up of WO-0001" is named in the responses for all five roles.
- Contrast of "Not available": at least 5.36:1 light, 8.70:1 dark.

Earlier evidence, from `b12ddff16` only: long content, text doubled by script, 1024 width, loading, failed, offline and empty states, reduced motion. No web file changed since.

## 4. Findings

No blockers.

### Finding 2. Minor, for Ife: a long step can hide the decision in Activity
- Steps: answer a finding whose step title is long, then open the work order.
- Expected: the reason or linked work order is visible. Observed: two lines with the step first, so the decision is cut. All activity and the entry show it.
- Evidence, earlier head: https://raw.githubusercontent.com/akinduroifedayo/hum/eaee760791381f7420f20d7259fcff9db83fb7ab/shots/head-1440-light-long-activity.png
- Fix: shorten the step first, or give the decision its own line.

### Finding 3. Minor, for Ife: a code can break across lines
- Steps: open WO-0006 at 1440 while the link is visible.
- Expected: `WO-0005` on one line. Observed: `WO-` / `0005`.
- Evidence: https://raw.githubusercontent.com/akinduroifedayo/hum/eaee760791381f7420f20d7259fcff9db83fb7ab/recheck-9ec31baef/shots/before-viewer-1440-light-undo-activity.png
- Fix: stop codes from wrapping.

### Finding 4. Minor, taste, for Ife: the 1440 table row does not show the decision
- Steps: open the Audit trail at 1440, find a "Work order linked to finding" row.
- Expected: some sign of the decision. Observed: only the cut step; "+1 more field" is out of view. At 390 it is visible.
- Evidence: https://raw.githubusercontent.com/akinduroifedayo/hum/eaee760791381f7420f20d7259fcff9db83fb7ab/recheck-9ec31baef/shots/after-admin-1440-light-row.png
- Fix: keep "+1 more field" visible, or show the decision first.

### Finding 5. Moderate, not a blocker: a tall entry cannot be scrolled by keyboard in WebKit at 200% zoom
Classification: **already on base, and made reachable for these two entries by this PR.**

axe rule: `scrollable-region-focusable`, serious, 1 node, `.rail-body`. Chromium at real 200% zoom; light and dark gave the same numbers:

| Entry | Build | axe | scrollHeight | clientHeight | Focusable child |
|---|---|---|---|---|---|
| Work order linked to finding | base | none | 307 | 307 | no |
| Work order linked to finding | head | the rule above | 473 | 307 | no |
| Finding needs no action | base | none | 307 | 307 | no |
| Finding needs no action | head | the rule above | 453 | 307 | no |
| Checklist result recorded | base | the rule above | 453 | 307 | no |
| Checklist result recorded | head | the rule above | 453 | 307 | no |

`.rail-body` has no `tabindex` on either build. On base the two finding entries fit because they do not show the decision at all.

Keyboard only, on head: Enter to open, Tab, then arrow keys.

| Engine | Tab goes to | Last field reached | Footer |
|---|---|---|---|
| Chromium 159 (light, dark) | the scroll area | yes, all three entries | always visible |
| Firefox 162 (light, dark) | the scroll area | yes, all three entries | always visible |
| WebKitGTK 2.52.6 (light) | out of the entry, to "Search and commands" | **no**, all three entries | always visible |

- The footer is outside the scroll area, so it never needs scrolling.
- In WebKitGTK, arrow keys, Page Down and End left the entry at scroll position 0. On base "Checklist result recorded" behaves the same.
- Control: with `tabindex="0"` added to `.rail-body` in the page, the same arrow keys reached the last field in WebKitGTK. This is also the fix.
- In WebKitGTK the decision can still be read by keyboard in the work order's All activity.
- Why it does not change the verdict: the fault is in the shared panel and is on base; it takes a short window or 200% zoom; and the same words are reachable by keyboard elsewhere in the same browser. This is a judgement. If the team's bar is that every new line must be keyboard reachable in the entry itself in Safari, fix it before merge.
- Expected: the entry scrolls by keyboard in every browser. Fix: make `.rail-body` focusable with a name when it scrolls.
- Evidence: `scroll-check/*.json`, `scroll-check/shots/scroll-webkitgtk-head-light-work-after-keys.png`, `scroll-check/shots/scroll-webkitgtk-base-light-checklist-after-keys.png`, `scroll-check/shots/scroll-webkitgtk-head-light-all-activity-after-keys.png`, `scroll-check/shots/scroll-firefox-head-light-work-after-keys.png`.

Correction: the README in this folder left this axe result out, and the earlier round did not run axe at 200% zoom.

### Base-only
- Browser Back leaves Hum from these screens, on head and base alike. The `AGENTS.md` history rule covers Discard with unsaved changes, so it does not apply.
- Closing an entry with X, or with Escape when it covers the page, drops focus to the page body. So does "Open in audit trail".
- axe `region`, moderate, 3 nodes, in the top bar at 1440.

## 5. Evidence

Everything in this folder up to commit `eaee760791381f7420f20d7259fcff9db83fb7ab` is under
https://raw.githubusercontent.com/akinduroifedayo/hum/eaee760791381f7420f20d7259fcff9db83fb7ab/recheck-9ec31baef/

- Undone, Admin entry: `shots/after-admin-{1440,390}-{light,dark}-entry-undo-linked.png`, `shots/after-admin-zoom200-{light,dark}-entry-undo-linked-scrolled.png`
- Undone, Viewer: `shots/after-viewer-{1440,390,zoom200}-{light,dark}-undo-{activity,all-activity}.png`
- Link visible: `shots/before-*`; WO-0001 after the undo: `shots/after-*-wo1-*`
- Technician and Planner: `shots/after-dana-*`, `shots/after-priya-*`
- Recordings: `shots/recording-head-1440-light.webm`, `shots/recording-head-390-dark.webm`
- Data: `data/api-history-by-role.json`, `data/after-*.json`, `data/before-*.json`, `data/back-head.txt`, `data/back-base.txt`; trees in `ax/`
- Entry scroll check, added in the commit that adds this file: `scroll-check/`

References: PR #1779, issues #1701 and #768, the supplied fixture, the test "hides an imported repair once it is cancelled and its import undone", `AGENTS.md`.
Session: https://claude.ai/code/session_0164NbrYgDfPqQ1LUHg2yEgh

## 6. Not checked

- Playwright's own WebKit and Firefox: their download hosts are blocked here. WebKitGTK came from Ubuntu packages and Firefox from conda-forge, outside the repository. WebKitGTK is not Safari, so Safari itself was not checked.
- WebKitGTK and Firefox used a 720 x 450 CSS px window, the size that 200% zoom gives, not the browsers' own zoom command. WebKitGTK ran in light only.
- Firefox on base stopped after the first entry (a script fault), so only head results count for Firefox. The base comparison rests on Chromium and WebKitGTK.
- "Part issued" was not opened in the scroll check; "Checklist result recorded" was used as the longer entry.
- Paper boards (no access), screen readers, iOS and Android.
- A linked work order at another site: Hum refuses that link, so it needs a direct database write.
- The repository's test suite: the new test was read and its route followed, not run.

## 7. Shutdown

Both instances and all browser drivers are stopped; the six ports are free. No product code was changed and the PR was not touched.
