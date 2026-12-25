# Web fixes on 532e4455c (25 December 2026)

Fresh checkout run by verify-hum in fixture mode `meter-pms`, ports 5877, 4877, 54877; doctor passed. Invented data only, headless Chromium, 1440 px light unless a row says otherwise.
In my test database only: PostgreSQL JIT was off (as in the before run) and `analyze` was run after seeding. Without these, Activity and Audit queries were very slow and the Audit page showed only its placeholder.
Pictures have the before pictures' names (`../web-looks/`). Counts and codes differ a little because the data was seeded again.
Phones: NOT RUN. Narrow widths and touch are emulated in the browser.

| # | Before | After | Picture |
|---|---|---|---|
| B1 | Held is pixel for pixel the same as hover | Held differs, light and dark. Rows: hover #f8f9fc, held #e4e8f8 (dark #1c2433, #383f4c). Chosen: #eaefff, #d7dffb (dark #20304f, #3b4964). Quiet grey text on a held row 4.75:1 or more (dark 5.45), read from pixels; chosen rows switch to full ink, as grey there would be 4.37. 102 controls over 16 sections: 2 still show nothing, see below | `1361-pressed-vs-hover-light.png`, `-dark.png` |
| B2 | scrollTop 340 (900 px), 593 (390 px); focus on BODY | 0 at both; focus on the part's name. Back at 390 returns to scroll 700 and the row | `1353-parts-back-2-record-900-light.png`, `-390-light.png` |
| B3 | Top 0 px | Issue part 336, Record removal 348, Link repair cost 330: centred. Part page still 141 | `1360-order-issue-part-`, `1360-serial-removal-dialog-`, `1360-serial-link-cost-none-1440-light.png` |
| B4 | scrollTop 4000 to 0 | 4000 to 4000, sampled every 60 ms; focus on the next Count bin button | `1360-bin-count-saved-1440-light.png` |
| B5 | "by 08:26" | "by Fri 1 Jan, 11:57" | `1360-triage-approve-failed-1440-light.png` |
| B6 | Reason below the list, out of view | Under the heading and search, in view with the red circles | `1360-triage-merge-empty-1440-light.png` |
| B7 | Focus on BODY | Correct and resend: field, and back to its button on Cancel. Same for a clash. After settling or keeping: the next row. After linking a cost: that serial's row. Opening a repair job: its title | `1360-refusal-correct-`, `1360-clash-saved-`, `1360-review-kept-`, `1360-serial-linked-1440-light.png` |
| B8 | Focus on the Parts heading, or the dialog | Back on Edit vendor after Escape, Discard and Save; Choose vendor opens in Find a vendor | `1360-vendor-saved-`, `1360-vendor-choose-1440-light.png` |
| B9 | Hint 3.67:1 in dark | Hum's quiet text colour, rgb(173,187,210) on rgb(22,29,42): 8.7:1; light rgb(90,102,123) on white | `1361-settings-audit-1440-dark.png` |
| B10 | Day names overlap at 390 | One week with previous and next; smallest gap 23.6 px (768: 64.5 px; 1024 and 1440: 14 days, 25.5 px) | `1361-settings-crews-390-light.png`, `-dark.png` |
| B11 | Card at x 32, heading at 16 | Cards 16 to 374, heading 16 | `1361-settings-notifications-390-light.png`, `-dark.png` |
| B12 | Box at x 65, label at 33 | Both 33; at 1440 the box has not moved | `1361-purchasing-dirty-390-light.png`, `-dark.png` |
| B13 | Content 1001 in 988 px, slides 13 | 988 in 988, slides 0, with 50 real rows. Same page with the rule taken off: 1063 in 988 | `1361-settings-audit-1440-light.png` |
| B14 | Ring cut under the tick | Whole ring at 3x | `1353-assets-row-focus-1440-light.png`, `-zoom-4-`, `-zoom-12-` |
| B15 | 287 in 283 px; touch shows "His" | 255 in 255; touch 256 in 256. At 1280: 228 in 228, 234 in 234 | `1353-wo-split-row-focus-`, `1353-wo-touch-opened-1440-light.png` |
| B16 | 0 header rows | 1 | `1353-wo-no-results-1440-light.png` |
| B17 | Two lines in a 40 px row | One line in 40 px at 1440 and 1920, also with "Out of service". At 1024 and 1280 the flag sits under the state, lined up, in a 50 to 52 px row | `1353-assets-readings-to-check-row-1440-light.png` |
| B18 | Tile 1 px from the line | Tile top moved from 545 to 561, 16 px clear | `1353-asset-types-1440-light.png` |
| B19 | Filters at y 268, on the line | y 280 | `1360-review-1440-light.png` |
| B20 | x 121 against 113; message at the top | All at 113; message under Shift, field marked and focused | `1360-recovery-ticked-`, `1360-recovery-no-shift-1440-light.png` |
| Also seen | A 500 says "No connection" | "Hum couldn't apply that decision." A lost connection still says "No connection" | `1360-review-reject-failed-1440-light.png` |
| Also seen | "kept MX-900 from Hum" | "Settled · saved MX-900" | `1360-clash-saved-1440-light.png` |

## Seen, not fixed

- Held still shows nothing on two controls: the "May 32" months line in People, and the "Actions for" menu on an asset type's field, which also stays invisible under the mouse.
- Undo says nothing when the server answers 500.
- After a tap opens a job from the full table, focus is on BODY.
