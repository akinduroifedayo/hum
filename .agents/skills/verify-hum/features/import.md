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

## Undo a refresh (#1506)

Use a fresh site. Import location L1 (Yard) and assets A1 (Pump) and A2 (Fan) in L1. Use the IDs as old system numbers throughout. Open each report from Past imports. Compare the dialog with GET `/api/sites/:siteId/imports/:id/undo` and the final report with GET `/api/sites/:siteId/imports/:id`.

1. Import the two assets again as Pump II and Fan II. Open Undo with Enter. Check that two refreshed records go back to their old values. Escape, reopen and confirm by keyboard. Reopen the report and check the count, no claim that everything is gone and no Undo. Verify Pump and Fan in the register.
2. Repeat with A3 (Press) added. While the dialog is open change A1 to North pump in Hum. Confirm and check that the changed plan asks again. One asset goes, one record goes back and one stays because it changed in Hum. Verify the code and North pump. Interrupt the confirmation request, retry and verify the same digest, one undo, Press gone, Fan back and North pump unchanged. Check the reopened report at 390 px in light and dark, with no horizontal page scroll.
3. Start with two fresh assets B1 (Coil pump) and B2 (Coil fan) in Yard. A1 was edited and would be skipped. Import a new location L2 (Bay) together with B1 and B2 now in L2. Edit B1 in Hum. Check that undo is blocked. Expand the asset line with the keyboard and check its count, code and edited name, Close only and nothing changed. Both assets remain in Bay. Move B1 back to Yard and retry. Check the new plan before confirming.
4. Restore a real synthetic PostgreSQL backup following the README, including the new sync identity before starting Hum. Open pre-export reports with only additions, only refreshes and both. Check the latest and older reports, also after a new import. Each pending report has `before_restore: true`, no Undo or later-import link and the exact restore line from DESIGN.md. Opening it sends no undo plan request. GET of its plan returns `unavailable` with the marker and confirmation returns 409 with that same plan. Reopen an already undone report and check its result instead.
5. For two new imports after the restore check the ordinary newer-first link and undo the latest. For a refresh whose live record is missing, check that the plan has no restore marker and the page says only `Import N can’t be undone`. An older response without a marker never establishes a restore.

Compare with *Refresh and undo wording* in DESIGN.md (#1506, approved by Ife). Check both number forms before and after undo, removal counts, the separate hidden Retired and linked records, the dependency introduction and the exact mixed asset and location note.
