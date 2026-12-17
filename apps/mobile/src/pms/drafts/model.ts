import {
  type AssetDocuments,
  type ChecklistStepFields,
  estimateValue,
  type PmDraftCreated,
  type PmDraftKey,
  type PmDraftList,
  type PmDraftNoneReason,
  type PmDraftView,
  pmDraftDocumentPlace,
  pmDraftErrorText,
  pmDraftReviewCopy,
  type Urgency,
} from "@hum/session";
import type { Answer } from "../../auth/api.ts";
import type { PmDetail } from "../api.ts";
import type { PmDraftsError, SignedOut } from "./api.ts";
import { draftsCopy } from "./copy.ts";

// What the phone does around Hum's draft (#525): the source choice, the
// drafting state, the field editor and what each answer means. The words and
// row states come from `@hum/session` (pm-draft-review.ts).

export interface DraftDocument {
  id: string;
  title: string;
  /** Known once an earlier draft read the document. */
  pages: number | null;
  /** `On Air Compressor AC-2 · 84 pages`, the pages once Hum has read them. */
  place: string;
}

/**
 * The asset's and its type's live technical documents, the ones Hum may read
 * for this asset. A page count shows only where an earlier draft read it.
 */
export function technicalDocuments(
  documents: AssetDocuments,
  list: PmDraftList | null,
): DraftDocument[] {
  const pagesOf = (id: string) => {
    for (const draft of list?.drafts ?? [])
      if (
        draft.source.kind === "document" &&
        draft.source.document_id === id &&
        draft.source.pages_total !== null
      )
        return draft.source.pages_total;
    return null;
  };
  return documents.groups.flatMap((group) =>
    group.source === "asset" || group.source === "asset_type"
      ? group.documents
          .filter((d) => d.archived_at === null)
          .map((d) => {
            const pages = pagesOf(d.id);
            return {
              id: d.id,
              title: d.title,
              pages,
              place: pmDraftDocumentPlace({
                on: group.source === "asset" ? "asset" : "asset_type",
                name: d.owner.name,
                pages,
              }),
            };
          })
      : [],
  );
}

/** The source the person picked: one document, or their own words. */
export type DraftSource =
  | { kind: "document"; id: string }
  | { kind: "words"; text: string }
  | null;

export function sourceBody(
  source: DraftSource,
): { document_id: string } | { description: string } | null {
  if (source?.kind === "document") return { document_id: source.id };
  if (source?.kind === "words" && source.text.trim() !== "")
    return { description: source.text.trim() };
  return null;
}

/** The `Draft with Hum` row on New PM, between one request and the next. */
export type Drafting =
  | { kind: "idle" }
  | { kind: "drafting"; title: string; pages: number | null }
  | { kind: "failed"; message: string | null }
  | { kind: "none"; reason: PmDraftNoneReason };

export type CreateOutcome =
  | { kind: "review"; view: PmDraftView }
  | { kind: "idle" }
  | { kind: "none"; reason: PmDraftNoneReason }
  | { kind: "failed"; message: string | null }
  | { kind: "gone"; message: string }
  | { kind: "lost"; error: SignedOut };

/** What a `Create draft` answer does. A stopped request leaves the form as it was. */
export function createOutcome(
  answer: Answer<PmDraftCreated, PmDraftsError>,
  stopped: boolean,
): CreateOutcome {
  if (stopped) return { kind: "idle" };
  if (answer.kind === "unreachable") return { kind: "failed", message: null };
  if (answer.kind === "ok")
    return answer.value.kind === "draft"
      ? { kind: "review", view: answer.value.draft }
      : { kind: "none", reason: answer.value.reason };
  const error = answer.error;
  if (error.error === "signed_out" || error.error === "session_ended")
    return { kind: "lost", error: error.error };
  if (error.error === "role_refused")
    return { kind: "gone", message: draftsCopy.notAllowed };
  if (error.error === "pm_asset_retired")
    return { kind: "gone", message: pmDraftErrorText(error) ?? "" };
  return { kind: "failed", message: null };
}

/** What a decision, approve or reject answer refused means on the review. */
export type ReviewRefusal =
  | { kind: "lost"; error: SignedOut }
  /** Close the review and the form, back to the PM list, with this line. */
  | { kind: "gone"; message: string }
  /** Show the line; `reload` reads the draft again first. */
  | { kind: "note"; message: string; reload: boolean }
  /** The PM save path refused a field: show the line at that row. */
  | { kind: "field"; key: PmDraftKey | null; message: string };

export function reviewRefusal(
  answer: Exclude<Answer<unknown, PmDraftsError>, { kind: "ok" }>,
  view: PmDraftView,
): ReviewRefusal {
  if (answer.kind === "unreachable")
    return { kind: "note", message: draftsCopy.unreachable, reload: false };
  const error = answer.error;
  if (error.error === "signed_out" || error.error === "session_ended")
    return { kind: "lost", error: error.error };
  switch (error.error) {
    case "role_refused":
    case "not_found":
    case "pm_asset_retired":
      return { kind: "gone", message: pmDraftErrorText(error) ?? "" };
    case "pm_draft_part_unlinked":
    case "pm_draft_part_changed":
    case "pm_draft_changed":
    case "pm_draft_decided":
      return {
        kind: "note",
        message: pmDraftErrorText(error) ?? "",
        reload: true,
      };
    case "pm_procedure_unapproved":
      return {
        kind: "note",
        message: pmDraftErrorText(error) ?? "",
        reload: false,
      };
    case "bad_request":
      return error.field === null
        ? {
            kind: "note",
            message: pmDraftErrorText(error) ?? "",
            reload: false,
          }
        : {
            kind: "field",
            key: refusedKey(view, error.field, error.index),
            message: draftsCopy.invalid,
          };
  }
}

/**
 * The review row a PM save refusal names. A list index counts the steps or
 * parts the PM would save, which skips the cleared ones.
 */
export function refusedKey(
  view: PmDraftView,
  field: string,
  index: number | null,
): PmDraftKey | null {
  if (field === "checklist" || field === "parts") {
    if (index === null) return null;
    const kept = view.fields.filter(
      (f) => f.key.startsWith(`${field}.`) && f.value !== null,
    );
    return kept[index]?.key ?? null;
  }
  return view.fields.find((f) => f.key === field)?.key ?? null;
}

/** One opened field, as its editor holds it. */
export type FieldEdit =
  | { kind: "text"; text: string }
  | { kind: "mode"; value: "fixed" | "floating" }
  | { kind: "urgency"; value: Urgency }
  | { kind: "part"; name: string; quantity: string };

const isStep = (key: PmDraftKey) => key.startsWith("checklist.");
const isPart = (key: PmDraftKey) => key.startsWith("parts.");

/** The editor for a field, filled with what approving would save now. */
export function fieldEdit(key: PmDraftKey, value: unknown): FieldEdit {
  if (key === "mode")
    return { kind: "mode", value: value === "floating" ? "floating" : "fixed" };
  if (key === "urgency")
    return { kind: "urgency", value: (value as Urgency | null) ?? "normal" };
  if (isPart(key)) {
    const part = value as { name: string; quantity: number } | null;
    return {
      kind: "part",
      name: part?.name ?? "",
      quantity: part ? String(part.quantity) : "",
    };
  }
  if (isStep(key))
    return {
      kind: "text",
      text: (value as ChecklistStepFields | null)?.title ?? "",
    };
  return { kind: "text", text: value === null ? "" : String(value) };
}

const BLANK_STEP: ChecklistStepFields = {
  section: "",
  kind: "pass_fail",
  title: "",
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
};

/**
 * The value an editor saves, for `pmDraftSaveField`: null clears, and a value
 * Hum can't keep goes as typed so the check answers `invalid`.
 */
export function editedValue(
  key: PmDraftKey,
  edit: FieldEdit,
  current: unknown,
): unknown {
  switch (edit.kind) {
    case "mode":
    case "urgency":
      return edit.value;
    case "part": {
      if (edit.name.trim() === "" && edit.quantity.trim() === "") return null;
      return {
        name: edit.name.trim(),
        quantity: Number(edit.quantity.trim().replace(",", ".")),
      };
    }
  }
  const text = edit.text.trim();
  if (text === "") return null;
  if (isStep(key))
    return {
      ...((current as ChecklistStepFields | null) ?? BLANK_STEP),
      title: text,
    };
  if (key === "interval_days" || key === "lead_days")
    return /^\d+$/.test(text) ? Number(text) : text;
  if (key === "estimated_hours") return estimateValue(text);
  return text;
}

/** A pushed page over the review; Back closes the top one first. */
export type ReviewPage =
  | { kind: "source"; key: PmDraftKey }
  | { kind: "document"; key: PmDraftKey }
  | { kind: "procedure"; documentId: string };

export const pushPage = (
  pages: readonly ReviewPage[],
  page: ReviewPage,
): ReviewPage[] => [...pages, page];

export const popPage = (pages: readonly ReviewPage[]): ReviewPage[] =>
  pages.slice(0, -1);

/** `Confirm Interval`: a row's button names its field. */
export const actionName = (
  action: "confirm" | "edit" | "clear" | "undo",
  label: string,
) => draftsCopy.actionName(pmDraftReviewCopy[action], label);

/** The tolerance a New PM form carries into approving, as `pmSaveBody` sends it. */
export function toleranceOf(body: Record<string, unknown>): {
  tolerance_share?: number | null;
} {
  return "tolerance_share" in body
    ? { tolerance_share: body.tolerance_share as number | null }
    : {};
}

export type ApproveOutcome =
  | { kind: "saved"; detail: PmDetail }
  | { kind: "refused"; refusal: ReviewRefusal };

export function approveOutcome(
  answer: Answer<PmDetail, PmDraftsError>,
  view: PmDraftView,
): ApproveOutcome {
  return answer.kind === "ok"
    ? { kind: "saved", detail: answer.value }
    : { kind: "refused", refusal: reviewRefusal(answer, view) };
}
