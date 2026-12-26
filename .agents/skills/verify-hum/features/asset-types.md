# Asset types

A shared catalogue supplies field definitions, drawings and default criticality answers when people create assets.

## Sub-features

Browse starter and custom types, create or archive custom types, manage extra fields and edit defaults.

## How to get to it (user POV)

Web: Ada opens `Manage` → `Asset types`. Below 1280px wide, the `Open settings` button beside `Types` leads Planners, Managers and Admins to their other settings. On iPhone and Pixel, Ada opens the site sheet → `Manage` → `Asset types`. Other readers can find the catalogue under web `Manage` or in the phone site sheet's account group.

## Driving it with the browser and native controls

Preconditions: Ada has the company Admin role and a connection. Use a unique name within Northfield Foods.

1. Select `New asset type`. Enter `Verification coupling` in `Asset type name`, start blank, then choose `Create asset type` on web or `Create` on phone. Reopen the catalogue and find the named custom type.
2. Open a new asset form in Line 3. Open the `Asset type` picker and check that it offers Verification coupling. Cancel the draft. Confirm the catalogue also contains the name in `GET /api/sites/:siteId/asset-types`.

## Gotchas

A site Admin role alone cannot edit the catalogue. A previously loaded catalogue can be browsed offline, but changes require the server. Starter types cannot be archived.
