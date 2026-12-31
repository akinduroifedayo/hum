# Verdict: Web FAIL at `15e947c1d3a246719b8b2030dd76f76ce0d4a763`

- **Reviewer:** Claude Opus 5.6. I did not build it.
- **Head check:** I fetched the branch again just before this verdict, and it is still at that commit. Merge base is `3af94971afeeb11d6ae7d43b099a3a06ad3f43e1`.
- **Why it fails:** Back from a job doesn't return the person to their row, and the brief requires that. Several chart labels are also struck through, overprinted or swapped.
- **What works:** the figures, drill-through counts, unknown versus zero, and Right now with its search text all held up.

**Heads tested:** A = `5cafa0d4`, B = `d8a9597a`, C = `15e947c1` (final). From A to C only `work-now.ts`, `work-orders-model.ts` and tests changed. There was no CSS, layout, server or report-screen change, so A and B results for the report still apply.

## Coverage

| # | Item | Result | Head | What I saw |
|---|---|---|---|---|
| 1 | Layout at six widths | **Fail** | A | No sideways page scroll, and the layouts otherwise match the boards. Chart labels collide (F2, F3). |
| 2 | Light and dark | Pass | A | Lowest text contrast is 5.05:1 light and 6.77:1 dark. |
| 3 | 200% zoom, larger text | Pass, one minor | A, C | Zoom was a 720px viewport at DPR 2. Simulated 150% text breaks some words. |
| 4 | Keyboard only | **Fail** | A, C | Sliders, menu, dates, presets and drawer all work. Focus is lost in F1 and F6. |
| 5 | Accessibility tree | Pass | A | Names, values, table headers and live regions are right. **No screen reader was run.** |
| 6 | Dragging the ends | **Fail** | A | Limits, Escape, lost pointer and second pointer work, and all four routes agree. Figures swap on a one-day choice (F4). |
| 7 | Drill-through and return | **Fail** | A, C | All 58 figures I opened matched their lists. Reload, Back and Forward keep dates and row. Row return fails (F1). |
| 8 | Unknown vs zero | Pass | A | "Not known" and "No record" are never shown as 0, and real zeros show 0. |
| 9 | Quiet periods | Pass | A | They are left out of the totals, and the arithmetic checks. |
| 10 | Right now, with and without filters | Pass | A, B, C | Every count opened exactly its work. Clearing the person widened the Late list from 5 to 7. |
| 11 | Narrow Work orders | Pass | B, C | All the text is reachable, the caret is visible and chips wrap, in light and dark. |
| 12 | Loading, failure, limits | **Fail** | A, B, C | Retry, future dates, permission, year and reduced motion work. The changed-records notice is out of sight (F5). |
| 13 | Console and requests | Pass | A, B, C | Nothing new from this change. See the base problems below. |

## Findings to fix

**F1, major: Back from a job loses your place.** (C, light)
- **Steps:** at 1440, press Show more, open job 26, then press Back.
- **Expected:** the row, scroll position and focus return.
- **Observed:** the page goes to the top, the row is about 1,380px further down, and focus is on the "Work" heading.
- **In the drawer:** it reopens, but focus is on the drawer, not the row (1024). At 390 the list also jumps to the top. Only the first 10 rows on wide screens return correctly.
- **Fix:** restore the place after the extra rows are drawn, and look inside the drawer too.
- **Evidence:** [defects.mp4 0:05–0:17](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/video/defects.mp4) · [before](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/return-more-1440-1before.png) · [after](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/return-more-1440-2after.png) · [drawer after](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/return-drawermore-390-2after.png)

**F2, material: the Start line strikes through "Came in" and "Went out".** (A, light)
- **Steps:** at 390, open the year, 12 weeks or an unknown opening. At 320 it happens in the default view.
- **Expected:** names sit clear of the marks, as `DESIGN.md` says.
- **Observed:** the line cuts through both words. At 320 the data line also crosses "No record".
- **Fix:** move the key words out of the plot on narrow charts.
- **Evidence:** [year, 390](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/chart-year-390.png) · [default, 320](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/chart-p1-320.png) · [unknown, 320](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/chart-unknown-320.png)

**F3, material: start and end figures are printed on the data line.** (A, light)
- **Steps:** open an unknown opening at 1440 or 390, This week or ended dates at 390, or the default view at 320.
- **Expected:** a figure with no clear room is left out, as `DESIGN.md` says.
- **Observed:** "12", "21" and "9" sit on the line.
- **Fix:** test the figure's box against the data line as well as the end lines and grips.
- **Evidence:** [unknown, 390](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/chart-unknown-390.png) · [this week, 390](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/chart-week-390.png) · [unknown, 1440](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/chart-unknown-1440.png)

**F4, material: start and end figures swap sides on a one-day choice.** (A, light)
- **Steps:** choose Today at 390, or drag Start onto today at 1440. It depends on the time of day; I saw it before 04:00.
- **Expected:** the opening figure is by Start and the current one by End.
- **Observed:** 34 (now) sits left of Start and 29 (the opening) sits right of End, so the count reads as falling when it rose.
- **Fix:** leave out a figure that would land beyond the other line.
- **Evidence:** [today, 390](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/chart-today-390.png) · [drag, 1440](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/drag-limit-Start-1440.png)

**F5, material: "Work changed while loading." appears out of sight.** (B and C, light, simulated 409)
- **Steps:** at 1440 or in the 1024 drawer, go to the foot of 100 rows and press Show more while records change.
- **Expected:** the message and Refresh list appear where the person pressed.
- **Observed:** the button vanishes and the message is about 5,000px above. At 1440 keyboard focus is lost too.
- **Fix:** show the message in the button's place and keep focus there.
- **Evidence:** [defects.mp4 from 0:25](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/video/defects.mp4) · [as pressed](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/sim-changed-as-pressed-1440.png)

**F6, material: keyboard focus is lost after picking the first filter.** (C, 1440, light)
- **Steps:** open Filter, pick an asset by keyboard, then press Tab.
- **Expected:** focus stays in the field, as it does on the Backlog report.
- **Observed:** focus drops to the page, and Tab lands on "Toggle sidebar".
- **Fix:** stop the field being rebuilt when the first filter is set (`WorkControls.tsx:122`).
- **Evidence:** measured in the page, so no image shows it.

## Minor

- **F7, Overview link is indented. First noticed by the builder; I confirmed it.** (C, light)
  - **Measured:** the link's text starts 16px right of the card's heading and other text at both widths: 133 against 117 at 1440, and 49 against 33 at 390.
  - **Comparison:** "Open Backlog report" uses the same style and lines up exactly (117 and 33). Its card has no padding, so the link's built-in 16px is right there and doubled here.
  - **Severity and fix:** cosmetic, not blocking alone. Set this link's side margin to `-2px` in this card.
  - **Evidence:** [1440](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/link-indent-1440.png) · [390](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/link-indent-390.png)
- **Retyped spaces in the search text:** deleting a special space beside a dot inside a name and typing an ordinary one gives "No work orders match these filters.", though the text looks the same. Clear filters recovers it.
- **Look-alike titles:** two titles that look identical but use different spaces each find only their own job. This is rare.
- **Simulated 150% text:** "New" and "Returned" in the segmented control break mid-word at 1440, and "From" does at 390.

## Taste questions for the owner

- Today's solid bar sits mostly right of the End line, so it can read as outside the range.
- At 390 the table cuts off cleanly after Finished, so nothing hints at Cancelled and Unfinished.
- In Last 30 days the axis steps on Wednesdays while the table uses Monday weeks.
- A wrapped Right now row can start with a divider.

## Already in the base, not blocking

- `/api/first-week` returns 404 on Home.
- Home's `monitor/*` requests abort when you leave it.
- "Work orders" wraps and sits tight in the bottom bar at 320.
- The dev server logs a "PressResponder" warning.

## Simulated, seeded or not covered

- **Simulated:** slow loads, failures and the 409 were made in the browser. 150% text was forced by script.
- **Seeded:** all names are invented. I created 1,088 orders through Hum's own functions, then backdated them in bulk in throwaway databases.
- **Not covered:** a screen reader, real touch hardware, and browsers other than headless Chromium.

## Evidence, checks and state

- **Pushed:** new orphan branch `claude/1707-web-visual-evidence-5cafa0d4`, commit `282caaa3ffee3bb0c23370cf53cb98d4abc459c0`. It holds images, three recordings, the scripts and a [README](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/README.md). All 101 image, video and README links answer 200 without sign-in.
- **Recordings on the final head:** [full journey](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/video/journey.mp4) (67 s, Late list from about 0:56) and [search-text change](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/video/dots.mp4) (23 s).
- **Required views:**
  - Report: [desktop](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/p1-1440-light.png) · [dark](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/p1-1440-dark.png) · [narrow](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/p1-390-light.png) · [unknown opening](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/unknown-1440-light.png) · [ended dates](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/ended-1440-light.png) · [drawer](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/drawer-1024-light.png)
  - Work orders: [Late](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/same-1-late.png) · [person cleared](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/same-2-person-cleared.png) · [narrow search text and chip wrap](https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/caret-end-320-dark.png)
- **State:** I changed no app code, opened no PR and left #1786 alone. Both servers are stopped and their ports are free. The checkouts, `.hum` folders, database dumps and notes are kept for a recheck.

Visual review | Web | FAIL | 15e947c1d3a246719b8b2030dd76f76ce0d4a763 | Claude Opus 5.6 | https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/images/same-1-late.png | https://raw.githubusercontent.com/akinduroifedayo/hum/282caaa3ffee3bb0c23370cf53cb98d4abc459c0/video/journey.mp4
