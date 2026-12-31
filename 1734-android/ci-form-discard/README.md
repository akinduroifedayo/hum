# form-discard-1363 on CI

`red-0f7dc0b3d.txt`: 5 of 724 fail. `green-5e412d439.txt`: 724 pass. Tests only; the app is unchanged.

| Run at `5e412d439` | Result |
| --- | --- |
| Whole phone suite, 373 files, four parts | 11,691 pass; 64 failed or were cancelled in two files, because PostgreSQL was off |
| Those two files with PostgreSQL on (`approval-upgrade-1523`, `phone-edit-expiry-live-1525`) | 63 pass |
| stop-forms-layout-1734 | 293 pass |
| stock-return-1121 | 13 pass |
| report-problem-824-g1 | 28 pass |
| safe-area | 2 pass |
| stops-1734, phone-asset-record-1354, phone-asset-page-1354, spoken-547, sync-pill | 13, 99, 35, 5, 14 pass |
| Lint, typecheck | pass |

A probe on 52 candidate files found two that run the shipped `OwnInsets`: form-discard-1363 and stop-forms-layout-1734.
