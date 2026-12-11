import { nativeType, spacing } from "@hum/tokens";
import { largeTextScale } from "../shell/layout.ts";
import {
  type CostKindName,
  type CostReadoutModel,
  type CostTile,
  tileFilters,
} from "./model.ts";

export const STRIP_KINDS: readonly CostKindName[] = [
  "labour",
  "parts",
  "services",
  "other",
];

export interface StripCell {
  kind: CostKindName;
  tile: CostTile;
  /** Rule 7 hides labour money from this reader: the `Not shown` cell. */
  hidden: boolean;
  zero: boolean;
  filters: boolean;
}

function isZeroAmount(amount: string): boolean {
  return !/[1-9]/.test(amount);
}

/**
 * Always four cells in fixed order, so the grid never changes shape.
 * `hasLedger` is false on the asset roll-up, whose cells are static.
 */
export function stripCellsOf(
  readout: CostReadoutModel,
  hasLedger: boolean,
): StripCell[] {
  return STRIP_KINDS.map((kind) => {
    const tile = readout.tiles.find((t) => t.kind === kind) ?? {
      kind,
      amount: "0.00",
      lines: 0,
      ...(kind === "labour" ? { ms: 0 } : {}),
    };
    const hidden = tile.amount === undefined;
    return {
      kind,
      tile,
      hidden,
      zero: !hidden && isZeroAmount(tile.amount ?? ""),
      filters: tileFilters(tile, hasLedger),
    };
  });
}

const STRIP_PAGE_INSET = spacing.lg;
export const STRIP_CELL_PADDING = spacing.md;
// Mono tabular figures run close to 0.6 em. Kept on the wide side so an
// amount near the edge goes to one column rather than clipping.
const MONO_DIGIT_EM = 0.6;

/** Amounts never truncate, so the strip goes to one column first. */
export function stripColumnsOf({
  fontScale,
  windowWidth,
  amounts,
  platform = "ios",
}: {
  fontScale: number;
  windowWidth: number;
  amounts: readonly string[];
  platform?: "ios" | "android";
}): 1 | 2 {
  if (fontScale >= largeTextScale) return 1;
  const size = nativeType[platform]["body-large"].size;
  const digit = MONO_DIGIT_EM * size * fontScale;
  const widest = Math.max(0, ...amounts.map((a) => a.length)) * digit;
  const cell =
    (windowWidth - STRIP_PAGE_INSET * 2) / 2 - STRIP_CELL_PADDING * 2;
  return widest > cell ? 1 : 2;
}

export const STRIP_SKELETON_DELAY_MS = 300;

type StripLoadingLook = "offline" | "earlier" | "nothing" | "skeleton";

/**
 * Offline wins, so an old total never shows without a connection. A refresh
 * keeps the earlier answer rather than flashing a skeleton. The phone has no
 * long-wait loader yet, so the skeleton stays.
 */
export function stripLoadingLook({
  online,
  elapsedMs,
  hasEarlierAnswer,
}: {
  online: boolean;
  elapsedMs: number;
  hasEarlierAnswer: boolean;
}): StripLoadingLook {
  if (!online) return "offline";
  if (hasEarlierAnswer) return "earlier";
  return elapsedMs >= STRIP_SKELETON_DELAY_MS ? "skeleton" : "nothing";
}
