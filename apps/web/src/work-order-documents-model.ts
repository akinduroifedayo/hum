import {
  type DocumentDetail,
  type DocumentFile,
  type DocumentPowers,
  type DocumentSummary,
  fileViewOf,
  type InstructionRow,
  managesDocuments,
  type VersionRef,
} from "@hum/session";
import type { DocumentsFailure } from "./documents-api.ts";
import { words } from "./documents-copy.ts";
import { type ListState, shownList } from "./documents-model.ts";
import { plannerWeekCopy } from "./planner-week-copy.ts";
import type { IconId } from "./shell-model.ts";

/**
 * A work order's Instructions and documents on the web (#173, DESIGN.md
 * "Work order states (#173)"): what each row shows and which actions a
 * person gets, by role and connection. Actions that need a connection are
 * hidden offline, never greyed.
 */

/**
 * A status in a row; `icon` null is a neutral word chip (Safety procedure
 * has no glyph yet). `attention`: the amber Needs update badge.
 */
export interface RowChip {
  label: string;
  icon: IconId | null;
  attention?: true;
}

export interface InstructionRowView {
  /** A safety procedure with no approved version: shown muted, never on field work. */
  muted: boolean;
  chips: RowChip[];
  /**
   * The quiet approval sub-line. `open`: the waiting version an approver
   * opens to read; Approve vN itself shows only beside the rendered file.
   * `needsPdf`: that version is a type Hum can't preview, so it can't be
   * approved and there is nothing to open for it.
   */
  waiting: {
    text: string;
    open: VersionRef | null;
    needsPdf: boolean;
  } | null;
  /** The issued and newest versions, shown with the Planner's Use vN. */
  summary: { issued: number; use: VersionRef } | null;
}

export function instructionRowView(
  row: InstructionRow,
  online: boolean,
): InstructionRowView {
  const chips: RowChip[] = [];
  if (row.safety) chips.push({ label: words.safetyProcedure, icon: null });
  if (row.state.kind === "issued")
    chips.push({ label: words.issuedWithWorkOrder, icon: "work-order" });
  if (row.archived_at !== null)
    chips.push({ label: words.archived, icon: "history" });
  const waiting = row.state.waiting;
  const offered = online && waiting?.approve === true;
  const { mime_type, imported_text = false } = waiting ?? {};
  const unreadable =
    mime_type !== undefined &&
    fileViewOf({ mime_type, imported_text }) === "download";
  return {
    muted: row.state.kind === "unapproved",
    chips,
    waiting: waiting
      ? {
          text:
            row.state.kind === "unapproved"
              ? words.notShownOnFieldWork
              : words.waitingForApproval(waiting.number),
          open:
            offered && !unreadable && waiting.version_id !== row.open.id
              ? { version_id: waiting.version_id, number: waiting.number }
              : null,
          needsPdf: online && unreadable,
        }
      : null,
    summary:
      row.state.kind === "issued" && row.use_newest && online
        ? { issued: row.state.issued.number, use: row.use_newest }
        : null,
  };
}

export function technicalChips(document: DocumentSummary): RowChip[] {
  const chips: RowChip[] = [];
  if ((document.open_notes ?? 0) > 0)
    chips.push({ label: words.needsUpdate, icon: "note", attention: true });
  if (document.keep_on_phones)
    chips.push({ label: words.keepOnPhones, icon: "phone" });
  return chips;
}

/**
 * The section's own actions. Add work instruction is for document editors
 * while the work order takes new instructions; offline it is hidden and the
 * Offline note shows to anyone who lost an action.
 */
export function sectionActions(
  powers: DocumentPowers,
  online: boolean,
  locked: boolean,
): { add: boolean; offlineNote: boolean } {
  const acts = managesDocuments(powers) || powers.keep_on_phones;
  return {
    add: online && powers.edit && !locked,
    offlineNote: !online && acts,
  };
}

/** What a viewer says about the version it holds: opening (mounted, trying again), drawn on screen, or not. */
export type ViewerReport =
  | { kind: "opening" | "failed" | "refused"; versionId: string }
  | { kind: "rendered"; versionId: string; digest: string };

/** The version on screen and whether its file has rendered in this viewing. */
export type Viewing = ViewerReport | null;

/**
 * Opening a version starts its viewing again, not yet rendered. Only that
 * version's own reports change it after that: one that arrives late from a
 * version no longer on screen is ignored.
 */
export function viewingAfter(viewing: Viewing, report: ViewerReport): Viewing {
  if (report.kind === "opening") return report;
  if (
    viewing?.versionId !== report.versionId ||
    viewing.kind === "refused" ||
    viewing.kind === "failed"
  )
    return viewing;
  return report;
}

/** The version Hum's answer lets this person approve. `current` is false while that answer loads again or after a refresh failed. */
export interface Approval {
  versionId: string;
  number: number;
  current: boolean;
}

/** The approval Hum offers on an open document, from the list as it stands. */
export function approvalOf(
  state: ListState<{ instructions?: InstructionRow[] }>,
  documentId: string,
): Approval | null {
  const waiting = shownList(state)?.instructions?.find(
    (row) => row.id === documentId,
  )?.state.waiting;
  if (!waiting?.approve) return null;
  return {
    versionId: waiting.version_id,
    number: waiting.number,
    current: state.kind === "ready" && !state.refreshing,
  };
}

export type ApproveOffer =
  | { kind: "none" }
  | { kind: "needs_pdf" }
  | { kind: "approve"; newer: number | null; digest: string };

/**
 * Approve vN appears only online, while Hum's current answer offers it to
 * this person, with vN on screen and rendered in this viewing: the file
 * being approved is the one being read. A safety procedure Hum can't
 * preview (not a PDF, an image or a PM's imported text) can't be approved;
 * it asks for a PDF or image. `newer` is a later version, if any, so the approver knows this
 * approves vN only.
 */
export function approveOffer(input: {
  approve: Approval | null;
  onScreen: Pick<DocumentFile, "id" | "mime_type" | "imported_text"> | null;
  viewing: Viewing;
  online: boolean;
  newest: number | null;
}): ApproveOffer {
  const { approve, onScreen, viewing } = input;
  if (!approve?.current || !input.online || onScreen?.id !== approve.versionId)
    return { kind: "none" };
  if (fileViewOf(onScreen) === "download") return { kind: "needs_pdf" };
  if (viewing?.versionId !== onScreen.id || viewing.kind !== "rendered")
    return { kind: "none" };
  return {
    kind: "approve",
    digest: viewing.digest,
    newer:
      input.newest !== null && input.newest > approve.number
        ? input.newest
        : null,
  };
}

/**
 * What approving the version on screen does to its PM, when it replaces a
 * safety text an import brought in (Import rule 25); null for any other.
 */
export function replacementNote(
  versions: Pick<
    DocumentFile,
    "id" | "number" | "mime_type" | "imported_text"
  >[],
  versionId: string,
): string | null {
  const version = versions.find((v) => v.id === versionId);
  if (!version || !versions.some((v) => v.imported_text && v !== version))
    return null;
  return version.mime_type === "application/pdf"
    ? words.replacesImported(version.number)
    : words.replacesImportedNotPdf(version.number);
}

export function approvalRefusal(failure: DocumentsFailure) {
  switch (failure.error) {
    case "not_allowed":
    case "document_version_not_waiting":
    case "document_approval_role_refused":
    case "document_archived":
      return { text: words.approveNotOffered, invalidate: true };
    case "document_digest_mismatch":
      return { text: words.approveMismatch, invalidate: true };
    case "document_not_approvable":
      return { text: words.approveNeedsPdf, invalidate: true };
    default:
      return { text: words.approveFailed, invalidate: false };
  }
}

export async function postApprovalOnce(
  posting: { current: boolean },
  setBusy: (busy: boolean) => void,
  submit: () => Promise<void>,
) {
  if (posting.current) return;
  posting.current = true;
  setBusy(true);
  try {
    await submit();
  } finally {
    posting.current = false;
    setBusy(false);
  }
}

export function showsKeepOnPhones(
  detail: Pick<DocumentDetail, "owner" | "powers" | "archived_at">,
  online: boolean,
): boolean {
  return (
    online &&
    detail.powers.keep_on_phones &&
    detail.owner.kind !== "work_order" &&
    detail.archived_at === null
  );
}

/**
 * Where a refused Use vN shows and what it says. Work that started keeps
 * its version: the confirmation closes and the version summary says so. A
 * version clash stays in the confirmation.
 */
export function useVersionRefusal(
  failure: DocumentsFailure,
  code: string,
): { where: "summary" | "confirm"; text: string } {
  if ("issued_number" in failure)
    return {
      where: "summary",
      text: words.workStarted(code, failure.issued_number),
    };
  switch (failure.error) {
    case "work_order_changed":
      return { where: "confirm", text: plannerWeekCopy.versionChanged };
    case "no_connection":
      return { where: "confirm", text: words.offlineNote };
    default:
      return { where: "confirm", text: words.useFailed };
  }
}
