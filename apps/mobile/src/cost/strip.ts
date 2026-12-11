import { nativeType, spacing } from "@hum/tokens";
import { largeTextScale } from "../shell/layout.ts";
import {
  type CostKindName,
  type CostReadoutModel,
  type CostTile,
  tileFilters,
} from "./model.ts";

// The readout strip (DESIGN.md "Record page anatomy (#819)", *Readout strip*):
// the #411 Cost readout redrawn as one inset group of four kind cells. These
// are its plain rules, kept apart from the view so they test without React
// Native.

/** The kinds in the strip, in the order the cells always draw. */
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
  /** A kind at zero keeps its cell; its amount is drawn in secondary ink. */
  zero: boolean;
  /** Whether the cell is a toggle that filters the ledger below it. */
  filters: boolean;
}

/** An amount string with no digit above zero (`0.00`, `0`) is zero. */
export function isZeroAmount(amount: string): boolean {
  return !/[1-9]/.test(amount);
}

/**
 * The four cells in fixed order, labour, parts, services, other, so the grid
 * never changes shape. A kind the readout has no tile for still gets a cell at
 * zero. `hasLedger` is false on the asset roll-up, whose cells are static.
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

/** The page's side insets around the strip (the record page margin). */
export const STRIP_PAGE_INSET = spacing.lg;
/** A cell's own side padding. */
export const STRIP_CELL_PADDING = spacing.md;
/**
 * The width of one mono digit as a share of the type size. Tabular figures in
 * the mono face run close to 0.6 em; this is an estimate, kept on the wide
 * side so a value near the edge goes to one column rather than clipping.
 */
export const MONO_DIGIT_EM = 0.6;

/**
 * How many columns the strip's cells take: `2` (a `2 × 2` grid) normally,
 * `1` when the text size or the widest amount needs it. Amounts never
 * truncate, so the strip goes to one column first.
 *
 * The width check is an estimate: each character of the widest amount
 * (`USD 12,345.67`) is `MONO_DIGIT_EM` × the body-large size × `fontScale`
 * wide, against half of `windowWidth` less the page insets, less the cell's
 * padding on both sides.
 */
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

/** The strip's skeleton waits this long before it shows (States table). */
export const STRIP_SKELETON_DELAY_MS = 300;

export type StripLoadingLook = "offline" | "earlier" | "nothing" | "skeleton";

/**
 * What the strip shows while its cost is loading. Offline always wins, so an
 * old total never shows without a connection. A re-read of the same scope
 * (a refresh) keeps the earlier answer for that scope instead of flashing a
 * skeleton. A first online load shows nothing for `300ms`, then the static
 * skeleton. The phone has no long-wait loader yet, so the skeleton stays.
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
