# Flags

A worker can report equipment missing from Hum and follow the decision. Handlers can attach it to a known asset, add an asset, or dismiss the flag with a reason.

## Sub-features

Raise, edit or withdraw a waiting flag. Review flags at the site and return an outcome to the reporter.

## How to get to it (user POV)

Web: Dana opens `Assets` and searches for a unique absent name. Use the no-results action beginning `Flag`. iPhone and Pixel: Dana opens `Assets` → `Flag equipment`. Return via `Your flags`. Priya uses the Assets entry `Flags to handle`.

## Driving it with the browser and native controls

Preconditions: use separate sessions for Dana (Technician) and Priya (Planner); both at D02. Use the distinct name `Verification spare assembly`.

1. As Dana, give the flag that name and select `Line 3` for Location. Submit with `Flag equipment`. Open `Your flags` and confirm the submitted name and Waiting status.
2. As Priya, open `Flags to handle`, select the waiting flag, choose `Dismiss with a reason`, enter `Fixture inspection complete` and confirm `Dismiss flag`. Reopen Dana's list after refresh or phone sync, include dismissed flags, and verify the reason and handler on the same flag. An authenticated `GET /api/sites/:siteId/flags` as Dana also returns the handled flag.

## Gotchas

A Technician can raise a flag and see their own decisions. Handling requires a master-data role such as Planner. Another handler's decision can win. Use a fresh waiting flag for each independent dismissal, attachment or add journey.
