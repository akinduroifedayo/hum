# Import

An Admin imports CSV files and Excel workbooks into one site on the web. Open Ada’s `Manage` → `Import`. Other roles have no Import row. Use a fresh fixture site and the invented files in `apps/server/test/import-fixtures/`. Nothing is saved until confirmation.

## Several files and a past import

1. At 1280 px, drop `atlas-asset.csv`, `duplicate-assets.csv`, `atlas-location.csv` and `plant-review.xlsx` together, in that order. Confirm Assets, Assets and Locations. Leave People out. Verify Mixed offers the same Assets and Locations choices, then leave it out too. Both sheets must be accounted for on Whole import.
2. Open each file by name. Match ID to Old system number and Name to Name. On both asset files match Location Name, Parent Asset and Serial Number. On locations match Parent Location. Use the decisions list to leave out the other columns of each file. Scroll a column into view before opening its list. Verify arrow keys move between grid cells and Escape closes a question.
3. Whole import should show two locations and five assets, four new and three errors in total. A1 counts once. A2’s error names row 3 of both asset files. A3 has two possible parents and A4 depends on A3. Download the error rows and check both versions of A2, A3 and A4. Spreadsheet formulas in the download must be escaped.
4. Verify the signed-in GET of `/api/sites/:siteId/imports` still lists no new batch. Confirm Import 4 records. Reopen Import 1 from Past imports. Verify the same counts and the source rows on the Assets tab. Repeat the selection and verify no second import is offered when nothing is new.
5. Check the Asset register for Coil pump and Quench fan under Glintkiln Hall → Coil Bay. Read `/api/sites/:siteId/assets`, the batch at `/api/sites/:siteId/imports/:id` and `/api/sites/:siteId/audit?source=Import`. Check four added records, Ada’s Admin role, the common batch id and each source. A concurrent site edit that changes the plan must return a new preview and save nothing.

## One kind chosen for a sheet with a Record kind column

On a fresh site, open plant-review.xlsx, leave People out and choose Assets for Mixed. Map only Name to Name and use Name as the identifying column. Leave every other column out. Expect four missing-location errors for Resin Annex, Resin tumbler, Tumbler cycles and Tumbler review. Repeat as Locations and expect those same four names as new locations. Do not confirm. Hum applies the chosen kind to every row. It does not split by the values in Record kind.

## Excel and a mixed sheet

1. Make an invented workbook with a Machines sheet. Put Quay register in C1, leave row 2 empty, and put Place and Machine in A3 and B3. Rows 4 and 5 have Mica Yard in A and Shear and Punch respectively in B. Include an empty sheet and a separate sheet with more than 2,000 data rows. Verify both are refused by name and Machines is still available through confirmation. Drop this workbook alongside an old .xls file. Verify the advice to save as .xlsx or CSV and that Machines remains available.
2. At 390 px, verify no header is selected. Choose row 3 by keyboard and confirm it. Hum uses the first populated row automatically only when it is in the first ten rows, has at least two distinct nonempty labels all containing letters, and the next populated row has the same width. Labels must all be unique ignoring case. Change reopens the first ten rows. The two rows above row 3 stay out of the counts.
3. Choose Assets and Add another kind. Match Place to Locations → Name and Machine to Assets → Name. Leave the empty third column out. Under Old system number choose Place for locations and Machine for assets. Verify three new records, one location and two assets. Confirm once and verify both assets are under Mica Yard. Check both widths for clipped controls and page overflow.

## Limits and caveats

The combined file bytes must fit 5 MB. The set can contain up to 2,000 populated data rows after headers and 200 columns per source. Excel dates use UTC. Numeric display padding is not stored text. Formulas are never evaluated. A missing cached result and an Excel error cell both appear blank. A chart-only sheet can prevent reading the workbook. Save the data sheets as CSV in that case. Work orders, people, meters and PMs have no writers in this slice.
