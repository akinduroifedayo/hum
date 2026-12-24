# Sites

Each site has its own short code, time zone, currency and records.

## Sub-features

Create or edit a site, inspect its details and switch the current site.

## How to get to it (user POV)

Web: Ada opens `Manage` → `Sites`, or the site badge → `Manage sites`. iPhone and Pixel: open the site sheet → `Manage` → `Sites`.

## Driving it with the browser and native controls

Preconditions: Ada’s company Admin account, online, with only Dallas Plant 02 on the disposable fixture.

1. Select `New site`. Enter `Verification Annex`, short code `VA`, Chicago time zone and USD. Choose the zone yourself: the web form starts on the browser's own. Choose `Create site` on web or `Save` on phone.
2. Reopen Sites and inspect the new site's details. Verify its name, code, zone and currency against the row in `GET /api/sites`. Switch via the site badge or phone site sheet, verify the new current site, and switch back to D02.
3. On the existing site, open the Backlog limits fields as Ada. Set a positive order limit and a positive labour limit independently. Try zero and a negative value and verify the saved limits remain. Clear one limit, check that the other remains, and compare `GET /api/sites/:siteId/backlog-limits` with the whole-site Backlog report. Restore the starting values.

## Gotchas

Only a company Admin creates sites. Use a fresh fixture per independent creation test, since short codes must be unique. Changing sites initially needs a connection on a phone that has never opened the site.
