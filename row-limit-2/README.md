# The row limit never drops a record · #1479

Before: 37901fdd36ccbebf5e17e91faeb1f69554786e37. After: 4b0e05930bcb41d83776528fb1cf2741f562a202. One verify-hum site, invented data, Chromium, 1280 and 390 px. The files used are here; each workbook also has a small Yards sheet.

- before, after: one-column.csv, one-name.csv and pair-title.xlsx chosen together.
- one2000: exactly 2,000 records in one column can still be used from row 1.

Preview and confirm requests, after:

| File | header_row sent | Preview | Confirm |
|---|---|---|---|
| one-column.csv (Name, 2,001) | 1 and 2 | 422 too_many_rows | 422 too_many_rows |
| one-column.xlsx › Big | 3 | 422 too_many_rows | 422 too_many_rows |
| one-name.csv and .xlsx › Big (one name, two columns, 2,001) | 2 | 422 too_many_rows | 422 too_many_rows |
| pair-title.csv and .xlsx › Big (two-cell title, 2,000) | 2 | 422 too_many_rows | 422 too_many_rows |
| pair-title.xlsx › Yards | 1 | 200, 2 new | 201, 2 new |
| one-column-2000.csv | 1 | 200, 2,000 new | 201, 2,000 new |

Before, one-column.csv with header_row 2 was accepted at both (200, 201), so Bay 1 was taken for the column name. It ran after the 2,000 above were in, so only Bay 2001 was new.

titled-2000.xlsx was not imported here: Import 1 had no identifying column, so Hum refused it for that reason. Automated tests cover it at this version, and ../row-limit has the CSV imported at the version before.
