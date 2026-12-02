# Proof #37: Parts Cost Ledger

Throwaway TypeScript proof model testing Parts rules 2, 4, 5, 9, 10 and Work Order rule 18 in `specs/hum-v1.md` (including PR #41 "Proof fix" rules, with no policy toggles).

## Repeatable test command

Requires Node 22+ (runs TypeScript natively with zero dependencies):

```bash
node --test proofs/parts-cost-ledger/ledger.test.ts
```

## What is tested

- `types.ts`: domain state, movement records, and `InvariantReport`.
- `ledger.ts`: pure reducer functions implementing the written spec rules directly:
  - `purchases = stock value + charges + pending charges + variance` (Parts rule 9)
  - Negative stock value = minus the cost at which unfilled hole units were issued (Parts rule 9)
  - Cycle count adjustments booked to cost variance at average cost; counts lifting a part from below zero to zero or above clear the hole (Parts rule 10)
  - Pre-count offline issues/returns (late or not) keep `onHand` unchanged, cost at arrival-time average, and reduce count variance by the same amount (Work order rule 18)
  - Late review-queue charges held in `pendingCharges` until accepted or rejected and re-charged (Work order rule 18 + Parts rule 9)
  - Reservations capped at available, FIFO shortage refill, LIFO unpicked shedding on stock drops, exclusive kit staging (Parts rules 2 & 5)
- `ledger.test.ts`:
  - Unit and scenario tests for all six rules and all PR #41 Proof fixes.
  - A deterministic 2,000-step multi-bin simulation checking all four pass criteria at every step.

## Remaining spec ambiguity (1 minor item)

- **Parts rule 9 (`"no cost"` return balancing offset):** Rule 9 states *"A return of a part issued at 'no cost' goes back at the current average and never resets it to zero."* When a `"no cost"` (`$0`) unit is returned after a later receipt has set `averageCost = $20`, stock value rises by `+$20`. The rule does not state whether the balancing `-$20` reduces **cost variance** (reversing the `+$20` hole variance created when the receipt filled the `$0` issue, leaving the work order's charge at `$0`) or credits **charges** (giving the work order a negative `-$20` charge for a `$0` issue). This model offsets **cost variance** so the work order is never credited below `$0` and `purchases = stock value + charges + pending charges + variance` holds.
