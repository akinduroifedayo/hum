# Full export

`Settings › Full export` makes one ZIP file of everything in Hum, for a company-level Admin (#1466, Import, export and restore rules 29 and 30). Web only. The format is in `docs/full-export.md`.

## Drive (web)

Preconditions: signed in as Ada Admin.

1. Open `Manage`. `Full export` is in the company's group of Settings, after `Audit trail`. The page says `Take everything as it is now`, and `What’s in it` counts seven kinds as they are now.
2. Select `Make a full export`. The panel changes to `Building the export` in place, with focus on its title. The fixture is small, so it can be ready within seconds.
3. Leave the page at once. The toast `The full export is ready` appears wherever you are. `Open` goes back to the page.
4. The panel says `Ready to download`, its size and `Download it by`, 7 days on. Select `Download …`. Unpack the file with `unzip`, open `about.json`, and compare a checksum and the count of `work_order` with Hum.
5. Add an asset, leave the page and come back: `What’s in it` keeps the file's own counts, while `GET /api/full-exports/contents` has moved on.
6. Select `Make a new one`. The first file moves to `Earlier exports`, still with `Download`.
7. Open `Audit trail`. Each export has one entry, `Full export made`, marked company-wide, with its size.
8. Sign in as Priya Nair or Mei Tanaka: Settings has no `Full export`, and `GET /api/full-exports` answers 404.

Readback: `GET /api/full-exports` and `GET /api/full-exports/contents`, signed in as Ada.

## Gotchas

- A site's own Admin doesn't have the page. Only `Admin · all sites` does.
- The email needs a mail service. Without one the panel says `Come back to this page when it’s ready.` `apps/server/test/full-export.test.ts` covers the email with a test mail server.
- The build is too quick to see on the fixture. To hold one still, keep `LOCK TABLE vendor IN ACCESS EXCLUSIVE MODE` open in `psql` on the run's own database, then roll back. It changes no data.
- Failed and expired need a full disk or 7 days. Cover their looks in `apps/web/test/full-export-1466.test.ts`, or answer the page's `GET` in the browser with that state and say that you did.
