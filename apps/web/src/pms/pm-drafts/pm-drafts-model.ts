import {
  type AssetDocuments,
  type ChecklistStepFields,
  estimateValue,
  MAX_PM_DESCRIPTION,
  newStepFields,
  type PmDraft,
  type PmDraftError,
  type PmDraftKey,
  type PmDraftListItem,
  type PmDraftNoneReason,
  type PmDraftView,
  pmDraftDocumentPlace,
  pmShareOf,
} from "@hum/session";
import type { Failure } from "../../api-call.ts";

// What `Draft with Hum` on New PM is doing, and the plain logic its screens
// share (#525; DESIGN.md, AI PM drafts). The words come from the session
// model; this decides states and values only.

/** One source per draft: a document or the planner's words. */
export interface PmDraftPick {
  document: string | null;
  words: string;
}

export const noPick: PmDraftPick = { document: null, words: "" };

export type PmDraftPanel =
  | { kind: "closed" }
  | { kind: "choosing"; pick: PmDraftPick }
  | {
      kind: "drafting";
      pick: PmDraftPick;
      /** What Hum reads: the document's title, or null for typed words. */
      title: string | null;
      pages: number | null;
    }
  | { kind: "none"; pick: PmDraftPick; reason: PmDraftNoneReason }
  /** `text` says why when Hum knows; otherwise the panel's own failure words. */
  | { kind: "failed"; pick: PmDraftPick; text: string | null }
  | { kind: "review"; view: PmDraftView };

/**
 * The panel once Hum has said whether drafting is open: nothing can be sent
 * from it while AI is off, and what was picked is there when AI is back.
 */
export function panelWhen(
  available: boolean,
  panel: PmDraftPanel,
): PmDraftPanel {
  const off = panel.kind === "none" && panel.reason === "ai_off";
  if (available) return off ? { kind: "choosing", pick: panel.pick } : panel;
  return !off &&
    (panel.kind === "choosing" ||
      panel.kind === "failed" ||
      panel.kind === "none")
    ? { kind: "none", pick: panel.pick, reason: "ai_off" }
    : panel;
}

export const pickDocument = (id: string): PmDraftPick => ({
  document: id,
  words: "",
});

export const pickWords = (pick: PmDraftPick, words: string): PmDraftPick => ({
  document: words.trim() === "" ? pick.document : null,
  words,
});

/** What `Create draft` sends as its source, or null while there is none. */
export function pickSource(
  pick: PmDraftPick,
): { document_id: string } | { description: string } | null {
  if (pick.document) return { document_id: pick.document };
  const words = pick.words.trim();
  if (words === "" || words.length > MAX_PM_DESCRIPTION) return null;
  return { description: words };
}

export const wordsTooLong = (pick: PmDraftPick) =>
  pick.words.trim().length > MAX_PM_DESCRIPTION;

export interface PmDraftDocumentRow {
  id: string;
  title: string;
  /** `On Air Compressor AC-2 · 84 pages`. */
  place: string;
  pages: number | null;
}

/**
 * The page count of each document Hum has already read, from drafts made
 * from it. A document nobody drafted from has no count yet.
 */
export function pagesRead(
  drafts: readonly Pick<PmDraftListItem, "source">[],
): Map<string, number> {
  const read = new Map<string, number>();
  for (const { source } of drafts)
    if (
      source.kind === "document" &&
      source.document_id &&
      source.pages_total !== null
    )
      read.set(source.document_id, source.pages_total);
  return read;
}

/**
 * The documents Hum can draft from: the asset's own and its asset type's,
 * not archived. A parent's or a location's are not the asset's manual.
 */
export function pmDraftDocumentRows(
  documents: Pick<AssetDocuments, "groups">,
  read: ReadonlyMap<string, number>,
): PmDraftDocumentRow[] {
  return documents.groups.flatMap((group) => {
    if (group.source !== "asset" && group.source !== "asset_type") return [];
    const on = group.source;
    return group.documents
      .filter((d) => d.archived_at === null)
      .map((d) => {
        const pages = read.get(d.id) ?? null;
        return {
          id: d.id,
          title: d.title,
          place: pmDraftDocumentPlace({ on, name: d.owner.name, pages }),
          pages,
        };
      });
  });
}

/** A field's value as its control shows it: text, or a part's two texts. */
export function pmDraftControlText(
  at: PmDraftKey,
  value: unknown,
): { text: string; quantity: string } {
  if (value === null || value === undefined) return { text: "", quantity: "" };
  if (at.startsWith("checklist."))
    return { text: (value as ChecklistStepFields).title, quantity: "" };
  if (at.startsWith("parts.")) {
    const part = value as { name: string; quantity: number };
    return { text: part.name, quantity: String(part.quantity) };
  }
  return { text: String(value), quantity: "" };
}

/**
 * What a control's text saves as, for `pmDraftSaveField`: "" clears, and text
 * that is no value passes through so it reads as invalid. A step keeps its
 * kind, limits and section; only its title is typed here.
 */
export function pmDraftControlValue(
  at: PmDraftKey,
  typed: { text: string; quantity: string },
  current: unknown,
): unknown {
  const text = typed.text.trim();
  if (at.startsWith("parts.")) {
    if (text === "" && typed.quantity.trim() === "") return "";
    const quantity = Number(typed.quantity.trim().replace(",", "."));
    return { name: text, quantity: typed.quantity.trim() ? quantity : NaN };
  }
  if (text === "") return "";
  switch (at) {
    case "title":
    case "mode":
    case "urgency":
      return text;
    case "interval_days":
    case "lead_days":
      return /^\d+$/.test(text) ? Number(text) : text;
    case "estimated_hours":
      return estimateValue(text) ?? text;
  }
  const step = current as ChecklistStepFields | null;
  return step
    ? { ...step, title: text }
    : newStepFields({ kind: "pass_fail", title: text });
}

/** The form's own fields approving carries, beside the draft. */
export function pmDraftApproveForm(
  form: PmDraft,
  mayEditTolerance: boolean,
): Pick<PmDraft, "sub_type_id" | "default_crew_id" | "start_on"> & {
  tolerance_share?: number | null;
} {
  return {
    sub_type_id: form.sub_type_id,
    default_crew_id: form.default_crew_id,
    start_on: form.start_on,
    ...(mayEditTolerance &&
      form.tolerance === "pm" && {
        tolerance_share: pmShareOf(form.tolerance_percent),
      }),
  };
}

/** A request that failed, as the screens answer it. */
export type PmDraftFailure =
  | { kind: "offline" }
  | { kind: "signed_out" }
  | { kind: "failed" }
  | { kind: "refused"; error: PmDraftError };

export function pmDraftFailure(failure: Failure<PmDraftError>): PmDraftFailure {
  if (failure.error === "no_connection") return { kind: "offline" };
  if (failure.error === "server_error")
    return failure.status === 401 ? { kind: "signed_out" } : { kind: "failed" };
  return { kind: "refused", error: failure };
}

/** How the review answers a refusal. */
export type PmDraftRefusal =
  /** Someone decided meanwhile: load the draft again and say so. */
  | "reload"
  /** Approved or rejected elsewhere: say so; nothing is left to do here. */
  | "decided"
  /** The person may no longer build PMs, or the draft is gone: back to the list. */
  | "gone"
  /** A field the PM save path refused: show it at its row. */
  | "field"
  | "other";

export function pmDraftRefusal(error: PmDraftError): PmDraftRefusal {
  switch (error.error) {
    case "pm_draft_changed":
      return "reload";
    case "pm_draft_decided":
      return "decided";
    case "role_refused":
    case "not_found":
      return "gone";
    case "bad_request":
      return error.field === null ? "other" : "field";
    default:
      return "other";
  }
}

/** The draft row a refused field belongs to: a plan field, a step or a part. */
export function pmDraftRefusedKey(
  view: PmDraftView,
  error: PmDraftError,
): PmDraftKey | null {
  const { field, index } = error;
  if (field === null) return null;
  const known = view.fields.find((f) => f.key === field);
  if (known) return known.key;
  if ((field === "checklist" || field === "parts") && index !== null) {
    // The PM save path counts what approving keeps, in the draft's order.
    const kept = view.fields.filter(
      (f) => f.key.startsWith(`${field}.`) && f.value !== null,
    );
    return kept[index]?.key ?? null;
  }
  return null;
}
