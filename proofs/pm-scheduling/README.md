# Hum Risk Proof #16: PM Scheduling Model

Throwaway proof model for Hum V1 preventive maintenance rules 1–10 in `specs/hum-v1.md` (including PR #41 "Proof fix" updates). No policy toggles remain: the model tests the written rules directly. Not production code; no UI screens.

## Repeatable command

Requires Node 22+ (uses built-in TypeScript type-stripping and `node --test`).

```bash
cd proofs/pm-scheduling
npm install
npm test
npm run sim
```

## What is modeled

- `src/types.ts` — Domain types for assets, meters (`hours` / `counter`), PM definitions (asset & route), work orders, due cycles, and meter rollovers/replacements.
- `src/scheduler.ts` — Pure deterministic state machine implementing PM rules 1–10 directly:
  - Rule 1: Asset PMs and time-only routes (per-checkpoint compliance, paused asset left out, skipped checkpoint requires reason, retired asset drops off, all-paused route cancels open WO as paused).
  - Rule 2 & 3: Time, meter, and whichever-comes-first triggers; fixed (default) vs floating; governing trigger by interval share (tie goes to time); Never behind (including fixed meter-only advancing on its fixed grid).
  - Rule 4: Lead time validation (`leadDays < intervalDays`), meter lead share (default 10%, no forecast dependency), combined lead.
  - Rule 5: At most 1 open WO per PM; `complete` waiting to be `closed` does not block the next WO; fixed catch-up records passed due points once as `overdue` (time grid in force on combined PMs); floating records no overdue while open.
  - Rule 6: Multiple PMs on one asset in the same week remain separate WOs, shown grouped.
  - Rule 7: Tolerance window (default ±10% of governing trigger interval) -> `early`, `on_time`, `late`; compliance excludes `paused`.
  - Rule 8 & WO Rule 1: Skipping requires a reason and cancels any open WO with that reason; cancelling a Preventive WO skips its cycle with that reason; floating skip uses `max(due, skip)`.
  - Rule 9: Paused wins over overdue; open WO stays open and flagged; planner skipping open WO due to pause records `paused`; retiring an asset with an open WO cancels it as `paused`; Resume keeps floating due if no cycle fell due during pause and keeps meter due reading.
  - Rule 10: Flags readings that are backwards, imply `> 3×` 30-day daily average (admin-configurable multiple), or imply `> 24h/day` on an hour meter; flagged readings are saved and ignored until confirmed; confirming late after next WO is open updates that WO in place; meter rollover/replacement records `oldFinalReading` and `newStartReading` and shifts every due point on that meter by `newStartReading - oldFinalReading`.
- `src/simulate.ts` — Deterministic seeded 2-year (730-day) simulation of 500 invented PMs across 200 invented assets (70% hour meters, 30% counters), including all three flagging reasons and meter rollovers/replacements.
- `test/rules.test.ts` — Unit tests for PM rules 1–10 and all PR #41 Proof fixes.
- `test/spec-problems.test.ts` — Minimal reproductions for the 2 remaining Rule 10 edge cases (`SP-6` and `SP-7`, documented in `SPEC-PROBLEMS.md`).
- `test/simulation.test.ts` — Pass-check assertions on the 2-year, 500-PM run.
