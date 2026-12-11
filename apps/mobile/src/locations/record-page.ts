// The screen maps over these tables, so a test of a table is a test of the
// screen's order.

const SEPARATOR = " · ";

interface LevelHeader {
  idLine: string | null;
  facts: string;
}

/**
 * iOS shows a location's parent in its back link; Android starts its facts
 * line with it. An asset's facts stay its type: its path already ends with
 * the parent.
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
  parentName: string | null;
  code: string | null;
  meta: string;
}): LevelHeader {
  const parentFirst = platform === "android" && kind === "location";
  return {
    idLine: code,
    facts: [parentFirst ? parentName : null, meta]
      .filter(Boolean)
      .join(SEPARATOR),
  };
}

/**
 * No lead slot: `Report a problem` waits on the product lead, so the readout
 * strip follows the exception notes.
 */
export const assetPageOrder = [
  "nameplate",
  "exceptions",
  "strip",
  "tabs",
  "body",
] as const;
export type AssetPagePart = (typeof assetPageOrder)[number];

export const assetDetailsOrder = [
  "work",
  "specification",
  "flags",
  "labels",
] as const;
export type AssetDetailsPart = (typeof assetDetailsOrder)[number];

type AssetWorkLook<W> =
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
