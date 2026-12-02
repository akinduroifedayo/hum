# Hum Risk Proof #16: PM Scheduling Model

Throwaway proof model for Hum V1 preventive maintenance rules 1–10 in `specs/hum-v1.md` (approved 2026-12-02 as basis for build proofs). Not production code; no UI screens.

## Repeatable command

Requires Node 22+ (uses built-in TypeScript type-stripping and `node --test`).

```bash
cd proofs/pm-scheduling
npm install
npm test
npm run sim
```

## What is modeled

- `src/types.ts` — Domain types and explicit `SpecPolicy` switches for the 5 spec ambiguities found in PM rules 1–10 (nothing resolved silently).
- `src/scheduler.ts` — Pure deterministic state machine covering:
  - Rule 1: Asset PMs and time-only routes (per-checkpoint compliance, paused asset left out, skipped checkpoint requires reason, retired asset drops off, all-paused route cancels open WO as paused).
  - Rule 2 & 3: Time, meter, and whichever-comes-first triggers; fixed (default) vs floating; governing trigger by interval share (tie goes to time); Never behind.
  - Rule 4: Lead time validation (`leadDays < intervalDays`), meter lead share (default 10%, no forecast dependency), combined lead.
  - Rule 5: At most 1 open WO per PM; `complete` waiting to be `closed` does not block the next WO; fixed catch-up records passed due points once as `overdue` (time grid in force on combined PMs); floating records no overdue while open.
  - Rule 6: Multiple PMs on one asset in the same week remain separate WOs, shown grouped.
  - Rule 7: Tolerance window (default ±10% of governing trigger interval) -> `early`, `on_time`, `late`; compliance excludes `paused`.
  - Rule 8 & WO Rule 1: Skipping requires a reason and cancels any open WO with that reason; cancelling a Preventive WO skips its cycle with that reason; floating skip uses `max(due, skip)`.
  - Rule 9: Paused wins over overdue; open WO stays open and flagged; planner skipping open WO due to pause records `paused`; resume flags PMs whose last completion is > 1 interval old.
  - Rule 10: Flagged backwards and odd-jump readings are saved, never blocked, and ignored for due points and forecasts until confirmed; new readings compare against last confirmed; 30-day confirmed average forecast (`no_forecast` with < 2 confirmed readings); late confirmation corrects next cycle start without re-scoring finished cycle.
- `src/simulate.ts` — Deterministic seeded 2-year (730-day) simulation of 500 invented PMs across 200 invented assets.
- `test/rules.test.ts` — Unit tests for PM rules 1–10.
- `test/spec-problems.test.ts` — Minimal side-by-side reproductions of SP-1 through SP-5.
- `test/simulation.test.ts` — Pass-check assertions on the 2-year, 500-PM run.

## Spec problems found

See [SPEC-PROBLEMS.md](./SPEC-PROBLEMS.md) for the 5 ambiguities/gaps found while modeling PM rules 1–10. Each has a minimal reproducible test in `test/spec-problems.test.ts`.
