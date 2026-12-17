import {
  applyReadiness,
  type Readiness,
  type ReadinessActor,
  type ReadinessCommand,
  readinessWithPartsStock,
} from "@hum/session";

export interface PartsKitFacts {
  readonly stock: readonly {
    readonly shortage: number;
    readonly reserved: number;
  }[];
  readonly non_stock_received: boolean;
  readonly kit_marked_ready: boolean;
  readonly has_storekeeper: boolean;
  readonly allow_reserved_as_kitted: boolean;
}

/** True for reserve-only sites, false while blocked, null when the manual kit mark decides. */
export function partsStockReadiness(
  parts: Omit<PartsKitFacts, "kit_marked_ready">,
): boolean | null {
  if (
    !parts.non_stock_received ||
    parts.stock.some((line) => line.shortage > 0)
  )
    return false;
  if (
    parts.stock.length === 0 ||
    (!parts.has_storekeeper && parts.allow_reserved_as_kitted)
  )
    return true;
  return parts.stock.some((line) => line.reserved > 0) ? false : null;
}

/**
 * Compute effective checks after an optional manual command, including a replay.
 * Kit facts are authoritative for Parts kitted when supplied. A projection keeps
 * applicability and the last manual mark's metadata, and creates no audit mark.
 */
export function effectiveWorkOrderReadiness(
  readiness: Readiness,
  options: {
    readonly parts?: PartsKitFacts;
    readonly manual?: {
      readonly command: ReadinessCommand;
      readonly actor: ReadinessActor;
      readonly at: string;
    };
  },
): Readiness {
  const { manual, parts } = options;
  const checks = manual
    ? applyReadiness(readiness, manual.command, manual.actor, manual.at)
    : readiness;
  if (!parts) return checks;

  return readinessWithPartsStock(
    checks,
    partsStockReadiness(parts) ?? parts.kit_marked_ready,
  );
}
