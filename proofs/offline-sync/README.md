# Proof #15: Offline Sync That Never Loses a Record

Throwaway risk-proof prototype for `akinduroifedayo/hum#15`, testing the accepted sync architecture (`TypeScript` + `Node.js` + `PostgreSQL` + local `SQLite` per device + resumable chunked media uploads) directly against the written rules in `specs/hum-v1.md` (Field reliability, Work order rules 11, 18, 19, 20 as updated in PR #45, Parts rules 4, 10, Assets/Roles rule 8) and `GLOSSARY.md`.

No production code, no UI screens, no policy switches, invented sample data only.

## Repeatable Test Command

```bash
pnpm --dir proofs/offline-sync install && pnpm --dir proofs/offline-sync test
```

The test harness automatically initializes an isolated temporary PostgreSQL cluster on an ephemeral loopback port (`127.0.0.1`), runs the schema and all tests, and tears down both the Postgres cluster and temp SQLite/media directories on exit. Set `DATABASE_URL` to run against an external Postgres database instead.

Requirements: Node.js 22+ (`node:sqlite` + native TypeScript) and PostgreSQL binaries (`initdb`, `pg_ctl`, `createdb` on `PATH` or `/opt/homebrew/opt/postgresql@16/bin`, or `DATABASE_URL`).

## Files

- `types.ts` — Domain records, sync states, and mutation payloads.
- `postgres.ts` — Self-contained isolated PostgreSQL cluster lifecycle and schema DDL.
- `server.ts` — Node HTTP sync server (`POST /sync/push`, `GET /sync/pull`, `POST /work-orders/:id/close`, `POST /sync/conflicts/:id/resolve`, `POST /sync/review-queue/:id/decide`, and `tus`-style resumable `POST`/`HEAD`/`PATCH /tus/uploads`) directly enforcing WO rules 18, 19, and 20.
- `client.ts` — Simulated offline mobile device backed by its own on-disk SQLite database (`node:sqlite` in WAL mode) and durable media store, with crash/restart simulation.
- `fault-proxy.ts` — Deterministic fault-injecting HTTP transport (airplane mode, 503s, dropped `200 OK` after server commit to force idempotent replays, and mid-chunk `tus` drops).
- `sync.test.ts` — 500-action 3-device hostile offline test plus direct compliance tests for WO rules 18, 19, and 20.

## Measured Pass-Check Numbers

From `pnpm --dir proofs/offline-sync test` (`8/8` passing under the written rules):

- **Total offline actions processed:** `500 / 500` (`420` applied, `15` merged, `30` conflict_open, `35` review_queued)
- **Lost entries:** `0 / 500`
- **Field conflicts surfaced in Conflict Inbox:** `30 / 30` (`0` silent overwrites, including same-user-two-devices and change-and-change-back per WO rule 19)
- **Late entries in Supervisor Review Queue:** `35 / 35` (covering Closed, Cancelled, Complete-by-other before seeing Complete, Retired asset, expired guest; `14` physical facts applied on arrival, `1` expired-guest meter reading held until accepted per WO rule 18 guest exception)
- **Late + conflicting entries routed only to Review Queue:** `15 / 15` (`0` leaked to Conflict Inbox)
- **Part bins reconciled to shelf count:** `50 / 50` (including pre-count vs post-count late issues, late count replay, and 5-minute recount flagging)
- **Meter readings stored / PM WOs triggered:** `124 / 124` immediate readings stored (`1` expired-guest reading held in review queue), `10 / 10` PM WOs (`0` duplicates across 3 devices)
- **Media uploads verified (SHA-256):** `200 / 200` (100 photos + 100 voice notes; WO stays `Uploading` and `Closed` is rejected until all media verify per WO rule 20)
- **3-device convergence after conflict resolution:** `3 / 3` identical
- **Hostile faults survived:** `282` injected 503s, `59` dropped `200 OK`s (`51` idempotent duplicate replays), `183` mid-chunk `tus` drops (`126` resumable resumes), `13` simulated app force-kills

## Remaining Spec Problems

None. All 5 prior sync rule gaps were resolved in PR #45 (WO rules 18–20) and are enforced directly without policy switches.
