# Too many rows under the column names · #1479

Before: bc3e5b05fa1e012823d07ca42cd400a8f223cfbc. After: 37901fdd36ccbebf5e17e91faeb1f69554786e37. One verify-hum site, invented data, Chromium, 1280 and 390 px. The files used are here.

- before-csv, after-csv: quay-2005.csv (names in row 1, 2,005 rows) and mill.xlsx (Over 2009 and Yards) chosen together.
- after-set: the same with dock-2001.csv.
- after-alone: quay-2005.csv by itself.
- titled, titled-map, titled-report: titled-2000.xlsx, and the report of titled-2000.csv. Two title rows, names in row 3, 2,000 rows.

Preview request, status and result:

| Rows under row 1 or 3 | header_row sent | Before | After |
|---|---|---|---|
| 2,005 | 6 | 200, 2,000 new | 422 too_many_rows |
| 2,005 | 1 | 422 too_many_rows | 422 too_many_rows |
| 2,001 | 2 | 200, 2,000 new | 422 too_many_rows |
| 2,000 | 1 | 200, 2,000 new | 200, 2,000 new |
| 2,000 under two titles | 3 | 200, 2,000 new | 200, 2,000 new |
