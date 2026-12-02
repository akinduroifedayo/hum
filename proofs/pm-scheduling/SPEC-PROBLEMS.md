# Spec Problems Found in PM Rules 1–10 (`specs/hum-v1.md`, 2026-12-02)

Per issue #16, none of these were resolved silently. Each is exposed as an explicit `SpecPolicy` option in `src/types.ts` and reproduced side-by-side in `test/spec-problems.test.ts`.

---

## SP-1: Rule 3 ("Never behind") omits fixed, meter-only PMs

- **Rules:** PM Rule 3 ("Never behind", Third review fix) vs PM Rule 5 ("Catch-up on a fixed PM").
- **Wording:** Rule 3 says *"When a cycle ends so late that this would happen, a time trigger moves to its next due point still ahead, and a meter trigger on a combined PM restarts from the reading at completion."* It does not say what a **fixed, meter-only PM** does when `start + interval <= lastConfirmedReading`.
- **Minimal example:** Fixed meter-only PM, interval 500h, start 0, Cycle 1 due 500h. WO #1 opens at 450h, meter reaches 1,100h while WO #1 is open (Cycle 2 at 1,000h is recorded overdue under Rule 5), and WO #1 completes at 1,100h.
- **Two readings:**
  - `advance_grid` (matches Rule 5 catch-up): next due point advances on the fixed 500h grid to **1,500h** (start 1,000h).
  - `restart_from_completion` (matches combined-PM meter wording): next due point restarts from completion reading to **1,600h** (start 1,100h).
- **Repro test:** `test/spec-problems.test.ts` — `SP-1`.

---

## SP-2: Rule 9 ("Resume") pushes a floating time PM out by a full interval even after a brief pause before its due date

- **Rule:** PM Rule 9 ("Resume"): *"A floating time PM counts one full interval from the return date."*
- **Minimal example:** Floating annual time PM (365d), last completed Day 0, next due Day 365. Asset goes `Out of service` on Day 300 and returns to `In service` on Day 302 (2-day pause; no cycle fell due while paused, no WO open).
- **Two readings:**
  - `reset_from_return` (literal Rule 9): next due jumps from Day 365 to **Day 667** (302 + 365). A 2-day outage delays an annual PM by ~10 months and drops the Day 365 cycle without an outcome.
  - `keep_due_if_no_cycle_paused`: because no cycle fell due during the pause, next due remains **Day 365**.
- **Repro test:** `test/spec-problems.test.ts` — `SP-2`.

---

## SP-3: Rule 9 ("Resume") — "Meter counts carry on from the current reading" has two readings

- **Rule:** PM Rule 9 ("Resume"): *"Meter counts carry on from the current reading."*
- **Minimal example:** 500-hour meter PM, start 0h, due 500h. Asset pauses at 400h and returns to `In service` at 400h.
- **Two readings:**
  - `keep_due_point`: meter keeps counting toward the existing due point **500h** (100h remaining).
  - `restart_from_current_reading`: meter resets its start point to 400h, so next due becomes **900h** (500h remaining).
- **Sub-case:** If readings advance past 500h while paused (e.g., bench test to 600h), `keep_due_point` would leave due 500h behind 600h unless the 500h cycle was recorded as paused and advanced/restarted on resume.
- **Repro test:** `test/spec-problems.test.ts` — `SP-3`.

---

## SP-4: Rule 9 + Work Order Rule 1 — Retiring an asset while an asset PM work order is already open

- **Rules:** PM Rule 9 (*"PMs pause automatically while an asset is Out of service or In storage, and end when it is Retired"*) and Work Order Rule 1 (*"Cancelling a Preventive work order skips its PM cycle with the same reason"*).
- **Minimal example:** Asset PM has WO #1 open (created Day 25, due Day 30). On Day 26, the asset is `Retired`.
- **Two readings:**
  - `auto_cancel_as_paused`: Hum cancels WO #1 automatically and records the cycle as `paused` (excluded from PM compliance, matching how Rule 1 handles an all-paused route).
  - `leave_open_cancel_as_skipped`: WO #1 stays open; when the planner cancels it, WO Rule 1 records the cycle as `skipped` (counts as missed in PM compliance for a retired machine).
- **Repro test:** `test/spec-problems.test.ts` — `SP-4`.

---

## SP-5: Rule 10 — Confirming a flagged reading AFTER the next cycle's work order is already open (plus two undefined parameters)

- **Rule:** PM Rule 10: *"If a cycle was completed while its reading was flagged, a later confirmation corrects the start point for the next cycle and does not re-score the finished one."*
- **Minimal example:** Floating 500h meter PM, due 500h. Last confirmed reading 460h (WO #1 open). Day 12: tech logs 1,200h (flagged as odd jump) and completes WO #1; Cycle 2 starts at 460h (due 960h, lead 910h). Day 13: confirmed reading 920h arrives, opening WO #2 for Cycle 2 (due 960h). Day 14: supervisor confirms the Day 12 reading of 1,200h -> Cycle 2's due point moves to 1,700h (lead 1,650h) while WO #2 is already open.
- **Two readings:**
  - `update_open_wo_due`: WO #2 stays open with due reading updated to 1,700h (450h before its new lead point).
  - `cancel_and_reschedule`: premature WO #2 is cancelled without recording a skipped cycle, and recreated when meter reaches 1,650h.
- **Related unspecified details in Rule 10:**
  1. *"jump oddly"* has no formula or numeric threshold in the spec (`oddJumpThreshold` is parameterized in `SpecPolicy`).
  2. *"records a meter rollover or replacement"* does not specify how a meter rollover or replacement adjusts an active PM's start/due point.
- **Repro test:** `test/spec-problems.test.ts` — `SP-5`.
