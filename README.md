# Your first week (#1493): evidence

## Round 3 (`round-3/`): upgrading an older 0181

Product head: `be88b49f5f4f5ed2fa75d6b249c59ba4ce3db272` on `claude/operator-workflow-rules-s7zsa0`. Base: `origin/main` at `22359053604535e504e3f15d10bcb2d2ab6f5059`.

**Correction.** The second round's report said a database that ran an older 0181 needs a fresh start. That is wrong, and so was changing 0181 in place: an install never runs a migration twice. 0181 is back to its first published text (blob `5a3aa24d`), and `0218_first_week_own_reports.sql` upgrades a database that ran any of the four texts. No database needs a fresh start. Where the rounds below speak of the search path or `own_report` in 0181, both now come from 0218.

| File | Shows |
| --- | --- |
| `before-fault.txt` | The second round's code on a populated database with the original 0181: `own_report` refused, and `pg_restore` stopped on a done step |
| `before-older-hum.png` | The real older Hum (`bb86c10dc`, original 0181): three steps done, one skipped |
| `after-upgrade-and-report.png` | The same database under today's Hum: those steps still done, and `Reports overview, today` |
| `app-readout.txt`, `app-rows.txt` | The words on both pages, and the stored row before the upgrade, after it and after the report. The upgrade changed neither the row nor its audit trail |
| `upgrade-tests.txt`, `mutants.txt` | Each upgrade, dump and restore; eight mutants, all caught |
| `test-parts.txt` | The final run part by part, with what was skipped |

The older Hum's location, asset, invitation and PM were made with its own API from the signed-in page. The skip and the report were pressed on the screen.

## Round 2 (`round-2/`)

Product head: `a12b83898254f687b7d88cf655b75ec6e9ff3b9b` on `claude/operator-workflow-rules-s7zsa0`. Base: `origin/main` at `22359053604535e504e3f15d10bcb2d2ab6f5059`.

Taken on the running app in a cloud container, in Chromium, with invented data. Every image was looked at. The `a`, `b`, `c`, `d`, `f1` and `f2` images were taken before the last two merges of `main` (#1622, #1627) and `f3` between them. No file of Home or the first week changed after `a` to `f2` were taken, except a comment in `first-week.ts`, a test and a guide.

Setup that did not go through the screens: Ada's roles, the location and the work orders were written with Hum's own record helpers. The timer was started and stopped with its buttons, the files were imported and the report was opened in the browser. "Still loading" and "failed" hold back or refuse one request in the browser. "Three days on" moves the browser's clock.

### The one filled button (`web/`, at 1440 and 390)

`server/filled-buttons.json` counts the filled buttons in the page's `main` in all 40 views: never more than one, and `Add an asset` is outlined in all. `Ask Hum` in the shell has its own soft look on every page and is listed apart. `-lower` images are the same page scrolled to the filled button.

| Image | Home | Filled |
| --- | --- | --- |
| a0 | Admin alone | Import |
| a1 | Admin and Technician, nothing on the shift | Import |
| a2 | The same, shift still loading | none |
| a3 | The same, shift failed | Import |
| a4 | Customizing | Save |
| b1 | A job with Start timer | Start timer |
| b2 | A running timer | Stop timer |
| b3 | The same with no connection: greyed, still counts | Stop timer |
| c1 | Admin and Supervisor, nothing to review | Import |
| c2, c3 | Crew still loading; crew failed | none; Import |
| c4 | A review waiting | the first Review |
| d1, d2 | All three roles, without and with a review | Import; the first Review |

`server/filled-while-the-shift-loads.txt`: with a slow shift, what was filled over time. It never moves from one button to another.

### The facts (`web/`, at 1440, 768 and 390, light and dark, and with every text size doubled)

| Image | Shows |
| --- | --- |
| f1 | `3 assets and 2 locations came in today`; `Reports overview, today` |
| f2 | The same three days on, with the date |
| f3 | Fallback: an open sent with today's body reads `Opened today` |

`server/facts.txt`, `fallback.txt` and `facts-each-width.txt` hold the words read from the page and the stored entry.

### Before and after the fixes (`server/`)

- `before-export-race.txt`: the export test on `daed75b3`'s code. The package has the closed order and no `close`.
- `before-filled-button.txt`: two rendered Homes on `daed75b3`'s code with no filled button.
- `mutants.txt`: eleven mutants, all caught. `test-parts.txt`: the final run, part by part.

## Round 1

Product head: `daed75b3295c001b34d6d91dd6c77f6d0588812a` on `claude/operator-workflow-rules-s7zsa0`. Base: `origin/main` at `9e30f36564caae56f7a260d1c4200fcceed99055`.

Every image was looked at. They were taken on the running app in a cloud container, in Chromium, through the real screens. The early images may predate the fix for a failed Undo, which changes only that notice (41 shows it). The later commits are the search path in 0181, a test and the merge of #1626, so no screen changed since.
Data is invented (Northfield Foods, Dallas Plant 02). Passwords, cookies and invite links are left out, and the install mark is redacted.

Setup that did not go through the screens: three finished jobs were written with Hum's own record helpers, and close-out fields were set to none. The closes themselves are real. Those three jobs' earlier history shows a raw ID as the author in image 17: that is this setup, not Hum.

### Each step, done by its event alone (`web/`)

| Image | Shows |
| --- | --- |
| 01, 02, 03 | First run, then the first Home: 0 of 6, one filled button |
| 04, 05 | Locations CSV import: step 1 done |
| 06, 07 | Assets CSV import: the fact counts them |
| 08, 09, 10 | Labels: a file with only a location doesn't count; one with an asset does |
| 11, 12, 14 | Invitation with no mail server: step 3 done, then both joined |
| 15, 16 | PMs came in off: not done. Switching one on: done |
| 17, 18 | **Control:** a job closed on the web doesn't count |
| 19 | A job closed through the phone client's own sign-in, store and sync code. **Not a device** |
| 20 | **Control:** a chart on Home doesn't count as a report opened |
| 21, 22, 23 | Report opened: 6 of 6, shown once, then gone |
| 24, 25 | It stays in the account menu |
| 13, 50 | **Controls:** a second Admin, and an organisation from before this, see no list |

### Choices and failures (`web/`)

| Image | Shows |
| --- | --- |
| 30, 31 | Skip from the keyboard; focus goes to `Put it back` |
| 32, 33, 34 | Hide, focus on the next section, Undo |
| 35, 36 | Hidden Home, and the account menu row |
| 37 | Customizing: only `Save` is filled |
| 40, 41 | No connection: actions off; Undo says it didn't save |
| 42 | One step's count failing; the other five still read |
| 43, 43b | Only skipped steps left, and the next visit |
| 44 | A tab left open across an identity rotation: nothing saved, list read again |

### Before and after (`pairs/`)

`first-home-{before,after}-{1440,390}-{light,dark}`, widths 1280, 1024, 768 and 640, and every text size doubled (`text200`). `first-home-width-*-text200` only doubled the root size, which moves little but the heading; use the `text200` ones. `later-*` is a list with a done, a next and skipped steps.

### Readbacks (`server/`)

- `finished-company-audit.txt`: when each step was found, from the audit trail. Columns: time, action, by Ada, skipped before, hidden, finish seen, done steps.
- `finished-company-api.txt`, `finished-company-row.txt`: `GET /api/first-week` for each person, and the row.
- `skip-hide-keyboard.txt`, `offline.txt`, `one-step-failed.txt`, `rotation.txt`, `older-organisation.txt`.
- `sideways-scroll-*.txt`, `text-200-*.txt`: page width against window width.
- `mutants-*.txt`, `test-parts.txt`: the mutants, and the final test run part by part.

The two label PDFs are not here, because their QR codes hold links into the test install.
