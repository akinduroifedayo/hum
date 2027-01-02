# Machine feeds

A site Admin sets up what an integration sends from machines, tests it, and turns it on (#1735). Hum keeps what arrives and changes nothing else. It also says when a feed lost its connection, and takes data that arrives late (#1737).

## Sub-features

List feeds, add, rename and remove one. Add, change and remove signals. Test an event by hand or from the gateway. Turn a feed on, turn a change on, turn it off. Read the events and open one. Read an asset's accepted signals. By the API only, until their screens are designed: say how often the feed sends a heartbeat, send one, read the feed's coverage, and send late data.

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
7. Change the signal's unit. The next event is refused with `signal_not_approved`, and a retry of an old one still answers. Turn the change on: the next event keeps version 2 and the old one version 1. Send a new event read before the change: its `result` and `mapping` are version 2's, and its `evidence` is `late` with `evidence_mapping` 1. While the change waits, such an event is refused like any other, and saves nothing.
8. Restart the server and send the first event again: `repeated: true`.
9. Revoke the key and send it again: 401. A new key answers.
10. As Priya or Dana: no row in Settings, `GET …/machine-feeds` answers 403, and the asset shows its signals.
11. Turn the feed off. `Audit trail` has each step with Ada's name.
12. Make a full export: `records/machine_*.jsonl` without `machine_test`, and neither key anywhere. No `machine_` table is in a sync pull.

### Gaps and late data

Use the API. Each answer with a `message` says what to do.

1. As Ada, `PUT …/machine-feeds/:id/heartbeat` with `{"version":<now>,"heartbeat_seconds":10}`. Before this, `GET …/machine-feeds/:id/coverage` says `unknown`.
2. As the gateway, `POST …/machine-events/:feedId/heartbeat` with `{"sent_at":"<now>"}` every 5 seconds and no events. Coverage says `connected` with no gap: the feed is quiet and healthy.
3. Stop for more than 10 seconds. Coverage says `missing`, with a gap whose `until` is null.
4. Send heartbeats again. The gap has an end, `can_fill` is true, and `reconnects` went up. Send a new event, then the events of the gap in reverse: each of those is `late`, and the signal's current value stays the newest one read. The gap is still there.
5. Send a heartbeat with `periods: [{"period_id":"p-1","from":…,"until":…,"says":"sent"}]` for the gap. The gap goes. `says: "lost"` leaves it with the cause `lost` and `can_fill` false. While a signal's change waits for an Admin, `sent` is `refused` with `signal_not_approved` and the gap stays; `lost` and the heartbeat still count. After approval, send the refused events, then the same period: now the gap goes.
6. Send an event and a period from 8 days ago: the event is `accepted` with `evidence` `not_eligible` and `time_too_old`, and is no signal's current value. The period is `refused` with `period_too_old`.
7. Send one delivery with a newer event before an older one: `live`, then `late`.
8. Send a heartbeat with a `sent_at` a minute ahead, wait longer than the feed's heartbeat, and send it again: `repeated: true`, and coverage still says `missing`. One dated days ahead is also still known when its time comes: Hum forgets a heartbeat 2 days after the later of `sent_at` and when it came.
9. Turn the feed off and on. Coverage says `missing` until a new heartbeat, and the time from on to that heartbeat is a gap.
10. Restart the server and send step 4's events and step 5's period again: the same receipts, with `repeated: true`.

Readback: `GET /api/sites/:siteId/machine-feeds`, `…/:id/events`, `…/assets/:id/machine-signals`, and `machine_event` with `machine_event_repeat`.

## Gotchas

- `observed_at` more than 5 minutes ahead of Hum is rejected. One more than 7 days old, from before the feed was first on, or from while it was off, answers as any other, and is `not_eligible` as evidence.
- A time in a request is one from this run. A fixed date goes stale after 7 days.
- React warns about two children with one key on an asset's page. `main` does too.
- `apps/server/test/machine-feeds-1735.test.ts` restores a package and finds every feed off. `machine-gaps-1737.test.ts` does the same for coverage.
