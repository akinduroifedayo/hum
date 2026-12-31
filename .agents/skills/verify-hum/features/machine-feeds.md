# Machine feeds

A site Admin sets up what an integration sends from machines, tests it, and turns it on (#1735). Hum keeps what arrives and changes nothing else.

## Sub-features

List feeds, add, rename and remove one. Add, change and remove signals. Test an event by hand or from the gateway. Turn a feed on, turn a change on, turn it off. Read the events and open one. Read an asset's accepted signals.

## How to get to it (user POV)

Web only: Ada opens `Manage` → `Machine feeds` at D02, the row after `Webhooks`. Nobody but the site's Admins has the row. Everyone who can read an asset sees `Machine signals` on its `Meters` tab, once one was accepted. Phones have neither.

## Driving it with the browser and a key

Preconditions: use `HUM_FIXTURE=meter-pms`. Add an integration with the role Technician at D02 (`POST /api/agents`, or `Agents and integrations`) and keep its key out of the evidence. Send as the gateway with that key to the address on the feed's page:

`POST /api/sites/:siteId/machine-events/:feedId` with `{"events":[{"event_id":"gw-1","signal":"m304.temp","observed_at":"<now>","value":71.5,"unit":"°C","quality":"good"}]}`. Add `/test` for a test.

1. Add a feed. Verify focus on its title, `Testing`, and that a live send answers 403 `feed_off`.
2. Add one signal of each meaning. Save an empty sheet first: a message under each field, focus on the first.
3. Send tests of all five, one in °F and one with no quality. Open `Test an event`: `Would be accepted`, `Would be rejected`, `Would be held`. Add a state with only its running value and send the other: rejected. `machine_event` stays empty.
4. Compute a checksum of every table except `machine_*`, `agent_key`, `auth_session` and `audit_entry`. Turn the feed on, send one event, then the same again. Verify one row, `repeated: true`, and that no checksum changed.
5. Send another value under the same ID: `refused`, `event_id_reused`. Send with another integration's key and to another site: 404.
6. Leave the page open. Within about 10 seconds the event and `Last good reading` appear. Open the event and compare both times.
7. Change the signal's unit. The next event is refused with `signal_not_approved`, and a retry of an old one still answers. Turn the change on: the next event keeps version 2 and the old one version 1.
8. Restart the server and send the first event again: `repeated: true`.
9. Revoke the key and send it again: 401. A new key answers.
10. As Priya or Dana: no row in Settings, `GET …/machine-feeds` answers 403, and the asset shows its signals.
11. Turn the feed off. `Audit trail` has each step with Ada's name.
12. Make a full export: `records/machine_*.jsonl` without `machine_test`, and neither key anywhere. No `machine_` table is in a sync pull.

Readback: `GET /api/sites/:siteId/machine-feeds`, `…/:id/events`, `…/assets/:id/machine-signals`, and `machine_event` with `machine_event_repeat`.

## Gotchas

- `observed_at` more than 5 minutes ahead of Hum is held.
- React warns about two children with one key on an asset's page. `main` does too.
- `apps/server/test/machine-feeds-1735.test.ts` restores a package and finds every feed off.
