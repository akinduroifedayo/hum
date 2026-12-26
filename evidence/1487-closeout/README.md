# Evidence: Hum's documented backup restores again (#1487)

Raw scripts and unedited logs. Invented data, disposable PostgreSQL 16.16 clusters. Not for merging.

Stage 1 ran on unchanged main 8529f1012b08a950a9d2aedf89a103f0b7dd9af5, stages 2 and 3 on bd4766e with 0195. In a checkout with dependencies, as root, from this folder:

1. `node baseline.mjs` on main. It prints its run folder.
2. `HUM_EVIDENCE_ROOT=<run folder> node fixed.mjs`, then the same with `recovery.mjs`, on the fix.

`HUM_REPO` names the checkout. Docker wasn't available, so these run the README's PostgreSQL commands directly, not through Compose.

| Log | Shows |
| --- | --- |
| `0-catalog.log`, `0-catalog-0185.log` | Functions behind CHECKs, indexes, defaults and generated columns, before and after 0185 |
| `0-cost.log` | 50,000 calls and rows, before and after the setting |
| `1-baseline.log` | The documented restore failing, then each helper alone |
| `2-tests-red.log`, `3-tests-green.log` | The new tests without and with 0195 |
| `4-restore-after-0195.log` | The normal steps after 0195: rows, schema, sync identity, refusals, API |
| `5-pre-fix-recovery.log` | A pre-fix archive recovered with the README's note |
| `6-test-changed.log`, `7-db-tests.log` | `pnpm test:changed` and `@hum/db` tests |
