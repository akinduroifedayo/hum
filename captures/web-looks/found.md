# Web looks on main 6fe7ad83 (25 December 2026)

Source checkout run by verify-hum, invented data only, headless Chromium through Playwright, 1440 px light unless a row says otherwise.
Data: about 467 work orders in every status, 176 assets, 142 parts, 90 purchases, a Guest, a PM whose meter has no reading, clashes, refusals, late entries, agent proposals, requests, serial spares.
Paths are under `apps/web/src/`. Lines are from 6fe7ad83. "Likely" lines come from reading the code; no fix was tried.
Phones: NOT RUN, no device here. The narrow widths below are browser widths.

## Broken, worst first

| # | Ticket | What a person sees | Numbers | Evidence | Likely file and line |
|---|---|---|---|---|---|
| B1 | #1361 | Settings rows and small text controls look the same while the mouse is held down as on hover. Rows: section list, People, Agents, Asset types, default PMs, link rows (QR codes, Provider setup, Target finish times). Controls: Rename, Change, breadcrumbs, filter chips, the password eye. Chosen People and Asset type rows too: no change at all. Buttons, switches, ticks, tiles and selects do change. | Light: rest #ffffff, hover #f8f9fc, held #f8f9fc. Chosen: #eaefff in all three. Dark: #161d2a, #1c2433, #1c2433. Chosen #20304f in all three. Hover and held pictures match pixel for pixel, `:active` true. Text stays 5.51:1 or more | `1361-pressed-vs-hover-light.png`, `-dark.png` | No `:active` rule beside sites.css:349, people.css:100, asset-types.css:143 and :183, default-pms.css:94, register.css:500, workflows.css:466. Pattern to follow: register.css:1332-1350 |
| B2 | #1353 | At 900 and 390 px wide, opening a part from a scrolled Parts list lands at the bottom of the part. Its name and Back button are out of view and keyboard focus is lost. | scrollTop 340 of 340 at 900 px, 593 of 593 at 390 px; focus on BODY. Seen twice at 900, once at 390. Purchases does this right | `1353-parts-back-2-record-900-light.png`, `-390-light.png` | parts/PartsPage.tsx:192-196 (`openPart` never resets the scroll or moves focus) |
| B3 | #1360 | On a work order, Issue part, Record removal and Link repair cost open stuck to the top edge of the window. The same Issue part dialog on a part page is centred. | Top 0 px on the work order, 141 px on the part page | `1360-order-issue-part-1440-light.png`, `1360-serial-removal-dialog-1440-light.png`, `1360-serial-link-cost-none-1440-light.png`; right: `1360-issue-part-from-part-1440-light.png` | work-orders.css:3703-3706: `.part-issues > * { margin-block: 0 }` also hits the dialog |
| B4 | #1360 | After a bin count is recorded, the list of bins jumps to the top, so the person loses their place. | scrollTop 4000 to 0 (and 2000 to 0). The register is removed while the list reloads. Focus goes to the page heading | `1360-bin-counts-scrolled-1440-light.png`, `1360-bin-count-saved-1440-light.png` | parts/PartsPage.tsx:1297-1300 (`loadList` puts the page back to loading; parts-model.ts:123) |
| B5 | #1360 | Approving a request says "Finish within 7 days, by 08:26." There is no day. | The comment above the code expects "by Thu 3 Dec, 11:46" | `1360-triage-approve-failed-1440-light.png` | triage-model.ts:220 (`siteClock` gives the time only) |
| B6 | #1360 | Merge with nothing chosen turns the circles red, but the sentence that says why is below the list, out of view. | View scrolls to the first choice; button at y 1821 in a 900 px window, message just above it | `1360-triage-merge-empty-1440-light.png` | requests/TriagePage.tsx:1465-1473 (message sits after the list) |
| B7 | #1360 | Keyboard focus is lost: opening or cancelling Correct and resend; settling a clash; keeping a late entry as a note; linking a repair cost; opening a repair work order from a spare. | `document.activeElement` is BODY. Correct and resend seen twice. Confirming an agent proposal does move to the next row | `1360-refusal-correct-1440-light.png`, `1360-clash-saved-1440-light.png`, `1360-review-kept-1440-light.png`, `1360-serial-linked-1440-light.png` | conflicts/RefusalSheet.tsx:296-305 and its Cancel; conflicts/ConflictInboxPage.tsx; parts/SerialRepair.tsx |
| B8 | #1360 | Closing Edit vendor puts focus on the Parts heading, not on the button. Edit offer returns to its button. Choose vendor opens with focus on the dialog, not on Find a vendor. | Same after Escape, Discard and Save | `1360-vendor-saved-1440-light.png`, `1360-vendor-choose-1440-light.png` | parts/VendorOffers.tsx:243-244 (button is disabled while the vendor loads); parts/VendorEditor.tsx:86 |
| B9 | #1361 | Dark: the hint "Find by code or name" in Audit search is too faint. | 3.67:1, needs 4.5:1. The browser's own grey (117,117,117) | `1361-settings-audit-1440-dark.png` | audit.css:172 (no `::placeholder` colour, unlike register.css:636) |
| B10 | #1361 | 390 px, both themes: day names in Crews & shifts run into each other. | Mon ends 128.4, Tue starts 126.7; Wed ends 175.8, Thu starts 173.6 | `1361-settings-crews-390-light.png`, `-dark.png` | schedule.css, `.sch-dates` |
| B11 | #1361 | 390 px, both themes: cards in Notifications are narrower than the heading and other settings. | Card at x 32, heading at 16; design says 16 px sides | `1361-settings-notifications-390-light.png`, `-dark.png` | settings.css:29 beats notifications.css:622, so 16 px is added twice |
| B12 | #1361 | 390 px, both themes: the Escalation manager box is indented from its label. | Box at x 65, label at 33 | `1361-purchasing-dirty-390-light.png`, `-dark.png` | ai.css:80 (`.ai-lane { margin-left: auto }`) with a fixed 292 px width |
| B13 | #1361 | The Audit trail table slides sideways a little at 1440 px. | Content 1001 px in 988 px; scrollLeft moves 0 to 13 | `1361-settings-audit-1440-light.png` | audit.css:493 (`.audit-inline-now`), one row runs to x 1480 |
| B14 | #1353 | The keyboard ring on an Assets row is thinner under the tick box. | Bottom edge missing from x 344 to 390, two rows at 3x | `1353-assets-row-focus-1440-light.png`, `-zoom-4-`, `-zoom-12-` | labels.css:143 paints over locations.css:634-637 |
| B15 | #1353 | "History" is cut off in the split job list. | 287 px of tabs in 283 px. With touch sizes only "His" shows | `1353-wo-split-row-focus-1440-light.png`, `1353-wo-touch-opened-1440-light.png` | work-orders.css:2873-2892 (`.nq-tabs`) |
| B16 | #1353 | With no results, Work orders drops its column header. The design says it stays, and Assets keeps it. | 0 header rows | `1353-wo-no-results-1440-light.png`, against `1353-assets-no-results-1440-light.png` | work-orders/WorkOrdersPage.tsx:2896 |
| B17 | #1353 | An asset with "Readings to check" wraps to two lines in a 40 px row. | About 8 px stray indent | `1353-assets-readings-to-check-row-1440-light.png` | assets.css:582 |
| B18 | #1353 | The "C" criticality tile touches the panel header line. | Tile top 545, line 544 | `1353-asset-types-1440-light.png` | asset-types.css:1384-1389 |
| B19 | #1360 | The "Why late" and "Record" filters touch the line above them. | Both at y 268.125 | `1360-review-1440-light.png` | conflicts/ReviewQueue.tsx:161 (`.review-filters`) |
| B20 | #1360 | Recovery plan: "Select all" and the row ticks don't line up. "Pick both a day and a shift." is at the top, not by the empty Shift field, and the field isn't marked. | x 121 against 113 | `1360-recovery-ticked-1440-light.png`, `1360-recovery-no-shift-1440-light.png` | reports/RecoveryPlate.tsx, reports/RecoveryPlan.tsx |

## Every check

| Ticket | Check | Result | Evidence | Numbers |
|---|---|---|---|---|
| #1351 | Home as a Guest | pass | `1351-guest-home-1440-light.png` | No sideways scroll, no page errors |
| #1353 | Work orders: scroll, sort, search with 366 open jobs | pass | `1353-wo-scrolled-`, `-sorted-`, `-slash-typed-` | Header stays at y 101; scroll 9000 kept through sort; "oil leak" 44 rows |
| #1353 | Work orders: shared edges and sideways scroll | pass | `1353-wo-scrolled-` | 1364 of 1364 px |
| #1353 | Work orders: no results | broken (B16) | `1353-wo-no-results-` | |
| #1353 | Work orders: keyboard | pass | `1353-wo-row-focus-deep-` | 2 px ring, row stays in view |
| #1353 | Work orders: touch (emulated in the browser) | pass, except B15 | `1353-wo-touch-*` | Swipe scrolls to 4002, tap sorts and keeps 4002, tap opens the job |
| #1353 | Asset types: no outline on the chosen type, focus clear | pass | `1353-asset-types-focus-selected-`, `-next-` | Fill only; ring 2 px |
| #1353 | Asset types: criticality tile | broken (B18) | `1353-asset-types-` | |
| #1353 | Footer on one line | pass | `1353-assets-end-ticked-` | "1-100 of 176" |
| #1353 | Assets bulk selection, pointer and keyboard | pass | `1353-assets-ticked-*`, `-end-ticked-` | Scroll 2500 to 2500, row y 603 to 603, focus stays, last row clear of the bar |
| #1353 | Focus on a split list row | pass | `1353-wo-split-row-focus-` | Row 655-711 inside 100-900 |
| #1353 | Focus on a register row | broken (B14) | `1353-assets-row-focus-` | |
| #1353 | Resizing in Parts and Purchases | pass | `1353-parts-divider-*`, `1353-purchases-divider-*` | 280 to 480 px, arrows 10 and 40 px, Enter gives 376 |
| #1353 | Back restores search, filter, scroll and focus | pass | `1353-parts-back-3-*`, `1353-purchases-back-3-*` | Scroll 700 to 700, focus on the row |
| #1353 | The part that opens before Back | broken (B2) | `1353-parts-back-2-*` | |
| #1355 | PM without a reading | pass | `1355-pm-no-reading-*` | No 0 reading, no chart, nothing late |
| #1360 | PM radios far down the form, pointer and keyboard | pass | `1360-pm-radio-*` | Scroll 175 to 175 and 622 to 622; chosen in view |
| #1360 | Close-out ticks in blue | pass | `1360-close-out-ticks-*` | rgb(48,79,211) |
| #1360 | Clash | pass, except focus (B7) | `1360-clash-*` | Corrected value saved |
| #1360 | Refusal | broken (B7), look is right | `1360-refusal-*` | "Send again" with an empty field marks it; not resent |
| #1360 | Review queue | pass, except B7 and B19 | `1360-review-*` | Failed save keeps the typed reason |
| #1360 | Agent proposal: edit, reject, confirm | pass | `1360-proposal-*` | Reject not submitted |
| #1360 | Triage: approve, merge, reject | broken (B5, B6) | `1360-triage-*` | Merge list: scroll 538 to 538. Approve saved; merge and reject not submitted |
| #1360 | Overdue PM plan | pass, except B20 | `1360-recovery-*` | "Move to Planned first" saved; the new day itself not saved |
| #1360 | Serial spares and serial repair | broken (B3, B7) | `1360-part-serial-`, `1360-serial-*` | Repair cost linked. Record inspection opened but not saved |
| #1360 | Releasing a repaired spare to stock | not seen: needs a passed inspection, not seeded | | |
| #1360 | Vendor editor | pass, except focus (B8) | `1360-vendor-*` | |
| #1360 | Linking a part | pass | `1360-link-part-*` | List scroll 900 to 900; not saved |
| #1360 | Bin counts, and assigning one to a guest | broken (B4); assigning passes | `1360-bin-count*`, `1360-assign-bin-count-*` | |
| #1360 | PM reasons: Skip cycle, Switch off | pass | `1360-pm-reason-*` | Empty reason marked, focus stays; not saved |
| #1361 | New reason name while Hold reasons saves | pass, light and dark | `1361-hold-saving-*` | Outline 3.43 in and 3.61 out, dark 3.70 and 4.02; text 5.51, dark 8.01. Locked, "Saving…", 1 request after 3 more clicks, Enter and Ctrl+S |
| #1361 | Pressed differs from hover, chosen rows too | broken (B1), light and dark | `1361-pressed-vs-hover-*` | The section list's current row can't be pressed, so it was not counted |
| #1361 | Settings at 390, 768, 1024 px, light and dark, 16 sections | broken at 390 (B10, B11, B12); 768 and 1024 pass | `1361-settings-*-{390,768,1024}-{light,dark}.png` | No page scrolls sideways, no control overlaps another. First screen of each section only |
| #1361 | Purchasing with limits on and an unsaved change | pass, except B12 at 390 | `1361-purchasing-dirty-*` | Footer in view at all 4 widths, both themes, and says why Save is off |
| #1361 | Priority levels as words, shared Select | pass | `1361-settings-priority-*` | |
| #1361 | Outlines at 1440: Settings search, Priority fields | pass | `1361-settings-priority-1440-*` | Light 3.61, dark 4.02 |
| #1361 | Outlines at 1440: Audit search (#1371) | pass | `1361-settings-audit-1440-*` | Light 3.61 in, 3.34 out; dark 4.02 in, 4.35 out |
| #1361 | Every other field outline in Settings | pass | `1361-settings-*-1440-*` | Lowest 3.34 |
| #1361 | Text in Settings at least 4.5:1 | broken (B9) | `1361-settings-audit-1440-dark.png` | Only the Audit hint fails |

## Also seen

- Server, not a look: a record's Activity took 17 s with 4,125 audit rows, and 69 ms with PostgreSQL JIT off. This machine runs Debian PostgreSQL 16 with JIT on. Self-host uses postgres:16-alpine, where JIT may be absent: not checked. JIT was off for every look after that one.
- Review reject says "No connection" when the server answers with a 500.
- The clash message for a corrected value reads "Settled · kept MX-900 from Hum", though nobody kept Hum's value.
- "Issued Dec 25, 2026, 8:32 AM" on a work order's parts doesn't match "Fri 25 Dec, 08:05" elsewhere. It may follow the browser's language: not checked.
- Request links has Save and Discard inside the card at all times. The other settings pages looked at show the footer on the first change.
- The PM without a reading says the same fact twice in Next due.

## Capture faults, not defects

- A half-hidden Work orders search box (`1353-wo-search-`) came from Playwright filling it while scrolled. Pressing `/` shows it in full.
- A white strip under the recovery plan came from a scripted scroll. Those pictures were taken again, except `1360-recovery-lead-` and `-calendar-`, which still show it.
- Settings captures may show the last row under the mouse in its hover state.
