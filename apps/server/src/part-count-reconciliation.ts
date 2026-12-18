import { extendedCost } from "./part-movement-ledger.ts";

const countClockAllowanceMs = 5 * 60 * 1000;

type BinMovement = {
  bin: string;
  madeAt: Date;
  quantityDelta: bigint;
};

type CountObservation = {
  bin: string;
  madeAt: Date;
  quantity: bigint;
};

function movementTime(count: CountObservation, movement: BinMovement) {
  const elapsed = movement.madeAt.getTime() - count.madeAt.getTime();
  if (Math.abs(elapsed) <= countClockAllowanceMs) return "uncertain";
  return elapsed < 0 ? "before" : "after";
}

/** Replay confirmed movements over a late count; quantities use the stock ledger's units. */
export function reconcileLateCount(
  count: CountObservation,
  currentOnHand: bigint,
  movements: readonly BinMovement[],
) {
  let onHand = count.quantity;
  for (const movement of movements) {
    if (movement.bin !== count.bin) continue;
    const time = movementTime(count, movement);
    if (time === "uncertain") return { outcome: "recount" } as const;
    if (time === "after") onHand += movement.quantityDelta;
  }
  return { outcome: "adjust", adjustment: onHand - currentOnHand } as const;
}

/** An already counted movement is kept and costed; the count absorbs its bin delta. */
export function reconcileWithPostedCount(
  count: CountObservation,
  movement: BinMovement,
) {
  if (movement.bin === count.bin) {
    const time = movementTime(count, movement);
    if (time === "uncertain") return { outcome: "recount" } as const;
    if (time === "before")
      return {
        outcome: "offset",
        adjustment: -movement.quantityDelta,
      } as const;
  }
  return { outcome: "apply" } as const;
}

const dayMs = 24 * 60 * 60 * 1000;

export function nextBinCountAt(priority: boolean, lastCountAt: Date | null) {
  const interval = priority ? 30 : 90;
  return lastCountAt === null
    ? null
    : new Date(lastCountAt.getTime() + interval * dayMs);
}

export function isBinCountDue(
  bin: { priority: boolean; needsCount: boolean; lastCountAt: Date | null },
  now: Date,
) {
  const next = nextBinCountAt(bin.priority, bin.lastCountAt);
  return bin.needsCount || next === null || now >= next;
}

export function planBinCount(
  count: CountObservation,
  currentOnHand: bigint,
  movements: readonly BinMovement[],
  policy: { averageCost: bigint | null; approvalThreshold: bigint | null },
) {
  const result = reconcileLateCount(count, currentOnHand, movements);
  if (result.outcome === "recount") return result;

  const { adjustment } = result;
  const magnitude = adjustment < 0n ? -adjustment : adjustment;
  const adjustmentValue = extendedCost(magnitude, policy.averageCost ?? 0n);
  const requiresApproval =
    adjustment !== 0n &&
    policy.approvalThreshold !== null &&
    adjustmentValue >= policy.approvalThreshold;
  return {
    adjustment,
    adjustmentValue,
    requiresApproval,
    outcome: "adjust",
  } as const;
}
