# Corrections after the review of cb8671e

Run on Hum in one cloud container, `pms` fixture, a Dallas site (America/Chicago), Chromium. A second server ran with a movable clock. "Before" is the page built from `cb8671e`; "after" is the page built from this branch. Both used this branch's server, whose answer without the new query is unchanged. Fixture dates were edited in the throwaway database: one PM finished on time on 30 Nov at 16:00 Dallas, one finished late in December, one work order raised on 30 Nov at 12:00.

| # | Case | Before | After |
|---|---|---|---|
| 1 | 30 Dec, 01:00. Compared "up to 01:00" | PM compliance "Down 100 percentage points" | "No PM cycles fell due in the previous period, so there is no change to show." |
| 1 | 30 Dec, 17:00, once 16:00 has passed | "Down 100 percentage points" | The same, and now true |
| 2 | Opened at 08:00, refreshed at 17:00 in the same tab | "up to 08:00", "Up from 7" | "up to 17:00", "Same as 30 Nov". One instant was asked for: `2026-11-30T23:00Z` |
| 3 | Layout save takes 1.5 s, This month chosen meanwhile, its own save gets a 500 | Back to Last 30 days, nothing said | This month stays with "weren't saved for next time". Try again saves it, and a reload keeps it |
| 3 | Role removed, This month chosen, role given back | Not run | No figures while access is gone. Then This month, saved by itself |
| 4 | Server at `e031524` lists a layout saved by `cb8671e` | 500 | See below |

## 4. An older server on the newer database

The server at `e031524` ran against this branch's database, after migration 0240.

| Step | Result |
|---|---|
| New server reads the row `cb8671e` saved | 200, dates kept |
| New server saves dates | 200. `settings` holds the six older keys, `period` its own column |
| Older server lists it | 200 (it was 500) |
| Older server saves a layout | 200, `period` untouched |
| New page saves to the older server | 200. The page says the dates weren't saved, and keeps showing them |
| Back on the new server | 200, the dates are still there |
| Page from before the dates reads and saves on the new server | 200, in the shape it knows; the dates stay |

Limits:
- A row saved by an earlier build of this pull request keeps its dates inside `settings` until this version saves it once. Until then an older server answers 500 for that person's list. No released version wrote such rows.
- While rolled back, dates can't be saved, and PM compliance shows no change, because the older server can't measure to a moment.
- A page left open through a rollback shows the default dates after it saves a layout and no date choice is waiting. The stored dates are not changed.

## How the earlier PM days are measured

- A cycle that had ended by the moment counts by its outcome. The time is the device's for work finished offline.
- One still open then counts as late if its window had passed, and otherwise not at all, as the current period does.
- An earlier day's record counts even if Hum heard of it later.
- Not rebuilt: whether a meter-only cycle still open then was already late (no past reading is kept with it), and later edits to a due date or a PM's deletion.
- Whole days are still used for ended periods and for a shorter earlier month. The PM compliance report's own comparison is unchanged.

## Applying dates: click to settled filtered results

Production builds, 20 trials each after warm-ups, versions alternating, nothing else running, the same data edits in both. The base can't open on anything but 12 weeks, so its measuring copy opens on 4 weeks.

| Run | Base p50 / p95 ms | cb8671e | This branch | Branch / base p50, p95 |
|---|---|---|---|---|
| Cached | 82.8 / 103.8 | | 98.7 / 112.6 | 1.19×, 1.08× |
| Fresh | 165.9 / 191.9 | | 147.3 / 173.3 | 0.89×, 0.90× |
| Cached, before the four corrections | 81.6 / 94.2 | 121.8 / 130 | 86.8 / 94.3 | 1.06×, 1.00× |
| Fresh, before the four corrections | 164.4 / 172.5 | 170.9 / 179.8 | 138.6 / 152.1 | 0.84×, 0.88× |
| Cached, development build | 149 / 221.9 | | 316.1 / 339.5 | 2.12×, 1.53× |
| Fresh, development build | 544.3 / 711.4 | | 468.1 / 571.5 | 0.86×, 0.80× |

The development rows were taken before the four corrections. React runs effects and drawing twice there, and people never get that build.

Cause: each date drawn built a new date formatter, and the lists and tables were drawn again on every step of a change. Now two formatters are shared, and a list is drawn again only when what it shows changes.

Limits: one container and a software-drawn browser, so small gaps are noise. Closing the date menu adds about 20 ms before the choice applies; the base had no menu.

## Late replies, where records start, and cut labels

Run on two fresh `pms` fixtures side by side, one at `cb8671e` and one at this branch, with no data edited. Replies for PM compliance and its cycles were held back in the browser. The full log is `late-replies.txt`, the script `late-replies.cjs.txt`.

| Case | cb8671e | This branch |
|---|---|---|
| Last 12 weeks, then Today with a 5 s reply | "50%, 1 of 2 on time" and "2 PM cycles" under 30 Dec for about 5 s | "Loading" and "Loading PM cycles", then "No PM cycles fell due" |
| 12 weeks, This month (3 s), Today (0.3 s) in quick turn | Ends on Today's figures | The same; the late replies change nothing |
| This week, whose reply is a 500 after 1 s | "No PM cycles fell due" from Today, then "Couldn't load" | "Loading", then "Couldn't load"; Try again reads it |
| History before the period, last 12 weeks | "Hum has no PM records before 30 Dec 2026", beside a counted cycle due 29 Oct | "Hum has no PM records before 29 Oct 2026" |
| The same, last 30 days | "Hum has no PM records before 30 Dec 2026" | "No PM cycles fell due in the previous period" |
| "Compare with previous period" at 390 px, at 640 px (1280 at 200%) and at 195 px (390 at 200%) | Cut at all three | Whole at all three; two lines at 195 px. 1440 px is unchanged |

- The backlog comparison and trend were checked the same way with 3 s replies: they said "Not loaded" and never carried a figure over.
- The phone keeps each answer under its own dates and filters, so it did not have the first fault. A test now holds it to that. It shared the second, and gets the fix from the shared code and the server.
- The start of PM records is also read by the PM compliance report and Home, so their messages change with it.
- The timing table above was taken before these three fixes.
