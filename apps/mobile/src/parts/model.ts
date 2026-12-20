import {
  flattenPartBins,
  mayHere,
  type PartScope,
  type PartSummary,
  type Session,
  type StockCounts,
  sumPartPlacements,
} from "@hum/session";
import { stockCopy } from "./copy.ts";

export interface StockSnapshot {
  siteId: string;
  parts: readonly PartSummary[];
  syncedAt: number;
}

export type StockLoad =
  | { kind: "loading" }
  | { kind: "loaded"; parts: readonly PartSummary[]; offline: boolean }
  | { kind: "offline_unavailable" }
  | { kind: "failed" };

export interface StockState {
  siteId: string;
  query: string;
  scrollY: number;
  returnY: number;
  load: StockLoad;
  openPartId: string | null;
  openPart: PartSummary | null;
  tab: "details" | "activity";
}

export function initialStockState(siteId: string): StockState {
  return {
    siteId,
    query: "",
    scrollY: 0,
    returnY: 0,
    load: { kind: "loading" },
    openPartId: null,
    openPart: null,
    tab: "details",
  };
}

export type StockAction =
  | { type: "site_changed"; siteId: string }
  | { type: "access_lost"; siteId: string }
  | { type: "query_changed"; query: string }
  | { type: "scroll_saved"; scrollY: number }
  | { type: "loading" }
  | {
      type: "loaded";
      siteId: string;
      query: string;
      parts: readonly PartSummary[];
      offline: boolean;
    }
  | { type: "offline_unavailable"; siteId: string; query: string }
  | { type: "failed"; siteId: string; query: string }
  | { type: "open"; partId: string; part?: PartSummary }
  | { type: "close" }
  | { type: "detail_loaded"; siteId: string; part: PartSummary }
  | { type: "tab"; tab: "details" | "activity" }
  | { type: "part_saved"; siteId: string; part: PartSummary };

export function stockReducer(
  state: StockState,
  action: StockAction,
): StockState {
  switch (action.type) {
    case "site_changed":
      if (action.siteId === state.siteId) return state;
      return initialStockState(action.siteId);
    case "access_lost":
      return {
        ...initialStockState(action.siteId),
        load: { kind: "loaded", parts: [], offline: false },
      };
    case "query_changed":
      if (action.query === state.query) return state;
      return { ...state, query: action.query, load: { kind: "loading" } };
    case "scroll_saved":
      return { ...state, scrollY: action.scrollY };
    case "loading":
      return state.load.kind === "loaded"
        ? state
        : { ...state, load: { kind: "loading" } };
    case "loaded":
      if (action.siteId !== state.siteId || action.query !== state.query)
        return state;
      return {
        ...state,
        load: {
          kind: "loaded",
          parts: action.parts,
          offline: action.offline,
        },
        openPart:
          state.openPartId !== null
            ? (action.parts.find((p) => p.id === state.openPartId) ??
              state.openPart)
            : null,
      };
    case "offline_unavailable":
      if (action.siteId !== state.siteId || action.query !== state.query)
        return state;
      return { ...state, load: { kind: "offline_unavailable" } };
    case "failed":
      if (action.siteId !== state.siteId || action.query !== state.query)
        return state;
      return { ...state, load: { kind: "failed" } };
    case "open": {
      const fromList =
        action.part ??
        (state.load.kind === "loaded"
          ? (state.load.parts.find((p) => p.id === action.partId) ?? null)
          : null);
      return {
        ...state,
        openPartId: action.partId,
        openPart: fromList,
        tab: "details",
      };
    }
    case "close":
      return {
        ...state,
        returnY: state.scrollY,
        openPartId: null,
        openPart: null,
        tab: "details",
      };
    case "detail_loaded": {
      if (action.siteId !== state.siteId) return state;
      const parts =
        state.load.kind === "loaded"
          ? state.load.parts.map((p) =>
              p.id === action.part.id ? action.part : p,
            )
          : null;
      return {
        ...state,
        load: parts
          ? {
              kind: "loaded",
              parts,
              offline:
                state.load.kind === "loaded" ? state.load.offline : false,
            }
          : state.load,
        openPartId: action.part.id,
        openPart: action.part,
      };
    }
    case "tab":
      return { ...state, tab: action.tab };
    case "part_saved": {
      if (action.siteId !== state.siteId) return state;
      const existing = state.load.kind === "loaded" ? state.load.parts : [];
      const has = existing.some((p) => p.id === action.part.id);
      const nextParts = has
        ? existing.map((p) => (p.id === action.part.id ? action.part : p))
        : [action.part, ...existing];
      return {
        ...state,
        load: { kind: "loaded", parts: nextParts, offline: false },
        openPartId: action.part.id,
        openPart: action.part,
      };
    }
  }
}

export function stockPermissions(session: Session) {
  const mayRead = mayHere(session, "readSiteRecords");
  const mayEditLocal = mayHere(session, "editParts");
  const mayEditShared = mayHere(session, "editSharedParts");
  const mayPrintQr = mayHere(session, "printQrLabels");
  return {
    mayRead,
    mayEditLocal,
    mayEditShared,
    mayAddPart: mayEditLocal || mayEditShared,
    mayAddBin: mayEditLocal,
    mayPrintQr,
  };
}

/** Switch 4 metrics to 2 pairs then 1 column before crowding (DESIGN.md #1102). */
export function metricsColumnsFor(width: number, fontScale: number): 4 | 2 | 1 {
  const effective = width / Math.max(fontScale, 1);
  if (effective < 260) return 1;
  if (effective < 460) return 2;
  return 4;
}

/** Filter cached parts locally when offline. */
export function filterOfflineParts(
  parts: readonly PartSummary[],
  query: string,
): readonly PartSummary[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return parts;
  return parts.filter((p) => {
    const hay = `${p.name} ${p.code} ${p.stock_unit}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function verifiedStockTotals(part: PartSummary): StockCounts {
  const bins = flattenPartBins(part);
  return bins.length === 0 ? part.totals : sumPartPlacements(bins);
}

export function validateMobileAddPart(
  input: { name: string; stock_unit: string; scope: PartScope },
  perms: { mayEditLocal: boolean; mayEditShared: boolean },
): {
  errors: Partial<Record<"name" | "stock_unit" | "scope", string>>;
  firstInvalid: "name" | "stock_unit" | "scope" | null;
} {
  const errors: Partial<Record<"name" | "stock_unit" | "scope", string>> = {};
  if (!input.name.trim()) errors.name = stockCopy.nameRequired;
  if (!input.stock_unit.trim()) errors.stock_unit = stockCopy.stockUnitRequired;
  if (input.scope === "shared" && !perms.mayEditShared)
    errors.scope = stockCopy.sharedDenied;
  if (input.scope === "local" && !perms.mayEditLocal)
    errors.scope = stockCopy.saveFailed;
  const firstInvalid =
    (["name", "stock_unit", "scope"] as const).find(
      (k) => errors[k] !== undefined,
    ) ?? null;
  return { errors, firstInvalid };
}
