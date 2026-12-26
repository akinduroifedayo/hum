# Evidence for #1487: the after-restore web on the merged service

Not for merging. `REPORT.md` has the results. All data is invented.

- `checks/`: each command, the product commit, raw output and exit code. `red.txt` and `red-item-7.txt` hold the new tests failing before their code. `earlier-commits/` is history, not proof of the final commit.
- `server.txt`, `server.results.json`: the real restored server, with no browser.
- `integrated.txt`, `integrated.results.json`: the browser run.
- `local-model.txt`, `local-model.results.json`: the local model that lost its token, against a local fake that records each request.
- `earlier/destinations/`, `earlier/first-round/`: the two earlier drivers again, on this tree. The earlier folders beside this one are unchanged.
- `screenshots/`: `before-…` is `e88eaa334`'s web build and `after-…` this one, on copies of the same restored database.

Labels: REAL is a restored Hum answering for itself. REAL (answer held back) is its real answer, late. MOCKED is an answer the test changed. SEEDED is a state the test put in the database because Hum has no way to make it. FORCED is a state the test put in the running page for the same reason.

## Run it again

Needs PostgreSQL 16's `initdb` and `pg_ctl`, `openssl`, and Playwright with Chromium.

```sh
# Two web builds: e88eaa334 (or any "before") and this tree
pnpm --dir <tree>/apps/web exec vite build --outDir <new folder>
HUM_PG_BIN=<folder with initdb and pg_ctl> node serve.mjs <tree> <before build> <after build> <new file for this run's secrets>
SERVERS=<that file> HUM_TREE=<tree> node server.mjs       # over a minute: it waits for a second round of sweeps
SERVERS=<that file> HUM_TREE=<tree> node integrated.mjs   # start serve.mjs again before a second run

# The local model, on its own copies
COPIES=wait,token,switch,before HUM_PG_BIN=<…> node serve.mjs <tree> <before build> <after build> <new file>
SERVERS=<that file> HUM_TREE=<tree> node local-model.mjs
```

`serve.mjs` fills a Hum, makes a real full export, checks and loads it with Hum's own `checkRestore` and `loadRestore` into a clean database, then starts Hum's own server on one copy of that database for each part, each with its own fake local model. `trace.mjs` is loaded into each server and writes down every host it looks up or connects to. The secrets file is made for each run and is never published.

The database tests start their own PostgreSQL, which refuses to run as root. In a root container, set `HUM_PG_BIN` to a folder with an `initdb` and a `pg_ctl` that hand over to the `postgres` account, as `pgbin/` does.

`earlier/first-round/` needs `scripts/dev.mjs` running on a new database with `scripts/dev-fixture.mjs` loaded, and the two builds served by `preview.mjs`: Vite now allows one preview for each checkout.
