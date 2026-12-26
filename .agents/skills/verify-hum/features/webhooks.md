# Webhooks

A site Admin has Hum tell another system when something happens at the site. This guide covers setting one up and managing it on the web (#1490). Sending, `Send test event`, `Pause` and `Resume` need #1499's routes: until they land, those three say `Hum couldn’t do that. Nothing changed. Reload the page, then try again.`

## Sub-features

List webhooks and their states, add one with an existing service account or one of its own, see its signing secret once, edit, issue a new secret, switch on after a restore, allow private addresses, and remove.

## How to get to it (user POV)

Web only: Ada opens `Manage` → `Webhooks` at D02, the row after `Mail service`. Nobody but the site's Admins has the row.

## Driving it with the browser

Preconditions:

- Start the server with `HUM_WEBHOOK_SECRET_KEY` set to a random value: `node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64"))'`. Without it, saving says Hum can't keep signing secrets yet.
- A save checks the address first: name, connection and certificate. To keep that on this machine, preload a module hook from the scratch folder that answers the check, with `NODE_OPTIONS=--import=<file>`. Never add a switch for it to Hum. Use `example.test` addresses.
- Use `HUM_FIXTURE=pms` for Hana, a Viewer. Run `scripts/dev-fixture-agents.mjs` on the same database for service accounts, a second site and Sol Park, an Admin at D02 only.

1. Open the page. Verify `No webhooks yet`, choose `Add webhook` and save it empty. Verify a message under each field and focus on `Name`.
2. Fill it in and pick events with the keyboard: Tab goes into the list once, the arrow keys move, Space ticks. Choose `Save webhook`. Verify the signing secret has focus and that Escape, `×` and a press outside leave it open.
3. Choose `Done`. Verify focus on the new row. Search the page, `localStorage`, `sessionStorage`, IndexedDB, caches, the address bar, history and the console for the secret, then reload and search again. Nothing has it.
4. Compare the row with `GET /api/sites/:siteId/webhooks` and the `webhook` table, and read `audit_entry` for `webhook` and `webhook_secret`. The secret shows as `[redacted]`.
5. Lose an answer after the server has saved: fetch the request in a browser route, then abort it. Save again. Verify `<name> was saved, but its secret didn’t reach this page.`, still one row and one secret in the database, and a new secret only after `Issue new secret`.
6. Choose `More` → `New signing secret`. Afterwards the same item is off and says until when the old secret works.
7. As Sol, open `Edit` and type. As Ada, save a change to the same webhook. Verify Sol's save says who changed it and when, that what Sol typed stays, and that `Show their version` replaces it.
8. With Sol's sheet open, take away Sol's Admin role and save. The sheet closes, the page says `Only an Admin at <site> can change webhooks.`, and the row leaves the tray.
9. Turn on `Allow addresses inside your own network`, add a webhook at a private address, then turn it off. Verify the dialog names that webhook.
10. Switch site with the sheet open, then with a secret open. Each asks first. After `Discard`, nothing from the first site shows at the second.
11. Choose `Remove`, then compare the list and `deleted_at`.
12. As Priya and as Hana, verify there is no `Webhooks` row and no request to `/webhooks`.

## Gotchas

Replace the secret's text in the page before you take a screenshot. To see a restored webhook, set `off_reason = 'restore'` and `off_since` on a throwaway database, with `SET hum.actor` first in the same session. The old secret lasts 24 hours after a new one is issued, so use another webhook to prove a second change of secret. The `Private addresses` panel isn't there on Hum Cloud.
