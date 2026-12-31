# Visual review evidence, PR #1779, Web only

Verdict: **HOLD: replacement head pending**. No PASS on this head.

- Head `b12ddff16b47054ba22382777482b49a4877655d`, base `e4d7aaaf87dba34f4ba1fe76b8423ac772471dc3`. Reviewer model: Claude Opus 5.6.
- Headless Chromium through Playwright on two verify-hum instances (doctor passed before and after driving). Invented fixture data only.
- Head entries read 23:56 and base entries 23:57, because each database was seeded separately. Codes match on both: WO-0001 is the inspection, WO-0002 the linked repair, WO-0007 and WO-0008 the long-content pair. WO-0005 and WO-0006 are left from a first try that stopped before scheduling.
- A narrow browser is not a phone. Nothing here covers iOS or Android. No screen reader was run.

## Coverage on head

| Surface | Viewport | Theme | Zoom / text | Result |
|---|---|---|---|---|
| Audit rows and both entries | 1440, 390 | light, dark | 100% | OK |
| Audit rows and both entries | 1024 | light | 100% | OK, entry opens over the page |
| WO-0001 Activity, All activity, Open in audit trail, both entries | 1440, 390 | light, dark | 100% | OK |
| All of the above | 1440 window, 720 CSS px | light, dark | real browser zoom 200% | OK, entry scrolls by keyboard |
| Entries, Activity, All activity | 1440, 390 | light | text doubled by script | Entries whole; Activity cut (finding 2) |
| Long content, WO-0007 | 1440, 390, zoom | light, dark | 100%, 200% | Entries whole; Activity cut (finding 2) |
| Loading, failed, recovered, offline, empty | 1440 | light | 100% | OK |
| Technician, Planner, Storekeeper | 1440 | light | 100% | OK: decision in Activity, no Audit trail |
| Undone linked work order, WO-0010 to WO-0009 | 1440, 390 | light (entry also dark at 1440) | 100% | Finding 1 |

Text was doubled by script because Hum sets these sizes in px, so the browser's default font size changes nothing (base too).

## Findings

1. **Must be settled on the replacement head.** After the linked work order is undone, the entry, Activity and All activity still say `WO-0009 Reseat guard switch G-7`. The checklist has dropped it. Expected `Not available` (DESIGN.md, *Audit wording*, and the PR's own text). Route used, by signed-in API: import a work order, link it, cancel it, undo the import. Hum refuses the undo while the linked order is open. Base sends the same value but its screens never show it. See `shots/head-undone-*`.
2. **Minor.** Activity keeps two lines with the step first, so a long step hides the linked work order or reason. Doubled text also cuts it. All activity and the entry show it whole. See `shots/head-1440-light-long-activity.png`, `shots/head-state-textx2-390-activity.png`.
3. **Minor.** In that same line a code can break after its hyphen: `WO-` / `0009`. See `shots/head-undone-after-1440-light-activity.png`.
4. **Minor, wording for Ife.** At 1440 the table row shows only the cut step; `+1 more field` is not visible. The row's text for assistive technology has it. The checklist result row does the same on base.

## Base-only

- Closing an entry with X (every width), or with Escape when it is over the page, leaves focus on the page body.
- `Open in audit trail` leaves focus on the page body.
- Browser Back leaves Hum from these screens, seen on head only; the PR does not touch navigation.
- axe `region` (moderate, 3 nodes) in the top bar at 1440.

## Measurements

- Text contrast on the new lines: lowest 5.36:1 light, 8.70:1 dark.
- axe-core 4.10.3 (outside the repo): the same results on head and base.
- Close button at 390: 28 x 28. `Open in audit trail`: 108 x 19 (same height on base).
- Row position is unchanged after closing an entry, at 1440 and 390.
- Console errors: two 401s before sign-in, and the failures these checks caused on purpose.

## Folders

- `shots/`: screenshots and two recordings. `head-` and `base-` files with the same ending match. Only those named in the report were each checked as evidence.
- `ax/`: accessibility trees. `data/`: axe, contrast, target and focus results. `scripts/`: the long-content and undo fixtures; they read the synthetic password from the checkout.
