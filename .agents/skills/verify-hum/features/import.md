# Import

An Admin imports CSV files and Excel workbooks into one site on the web. Open Ada’s `Manage` → `Import`. Other roles have no Import row. Use a fresh fixture site and the invented files in `apps/server/test/import-fixtures/`. Nothing is saved until confirmation.

## Several files and a past import

1. At 1280 px, drop `atlas-location.csv`, `atlas-asset.csv`, `duplicate-assets.csv` and `plant-review.xlsx` together in that order. Confirm Locations, Assets and Assets. Leave People out as a sheet. Choose Assets to open Mixed.
2. Open each CSV by name. Map ID to Old system number and Name to Name. Match Parent Location on locations. On both asset files match Location Name, Parent Asset and Serial Number. Leave out the other columns using the decisions list.
3. Open Mixed. In the Select for Record kind choose What each row is. Check all four values start unchosen. Use only the keyboard to select Locations for Location, Assets for Asset, and Leave these records out for Meter and PM. Verify Confirm is disabled up to the last choice. Confirm for 4 records. On each tab for Mixed check just one data row appears. Map Name to Name, select Name under Old system number, and leave out the remaining columns independently on each tab.
4. Check Whole import for 11 records, five new, two left out and four errors. Open the errors for Mixed and verify Resin tumbler has no location. Use Place assets to select Resin Annex from Mixed row 2. Check six new, two left out and three errors. A1 counts once, A2 names row 3 of both asset files, A3 has ambiguous parents and A4 depends on A3. Meter and PM each have a Left out count of one. Open each count for the source row and reason. Check the questions, summary and filters at 390 and 1280 px.
5. Verify the signed-in GET of `/api/sites/:siteId/imports` lists no new batch. Confirm Import 6 records once. Reopen Import 1 in Past imports. Compare the same counts, source rows and reasons. Download the errors and check both A2 rows plus A3 and A4.
6. Check the Asset register for Coil pump and Quench fan under Glintkiln Hall → Coil Bay, and Resin tumbler under Resin Annex. Read `/api/sites/:siteId/assets`, the batch at `/api/sites/:siteId/imports/:id` and `/api/sites/:siteId/audit?source=Import`. Verify six additions with Ada’s Admin role and the source names. The six new outcomes have kinds and record IDs. The three errors and two left-out rows have no record IDs.

## Excel and a mixed sheet

1. Make an invented workbook with a Machines sheet. Put Quay register in C1, leave row 2 empty, and put Place and Machine in A3 and B3. Rows 4 and 5 have Mica Yard in A and Shear and Punch respectively in B. Include an empty sheet and a separate sheet with more than 2,000 data rows. Verify both are refused by name and Machines is still available through confirmation. Drop this workbook alongside an old .xls file. Verify the advice to save as .xlsx or CSV and that Machines remains available.
2. At 390 px, verify no header is selected. Choose row 3 by keyboard and confirm it. Hum uses the first populated row automatically only when it is in the first ten rows, has at least two distinct nonempty labels all containing letters, and the next populated row has the same width. Labels must all be unique ignoring case. Change reopens the first ten rows. The two rows above row 3 stay out of the counts.
3. Choose Assets and Add another kind. Match Place to Locations → Name and Machine to Assets → Name. Leave the empty third column out. Under Old system number choose Place for locations and Machine for assets. Verify three new records, one location and two assets. Confirm once and verify both assets are under Mica Yard. Check both widths for clipped controls and page overflow.

## Limits and caveats

The combined file bytes must fit 5 MB. The set can contain up to 2,000 populated data rows after headers and 200 columns per source. Excel dates use UTC. Numeric display padding is not stored text. Formulas are never evaluated. A missing cached result and an Excel error cell both appear blank. A chart-only sheet can prevent reading the workbook. Save the data sheets as CSV in that case. Work orders, people, meters and PMs have no writers in this slice.
