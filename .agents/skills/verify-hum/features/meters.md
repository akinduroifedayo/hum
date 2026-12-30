# Meters

A meter holds an asset's readings. They forecast when a meter PM falls due, and Hum holds back a reading that looks wrong until someone decides it.

## Sub-features

Add or edit a meter, record one or several readings, confirm a flagged reading, record a rollover or replacement, and void a reading. An agent or integration records one with its key: a proposal a person confirms, or directly under its grant (#1472).

## How to get to it (user POV)

Web: open an asset, then its `Meters` tab. Select a meter to open its page. iPhone and Pixel: open the asset and use its meters section. On the web, `Machine signals` under the meters comes from [Machine feeds](machine-feeds.md).

## Driving it with the browser and native controls

Preconditions: start the launcher with `HUM_FIXTURE=meter-pms`. Use separate sessions for Dana (Technician) and Sam (Supervisor).

1. As Dana, open `Air Compressor AC-7` → `Meters` → `Record readings`. The last confirmed reading is 14,280 hr. Enter 14300 and choose `Save 1 reading`. Reopen the meter: 14,300 is the last confirmed reading, with a use of +20 hr and Dana's name.
2. As Sam, open `Conveyor Gearbox GB-5` → `Meters` and select its meter. One reading waits to be checked: 1,100 hr, below the last confirmed 1,150 hr. Choose `Confirm reading`, read both values in `Check this reading`, then confirm. `To check` falls to 0 and 1,100 becomes the last confirmed reading.
3. Read the asset's meters at `GET /api/sites/:siteId/assets/:id/meters` and one meter with its readings at `GET /api/sites/:siteId/meters/:id`. Compare the values, status and author.

### A program's reading (#1472)

Web and the server API. Any fixture does, once an asset has an hour meter with a reading a day old.

1. As Ada, open `Manage` → `People & roles` → `Agents & integrations` and add the integration `Shift Log` as Technician at D02. Keep its key in memory, never in evidence. `Record meter readings` starts at `Proposals only`.
2. With the key, `POST /api/sites/:siteId/meters/:id/readings` with `value`, `recorded_at` and `reason`, and an `X-Hum-Request-Id`. It answers 202 with a proposal. Send one that fits and one over 24 hours a day.
3. As Dana, open `Conflict Inbox` → `Agent proposals`. The second says before anyone confirms that it would be saved as flagged. Confirm the first and wait past `Undo` (10 seconds): the meter's `Readings` show the badge, `Shift Log`, `API` and `Accepted by Dana Reyes`. Nothing is on the meter before that.
4. As Ada, switch `Record meter readings` on. The next reading answers 200 with `written`, and the meter shows it without `Accepted by`. Repeat the same request and ID: still one reading.
5. To see a confirm come back, confirm a proposal, then record a higher reading dated before it inside the 10 seconds. A toast gives the reason and the proposal waits again.

## Gotchas

After saving, the open asset page can show the old reading for a moment. Reopen it before calling the save lost. Confirming a lower reading also changes what later readings and due points compare with, so use a fresh fixture to repeat step 2. Use `Record rollover or replacement` only when the counter restarted or the meter was changed.
