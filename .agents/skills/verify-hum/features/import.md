# Import

An Admin brings assets or locations into one site from a CSV file. Nothing is saved until they confirm, and the site keeps a list of its imports.

## Sub-features

Choose a file, match its columns, preview the counts and their rows, download the error rows, confirm, reopen a past import, and undo one.

## How to get to it (user POV)

Web only: Ada's `Manage` → `Import`. Other roles don't see the row.

## Driving it with the browser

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
