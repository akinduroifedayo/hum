# Proof #15: Offline Sync That Never Loses a Record

Throwaway risk-proof prototype for `akinduroifedayo/hum#15`, testing the accepted sync architecture (`TypeScript` + `Node.js` + `PostgreSQL` + local `SQLite` per device + resumable chunked media uploads) against `specs/hum-v1.md` (Field reliability, Work order rules 11, 18, 19, Parts rules 4, 10, Assets/Roles rule 8) and `GLOSSARY.md`.

No production code, no UI screens, invented sample data only.

## Repeatable Test Command

```bash
pnpm --dir proofs/offline-sync install && pnpm --dir proofs/offline-sync test
```

The test harness automatically initializes an isolated temporary PostgreSQL cluster on an ephemeral loopback port (`127.0.0.1`), runs the schema and all tests, and tears down both the Postgres cluster and temp SQLite/media directories on exit. Set `DATABASE_URL` to run against an external Postgres database instead.

Requirements: Node.js 22+ (`node:sqlite` + native TypeScript) and PostgreSQL binaries (`initdb`, `pg_ctl`, `createdb` on `PATH` or `/opt/homebrew/opt/postgresql@16/bin`, or `DATABASE_URL`).

## Files

- `types.ts` — Domain records, sync states, mutation payloads, and `SyncSpecPolicy` flags isolating each spec ambiguity.
- `postgres.ts` — Self-contained isolated PostgreSQL cluster lifecycle and schema DDL.
- `server.ts` — Node HTTP sync server (`POST /sync/push`, `GET /sync/pull`, `POST /sync/conflicts/:id/resolve`, `POST /sync/review-queue/:id/decide`, and `tus`-style resumable `POST`/`HEAD`/`PATCH /tus/uploads`).
- `client.ts` — Simulated offline mobile device backed by its own on-disk SQLite database (`node:sqlite` in WAL mode) and durable media store, with crash/restart simulation.
- `fault-proxy.ts` — Deterministic fault-injecting HTTP transport (airplane mode, 503s, dropped `200 OK` after server commit to force idempotent replays, and mid-chunk `tus` drops).
- `sync.test.ts` — 500-action 3-device hostile offline test, WO rule 18 review-queue semantics test, and 5 minimal spec-gap reproducer tests.

## Measured Pass-Check Numbers

From `pnpm --dir proofs/offline-sync test` (7/7 passing):

- **Total offline actions processed:** `500 / 500` (`420` applied, `15` merged, `30` conflict_open, `35` review_queued)
- **Lost entries:** `0 / 500`
- **Field conflicts surfaced in Conflict Inbox:** `30 / 30` (`0` silent overwrites, including same-user-two-devices per WO rule 19)
- **Late entries in Supervisor Review Queue:** `35 / 35` (covering Closed, Cancelled, Complete-by-other, Retired asset, expired guest)
- **Late + conflicting entries routed only to Review Queue:** `15 / 15` (`0` leaked to Conflict Inbox)
- **Part bins reconciled to shelf count:** `50 / 50` (including pre-count vs post-count late issues)
- **Meter readings stored / PM WOs triggered:** `125 / 125` readings, `10 / 10` PM WOs (`0` duplicates across 3 devices)
- **Media uploads verified (SHA-256):** `200 / 200` (100 photos + 100 voice notes)
- **3-device convergence after conflict resolution:** `3 / 3` identical
- **Hostile faults survived:** `282` injected 503s, `59` dropped `200 OK`s (`51` idempotent duplicate replays), `183` mid-chunk `tus` drops (`126` resumable resumes), `13` simulated app force-kills

## Spec Problems Found (5)

Each ambiguity is isolated behind a `SyncSpecPolicy` flag and proven by a minimal test in `sync.test.ts`:

1. **WO rule 18 vs Glossary (`Complete: Still editable`)** — Literal wording ("arrives after ... marked Complete by someone else") diverts a technician's post-`Complete` edit to the supervisor review queue even when they synced `Complete` first and edited a "Still editable" record. Needs ruling: judge by `base_version < completed_at_version` vs arrival time, and clarify same-person second-device behavior.
2. **WO rule 18 + Assets/Roles rule 8 (Expired guest physical facts & rejection reversal)** — Literal "Physical facts apply on arrival" lets an expired/revoked guest mutate live stock (e.g., cycle count to `0`) or meter readings before supervisor review, and rule 18 defines rejection handling only for parts issues/returns (re-charge), not for rejected cycle counts or meter readings.
3. **WO rule 19 ("from the same starting value") on bounce-back and chained edits** — If the server changes `priority` `3 -> 1 -> 3` while a phone offline at `v1` changes `3 -> 2`, value-equality sees `server == base == 3` and silently overwrites, whereas version-history opens a conflict. Chained edits (`3 -> 2 -> 4`) also do not share the same immediate starting value.
4. **WO rule 18 + Parts rule 10 (Late cycle counts & client clock skew)** — Rule 18 handles a late issue dated before a later count, but not a late cycle count dated before a later online issue (overwriting `on_hand` wipes out the later issue; replaying later movements gives true shelf `8 - 3 = 5`). Relying on unverified client wall-clock timestamps for pre-count vs post-count classification also breaks under clock skew.
5. **WO rule 11 + Field reliability (Sync state when metadata syncs before media)** — Spec defines 5 sync states (`Saved on device`, `Queued`, `Uploading`, `Synced`, `Needs review`) but does not state whether a work order reports `Uploading` or `Synced` while its text has synced and its close-out photo/voice note is still uploading, nor whether a supervisor may Close before media verification completes.
