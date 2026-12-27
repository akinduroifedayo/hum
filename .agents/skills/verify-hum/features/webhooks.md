# Webhooks

A site Admin has Hum tell another system when something happens at the site. This guide covers setting one up and managing it on the web (#1490), and its delivery log (#1499).

## Sub-features

List webhooks and their states, add one with an existing service account or one of its own, see its signing secret once, edit, issue a new secret, switch on after a restore, allow private addresses, and remove. Send a test, pause, resume, and switch on after failures. Read the `Webhook delivery log`, open a record from it, and send deliveries again.

## How to get to it (user POV)

Web only: Ada opens `Manage` → `Webhooks` at D02, the row after `Mail service`. Nobody but the site's Admins has the row.

## Driving it with the browser

Preconditions:

- Start the server with `HUM_WEBHOOK_SECRET_KEY` set to a random value: `node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64"))'`. Without it, saving says Hum can't keep signing secrets yet.
- A save checks the address first: name, connection and certificate. To keep that on this machine, preload a module hook from the scratch folder that answers the check, with `NODE_OPTIONS=--import=<file>`. Never add a switch for it to Hum. Use `example.test` addresses. To see real sends, have the same hook point those names at a receiver of yours on 127.0.0.1.
- For the `Private addresses` panel and any send to a private address, write `{ "install": "self_host" }` to a file and start the server with `HUM_AI_CONFIG=<file>`. Without it the install is unstated: the panel isn't there and private addresses are refused.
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
13. `Send test event`: have the receiver accept, answer 401, then say nothing. Verify the three sentences under the row. Pause and resume, and compare `off_reason` and `paused_by`.
14. Make an event while the receiver answers 503. Verify the row's amber line and that it opens the log on `Trying again`. Pause, make another event and verify that `1 event skipped` opens the log on that one row, with that webhook and `Result: 1 event skipped`. In that chip's menu nothing is ticked, and `Skipped` shows every one of that webhook's: also those of an earlier pause, and those Hum was still trying again when you paused. Resume, and verify that `… can still be sent by hand` opens as many rows as it counts.
15. In the log, send one again, then several. Lose an answer and verify nothing more can be sent until it is settled. Open a record. `Webhooks` in the breadcrumb goes back to the row the log was opened from.
16. Open the inbox notice that a webhook was switched off. It opens Settings › Webhooks with focus on that row.
17. In `Edit`, compare the notes in the event list with the role chosen: `Agents` has none for an Admin, and `Reports` always says that nothing is sent. Then take the webhook's role away between two tries. The next try sends nothing and the log says why.
18. Add an agent at one of two sites that each have an Admin's webhook for `Agent added`. Only that site's receiver hears of it, and the other site's log stays empty.
19. With the log open, take away the Admin role, then switch site. Nothing from before stays on the page.

## Keyboard focus in a long delivery log

Use 50 synthetic deliveries with tick boxes and record links. Check the ledger at 100% and 200% browser zoom and stacked entries at 390 and 720 CSS pixels.

- Tab to a tick box in the bottom 50 pixels with nothing chosen. Press Space. The same input keeps focus and its visible label and ring clear the top of the selection bar. Press Space again. The bar goes away without moving focus or jumping back. Clicking a low tick box with the pointer should leave the scroll position alone.
- At the top of the log, tick the second row and Tab to an enabled tick box just above the bar. Take the browser offline without moving focus. When the notice appears above the filters, the same box and its ring must stay clear of the bar even if neither the page nor the bar changes size. Space toggles that visible box. Reconnect and check focus again.
- Repeat without a selection, starting just above the bottom of the page. Also reconnect with keyboard focus near the top and check the ring clears the sticky headings. With a pointer click instead of Tab, or focus outside the list, going offline and back must not scroll to a row.
- Hold a synthetic resend reply. Move keyboard focus back to a low list control, then simulate a lost reply. Check the ring again when the message appears and when narrowing the window wraps it. Repeat with focus outside the list and check the list does not scroll to the old control.
- Tab and Shift+Tab through the entries with the bar showing. The ring clears both sticky edges. A click on the sticky column headings never activates a row underneath. Open a delivery and press Escape. Focus returns to its opener above the bar.

## Gotchas

Replace the secret's text in the page before you take a screenshot. To see a restored webhook, set `address` and `address_host` to NULL, `off_reason = 'restore'` and `off_since` on a throwaway database, with `SET hum.actor` first in the same session. Its row offers `Edit` first: it can be switched on once it has an address. The old secret lasts 24 hours after a new one is issued, so use another webhook to prove a second change of secret. The `Private addresses` panel isn't there on Hum Cloud or an unstated install. A private address there says `This address is inside a private network.`, and only Hum Cloud adds which it can reach.
