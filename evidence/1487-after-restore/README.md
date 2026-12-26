# After-restore page (#1487): evidence

Evidence only. Never merge this branch.

- **Product:** `98539d9a284e3f92ffd7f6410925032607ff7c20` on `claude/operator-task-guidelines-jgp0mo`. Everything here ran on it with a clean tree, except `defect/`.
- **Before:** the base, `551b19f73a77f950780ece1cdadc027fe476fd16`.
- **Real:** Hum's server and database, sign-in, roles, sites and every screen, with the sample data of `scripts/dev-fixture.mjs`. Both web apps are production builds against the same server.
- **Mocked, because this base has neither:** `GET /api/full-exports/restored` and `POST /api/full-exports/restored/close`, in the browser. The mock asks the real `GET /api/full-exports` who may see it, and answers 404 to anyone that refuses. Its company, counts and times are invented.
- The 200% zoom is an equivalent: a 640 × 450 window at twice the pixels, for 1280 × 900.

| File | What it shows |
|---|---|
| `after-restore.mjs` | The browser driver. It asserts and prints every value |
| `after-restore.out.txt`, `results.json` | Its raw output and exit code; each check with what was seen and expected |
| `checks/lint.txt`, `typecheck.txt`, `test-changed.txt`, `sync-model.txt` | Raw output, each with its command, SHA and exit code |
| `defect/` | The long-name defect this round found on `5b76b648`: the screenshot, and its test failing before the fix |
| `REPORT.md` | Results by letter, what other owners need to know, and what wasn't run |

Screenshots, in `screenshots/`:

| File | State |
|---|---|
| `before-menu-*`, `after-menu-*` | The settings menu, 1280 and 390, with the same answer from the mock |
| `before-page-*`, `after-page-*` | The page, 1280 and 390. `after-page-1280` is the full seven-line list |
| `after-partly-settled-1280` | Three lines settled, with focus still in the search box |
| `after-closed-1280` | After `Close this list` |
| `after-zoom200-1280x900` | The 200% zoom equivalent |
| `after-long-name-*` | A long company name, 1280 and 390 |
| `after-role-lost-1280` | Just after another Admin took the role away |
| `after-other-site-1280` | After switching to a second site |
