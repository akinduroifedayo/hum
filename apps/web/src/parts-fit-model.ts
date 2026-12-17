import type {
  AssetPartsView,
  AssetTypePartsView,
  AssetTypePartView,
  CompatiblePartView,
  PartSummary,
} from "@hum/session";
import type { PartsFailure } from "./parts-api.ts";
import { partsCopy } from "./parts-copy.ts";

/**
 * Pure UI logic for compatible spare parts on an asset and its asset type (#1104).
 *
 * Keeps deduplication, ordering, source-specific labels and notes, picker
 * validation, access-loss clearing and Back return state testable in `node:test`.
 */

export interface FitSourceNote {
  source: "asset" | "asset_type";
  sourceLabel: string;
  text: string;
}

/**
 * Count each part ID once across this asset and its type only.
 * Direct matches (including dual fits) come first, then inherited-only matches,
 * preserving server order within each group.
 */
export function orderCompatibleParts(
  parts: readonly CompatiblePartView[],
): readonly CompatiblePartView[] {
  const seen = new Set<string>();
  const direct: CompatiblePartView[] = [];
  const inherited: CompatiblePartView[] = [];
  for (const part of parts) {
    if (seen.has(part.id)) continue;
    seen.add(part.id);
    if (part.asset_specific) direct.push(part);
    else if (part.inherited_from_type) inherited.push(part);
  }
  return [...direct, ...inherited];
}

/** Deduplicate an asset type's spare parts list by part ID while preserving order. */
export function dedupeTypeParts(
  parts: readonly AssetTypePartView[],
): readonly AssetTypePartView[] {
  const seen = new Set<string>();
  const out: AssetTypePartView[] = [];
  for (const part of parts) {
    if (seen.has(part.id)) continue;
    seen.add(part.id);
    out.push(part);
  }
  return out;
}

/**
 * Source labels in canonical order: "This asset" first, then "From <Type>".
 */
export function fitSourceLabels(
  part: Pick<CompatiblePartView, "asset_specific" | "inherited_from_type">,
  typeName: string | null,
): readonly string[] {
  const labels: string[] = [];
  if (part.asset_specific) labels.push(partsCopy.fit.sourceAsset);
  if (part.inherited_from_type && typeName)
    labels.push(partsCopy.fit.sourceType(typeName));
  return labels;
}

/**
 * Keep notes with their respective fit source in canonical order.
 */
export function fitNotesForPart(
  part: Pick<
    CompatiblePartView,
    | "asset_specific"
    | "inherited_from_type"
    | "asset_notes"
    | "asset_type_notes"
  >,
  typeName: string | null,
): readonly FitSourceNote[] {
  const notes: FitSourceNote[] = [];
  const directNote = part.asset_notes?.trim();
  if (part.asset_specific && directNote) {
    notes.push({
      source: "asset",
      sourceLabel: partsCopy.fit.sourceAsset,
      text: directNote,
    });
  }
  const typeNote = part.asset_type_notes?.trim();
  if (part.inherited_from_type && typeName && typeNote) {
    notes.push({
      source: "asset_type",
      sourceLabel: partsCopy.fit.sourceType(typeName),
      text: typeNote,
    });
  }
  return notes;
}

export type FitListState<T> =
  | { kind: "loading"; key: string }
  | { kind: "ready"; key: string; value: T; refreshing: boolean }
  | { kind: "failed"; key: string; last: T | null; error: PartsFailure }
  | { kind: "access_lost"; key: string };

export type FitListAction<T> =
  | { type: "reset"; key: string }
  | { type: "loading"; key: string }
  | { type: "loaded"; key: string; value: T }
  | { type: "failed"; key: string; error: PartsFailure }
  | { type: "access_lost"; key: string };

export function initialFitListState<T>(key: string): FitListState<T> {
  return { kind: "loading", key };
}

export function fitListReducer<T>(
  state: FitListState<T>,
  action: FitListAction<T>,
): FitListState<T> {
  switch (action.type) {
    case "reset":
      // Immediately clear stale rows on site switch or target change.
      return { kind: "loading", key: action.key };
    case "loading": {
      if (state.key !== action.key) return { kind: "loading", key: action.key };
      if (state.kind === "ready") return { ...state, refreshing: true };
      if (state.kind === "failed" && state.last !== null) {
        return {
          kind: "ready",
          key: action.key,
          value: state.last,
          refreshing: true,
        };
      }
      return { kind: "loading", key: action.key };
    }
    case "loaded":
      if (action.key !== state.key || state.kind === "access_lost")
        return state;
      return {
        kind: "ready",
        key: action.key,
        value: action.value,
        refreshing: false,
      };
    case "failed": {
      if (action.key !== state.key || state.kind === "access_lost")
        return state;
      const last =
        state.kind === "ready"
          ? state.value
          : state.kind === "failed"
            ? state.last
            : null;
      return {
        kind: "failed",
        key: action.key,
        last,
        error: action.error,
      };
    }
    case "access_lost":
      // Clear restricted data on membership revocation or site switch.
      return { kind: "access_lost", key: action.key };
  }
}

export function shownFitData<T>(state: FitListState<T>): T | null {
  if (state.kind === "ready") return state.value;
  if (state.kind === "failed") return state.last;
  return null;
}

export function isAccessLossError(error: PartsFailure): boolean {
  return error.error === "role_refused" || error.error === "not_found";
}

export function isSessionEndedError(error: PartsFailure): boolean {
  return error.error === "signed_out" || error.error === "session_ended";
}

export function canEditAssetSpares(
  view: Pick<AssetPartsView, "can_edit_asset_parts"> | null,
  retired: boolean,
  online: boolean,
): boolean {
  return Boolean(view?.can_edit_asset_parts) && !retired && online;
}

export function canEditTypeSpares(
  view: Pick<AssetTypePartsView, "can_edit_type_parts"> | null,
  archived: boolean,
  online: boolean,
): boolean {
  return Boolean(view?.can_edit_type_parts) && !archived && online;
}

export type LinkTargetKind = "asset" | "asset_type";

/**
 * Validate a candidate part before linking to an asset or asset type.
 * Asset types reject local items with "Choose a shared part".
 */
export function validateLinkPart(
  targetKind: LinkTargetKind,
  selectedPart: PartSummary | null,
  alreadyLinkedIds: ReadonlySet<string>,
  online: boolean,
): string | null {
  if (!online) return partsCopy.fit.offlineEditBlocked;
  if (!selectedPart) return partsCopy.fit.choosePartRequired;
  if (targetKind === "asset_type" && selectedPart.scope !== "shared") {
    return partsCopy.fit.chooseSharedPart;
  }
  if (alreadyLinkedIds.has(selectedPart.id)) {
    return partsCopy.fit.alreadyLinkedError;
  }
  return null;
}

export function mapLinkPartFailure(error: PartsFailure): string {
  switch (error.error) {
    case "part_not_shared":
      return partsCopy.fit.chooseSharedPart;
    case "already_linked":
      return partsCopy.fit.alreadyLinkedError;
    case "asset_retired":
      return partsCopy.fit.assetRetiredError;
    case "role_refused":
      return partsCopy.fit.roleRefusedError;
    case "not_found":
      return partsCopy.fit.notFoundError;
    case "no_connection":
      return partsCopy.fit.offlineEditBlocked;
    default:
      return partsCopy.fit.saveFailed;
  }
}

export function mapUnlinkPartFailure(
  partName: string,
  error: PartsFailure,
): string {
  switch (error.error) {
    case "asset_retired":
      return partsCopy.fit.assetRetiredError;
    case "role_refused":
      return partsCopy.fit.roleRefusedError;
    case "not_found":
      return partsCopy.fit.notFoundError;
    case "no_connection":
      return partsCopy.fit.offlineEditBlocked;
    default:
      return partsCopy.fit.removeFailed(partName);
  }
}

/**
 * Return target recorded when opening a part from an asset or asset type's
 * Spare parts section so Back restores the originating page, row focus and scroll.
 */
export type SparePartOrigin =
  | {
      kind: "asset";
      siteId: string;
      assetId: string;
      assetName: string;
      partId: string;
      scrollTop: number;
    }
  | {
      kind: "asset_type";
      siteId: string;
      assetTypeId: string;
      assetTypeName: string;
      partId: string;
      scrollTop: number;
    };

/** Only keep an origin return entry while the user stays in the same site. */
export function originForSite(
  origin: SparePartOrigin | null,
  siteId: string,
): SparePartOrigin | null {
  if (!origin || origin.siteId !== siteId) return null;
  return origin;
}
