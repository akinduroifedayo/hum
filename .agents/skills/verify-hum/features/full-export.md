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
9. Two Admins see one export. In `People & roles`, give Mei Tanaka the company-level role `Admin`, and sign in as Mei in a second browser context. Open `Full export` in both, then take Mei to `Audit trail`. Start a build as Ada, held still as below. Bring Mei back through `Manage`: the panel says `Building the export`, then `Ready to download` after you let the build go, with no reload and no toast for Mei. With Mei on the open panel, select `Make a new one` as Ada: Mei's panel follows within about 3 seconds. Mei's requests to `/api/full-exports` never overlap, and stop when Mei leaves the panel with nothing being built.
10. A start whose answer never comes makes one export. In Playwright, route Ada's `POST /api/full-exports`: send it on to Hum yourself, then answer nothing. Select `Make a new one`. The button stays `Starting…` and disabled, with no failure words, until the browser gives up after 60 seconds and reads the page. Then the panel says `Ready to download`, and the toast comes once. `full_export` and the `full_export` entries in `audit_entry` each gain one row. Repeat without sending the request on, and cut the connection with `route.abort()`: `Hum couldn’t start the export. Try again.` appears after the next read. Try again, then send the held request on: the count still goes up by one.

Readback: `GET /api/full-exports` and `GET /api/full-exports/contents`, signed in as Ada.

## Gotchas

- A site's own Admin doesn't have the page. Only `Admin · all sites` does.
- The email needs a mail service. Without one the panel says `Come back to this page when it’s ready.` `apps/server/test/full-export.test.ts` covers the email with a test mail server.
- The build is too quick to see on the fixture. To hold one still, keep `LOCK TABLE full_export_part IN SHARE MODE` open in `psql` on the run's own database, then roll back. It changes no data, and every other screen keeps working.
- Failed and expired need a full disk or 7 days. Cover their looks in `apps/web/test/full-export-1466.test.ts`, or answer the page's `GET` in the browser with that state and say that you did.
- Playwright keeps every tab `visible`. To check a switch to another tab, drive a headed Chromium (`xvfb-run`) over its own protocol and switch with `Target.activateTarget`.
