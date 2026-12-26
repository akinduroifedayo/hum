# After a restore: the screens where it is settled (#1487)

Evidence only. Never merge this branch. Results and open points are in `REPORT.md`.

- **Product:** `e88eaa3342b02d72836b0b011a2e514f910f4adf` on `claude/operator-task-guidelines-jgp0mo`.
- **Before:** `98539d9a284e3f92ffd7f6410925032607ff7c20`, the accepted first round.
- **Server:** `dcc36be36231c75cf06256f40f445ab1fcd02b43`, taken with `git archive`. Its code is unchanged.
- **Data:** invented. Passwords and keys are made up on each run and are not in these files. Keys and links are covered in the pictures.

## How it runs

`serve.mjs` seeds a company through Hum's own services, exports it, and puts the package through Hum's own `checkRestore` and `loadRestore` into a clean database. Three people then set a password through real reset links. It starts Hum's server on ten copies of that database, so that checks don't settle each other's work, and serves both web builds from them.

`destinations.mjs` drives Chromium against those copies. Each result starts with its level:

- `REAL`: nothing between the browser and the server.
- `REAL (answer held back)`: the server's own answer, delayed.
- `MOCKED`: one address answered by the test. `MOCKED then REAL`: the same, then let through.

Two stand-ins on the server's side: the AI provider is a local HTTPS server that accepts any key, and `pgbin/` runs PostgreSQL's tools as its own account, because this container is root.

| File | What it is |
|---|---|
| `destinations.out.txt`, `results.json` | Raw output with SHA and exit code; each check with what was seen and expected |
| `first-round/` | The first round's driver and its output on this product |
| `checks/` | Lint, typecheck, `test:changed` and sync-model: command, SHA, raw output, exit code |
| `red-1.txt`, `red-2.txt`, `red-3.txt` | New tests failing before their code. In `red-1.txt` some files fail to load because the modules didn't exist yet |

## Pictures

`before-*` and `after-*` with `agents`, `invitations`, `passwords`, `mail` and `ai` at 1280 are the same restored data, each reached with `Open`. The `-390` and `-zoom-200` ones are the after build; `-sheet` is the page behind the list.

| File | State |
|---|---|
| `after-agent-settled-key-stays-1280` | Gauge switched on: out of the filtered list, its page and once-only key still there |
| `after-invitation-settled-link-stays-1280` | The same for an invitation |
| `after-mail-settled-1280`, `after-ai-settled-1280` | Just after the save |
| `after-ai-overview-off-1280` | AI's overview, still off |
| `after-ai-provider-gone-1280` | The earlier provider is no longer offered |
| `after-known-limit-mail-open-yard-1280` | `Open Mail` at a site with none left |
| `after-restore-not-checked-1280` | Fix A (mocked 500) |
| `after-site-admin-mail-1280` | An Admin of one site |
| `after-long-name-390` | A long name |
