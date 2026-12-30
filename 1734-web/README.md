# #1734 web: captures and detail for PR #1774

This page covers `030bd0ee5`. The final head is `b6b59b4fd`; see `read-identity.md` for what it adds. Invented sample data. `runs.md` has the log of every live run.

## What changed since `154b0ce69`

1. **768 px with 200% text.** Below 900 px of desktop width, a stop's start now wraps when its text is enlarged. The start could not wrap, so the table ran 129 px past its panel. The page itself never scrolled sideways, so the page shell was not the cause. From 900 px the table already fitted. The rule is in the stops table's own CSS.
2. **Save offline.** Save can't be pressed, and the work order dialogs' `No connection` note says why. The note goes and Save turns on after reconnect. Nothing is sent until it is pressed.
3. **The stop an open form is about.** The form keeps the ID it opened on and reads that stop again after a reconnect. Save waits for that read. If it fails, `Try again` takes Save's place, as in the Other cost dialog.

| Form | When its stop changed meanwhile |
| --- | --- |
| Restart | Shows the new start and checks the typed end against it. Closed by someone else, or replaced: held |
| Correct, Unlink | Held: "This record changed. Reopen it to see the latest times." The opened version is never swapped for a newer one |
| Link | Held if the stop is on another work order. A changed time doesn't hold it, because linking changes no time |
| Any | Gone: held. No form moves to another stop. The draft stays and Cancel works |

The work order page's panel uses the same form and the same read. A form's own restart whose answer was lost can still be sent again; Hum answers with the stored stop.

## Files

- `draft/`: filled in, offline, reconnected, on a machine with and without stops. `before` is `08065801e`.
- `save-hold/`: Save offline, the restart form after a correction, a closed stop, the read pending and failed, a changed stop, and the work order page. `before` is `154b0ce69`.
- `layout/`: `<before|after>-<history|running>-<width>-<text size>`. `before` is `08065801e`, except 768 at 200% (`154b0ce69`), which is what this round fixed. `running` is a running stop of over a day.

## Layout check

Each text line was measured against the panel edge and its neighbours at 320, 390, 767, 768 and 1440 px, at normal and 200% text, plus 800, 898, 899, 900 and 1024. Nothing visible overlaps, clips or scrolls sideways. (The log-free measure still lists hidden screen-reader heads on phones.) At normal text, 768 and 1440 captures are byte-identical to `154b0ce69`.

200% means every text size and line height on the page was doubled in Chromium. Text-only zoom in Firefox was not run.

## Tests

835 of 835 in 23 focused web files, lint and typecheck clean. Seven of the new tests failed first, against a stand-in that kept the old behaviour. Full suites were not run.

## Gaps

- A correction landing between the last read and Save on a restart isn't caught: the restart command carries no version. `main` has the same gap.
- If site access is removed while offline, the machine's page closes on reconnect and the draft goes with it. Nothing is stored. The page says "Couldn't load assets".
