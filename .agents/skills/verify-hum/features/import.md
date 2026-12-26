# Import

An Admin imports CSV files and Excel workbooks into one site on the web. Open Ada’s `Manage` → `Import`. Other roles have no Import row. Use a fresh fixture site and the invented files in `apps/server/test/import-fixtures/`. Nothing is saved until confirmation.

## Several files and a past import

1. At 1280 px, drop `atlas-location.csv`, `atlas-asset.csv`, `duplicate-assets.csv` and `plant-review.xlsx` together in that order. Confirm Locations, Assets and Assets. Leave People out as a sheet. Choose Assets to open Mixed.
2. Open each CSV by name. Map ID to Old system number and Name to Name. Match Parent Location on locations. On both asset files match Location Name, Parent Asset and Serial Number. Leave out the other columns using the decisions list.
3. Open Mixed. In the Select for Record kind choose What each row is. Check all four values start unchosen. Use only the keyboard to select Locations for Location, Assets for Asset, and Leave these records out for Meter and PM. Verify Confirm is disabled up to the last choice. Confirm for 4 records. On each tab for Mixed check just one data row appears. Map Name to Name, select Name under Old system number, and leave out the remaining columns independently on each tab.
4. Check Whole import for 11 records, five new, two left out and four errors. Open the errors for Mixed and verify Resin tumbler has no location. Use Place assets to select Resin Annex from Mixed row 2. Check six new, two left out and three errors. A1 counts once, A2 names row 3 of both asset files, A3 has ambiguous parents and A4 depends on A3. Meter and PM each have a Left out count of one. Open each count for the source row and reason. Check the questions, summary and filters at 390 and 1280 px.
5. Verify the signed-in GET of `/api/sites/:siteId/imports` lists no new batch. Confirm Import 6 records once. Reopen Import 1 in Past imports. Compare the same counts, source rows and reasons. Download the errors and check both A2 rows plus A3 and A4.
6. Check the Asset register for Coil pump and Quench fan under Glintkiln Hall → Coil Bay, and Resin tumbler under Resin Annex. Read `/api/sites/:siteId/assets`, the batch at `/api/sites/:siteId/imports/:id` and `/api/sites/:siteId/audit?source=Import`. Verify six additions with Ada’s Admin role and the source names. The six new outcomes have kinds and record IDs. The three errors and two left-out rows have no record IDs.

Choose a file, match its columns, preview the counts and their rows, download the error rows, confirm, reopen a past import, and undo one.

## Excel and a mixed sheet

1. Make an invented workbook with a Machines sheet. Put Quay register in C1, leave row 2 empty, and put Place and Machine in A3 and B3. Rows 4 and 5 have Mica Yard in A and Shear and Punch respectively in B. Include an empty sheet and a separate sheet with more than 2,000 data rows. Verify both are refused by name and Machines is still available through confirmation. Drop this workbook alongside an old .xls file. Verify the advice to save as .xlsx or CSV and that Machines remains available.
2. At 390 px, verify no header is selected. Choose row 3 by keyboard and confirm it. Hum uses the first populated row automatically only when it is in the first ten rows, has at least two distinct nonempty labels all containing letters, and the next populated row has the same width. Labels must all be unique ignoring case. Change reopens the first ten rows. The two rows above row 3 stay out of the counts.
3. Choose Assets and Add another kind. Match Place to Locations → Name and Machine to Assets → Name. Leave the empty third column out. Under Old system number choose Place for locations and Machine for assets. Verify three new records, one location and two assets. Confirm once and verify both assets are under Mica Yard. Check both widths for clipped controls and page overflow.

## Value review and saved matches (#1480)

After importing `atlas-location.csv`, choose this invented CSV as Assets. Match the first four columns to Old system number, Name, Location and Installed on. Leave out the last column.

```csv
ID,Name,Area,Date,Extra
X1,Fan,Coil,03/04/2026,
X2,Belt,Coil,31/02/2026,
X3,Pump,Out,17/04/2026,
X3,Pump,Out,17/04/2026,
```

1. Check that neither reading of 03/04/2026 is selected. Check that 17/04/2026 counts as one date that can only be day first. Pick 3 Apr and choose Confirm for 3 assets. Under Area, open Match values. Check that Coil has two records and Out has one. Use another value for Coil, enter Coil Bay and leave the Out records out.
2. Verify one new, one left out and one error. The error download keeps 31/02/2026. Confirm with Save these matches for next time ticked and name the set Coil equipment.
3. Open another file with those same headers and a single row `X4,Valve,Coil,04/05/2026,`. Check that its line says Uses “Coil equipment”, the first column identifies the asset and the values read Coil Bay and 4 May. Import without changing anything. Check that the dialog has no save controls and the request has no `save`.
4. Try the same layout with a new number and a new Area. Check that the column head says `1 value` and Import is disabled. Open Area from the decisions left, match the new value to Coil Bay and confirm. Choose Save as a new set and give it a different name.
5. Open the layout again. Check that both sets and None are offered before the kind question and nothing is chosen. Choose None and check that the old answers clear.
6. Open two files of that layout and one of another at once. Check that each file has its own line and its own answers. The dialog has one tick, and one name for each layout whose answers differ from its set. Give one a name that is used. Check that the message stands under that name and nothing was imported.
7. Save a file with a kind column as one set. Open another file of that layout with one new value in the kind column. Check that only the kind column is asked about, with the earlier choices filled in.
8. Back on Import, rename a set, then delete it after confirming. The batch and its records stay.

## Import proposals (#1486)

Give the fixture a loopback AI destination through `HUM_AI_CONFIG`, with a stand-in that keeps each request body and answers as *Import matching* in the README says. Count its data requests apart from its check requests: Start and each ask read AI settings, which checks the destination. Use a new file for each step, with a heading of its own, because saved matches and the asked `id` carry over.

### On the screen

1. With import matching off, open Import. Verify `Nothing is sent to an AI provider`. Import by hand. Verify no data request and no row in `import_proposal_set`.
2. Turn import matching on in AI settings. Open Import and verify `Data sent to …` with AI settings' own words. Choose a location file, an asset file and a file with a kind column. Verify one data request, and `Import` disabled.
3. Confirm what each file holds. Verify the focus on the next question's title, then on `… decisions left`. Under the kind column say what the blank rows are.
4. Choose `Decide the first one`. Answer one column with `C`, one with `E` and another field, and one with `R` and `Leave out`. Verify that `R` leaves the column undecided, that `Undo` brings the question back, and that Escape goes to the column's head. Verify that a heading Hum doesn't know, and a column of steps, say that you match them.
5. Import, pressing the button twice. Verify one batch, and one row in `import_proposal_decision` and one Audit trail entry for each proposal, under Ada.
6. Open Import while matching is off, turn it on in another tab, then choose a file. Verify no data request. Do it the other way round. Verify `Import matching is off`, no data request, and that the import works by hand.
7. Make the stand-in slow. Turn matching off while it waits. Verify that no proposal shows. Make it answer 500. Verify `No proposals came back`, `Try again`, and the hand question.
8. Choose a file, wait for its proposals, reload and choose it again. Verify no second data request. Leave the page before importing. Verify no decision, entry or record.
9. Answer with a reason of 500 characters that holds markup and direction characters. Verify that it shows as plain text, marked AI, at 1280, 390 and 320 px.

### By HTTP

Sign in as Ada and send the calls from her browser session.

1. Import matching is off until a site Admin switches it on, also after an upgrade and with site AI on. With it off, `POST /api/sites/:siteId/imports/proposals` with a CSV. Verify `by_hand`, `ai_off` and no request at the stand-in. Turn it on in AI settings.
2. Answer 500 once. Verify `try_again` with both offers. Send the same `id` again with a good answer, then once more. Verify the same answer and one more request, with no cell, file name or unlisted heading in its body, and that each proposal has the stand-in's `reason`. Switch import matching off and send that `id` again. Verify `by_hand`, `ai_off` and no request. Switch it on and send it once more. Verify the stored answer, still with no request.
3. Hang the stand-in and cancel the browser's request. Verify that the stand-in's connection closes.
4. Preview the file, then import it with a made-up `proposals` id. Verify 409 `proposals_mismatch` and no new batch. Import with the real id, changing one match and leaving one out.
5. In the Audit trail, verify one entry for each proposal, such as `Import proposal rejected · Column “area”`, under Ada, with the proposed field, the place in the files, the rows and the import's number. Verify that no entry names a cell or the model's reason.

## Which way round the dates are (#1495)

Use the stand-in and import matching as above. It answers a question with `ask: "dates"` with `dates:day` or `dates:month` for its `id`. Choose this invented CSV as Assets, with a new last heading each time.

```csv
Asset ID,Asset Name,Location,Serial Number,Installation date,Status,Asset Category,PM Frequency,Steps,Safety notes,Quillbeam 1
P1,Coil pump,Coil Bay,SN-1,03/04/2021,Running,Rotating,Monthly,1. Stop it.,Lock out first,zebraquartz
P1-01,Coil pump motor,Coil Bay,SN-2,05/06/2020,Running,Rotating,Monthly,1. Stop it.,Lock out first,zebraquartz
P3,Resin tumbler,Coil Bay,SN-3,25/12/2019,Running,Rotating,Monthly,1. Stop it.,Lock out first,zebraquartz
```

1. Answer every column, with Installation date as Installed on. Verify that no date question opens before the last column has an answer, and that one more data request goes then, naming only that column. Verify that neither request holds a date, `Steps`, `Safety notes`, `PM Frequency` or `Quillbeam`.
2. Open the date question. Verify the proposed order and its reason marked AI, no radio picked and `Confirm` disabled. Pick the same reading and confirm. In new files, pick the other reading, and choose `Reject` before picking one. Import each and read `import_review_decision`: `accepted`, `edited`, and `rejected` followed by the person's own order marked by hand, with a row count of 2.
3. Have the stand-in answer `dates:month`. Verify `The AI couldn’t tell which way round these dates are.`, because 25/12/2019 says otherwise. Use a file with only 03/04/2021. Verify no request about dates.
4. Turn matching off before the last column has its answer. Verify no request about dates and that the question works by hand. Have the stand-in answer 500, then use `Try again`.
5. On Whole import and in the import dialog, verify a line each for steps and safety text, asset types, asset state, PM schedules, and the one asset that looks like it sits under another. Do it with matching off too. Match Safety notes to Make in another file and verify that it comes in word for word.
6. Leave the page with the question open, after confirming it, and from the dialog. Verify no batch and no row in `import_review_decision`.
7. Import the same file with matching off into another new database, with the same answers. Verify the same assets, and a decision marked by hand.

## Limits and caveats

The combined file bytes must fit 5 MB. The set can contain up to 2,000 populated data rows after headers and 200 columns per source. Excel dates use UTC. Numeric display padding is not stored text. Formulas are never evaluated. A missing cached result and an Excel error cell both appear blank. A chart-only sheet can prevent reading the workbook. Save the data sheets as CSV in that case. Work orders, people, meters and PMs have no writers in this slice.

Use the invented files in `apps/server/test/import-fixtures/`. Their expected answers are in `cases.ts`. Preconditions: a new fixture database, because a second run of the same file finds its records already in Hum.

1. As Ada, open `Import` and choose `atlas-location.csv`. Answer `Locations`, then `Confirm`. Set `ID` to `Old system number`, `Name` to `Name` and `Parent Location` to `Parent location`. Choose the count of columns to decide, then `Leave out the other … columns`. Verify `2 records, all new.` under `Whole import`, then import and confirm.
2. Choose `Import the next file` and `atlas-asset.csv`. Answer `Assets`. Match `ID`, `Name`, `Location Name`, `Parent Asset` and `Serial Number`, and leave out the rest. Verify 3 new and 2 errors. Open `Errors`: A3's parent “Coil pump” could be A1 or A2, and A4 goes under A3. Choose `Download the error rows` and check that the file holds both rows, their reasons and their own cells.
3. Before confirming, verify that `GET /api/sites/:siteId/imports` lists only the first import and the Asset register has no new asset. Confirm, then verify that the list has one more batch with 3 new and 2 errors, and that the register finds `Quench fan` under Coil Bay with a QR label.
4. Choose the same asset file again. Verify 3 with no change, 2 errors and no import button.
5. In the Audit trail, verify that each new record's entry names the import, its file and Ada. Sign in as Priya and verify that `Manage` has no `Import`.
6. Open `Import 2` and choose `Undo Import 2`. Verify that the dialog says `3 assets go`, with `Keep it` before a red `Undo Import 2`. Choose `Keep it`. Verify that `Import 1` shows its undo off, with `Undo Import 2 first` beside it.
7. Create a work order on `Quench fan`, then choose `Undo Import 2` again. Verify the title `Import 2 can’t be undone`, `1 work order` with `On 1 imported asset`, the work order in the opened line, and `Close` as the only button. The register is unchanged.
8. Undo needs an import nothing depends on. Import one more small asset file, retire one of its child assets, and undo that import. Verify `Import 3 is undone.`, the Retired asset and its parent under `Still in …`, neither of them in the register, and the undo in the Audit trail under Ada and the file. Verify the past list says who undid it.
9. A kept asset still holds up an earlier import. Import one location, then one asset in it. Retire that asset, undo the asset import, then choose undo on the location import. Verify that it can’t be undone, with `1 asset` and `On 1 imported location`. The opened line has the asset under `Still in …, hidden from everyday lists`, with `Retired` as the reason. Verify that the location's page doesn't list the asset.

## Gotchas

The column heads sit in a sheet that scrolls sideways, and an open field list closes on scroll: bring the column into view first. The preview runs by itself once every column has a choice. If someone changes the site after the preview, confirming saves nothing and shows new counts. The error file starts a cell with `'` when a spreadsheet would read it as a formula. Undo goes newest first at a site, whatever kind each import held. A cancelled work order still blocks it.
