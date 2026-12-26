# Import

An Admin brings assets or locations into one site from a CSV file. Nothing is saved until they confirm, and the site keeps a list of its imports.

## Sub-features

Choose a file, match its columns, preview the counts and their rows, download the error rows, confirm, and reopen a past import.

## How to get to it (user POV)

Web only: Ada's `Manage` → `Import`. Other roles don't see the row.

## Driving it with the browser

Use the invented files in `apps/server/test/import-fixtures/`. Their expected answers are in `cases.ts`. Preconditions: a new fixture database, because a second run of the same file finds its records already in Hum.

1. As Ada, open `Import` and choose `atlas-location.csv`. Answer `Locations`, then `Confirm`. Set `ID` to `Old system number`, `Name` to `Name` and `Parent Location` to `Parent location`. Choose the count of columns to decide, then `Leave out the other … columns`. Verify `2 records, all new.` under `Whole import`, then import and confirm.
2. Choose `Import the next file` and `atlas-asset.csv`. Answer `Assets`. Match `ID`, `Name`, `Location Name`, `Parent Asset` and `Serial Number`, and leave out the rest. Verify 3 new and 2 errors. Open `Errors`: A3's parent “Coil pump” could be A1 or A2, and A4 goes under A3. Choose `Download the error rows` and check that the file holds both rows, their reasons and their own cells.
3. Before confirming, verify that `GET /api/sites/:siteId/imports` lists only the first import and the Asset register has no new asset. Confirm, then verify that the list has one more batch with 3 new and 2 errors, and that the register finds `Quench fan` under Coil Bay with a QR label.
4. Choose the same asset file again. Verify 3 with no change, 2 errors and no import button.
5. In the Audit trail, verify that each new record's entry names the import, its file and Ada. Sign in as Priya and verify that `Manage` has no `Import`.

## Gotchas

The column heads sit in a sheet that scrolls sideways, and an open field list closes on scroll: bring the column into view first. The preview runs by itself once every column has a choice. If someone changes the site after the preview, confirming saves nothing and shows new counts. The error file starts a cell with `'` when a spreadsheet would read it as a formula.

## Value review and saved matches (#1480)

After importing the locations above, choose this invented CSV as Assets. Match the first four columns to Old system number, Name, Location and Installed on. Leave out the last column.

```csv
ID,Name,Area,Date,Area
X1,Fan,Coil,03/04/2026,
X2,Belt,Coil,31/02/2026,
X3,Pump,Out,17/04/2026,
X3,Pump,Out,17/04/2026,
```

1. Check that neither reading of 03/04/2026 is selected. Check that 17/04/2026 counts as one date that can only be day first. Pick 3 Apr and choose Confirm for 3 assets. Under Area, open Match values. Check that Coil has two records and Out has one. Use another value for Coil, enter Coil Bay and leave the Out records out.
2. Verify one new, one left out and one error. The error download keeps 31/02/2026. Confirm with Save these matches for next time ticked and name the set Coil equipment.
3. Open another file with those same headers and a single row `X4,Valve,Coil,04/05/2026,`. Check that Coil equipment applies automatically, the first column identifies the asset and the values read Coil Bay and 4 May. Import without changing anything. Check that the dialog has no save controls and the request has no `save`.
4. Try the same layout with a new number and a new Area. Check that the column head says `1 value` and Import is disabled. Open Area from the decisions left, match the new value to Coil Bay and confirm. Choose Save as a new set and give it a different name.
5. Open the layout again. Check that both sets and None are offered before the kind question and nothing is chosen. Choose None and check that the old answers clear.
6. Back on Import, rename the second set, then delete it after confirming. The batch and its records stay.
