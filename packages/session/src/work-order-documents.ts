import { t } from "@hum/i18n/session";
import {
  type DocumentChain,
  type DocumentFile,
  type DocumentGroup,
  type DocumentPowers,
  type DocumentSummary,
  groupAssetDocuments,
} from "./documents.ts";
import type { Role } from "./roles.ts";
import { isAssignedTo, type SiteCrew, type WorkOrderPlan } from "./schedule.ts";

/**
 * A work order's instructions and its asset's technical documents (#173,
 * Doc rules 3, 5, 6 and 7): the one place that decides which rows and which
 * version each viewer sees. The server's answer and the phone's offline copy
 * both come from here.
 */

export interface SafetyApproval {
  at: string;
  by_name: string;
  role: Role;
}

/** A verified version of an instruction; `approval` only ever on a safety procedure's. */
export interface InstructionFile extends DocumentFile {
  approval: SafetyApproval | null;
}

/** A work order's instruction as stored. */
export interface InstructionRecord {
  id: string;
  title: string;
  safety: boolean;
  archived_at: string | null;
  issued_version_id: string | null;
  /** Its verified versions, in any order. */
  versions: readonly InstructionFile[];
}

export interface WorkOrderDocumentsInput {
  /** Use vN no longer applies: the work order has ever been In progress (`hum_work_order_started`) or is Cancelled. */
  issued_fixed: boolean;
  instructions: readonly InstructionRecord[];
  chain: DocumentChain;
  /** Technical documents of every owner in the chain. */
  technical: readonly DocumentSummary[];
  /** Technical documents on parts compatible with the work order's asset (Parts 11, Doc rule 7). */
  part_technical?: readonly DocumentSummary[];
}

/** Who is looking: a field role has none of these. */
export type DocumentsViewer = Pick<
  DocumentPowers,
  "edit" | "approve" | "use_version"
>;

export const FIELD_VIEWER: DocumentsViewer = {
  edit: false,
  approve: false,
  use_version: false,
};

/**
 * Someone who manages documents sees a safety procedure's versions that
 * wait for approval; a field role sees and opens only approved ones.
 */
export function managesDocuments(viewer: DocumentsViewer): boolean {
  return viewer.edit || viewer.approve || viewer.use_version;
}

export interface VersionRef {
  version_id: string;
  number: number;
}

/** A safety procedure's version newer than the one it shows, waiting for approval. */
export interface WaitingVersion extends VersionRef {
  /**
   * Its MIME type. Older phone answers and saved views can omit this field.
   */
  mime_type?: string;
  /** As on its file: a PM's imported safety text. */
  imported_text?: true;
  /** The viewer may approve it now. */
  approve: boolean;
}

/**
 * What an instruction row shows. `issued`: the version the work order was
 * issued with (for a safety procedure, an approved one), and for someone who
 * manages documents a newer safety version waiting. `unapproved`: a safety
 * procedure with no approved version, shown muted and only to someone who
 * manages documents; field work never sees it.
 */
export type InstructionState =
  | { kind: "issued"; issued: InstructionFile; waiting: WaitingVersion | null }
  | { kind: "unapproved"; waiting: WaitingVersion };

export interface InstructionRow {
  id: string;
  title: string;
  safety: boolean;
  archived_at: string | null;
  state: InstructionState;
  /** The version this viewer opens. */
  open: InstructionFile;
  /** The Planner's `Use vN`, before work starts. */
  use_newest: VersionRef | null;
  /** Status words, in reading order. */
  status: string[];
}

export interface WorkOrderDocumentsView {
  instructions: InstructionRow[];
  groups: DocumentGroup[];
}

/** `GET /api/work-orders/:id/documents`. */
export interface WorkOrderDocuments extends WorkOrderDocumentsView {
  powers: DocumentPowers;
  max_file_bytes: number;
}

const ref = (file: DocumentFile): VersionRef => ({
  version_id: file.id,
  number: file.number,
});

function instructionRow(
  record: InstructionRecord,
  issuedFixed: boolean,
  viewer: DocumentsViewer,
): InstructionRow | null {
  const manages = managesDocuments(viewer);
  const live = record.archived_at === null;
  const versions = [...record.versions].sort((a, b) => b.number - a.number);
  const newest = versions[0];
  if (!newest) return null;
  const issued = versions.find((v) => v.id === record.issued_version_id);
  const usable = (v: InstructionFile) => !record.safety || v.approval !== null;
  const waiting: WaitingVersion | null =
    record.safety && manages && newest.approval === null
      ? {
          ...ref(newest),
          mime_type: newest.mime_type,
          ...(newest.imported_text && { imported_text: true }),
          approve: viewer.approve && live,
        }
      : null;

  let state: InstructionState;
  if (issued && usable(issued)) state = { kind: "issued", issued, waiting };
  else if (waiting) state = { kind: "unapproved", waiting };
  else return null;

  const newestUsable = versions.find(usable);
  const use_newest =
    viewer.use_version &&
    live &&
    !issuedFixed &&
    state.kind === "issued" &&
    newestUsable &&
    newestUsable.number > state.issued.number
      ? ref(newestUsable)
      : null;

  const status: string[] = [];
  if (record.safety)
    status.push(t("session.work-order-documents.instructionRow"));
  if (state.kind === "issued")
    status.push(t("session.work-order-documents.instructionRow.2"));
  if (state.kind === "unapproved")
    status.push(t("session.work-order-documents.instructionRow.3"));
  else if (waiting)
    status.push(
      t("session.work-order-documents.instructionRow.waiting", {
        number: waiting.number,
      }),
    );
  if (!live) status.push(t("session.work-order-documents.instructionRow.4"));

  return {
    id: record.id,
    title: record.title,
    safety: record.safety,
    archived_at: record.archived_at,
    state,
    open: state.kind === "issued" ? state.issued : newest,
    use_newest,
    status,
  };
}

/**
 * A PM's work instructions: each issues its newest version, a safety
 * procedure its newest approved one, as the next work order will. Rows
 * nothing issues yet show only to someone who manages documents. Archived
 * ones are left out: no new work order gets them, and the PM's versions keep
 * what earlier ones got (Doc rule 8).
 */
export function pmInstructionRows(
  records: readonly InstructionRecord[],
  viewer: DocumentsViewer,
): InstructionRow[] {
  return records.flatMap((record) => {
    if (record.archived_at !== null) return [];
    const issued = [...record.versions]
      .sort((a, b) => b.number - a.number)
      .find((v) => !record.safety || v.approval !== null);
    return (
      instructionRow(
        { ...record, issued_version_id: issued?.id ?? null },
        true,
        viewer,
      ) ?? []
    );
  });
}

/**
 * The same documents as summaries. Someone who manages documents gets each
 * one's newest file; a field role gets only those with a row above, each with
 * the file that row opens, so no name or ID of a waiting version reaches it.
 */
export function pmDocumentSummaries(
  documents: readonly DocumentSummary[],
  rows: readonly InstructionRow[],
  viewer: DocumentsViewer,
): DocumentSummary[] {
  if (managesDocuments(viewer)) return [...documents];
  return documents.flatMap((document) => {
    const row = rows.find((r) => r.id === document.id);
    if (!row) return [];
    const { approval: _, ...newest } = row.open;
    return [{ ...document, newest }];
  });
}

/**
 * The work order's instructions first, archived ones included because the
 * work order used them, then its technical documents in source order, once
 * each and archived ones left out (DESIGN.md "Work order and source order",
 * "Safety procedure on the work order").
 */
export function workOrderDocumentsView(
  input: WorkOrderDocumentsInput,
  viewer: DocumentsViewer,
): WorkOrderDocumentsView {
  return {
    instructions: input.instructions.flatMap(
      (record) => instructionRow(record, input.issued_fixed, viewer) ?? [],
    ),
    groups: groupAssetDocuments(input.chain, input.technical).groups,
  };
}

/** One file a phone keeps, to fetch from `/api/document-versions/:id/content`. */
export interface KeptDocumentFile {
  version_id: string;
  document_id: string;
  file_name: string;
  mime_type: string;
  byte_size: number;
  digest: string;
  /** The parts the file was uploaded in, so a copy can be checked part by part. */
  part_size: number;
}

export interface PhoneWorkOrder {
  id: string;
  site_id: string;
  status: string;
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">;
  documents: WorkOrderDocumentsInput;
}

/** `GET /api/phone-documents`: field views of the person's open assigned work, and the files to keep. */
export interface PhoneDocuments {
  work_orders: Array<{
    work_order_id: string;
    site_id: string;
    view: WorkOrderDocumentsView;
  }>;
  keep: KeptDocumentFile[];
}

const ENDED = new Set(["closed", "cancelled"]);

/** Whether a phone keeps this work order's documents: open work the person leads, is on, or their crew holds (WO rule 8). */
export function keepsDocumentsOf(
  order: Pick<PhoneWorkOrder, "status" | "plan">,
  personId: string,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): boolean {
  return !ENDED.has(order.status) && isAssignedTo(order.plan, personId, crews);
}

/**
 * Doc rule 7: what a phone keeps with no signal. For each open work order
 * assigned to the person, the field view, and from it each instruction's
 * version to open (a safety procedure only once approved) and the newest
 * version of each technical document marked Keep on phones. Each file once.
 */
export function phoneDocumentsToKeep(
  personId: string,
  orders: readonly PhoneWorkOrder[],
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): PhoneDocuments {
  const keep = new Map<string, KeptDocumentFile>();
  const add = (documentId: string, file: DocumentFile) => {
    if (!keep.has(file.id))
      keep.set(file.id, {
        version_id: file.id,
        document_id: documentId,
        file_name: file.file_name,
        mime_type: file.mime_type,
        byte_size: file.byte_size,
        digest: file.digest,
        part_size: file.part_size,
      });
  };
  const work_orders: PhoneDocuments["work_orders"] = [];
  for (const order of orders) {
    if (!keepsDocumentsOf(order, personId, crews)) continue;
    const view = workOrderDocumentsView(order.documents, FIELD_VIEWER);
    work_orders.push({ work_order_id: order.id, site_id: order.site_id, view });
    for (const row of view.instructions) add(row.id, row.open);
    for (const group of view.groups)
      for (const document of group.documents)
        if (document.keep_on_phones) add(document.id, document.newest);
    for (const document of order.documents.part_technical ?? [])
      if (document.archived_at === null && document.keep_on_phones)
        add(document.id, document.newest);
  }
  return { work_orders, keep: [...keep.values()] };
}
