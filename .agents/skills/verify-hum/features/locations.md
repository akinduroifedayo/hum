# Locations

Locations nest within a site. Their server-issued codes survive a rename or move.

## Sub-features

Browse the location tree, search by name or code, add a child, rename it or move it to another parent.

## How to get to it (user POV)

Web: Priya opens `Assets`, then the location tree. iPhone and Pixel: open `Assets` → `Packaging Hall`. A Planner can also open `Locations` from the phone site sheet.

## Driving it with the browser and native controls

Preconditions: Priya has the Planner role and has loaded D02's tree.

1. On web choose `Actions for Line 3` inside Packaging Hall → `Add location inside Line 3`. Enter `Verification bay` in `New location name` and press Enter. On phone, touch and hold the Line 3 row, choose `Add location inside Line 3`, enter the name, then `Add`.
2. Reopen the tree and descend Packaging Hall → Line 3 → Verification bay. Record the new LOC code. Search for that code and confirm the same child and full path. The server list at `GET /api/sites/:siteId/locations` must show its parent ID matching Line 3.

## Gotchas

The phone can save a location before it has a code. Reconnect and wait for upload before testing code search. The web form needs a connection. When repeating on a shared disposable fixture, use distinct bay names.
