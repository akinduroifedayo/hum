import {
  matchesStockView,
  mayHere,
  type PartScope,
  type PartSummary,
  type Session,
  type StockView,
  type StoreroomSummary,
  stockTotals,
} from "@hum/session";
import type { PartsFailure } from "./parts-api.ts";
import { partsCopy } from "./parts-copy.ts";

export type PartsLoad =
  | { kind: "loading" }
  | {
      kind: "loaded";
      parts: readonly PartSummary[];
      /** The person may not read parts here, so an empty list is not an empty catalogue. */
      refused?: true;
    }
  | { kind: "failed"; error: PartsFailure };

export interface PartsState {
  siteId: string;
  query: string;
  load: PartsLoad;
  view: StockView;
  selectedId: string | null;
  /** True only after explicit user selection, save, or QR deep-link (keeps narrow web on list first). */
  narrowDetailOpen: boolean;
  detail: PartSummary | null;
  detailError: PartsFailure | null;
  railTab: "details" | "activity";
  storerooms: readonly StoreroomSummary[];
}

export function initialPartsState(siteId: string): PartsState {
  return {
    siteId,
    query: "",
    view: "all",
    load: { kind: "loading" },
    selectedId: null,
    narrowDetailOpen: false,
    detail: null,
    detailError: null,
    railTab: "details",
    storerooms: [],
  };
}

export type PartsAction =
  | { type: "site_changed"; siteId: string }
  | { type: "access_lost"; siteId: string }
  | { type: "view"; view: StockView }
  | { type: "query_changed"; query: string }
  | { type: "loading" }
  | {
      type: "loaded";
      siteId: string;
      query: string;
      parts: readonly PartSummary[];
    }
  | { type: "failed"; siteId: string; query: string; error: PartsFailure }
  | { type: "select"; partId: string | null }
  | { type: "detail_loaded"; siteId: string; part: PartSummary }
  | { type: "detail_failed"; siteId: string; error: PartsFailure }
  | { type: "rail_tab"; tab: "details" | "activity" }
  | {
      type: "storerooms_loaded";
      siteId: string;
      storerooms: readonly StoreroomSummary[];
    }
  | { type: "part_saved"; siteId: string; part: PartSummary };

function selectionInView(
  parts: readonly PartSummary[],
  selectedId: string | null,
  view: StockView,
) {
  const matches = (part: PartSummary) =>
    view === "all" || matchesStockView(stockTotals(part), view);
  return (
    parts.find((part) => part.id === selectedId && matches(part)) ??
    parts.find(matches) ??
    null
  );
}

export function partsReducer(
  state: PartsState,
  action: PartsAction,
): PartsState {
  switch (action.type) {
    case "site_changed":
      if (action.siteId === state.siteId) return state;
      // Clear stale rows, totals, and selection immediately on site switch.
      return initialPartsState(action.siteId);
    case "access_lost":
      // Recheck membership: clear stale rows and totals on lost access.
      return {
        ...initialPartsState(action.siteId),
        load: { kind: "loaded", parts: [], refused: true },
      };
    case "view": {
      if (state.view === action.view || state.load.kind !== "loaded")
        return state;
      const { parts } = state.load;
      const selected = selectionInView(parts, state.selectedId, action.view);
      return {
        ...state,
        view: action.view,
        selectedId: selected?.id ?? null,
        detail: selected,
        detailError: null,
        narrowDetailOpen: false,
      };
    }
    case "query_changed":
      return { ...state, query: action.query };
    case "loading":
      return { ...state, load: { kind: "loading" } };
    case "loaded": {
      if (action.siteId !== state.siteId || action.query !== state.query)
        return state;
      // A part opened by a link that is still being read, or couldn't be, and
      // isn't in the list stays the open one. No other part takes its place.
      if (
        state.selectedId &&
        !state.detail &&
        !action.parts.some((part) => part.id === state.selectedId)
      )
        return { ...state, load: { kind: "loaded", parts: action.parts } };
      const nextDetail = selectionInView(
        action.parts,
        state.selectedId,
        state.view,
      );
      return {
        ...state,
        load: { kind: "loaded", parts: action.parts },
        selectedId: nextDetail?.id ?? null,
        detail: nextDetail,
        detailError: null,
      };
    }
    case "failed":
      if (action.siteId !== state.siteId || action.query !== state.query)
        return state;
      // Failed read keeps the query intact and offers Try again.
      return {
        ...state,
        load: { kind: "failed", error: action.error },
      };
    case "select": {
      if (action.partId === null) {
        return {
          ...state,
          selectedId: null,
          narrowDetailOpen: false,
          detail: null,
          detailError: null,
        };
      }
      const fromList =
        state.load.kind === "loaded"
          ? (state.load.parts.find((p) => p.id === action.partId) ?? null)
          : null;
      return {
        ...state,
        view:
          fromList && matchesStockView(stockTotals(fromList), state.view)
            ? state.view
            : "all",
        selectedId: action.partId,
        narrowDetailOpen: true,
        detail:
          fromList ??
          (state.detail?.id === action.partId ? state.detail : null),
        detailError: null,
      };
    }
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
        load: parts ? { kind: "loaded", parts } : state.load,
        view: matchesStockView(stockTotals(action.part), state.view)
          ? state.view
          : "all",
        selectedId: action.part.id,
        detail: action.part,
        detailError: null,
      };
    }
    case "detail_failed":
      if (action.siteId !== state.siteId) return state;
      return { ...state, detailError: action.error };
    case "rail_tab":
      return { ...state, railTab: action.tab };
    case "storerooms_loaded":
      if (action.siteId !== state.siteId) return state;
      return { ...state, storerooms: action.storerooms };
    case "part_saved": {
      if (action.siteId !== state.siteId) return state;
      const existing = state.load.kind === "loaded" ? state.load.parts : [];
      const has = existing.some((p) => p.id === action.part.id);
      const nextParts = has
        ? existing.map((p) => (p.id === action.part.id ? action.part : p))
        : [action.part, ...existing];
      return {
        ...state,
        view: "all",
        load: { kind: "loaded", parts: nextParts },
        selectedId: action.part.id,
        narrowDetailOpen: true,
        detail: action.part,
        detailError: null,
      };
    }
  }
}

/** Permissions derived strictly from the role table, never from visibility. */
export interface PartsPermissions {
  mayRead: boolean;
  mayEditLocal: boolean;
  mayEditShared: boolean;
  mayAddPart: boolean;
  mayAddBin: boolean;
  mayPrintQr: boolean;
}

export function partsPermissions(session: Session): PartsPermissions {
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

/** Compute verified site totals from unique active placements without double counting. */
export { stockTotals as verifiedSiteTotals } from "@hum/session";

export interface AddPartDraft {
  name: string;
  stock_unit: string;
  scope: PartScope;
  manufacturer: string;
  manufacturer_part_number: string;
  description: string;
}

export type AddPartField = "name" | "stock_unit" | "scope";

export function validateAddPart(
  draft: AddPartDraft,
  perms: Pick<PartsPermissions, "mayEditLocal" | "mayEditShared">,
): {
  errors: Partial<Record<AddPartField, string>>;
  firstInvalid: AddPartField | null;
} {
  const errors: Partial<Record<AddPartField, string>> = {};
  if (!draft.name.trim()) errors.name = partsCopy.addPartDialog.nameRequired;
  if (!draft.stock_unit.trim())
    errors.stock_unit = partsCopy.addPartDialog.stockUnitRequired;
  if (draft.scope === "shared" && !perms.mayEditShared)
    errors.scope = partsCopy.addPartDialog.sharedDenied;
  if (draft.scope === "local" && !perms.mayEditLocal)
    errors.scope = partsCopy.addPartDialog.saveFailed;
  const order: readonly AddPartField[] = ["name", "stock_unit", "scope"];
  const firstInvalid = order.find((k) => errors[k] !== undefined) ?? null;
  return { errors, firstInvalid };
}

export interface AddBinDraft {
  storeroomId: string; // "" or "__new__" or uuid
  newStoreroomName: string;
  binId: string; // "" or "__new__" or uuid
  newBinName: string;
}

export type AddBinField =
  | "storeroom"
  | "newStoreroomName"
  | "bin"
  | "newBinName";

export function validateAddBin(draft: AddBinDraft): {
  errors: Partial<Record<AddBinField, string>>;
  firstInvalid: AddBinField | null;
} {
  const errors: Partial<Record<AddBinField, string>> = {};
  if (!draft.storeroomId) {
    errors.storeroom = partsCopy.addBinDialog.storeroomRequired;
  } else if (
    draft.storeroomId === "__new__" &&
    !draft.newStoreroomName.trim()
  ) {
    errors.newStoreroomName = partsCopy.addBinDialog.storeroomRequired;
  }
  if (draft.storeroomId === "__new__") {
    if (!draft.newBinName.trim())
      errors.newBinName = partsCopy.addBinDialog.binRequired;
  } else if (!draft.binId) {
    errors.bin = partsCopy.addBinDialog.binRequired;
  } else if (draft.binId === "__new__" && !draft.newBinName.trim()) {
    errors.newBinName = partsCopy.addBinDialog.binRequired;
  }
  const order: readonly AddBinField[] = [
    "storeroom",
    "newStoreroomName",
    "bin",
    "newBinName",
  ];
  const firstInvalid = order.find((k) => errors[k] !== undefined) ?? null;
  return { errors, firstInvalid };
}

export function mapAddPartFailure(error: PartsFailure): string {
  switch (error.error) {
    case "duplicate_name":
      return partsCopy.addPartDialog.duplicateName;
    case "role_refused":
      return partsCopy.addPartDialog.sharedDenied;
    case "no_connection":
      return partsCopy.offlineSaveBlocked;
    default:
      return partsCopy.addPartDialog.saveFailed;
  }
}

export function mapAddBinFailure(error: PartsFailure): string {
  switch (error.error) {
    case "already_placed":
      return partsCopy.addBinDialog.alreadyPlaced;
    case "duplicate_name":
      return partsCopy.addBinDialog.duplicateName;
    case "no_connection":
      return partsCopy.offlineSaveBlocked;
    default:
      return partsCopy.addBinDialog.saveFailed;
  }
}
