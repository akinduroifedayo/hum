# Web recheck of PR #1766 at 2070ed00

Tested commit: `2070ed00e3f88b9c833d9154ce8733e93bf2095a`, production web build (`index--M9Y1KMk.js`), Chromium only, invented data only.
All input is trusted browser or X11 input. Every run counts commit POSTs and reads stock and both jobs back from the API.

## Words used
- Leak: a commit by a press that began before Confirm was available. There were none.
- Late press: a commit by a further press that began after Confirm became available. The approved rule allows it.
- Gap: between the reply reaching the page and the review being painted.

## Files
- `results/table.md`: totals, press timing, dropped-press timing and one row per case, flow and width. Raw runs are the `.jsonl` files.
- `screenshots/confirm-{off,on}-*`: Confirm during and after the hold, 320 and 1440 px, light and dark.
- `screenshots/conflicts-{pending,late,refresh}-*`: the four planner views.
- `recordings/double-fill-320.webm`: 3 px double click (at 2.0 s), nothing saved, then a deliberate click (4.8 s) saves once.
- `recordings/delayed-move-320.webm`: five clicks through a 600 ms reply, nothing saved, then a deliberate click (5.8 s) saves once.
- `recordings/conflicts-full-1440.webm`: late conflicts, then a refresh, appearing by themselves.
- `scripts/`: what drove it.

## Hold
- From the DOM paint marker (corrected stamp, 2,731 reviews): min 601.2, median 609.8, max 831.4 ms.
- From the browser's own presentation time of the warning (`hold.jsonl`, quiet machine): normal CPU, 24 runs, min 566.5, median 599.0, max 602.4 ms, 17 of 24 under 600. 8x CPU, 12 runs, min 620.6 ms.
- The 385.9 ms seen once at 8x CPU came from an earlier marker that could fire late. That run's own presentation time was not captured. The corrected marker (316 reviews) and presentation time (12 runs) at 8x never went under 600.
- The hold starts in the second animation frame, and the picture can reach the screen up to two frames later. That is the shortfall at normal speed.

## Known limits
- `quick-extra.jsonl` and `settle-extra.jsonl` are repeat runs, counted in the table.
- A first partial pass (about 362 runs) was replaced by this one and is not included.
- One scratch smoke file with a late-press commit was deleted early on. The case was repeated four times (4 of 4 commits, all late presses) and those runs are kept.
- Reserve part at 320 px was run with a mouse only. Touch and keyboard were run at 1440 px.
- `lost-count.jsonl`: the repeated POSTs seen after a dropped connection were Chromium resending on reused sockets. The page sent one.
