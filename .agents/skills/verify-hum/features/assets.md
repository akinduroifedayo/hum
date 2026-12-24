# Assets

Use the same motor, location and database identity on web, iPhone and Pixel. The nameplate Model field gives a reversible change without renaming the record that other users need to find.

## Sub-features

- Browse the tree or search by name or code. Inspect location, child assets, nameplate and Activity.
- Edit asset details, add children, move or change state. Scoring and retirement have separate role checks.

## How to get to it (user POV)

- **Web:** Enter `priya.nair@example.test` in `Email`, the fixture password in `Password`, and choose `Sign in`. Select `Assets` in the dock. Choose `Open the location tree` if the tray is collapsed. Expand `Open Packaging Hall`, then `Open Line 3` if collapsed. Select the row beginning `Drive Motor M-304`. Alternatively enter the full name or code in the `Find location, asset or code` searchbox and select the tree item `Drive Motor M-304`.
- **iPhone 17 Simulator:** Sign in as Priya using the local server in [the launcher](../SKILL.md). On the `Assets` tab tap the rows starting with `Packaging Hall`, `Line 3`, then `Drive Motor M-304`. The asset row speaks its name, code and state together.
- **Pixel 7 Emulator:** Sign in to the same instance as Priya. Tap `Assets` and open those same three rows. On either phone the search control `Find a location or asset by name or code` also finds the motor. Wait for the first site download before searching.

## Driving it with the browser and native controls

Preconditions: Use the [fixture accounts](README.md). On each surface check the motor's code, **AST-0001** on the fresh fixture, at Packaging Hall → Line 3. `M-304` belongs to the name. Check for its child `Cooling Fan F-304`. Record the original Model, including an empty value. Use one surface at a time.

1. On web choose `Edit`. Fill the `Model` field with `Verify-web-M304` and choose `Save changes`. On iPhone use `Asset actions` → `Edit asset` → `Model` → `Save`, using `Verify-ios-M304`. On Pixel repeat with `Verify-pixel-M304`. Capture the filled field before each save.
2. Reopen the same asset and read its name, code and saved Model. On a phone wait for sync before checking another client. Open the asset’s `Activity` and inspect the matching field edit. On web `Activity` is a tab beside `Details`. It opens on comments and every other kind of entry; use its Kind filter to show only `Field edits`. Capture the actor and old/new values.
3. In the authenticated browser read `GET /api/sites` and find D02's ID in `sites`. Read `GET /api/sites/:siteId/assets` and find the motor's ID in `assets` by code and name. Read `GET /api/assets/:id` to confirm `asset.model`. Use `GET /api/sites/:siteId/audit?table=asset&record=:id` to find an item in `entries` with this `recordId`, Priya’s `actorName` and matching Model `before` and `after` in `fields`. Save its ID and receipt for that platform.
4. Restore the original Model via the same edit form. Replace the whole value in one action, never a Backspace at a time: on web use the driver's fill with the original (an empty string when it was blank), or select all and type or delete. Read the field back and capture it before `Save changes`, so the save writes one audit entry from the test value to the original. Reopen, check the restored server value and wait for that change to reach the next device before starting its edit.

## Gotchas

Dana can read the asset but cannot edit its nameplate. Asset codes are allocated by the server. A different code on a supposedly fresh fixture warrants checking the installation and seed order. On compact web the tray can close when a row opens. Native sync can show a saved edit before the server receives it.
