# PR #1785, web visual review: partial, no verdict

This file covers head 290ed1e94 only. For head 5aca39cd see `5aca39cd/results.md`.

Head 290ed1e94f0e2e18fe60125995eae8890496883d, base 3af94971afeeb11d6ae7d43b099a3a06ad3f43e1.
Stopped before the review cases began, because a replacement head is coming. **This is not a PASS or a FAIL.**

## What ran
- Head and base each launched with `hum-verify.mjs`, reached ready, and passed `doctor` (exit 0).
- One exploration pass on the head, 1440 x 900, light, signed in as Priya Nair (Planner), open Work orders list. No record was opened.
- Both runs stopped by SIGINT. See `receipts/*-cleanup.txt`.

## What did not run
- Checks 1 to 10 and the coverage matrix. None was started.
- No refusal was stubbed and no stub answers exist. The real `not_found` answer was not captured from a running server.
- No Before and After pairs and no recording.

## Files
- `screenshots/head-1440-light-work-orders-list-setup.png`: setup only. It proves nothing about the change.
- `scripts/launch.sh <name> <sha> <web> <server> <pg>`: scratch checkout and launch in a cloud container. Needs pnpm at `/srv/v/pnpm` first: `npm install --prefix /srv/v/pnpm pnpm@10.33.0`, with `/srv/v` owned by `postgres`.
- `scripts/lib.mjs`: sign-in helper. It reads the synthetic password from the checkout's fixture script and holds none itself.
- `scripts/explore.mjs`: the exploration pass.
- `receipts/`: run receipts, cleanup results, and the doctor and exploration output.

Data is the invented Northfield Foods fixture.
