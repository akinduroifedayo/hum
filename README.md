# Your first week (#1493): evidence

Product head: `daed75b3295c001b34d6d91dd6c77f6d0588812a` on `claude/operator-workflow-rules-s7zsa0`. Base: `origin/main` at `9e30f36564caae56f7a260d1c4200fcceed99055`.

Every image was looked at. They were taken on the running app in a cloud container, in Chromium, through the real screens. The early images may predate the fix for a failed Undo, which changes only that notice (41 shows it). The later commits are the search path in 0181, a test and the merge of #1626, so no screen changed since.
Data is invented (Northfield Foods, Dallas Plant 02). Passwords, cookies and invite links are left out, and the install mark is redacted.

Setup that did not go through the screens: three finished jobs were written with Hum's own record helpers, and close-out fields were set to none. The closes themselves are real. Those three jobs' earlier history shows a raw ID as the author in image 17: that is this setup, not Hum.

## Each step, done by its event alone (`web/`)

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

## Choices and failures (`web/`)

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

## Before and after (`pairs/`)

`first-home-{before,after}-{1440,390}-{light,dark}`, widths 1280, 1024, 768 and 640, and every text size doubled (`text200`). `first-home-width-*-text200` only doubled the root size, which moves little but the heading; use the `text200` ones. `later-*` is a list with a done, a next and skipped steps.

## Readbacks (`server/`)

- `finished-company-audit.txt`: when each step was found, from the audit trail. Columns: time, action, by Ada, skipped before, hidden, finish seen, done steps.
- `finished-company-api.txt`, `finished-company-row.txt`: `GET /api/first-week` for each person, and the row.
- `skip-hide-keyboard.txt`, `offline.txt`, `one-step-failed.txt`, `rotation.txt`, `older-organisation.txt`.
- `sideways-scroll-*.txt`, `text-200-*.txt`: page width against window width.
- `mutants-*.txt`, `test-parts.txt`: the mutants, and the final test run part by part.

The two label PDFs are not here, because their QR codes hold links into the test install.
