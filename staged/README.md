# Import and undo together

Retaken on `130ee221c4c914a9707c13884d060d5c6c9412e8` at both widths, **undo**, **retire-undo** and **lost-undo** show four files, with the workbook counted once. **refused** names the identifying column needed for good.csv beside another location source. Both lost replies were retried successfully.

All remaining frames use `82b78ce12a8558b003d612c0296f3582f726e35c` on cloud/1479-staged. Fresh local verify-hum fixtures, Dallas Plant 02, Ada Admin, Chromium. Each stem below has 390 and 1280 px frames unless a single PNG is named. These are whole 850 px-high viewports. Each capture checked the document width against the viewport, plus visible import table containers at 390 px.

## Import 1

Ada dropped atlas-location.csv, atlas-asset.csv, duplicate-assets.csv and plant-review.xlsx together. Both fixture imports below went through the same mapping, except for atlas-location.csv. The first identified locations by ID and the second by Name. The mapping frames show the second pass.

- **people-left-out** shows People omitted while choosing the kind for Mixed.
- **choices** shows the unanswered Record kind question. **meter-only.png** and **decided.png** show the keyboard choices at 1280 px. Meter and PM can only be left out.
- **unplaced.png** shows five new before placement at 1280 px. **place** and **targets** show the missing location and the exact choices, including Resin Annex from row 2.
- **ready** shows the totals after placement. **confirm** shows what will be imported.
- **retry-import** shows a deliberately dropped successful response. Sending the same id again returned the same report, one batch and six creation audit entries.
- **report** shows 11 records, six new, two left out and three errors. **duplicates** explains the conflicting A2 and two dependent errors.
- **undo** counts three locations and three assets. **kept-intact** shows the report after Keep it.
- **lost-undo** shows an interrupted reply after the server finished. The 390 px frame is Import 1 and the 1280 px frame Import 2. Both retries returned the same respective undone batch.
- **undone** and **history** show the original report and past import entry after removal. **gone** shows the four original assets.

## Import 2

- **reimport** and **second** show the new preview and report with the changed identifier. **with-resin** shows the register before retirement.
- **retired** shows the retired asset. **retire-undo** shows two assets and two locations leaving, with one retired asset and one location staying.
- **stays** gives names and reasons. **kept-detail** opens Resin tumbler from the report, with its retained location. Everyday asset detail access remains restricted.
- **hidden** shows the original register. **picker** shows New asset without Resin Annex. The 390 px picker was reopened after Import 3.
- **kept-asset** and **kept-location** show the two refusals on reading Mixed again.

## Refused inputs and dependencies

- **read-errors** shows archive.xls, a 10,000-record CSV and a 10,000-record worksheet refused alongside Small from the same workbook.
- **refused** names good.csv and Locations when its identifying column is missing. **accepted** shows both usable sources ready after correction.
- **blocked** names Quay winch bay, created under Yard after importing those two records in Import 3.
- **mixed-blocked** shows a separate fresh run with a location added under Resin Annex after the four-file import.

No React warnings on Whole import or the report. Chromium logged the deliberate network failures and HTTP refusals. Outside Import the asset UI emitted PressResponder warnings and duplicate React keys. Opening the original Dock Leveller reproduced the duplicate key.
