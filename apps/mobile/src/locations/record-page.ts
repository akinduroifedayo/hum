// The screen maps over these tables, so a test of a table is a test of the
// screen's order.

import type { AppRequestSender } from "@hum/session";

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

export const assetPageOrder = [
  "nameplate",
  "exceptions",
  "lead",
  // The flag tip's note at large text, under the primary action (#979).
  "tip",
  "strip",
  "tabs",
  "body",
] as const;
export type AssetPagePart = (typeof assetPageOrder)[number];

export type AssetLead = "reportProblem";

/**
 * Shown to anyone Roles rule 7 lets send a request at the asset's site
 * (`appRequestSender` from @hum/session, the test the server sends under),
 * never to a guest. The server takes no request for a retired asset.
 */
export function assetLeadOf({
  guest,
  sender,
  retired,
}: {
  guest: boolean;
  sender: AppRequestSender | null;
  retired: boolean;
}): AssetLead | null {
  if (guest || retired || sender === null) return null;
  return "reportProblem";
}

export const assetDetailsOrder = [
  "work",
  "pms",
  "specification",
  "meters",
  "flags",
  "labels",
] as const;
export type AssetDetailsPart = (typeof assetDetailsOrder)[number];

export type AssetStop = AssetDetailsPart | "spares" | "downtime";

export function assetStops(
  mounted: ReadonlyMap<AssetStop, unknown>,
): AssetStop[] {
  const stops: AssetStop[] = [];
  for (const part of assetDetailsOrder) {
    if (part === "flags" && mounted.has("downtime")) stops.push("downtime");
    if (mounted.has(part)) stops.push(part);
    if (part === "specification" && mounted.has("spares")) stops.push("spares");
  }
  return stops;
}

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
