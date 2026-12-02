# Remaining Spec Edge Cases in PM Rules 1–10 (`specs/hum-v1.md` after PR #41)

All 5 spec problems from the initial proof (SP-1 through SP-5) were decided by Ife and merged in PR #41 ("Proof fix"). Policy toggles were removed from `PmScheduler`, which now implements the written rules directly.

While implementing the two newly added Rule 10 behaviors from PR #41, two edge cases surfaced in the written Rule 10 wording (reproduced in `test/spec-problems.test.ts`):

---

## SP-6: Rule 10 — Literal 30-day average formula goes negative across a meter rollover or replacement

- **Rule:** PM Rule 10: *"Average use is the change in reading divided by the days between the first and last confirmed reading in that window."* + *"Meter rollover or replacement. The person records the old meter's final reading and the new meter's starting reading. Every due point on that meter shifts by the difference, so the amount left before each PM is due does not change."*
- **Minimal example:** Hour meter at `9,700h` (Day 0), `9,800h` (Day 10, 10h/day). On Day 20 the meter is replaced (`oldFinal = 9,900h`, `newStart = 0h`). On Day 25 a confirmed reading of `50h` arrives (true use is still 10h/day).
- **Bad result under literal wording:** `(last - first) / days = (50 - 9,700) / 25 = -386 h/day` (negative average). That breaks both the due-date forecast and the 3× daily average flagging check for up to 30 days after a swap.
- **Two clean fixes:**
  - **Offset-adjusted (used in this proof model):** subtract the rollover shift (`newStart - oldFinal`) when computing usage across the 30-day window -> `(50 - 9,700 - (-9,900)) / 25 = +10 h/day`.
  - **Reset window at replacement:** compute the 30-day average only from confirmed readings on the new meter starting at `newStart` (`(50 - 0) / 5 = +10 h/day`; shows `"no forecast"` until at least one reading arrives after replacement).
- **Repro test:** `test/spec-problems.test.ts` — `SP-6`.

---

## SP-7: Rule 10 — 3× 30-day average flagging when 30-day average is `0` (idle/standby equipment)

- **Rule:** PM Rule 10: *"Hum flags a reading that is lower than the last confirmed one, or that implies use since the last confirmed reading of more than three times the 30-day average per day, or more than 24 hours a day on an hour meter."*
- **Minimal example:** Standby generator records confirmed readings of `100h` on Day 0 and `100h` on Day 10 (idle for 10 days -> 30-day average = `0 h/day`). On Day 15 it runs a normal 2-hour test -> reading `102h` (`0.4 h/day`).
- **Bad result under literal wording:** `0.4 > 3 × 0 = 0`, so every non-zero run after an idle stretch is flagged.
- **Suggested wording fix:** Apply the 3× average check only when the 30-day average is above zero (the backwards check and 24h/day hour-meter check still apply when the average is zero or unavailable).
- **Repro test:** `test/spec-problems.test.ts` — `SP-7`.
