import {
  type HoldReason,
  type HoldReasonIcon,
  type HoldReasonInput,
  holdReasonIcons,
  holdReasonsProblem,
  MAX_HOLD_REASON_LENGTH,
} from "@hum/session";
import { holdReasonsCopy as words } from "./hold-reasons-copy.ts";
import type {
  HoldReasonsApiError,
  SiteHoldReasonsView,
} from "./work-orders-api.ts";

export interface HoldReasonDraftRow {
  /** Stable local React key (existing key or temporary id for new rows). */
  id: string;
  /** Existing server key, or null for a newly added reason. */
  key: string | null;
  name: string;
  retired: boolean;
  used: number;
  /** Picked when the row was added (#356); null when none was. Never edited after. */
  icon_key: HoldReasonIcon | null;
}

export function draftOfHoldReasons(
  view: SiteHoldReasonsView,
): HoldReasonDraftRow[] {
  return view.reasons.map((r) => ({
    id: r.key,
    key: r.key,
    name: r.name,
    retired: r.retired_at !== null,
    used: view.used[r.key] ?? 0,
    icon_key: r.icon_key,
  }));
}

export function isHoldReasonsDirty(
  saved: readonly HoldReason[],
  draft: readonly HoldReasonDraftRow[],
): boolean {
  if (saved.length !== draft.length) return true;
  for (let i = 0; i < saved.length; i++) {
    const s = saved[i];
    const d = draft[i];
    if (!s || !d) return true;
    if (d.key !== s.key) return true;
    if (d.name.trim() !== s.name) return true;
    if (d.retired !== (s.retired_at !== null)) return true;
  }
  return false;
}

export function addHoldReasonRow(
  draft: readonly HoldReasonDraftRow[],
  name: string,
  tempId: string,
  icon: HoldReasonIcon,
): HoldReasonDraftRow[] {
  const trimmed = name.trim();
  if (!trimmed) return [...draft];
  return [
    ...draft,
    {
      id: tempId,
      key: null,
      name: trimmed,
      retired: false,
      used: 0,
      icon_key: icon,
    },
  ];
}

/** A draft row as a reason, for its icon (`holdReasonIconOf`). */
export function draftRowReason(
  row: HoldReasonDraftRow,
): Pick<HoldReason, "key" | "icon_key"> {
  return { key: row.key ?? "", icon_key: row.icon_key };
}

/** The icons an Admin adding a reason picks from, `hold` first (#356). */
export function holdReasonIconChoices(): {
  icon: HoldReasonIcon;
  label: string;
}[] {
  return holdReasonIcons.map((icon) => ({
    icon,
    label: words.iconLabels[icon],
  }));
}

export function renameHoldReasonRow(
  draft: readonly HoldReasonDraftRow[],
  id: string,
  name: string,
): HoldReasonDraftRow[] {
  return draft.map((r) => (r.id === id ? { ...r, name } : r));
}

export function toggleHoldReasonRetired(
  draft: readonly HoldReasonDraftRow[],
  id: string,
): HoldReasonDraftRow[] {
  return draft.map((r) => (r.id === id ? { ...r, retired: !r.retired } : r));
}

export function moveHoldReasonRow(
  draft: readonly HoldReasonDraftRow[],
  id: string,
  delta: -1 | 1,
): HoldReasonDraftRow[] {
  const idx = draft.findIndex((r) => r.id === id);
  const next = idx + delta;
  if (idx < 0 || next < 0 || next >= draft.length) return [...draft];
  const copy = [...draft];
  const [item] = copy.splice(idx, 1);
  if (!item) return [...draft];
  copy.splice(next, 0, item);
  return copy;
}

export function holdReasonsDraftError(
  draft: readonly HoldReasonDraftRow[],
): string | null {
  for (const r of draft) {
    const trimmed = r.name.trim();
    if (trimmed === "") return words.blankError;
    if ([...trimmed].length > MAX_HOLD_REASON_LENGTH) return words.tooLongError;
  }
  const asReasons: HoldReason[] = draft.map((r) => ({
    key: r.key ?? r.id,
    name: r.name,
    retired_at: r.retired ? "retired" : null,
    retired_by: r.retired ? "admin" : null,
    icon_key: r.icon_key,
  }));
  const err = holdReasonsProblem(asReasons);
  if (!err) return null;
  if (err.error === "hold_reasons_none_live") return words.noneLiveError;
  if (err.error === "hold_reason_name_taken") return words.duplicateError;
  if (err.error === "invalid") {
    return err.problem === "too_long" ? words.tooLongError : words.blankError;
  }
  return words.genericError;
}

export function toHoldReasonsInput(
  version: number,
  draft: readonly HoldReasonDraftRow[],
): { version: number; reasons: HoldReasonInput[] } {
  return {
    version,
    reasons: draft.map((r) => ({
      key: r.key,
      name: r.name.trim(),
      retired: r.retired,
      icon_key: r.icon_key,
    })),
  };
}

export function holdReasonsFailureMessage(
  err: HoldReasonsApiError | "offline" | "other",
): string {
  if (err === "offline") return words.offlineNote;
  if (err === "other") return words.genericError;
  switch (err.error) {
    case "hold_reasons_changed":
      return words.staleError;
    case "hold_reasons_none_live":
      return words.noneLiveError;
    case "hold_reason_name_taken":
      return words.duplicateError;
    case "invalid":
      return err.problem === "too_long" ? words.tooLongError : words.blankError;
    default:
      return words.genericError;
  }
}
