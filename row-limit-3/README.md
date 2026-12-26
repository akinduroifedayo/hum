# 2,001 filled rows a sheet, titles included · #1479

Before: 4b0e05930bcb41d83776528fb1cf2741f562a202. After: 2fef730c7afe4082601ba16e894a11e4c3ba49c3. One verify-hum site, invented data, Chromium, 1280 and 390 px. The files used are here; each workbook also has a small Yards sheet.

- before, after: v3-look-alike.csv and v3-titled-2000.xlsx chosen together.
- titled: v3-titled-1999.xlsx, a title, names and 1,999 records. Every row can be chosen.

Preview and confirm requests, after:

| File | Filled rows | header_row sent | Preview | Confirm |
|---|---|---|---|---|
| v3-look-alike.csv | 2,002 | 1 and 2 | 422 too_many_rows | 422 too_many_rows |
| v3-look-alike.xlsx › Big | 2,002 | 2 | 422 too_many_rows | 422 too_many_rows |
| v3-titled-2000.csv and .xlsx › Big | 2,002 | 2 | 422 too_many_rows | 422 too_many_rows |
| v3-titled-2000.xlsx › Yards | 3 | 1 | 200, 2 new | 201, 2 new |
| v3-titled-1999.csv | 2,001 | 2 | 200, 1,999 new | 201, 1,999 new |
| v3-plain-2000.xlsx › Big | 2,001 | 1 | 200, 1 new | 201, 1 new |

The last file has 2,000 records. 1,999 of them were already in Hum from the import above it.

Before, preview accepted v3-look-alike.csv with header_row 2 (200), taking Main, Office for the column names. Confirm then answered 409 nothing_new, only because the other 2,000 records were already in Hum.
