# Proof #37: Parts Cost Ledger

Throwaway TypeScript proof model testing Parts rules 2, 4, 5, 9, 10 and Work Order rule 18 in `specs/hum-v1.md`.

## Repeatable test command

Requires Node 22+ (runs TypeScript natively with zero dependencies):

```bash
node --test proofs/parts-cost-ledger/ledger.test.ts
```

## What is tested

- `types.ts`: domain state, movement records, and explicit `LedgerSpecPolicy` flags for every spec ambiguity found.
- `ledger.ts`: pure reducer functions for receipts, direct issues (including zero and below zero across multiple bins), returns, reservations, moving reservations, kitting/staging, cycle counts, late offline entries, supervisor review, and `checkInvariants()`.
- `ledger.test.ts`:
  - Unit and scenario tests for all six rules.
  - Minimal reproducer tests proving 4 spec gaps under literal/naive readings.
  - A deterministic 2,000-step multi-bin simulation checking all four pass criteria at every step.

## Spec problems found (require owner call via product lead)

1. **Cycle count adjustments have no cost-ledger treatment (Parts rules 9 & 10).**
   - *Minimal example:* Receive 10 @ `$10` (`Purchases = $100`, `StockValue = $100`). Cycle count finds 8 (`delta = -2`, `StockValue = $80`). Without booking `$20` (`-delta * avgCost`) to variance, `Purchases ($100) != StockValue ($80) + Charges ($0) + Variance ($0)`. Also undefined: whether a positive count from negative stock (`-2 -> +3`) clears the below-zero hole queue.
2. **Stock value while `onHand < 0` is undefined, and `onHand * avgCost` breaks after a partial hole-fill receipt (Parts rule 9).**
   - *Minimal example:* Start `onHand = 0`, `avgCost = $10`. Issue 5 (`onHand = -5`, `Charges = $50`). Receive 2 @ `$15` (`Purchases = $30`). Those 2 fill 2 hole units (`Variance = $10`), leaving `onHand = -3` and setting `avgCost = $15`. If `StockValue = -3 * $15 = -$45`, then `-45 + 50 + 10 = $15 != $30` (off by `$15`). Reconciliation only holds if negative stock value equals `-sum(unfilled hole qty * original issue cost) = -$30`.
3. **Pre-count late offline issue double-counts cost without a count-variance offset, and pending review-queue charges lack a stated ledger bucket (Work order rule 18 + Parts rules 9 & 10).**
   - *Minimal example (double-count):* Receive 10 @ `$10`. At `t = 2`, tech takes 2 offline (shelf = 8). At `t = 3`, cycle count records 8 (`StockValue = $80`, count variance `= +$20`). At `t = 5`, the `t = 2` issue arrives late: `onHand` stays 8 and `$20` is recorded for cost (`Charges = $20`). Without offsetting count variance by `-$20`, `80 + 20 + 20 = $120 != $100`.
   - *Minimal example (review-queue limbo):* Receive 10 @ `$10`, close WO-1, then receive a late issue of 2 (no intervening count). `StockValue` drops to `$80` on arrival; if the pending `$20` charge is excluded from `Charges` until reviewed, `80 + 0 + 0 != $100`.
   - *Also unstated:* which `avgCost` a late issue uses if a receipt arrived between `happenedAt` and arrival, and whether the "dated before a later count" rule also applies to offline issues on still-open work orders.
4. **Returning a `$0` (`"no cost"`) issue when `onHand <= 0` resets `averageCost` to `$0` (Parts rules 4 & 9, minor).**
   - *Minimal example:* Issue 1 before any receipt (`$0`, `"no cost"`). Receive 2 @ `$20` (`onHand = 1`, `avg = $20`). Issue 1 @ `$20` (`onHand = 0`). Return the `$0` unit (`onHand = 1`): because a return is treated as a receipt at issue cost and arrives at `onHand = 0`, `avg` resets from `$20` to `$0`.
