# Meters

A meter holds an asset's readings. They forecast when a meter PM falls due, and Hum holds back a reading that looks wrong until someone decides it.

## Sub-features

Add or edit a meter, record one or several readings, confirm a flagged reading, record a rollover or replacement, and void a reading.

## How to get to it (user POV)

Web: open an asset, then its `Meters` tab. Select a meter to open its page. iPhone and Pixel: open the asset and use its meters section.

## Driving it with the browser and native controls

Preconditions: start the launcher with `HUM_FIXTURE=meter-pms`. Use separate sessions for Dana (Technician) and Sam (Supervisor).

1. As Dana, open `Air Compressor AC-7` → `Meters` → `Record readings`. The last confirmed reading is 14,280 hr. Enter 14300 and choose `Save 1 reading`. Reopen the meter: 14,300 is the last confirmed reading, with a use of +20 hr and Dana's name.
2. As Sam, open `Conveyor Gearbox GB-5` → `Meters` and select its meter. One reading waits to be checked: 1,100 hr, below the last confirmed 1,150 hr. Choose `Confirm reading`, read both values in `Check this reading`, then confirm. `To check` falls to 0 and 1,100 becomes the last confirmed reading.
3. Read the asset's meters at `GET /api/sites/:siteId/assets/:id/meters` and one meter with its readings at `GET /api/sites/:siteId/meters/:id`. Compare the values, status and author.

## Gotchas

After saving, the open asset page can show the old reading for a moment. Reopen it before calling the save lost. Confirming a lower reading also changes what later readings and due points compare with, so use a fresh fixture to repeat step 2. Use `Record rollover or replacement` only when the counter restarted or the meter was changed.
