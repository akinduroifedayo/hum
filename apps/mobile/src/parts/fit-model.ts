import type {
  AssetPartsView,
  AssetTypePartsView,
  AssetTypePartView,
  CompatiblePartView,
  DocumentOwner,
  PartDocumentRef,
  PartSummary,
  PartsError,
} from "@hum/session";
import type { PhoneCopy } from "../documents/phone-copies.ts";
import { stockCopy } from "./copy.ts";
import { fitCopy } from "./fit-copy.ts";

/**
 * Approved section order on a Part record (#1104):
 * Technical documents sit immediately after Bins and before Vendors when present.
 */
export const PART_DETAILS_ORDER = [
  "totals",
  "bins",
  "technical_documents",
  "vendors",
] as const;

export type PartDetailsSection = (typeof PART_DETAILS_ORDER)[number];

/**
 * Owner descriptor for a part's technical documents, matching DocumentsEntry
 * owner convention (`kind: "part"`, `id`, `name`).
 */
export function partDocumentOwner(
  part: Pick<PartSummary, "id" | "name">,
): DocumentOwner<"part"> {
  return {
    kind: "part",
    id: part.id,
    name: part.name,
  };
}

/**
 * Deduplicate compatible parts by part ID and sort direct matches first
 * (including dual fits), then inherited-only matches (#1104).
 * Same-name distinct IDs stay distinct and deterministic by code then id.
 */
export function orderAssetParts(
  parts: readonly CompatiblePartView[],
): readonly CompatiblePartView[] {
  const byId = new Map<string, CompatiblePartView>();
  for (const part of parts) {
    const existing = byId.get(part.id);
    if (!existing) {
      byId.set(part.id, part);
    } else {
      const assetSpecific = existing.asset_specific || part.asset_specific;
      const inheritedFromType =
        existing.inherited_from_type || part.inherited_from_type;
      byId.set(part.id, {
        ...existing,
        asset_specific: assetSpecific,
        inherited_from_type: inheritedFromType,
        fit_sources: [
          ...(assetSpecific ? (["asset"] as const) : []),
          ...(inheritedFromType ? (["asset_type"] as const) : []),
        ],
        asset_part_id: existing.asset_part_id ?? part.asset_part_id,
        asset_type_part_id:
          existing.asset_type_part_id ?? part.asset_type_part_id,
        asset_notes: existing.asset_notes ?? part.asset_notes,
        asset_type_notes: existing.asset_type_notes ?? part.asset_type_notes,
      });
    }
  }
  const unique = [...byId.values()];
  return unique.sort((a, b) => {
    const aDirect = a.asset_specific ? 0 : 1;
    const bDirect = b.asset_specific ? 0 : 1;
    if (aDirect !== bDirect) return aDirect - bDirect;
    const byName = a.name.localeCompare(b.name, undefined, {
      sensitivity: "base",
    });
    if (byName !== 0) return byName;
    const byCode = a.code.localeCompare(b.code, undefined, {
      sensitivity: "base",
    });
    if (byCode !== 0) return byCode;
    return a.id.localeCompare(b.id);
  });
}

/** Deduplicate asset-type spare parts by part ID, preserving deterministic order. */
export function orderAssetTypeParts(
  parts: readonly AssetTypePartView[],
): readonly AssetTypePartView[] {
  const byId = new Map<string, AssetTypePartView>();
  for (const part of parts) {
    if (!byId.has(part.id)) byId.set(part.id, part);
  }
  return [...byId.values()].sort((a, b) => {
    const byName = a.name.localeCompare(b.name, undefined, {
      sensitivity: "base",
    });
    if (byName !== 0) return byName;
    const byCode = a.code.localeCompare(b.code, undefined, {
      sensitivity: "base",
    });
    if (byCode !== 0) return byCode;
    return a.id.localeCompare(b.id);
  });
}

/** Source labels in canonical order: "This asset" first, then "From <Type>". */
export function fitSourceLabels(
  part: Pick<CompatiblePartView, "asset_specific" | "inherited_from_type">,
  typeName: string | null | undefined,
): readonly string[] {
  const labels: string[] = [];
  if (part.asset_specific) labels.push(fitCopy.sourceAsset);
  if (part.inherited_from_type) labels.push(fitCopy.sourceType(typeName));
  return labels;
}

export interface FitSourceNote {
  source: "asset" | "asset_type";
  label: string;
}

/** Source-specific notes kept with their own source (#1104). */
export function fitSourceNotes(
  part: Pick<
    CompatiblePartView,
    | "asset_specific"
    | "inherited_from_type"
    | "asset_notes"
    | "asset_type_notes"
  >,
  typeName: string | null | undefined,
): readonly FitSourceNote[] {
  const notes: FitSourceNote[] = [];
  if (part.asset_specific && part.asset_notes?.trim()) {
    notes.push({
      source: "asset",
      label: fitCopy.noteAsset(part.asset_notes.trim()),
    });
  }
  if (part.inherited_from_type && part.asset_type_notes?.trim()) {
    notes.push({
      source: "asset_type",
      label: fitCopy.noteType(typeName, part.asset_type_notes.trim()),
    });
  }
  return notes;
}

/**
 * Deduplicate technical documents across fitting parts by document ID
 * (Documents 7 / #1104 assigned work retention).
 */
export function dedupePartDocuments(
  parts: readonly Pick<CompatiblePartView, "documents">[],
): readonly PartDocumentRef[] {
  const byId = new Map<string, PartDocumentRef>();
  for (const part of parts) {
    for (const doc of part.documents) {
      if (!byId.has(doc.id)) byId.set(doc.id, doc);
    }
  }
  return [...byId.values()];
}

export type PartDocumentAvailability =
  | { kind: "on_phone"; label: string }
  | { kind: "saving"; percent: number; label: string }
  | { kind: "connection_needed"; label: string }
  | { kind: "online_only" };

/**
 * Phone availability for a part's technical document (#149 / #1104).
 * Only the exact locally saved version (`doc.newest.id`) says "On this phone".
 * Missing offline says "Connection needed".
 */
export function partDocumentAvailability(
  copy: PhoneCopy,
  online: boolean,
): PartDocumentAvailability {
  if (copy.kind === "on_phone") {
    return { kind: "on_phone", label: fitCopy.onThisPhone };
  }
  if (copy.kind === "saving") {
    return {
      kind: "saving",
      percent: copy.percent,
      label: fitCopy.savingCopy(copy.percent),
    };
  }
  if (!online) {
    return { kind: "connection_needed", label: fitCopy.connectionNeeded };
  }
  return { kind: "online_only" };
}

/**
 * Validate linking a part to an asset or asset type (#1104).
 * - Asset: local or shared part allowed.
 * - Asset type: shared parts only; local items rejected with "Choose a shared part".
 * - Both: edits stay online.
 */
export function validateLinkPart(options: {
  target: "asset" | "asset_type";
  selectedPart: Pick<PartSummary, "id" | "scope"> | null;
  online: boolean;
}): string | null {
  if (!options.online) return fitCopy.offlineEditBlocked;
  if (!options.selectedPart) return fitCopy.choosePart;
  if (
    options.target === "asset_type" &&
    options.selectedPart.scope !== "shared"
  ) {
    return fitCopy.chooseSharedPart;
  }
  return null;
}

/** Map a PartsError refusal to user-facing copy. */
export function fitErrorMessage(error: PartsError): string {
  switch (error.error) {
    case "part_not_shared":
      return fitCopy.chooseSharedPart;
    case "already_linked":
      return fitCopy.alreadyLinked;
    case "asset_retired":
      return fitCopy.assetRetired;
    case "role_refused":
      return fitCopy.roleRefused;
    default:
      return stockCopy.saveFailed;
  }
}

/** Site-scoped in-memory cache for offline spare-part reads, cleared on site switch or lost access. */
export interface FitCache<T> {
  get(siteId: string, targetId: string): { value: T; syncedAt: number } | null;
  set(siteId: string, targetId: string, value: T, syncedAt?: number): void;
  clearSite(siteId: string): void;
  clearTarget(siteId: string, targetId: string): void;
  clearAll(): void;
}

export function createFitCache<T>(): FitCache<T> {
  const bySite = new Map<string, Map<string, { value: T; syncedAt: number }>>();
  return {
    get(siteId, targetId) {
      return bySite.get(siteId)?.get(targetId) ?? null;
    },
    set(siteId, targetId, value, syncedAt = Date.now()) {
      let siteMap = bySite.get(siteId);
      if (!siteMap) {
        siteMap = new Map();
        bySite.set(siteId, siteMap);
      }
      siteMap.set(targetId, { value, syncedAt });
    },
    clearSite(siteId) {
      bySite.delete(siteId);
    },
    clearTarget(siteId, targetId) {
      bySite.get(siteId)?.delete(targetId);
    },
    clearAll() {
      bySite.clear();
    },
  };
}

export type FitLoad<T> =
  | { kind: "loading" }
  | { kind: "loaded"; view: T; offline: boolean }
  | { kind: "offline_unavailable" }
  | { kind: "failed" };

export interface FitState<T> {
  siteId: string;
  targetId: string;
  load: FitLoad<T>;
  actionError: string | null;
  removingPartId: string | null;
}

export function initialFitState<T>(
  siteId: string,
  targetId: string,
): FitState<T> {
  return {
    siteId,
    targetId,
    load: { kind: "loading" },
    actionError: null,
    removingPartId: null,
  };
}

export type FitAction<T> =
  | { type: "target_changed"; siteId: string; targetId: string }
  | { type: "access_lost"; siteId: string; targetId: string }
  | { type: "loading"; siteId: string; targetId: string }
  | {
      type: "loaded";
      siteId: string;
      targetId: string;
      view: T;
      offline: boolean;
    }
  | { type: "offline_unavailable"; siteId: string; targetId: string }
  | { type: "failed"; siteId: string; targetId: string }
  | { type: "removing"; partId: string | null }
  | { type: "action_error"; message: string | null };

export function fitReducer<T>(
  state: FitState<T>,
  action: FitAction<T>,
): FitState<T> {
  switch (action.type) {
    case "target_changed":
      if (action.siteId === state.siteId && action.targetId === state.targetId)
        return state;
      return initialFitState<T>(action.siteId, action.targetId);
    case "access_lost":
      return {
        siteId: action.siteId,
        targetId: action.targetId,
        load: { kind: "failed" },
        actionError: null,
        removingPartId: null,
      };
    case "loading":
      if (action.siteId !== state.siteId || action.targetId !== state.targetId)
        return state;
      return {
        ...state,
        load: state.load.kind === "loaded" ? state.load : { kind: "loading" },
        actionError: null,
      };
    case "loaded":
      if (action.siteId !== state.siteId || action.targetId !== state.targetId)
        return state;
      return {
        ...state,
        load: { kind: "loaded", view: action.view, offline: action.offline },
        actionError: null,
        removingPartId: null,
      };
    case "offline_unavailable":
      if (action.siteId !== state.siteId || action.targetId !== state.targetId)
        return state;
      return {
        ...state,
        load: { kind: "offline_unavailable" },
        removingPartId: null,
      };
    case "failed":
      if (action.siteId !== state.siteId || action.targetId !== state.targetId)
        return state;
      return {
        ...state,
        load: state.load.kind === "loaded" ? state.load : { kind: "failed" },
        actionError:
          state.load.kind === "loaded" ? fitCopy.loadFailedBody : null,
        removingPartId: null,
      };
    case "removing":
      return {
        ...state,
        removingPartId: action.partId,
        actionError: action.partId ? null : state.actionError,
      };
    case "action_error":
      return {
        ...state,
        removingPartId: null,
        actionError: action.message,
      };
  }
}

export const assetFitCache = createFitCache<AssetPartsView>();
export const assetTypeFitCache = createFitCache<AssetTypePartsView>();
