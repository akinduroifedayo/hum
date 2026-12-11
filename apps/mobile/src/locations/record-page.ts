/**
 * The phone asset record and location level, read top to bottom (#819,
 * DESIGN.md *Record page anatomy*). Plain data: the screen maps over these
 * tables, so a test of a table is a test of the screen's order.
 */

/** The facts line's separator between two facts. */
const FACTS = " · ";

export interface LevelHeader {
  /** The ID line: the record's code alone (null: not given yet). */
  idLine: string | null;
  /** The facts line under the title; empty draws none. */
  facts: string;
}

/**
 * A level's title block. Nothing is drawn above the ID line on either
 * phone. iOS keeps the parent in its back link and its facts as they are;
 * on Android a location's parent starts its facts line (#886 item 3). An
 * asset's facts stay its type: its path already ends with the parent.
 */
export function levelHeaderOf({
  platform,
  kind,
  parentName,
  code,
  meta,
}: {
  platform: "ios" | "android";
  kind: "asset" | "location";
  /** The parent location's name, or the site's. */
  parentName: string | null;
  code: string | null;
  meta: string;
}): LevelHeader {
  const parentFirst = platform === "android" && kind === "location";
  return {
    idLine: code,
    facts: [parentFirst ? parentName : null, meta].filter(Boolean).join(FACTS),
  };
}

/**
 * The asset record's parts, in order. No lead slot: `Report a problem` waits
 * on the product lead (DESIGN.md, *Asset lead slot*), so the readout strip
 * follows the exception notes.
 */
export const assetPageOrder = [
  /** The title block, then Choose/Change main photo. */
  "nameplate",
  /** Opened label, Needs review, field marks, Retired or arrival note. */
  "exceptions",
  /** The cost roll-up with its period control, for a person who may see cost. */
  "strip",
  /** `Details | Activity · N`. */
  "tabs",
  "body",
] as const;
export type AssetPagePart = (typeof assetPageOrder)[number];

/** The asset's `Details` tab, in order. */
export const assetDetailsOrder = [
  /** `Open work`, then `Work history`. */
  "work",
  /** State and criticality, `<Type> fields`, removed fields, place. */
  "specification",
  /** The downtime panel and `From flags`. */
  "flags",
  /** QR label actions. */
  "labels",
] as const;
export type AssetDetailsPart = (typeof assetDetailsOrder)[number];

/**
 * The asset's work lists, or one empty line (#819 States table, Empty): an
 * asset with neither open work nor work history shows `No work on this
 * asset yet` in place of both lists. Otherwise both lists draw, each with
 * its own empty line.
 */
export type AssetWorkLook<W> =
  | { kind: "empty" }
  | { kind: "lists"; open: readonly W[]; history: readonly W[] };

export function assetWorkLook<W>(work: {
  open: readonly W[];
  history: readonly W[];
}): AssetWorkLook<W> {
  return work.open.length === 0 && work.history.length === 0
    ? { kind: "empty" }
    : { kind: "lists", open: work.open, history: work.history };
}
