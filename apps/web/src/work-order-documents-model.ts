import {
  type DocumentDetail,
  type DocumentFile,
  type DocumentPowers,
  type DocumentSummary,
  documentViewOf,
  type InstructionRow,
  managesDocuments,
  type VersionRef,
} from "@hum/session";
import type { DocumentsFailure } from "./documents-api.ts";
import { words } from "./documents-copy.ts";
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
  /** The quiet approval sub-line, and the version Approve acts on when this person may. */
  waiting: { text: string; approve: VersionRef | null } | null;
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
  return {
    muted: row.state.kind === "unapproved",
    chips,
    waiting: waiting
      ? {
          text:
            row.state.kind === "unapproved"
              ? words.notShownOnFieldWork
              : words.waitingForApproval(waiting.number),
          approve:
            online && waiting.approve
              ? { version_id: waiting.version_id, number: waiting.number }
              : null,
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

/** What a viewer says about the file it holds: opening (mounted, retrying), on screen, or not. */
export type ViewerReport =
  | { kind: "opening"; versionId: string }
  | { kind: "rendered"; versionId: string }
  | { kind: "failed"; versionId: string };

/** The version whose file is rendered on screen now; only a rendered report sets it. */
export function shownAfter(
  _shown: string | null,
  report: ViewerReport,
): string | null {
  return report.kind === "rendered" ? report.versionId : null;
}

export type ApproveOffer =
  | { kind: "none" }
  | { kind: "needs_pdf" }
  | { kind: "approve"; newer: number | null };

/**
 * Approve vN appears only online, to someone Hum offers it to, with vN on
 * screen and rendered: the file being approved is the one being read. A
 * safety procedure Hum can't preview (not a PDF or image) can't be
 * approved; it asks for a PDF. `newer` is a later version, if any, so the
 * approver knows this approves vN only.
 */
export function approveOffer(input: {
  approve: { versionId: string; number: number } | null;
  onScreen: Pick<DocumentFile, "id" | "mime_type"> | null;
  shown: string | null;
  online: boolean;
  newest: number | null;
}): ApproveOffer {
  const { approve, onScreen } = input;
  if (!approve || !input.online || onScreen?.id !== approve.versionId)
    return { kind: "none" };
  if (documentViewOf(onScreen.mime_type) === "download")
    return { kind: "needs_pdf" };
  if (input.shown !== onScreen.id) return { kind: "none" };
  return {
    kind: "approve",
    newer:
      input.newest !== null && input.newest > approve.number
        ? input.newest
        : null,
  };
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
