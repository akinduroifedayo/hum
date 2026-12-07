import { t } from "@hum/i18n/mobile";
import {
  type DocumentError,
  type DocumentFile,
  type DocumentOwner,
  type DocumentPowers,
  type DocumentSource,
  documentFileLine,
  documentProvenance,
  type InstructionRow,
  type VersionRef,
  type WaitingVersion,
  type WorkOrderDocumentsView,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import { documentCopy, groupTitles } from "./model.ts";
import type { PhoneCopy } from "./phone-copies.ts";

/**
 * A work order's Instructions and documents on the phone (#173, DESIGN.md
 * "Work order states (#173)"). Rows and the version each opens come from
 * Hum's view, online or as the phone last saved it; nothing here works out
 * who may see what.
 */

export const workOrderDocumentsCopy = {
  entry: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.entry",
  ),
  instructions: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.instructions",
  ),
  technical: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.technical",
  ),
  emptyInstructions: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.emptyInstructions",
  ),
  emptyTechnical: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.emptyTechnical",
  ),
  add: t("mobile.documents.work-order-documents.workOrderDocumentsCopy.add"),
  safety: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.safety",
  ),
  onPhone: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.onPhone",
  ),
  saving: (percent: number) =>
    t("mobile.documents.work-order-documents.workOrderDocumentsCopy.saving", {
      percent,
    }),
  failed: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.failed",
  ),
  deviceFull: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.deviceFull",
  ),
  connection: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.connection",
  ),
  approve: (number: number) =>
    t("mobile.documents.work-order-documents.workOrderDocumentsCopy.approve", {
      number,
    }),
  use: (number: number) =>
    t("mobile.documents.work-order-documents.workOrderDocumentsCopy.use", {
      number,
    }),
  useTitle: (number: number, code: string) =>
    t("mobile.documents.work-order-documents.workOrderDocumentsCopy.useTitle", {
      number,
      code,
    }),
  useBody: (code: string, from: number, to: number) =>
    t("mobile.documents.work-order-documents.workOrderDocumentsCopy.useBody", {
      code,
      to,
      from,
      from2: from,
    }),
  keepVersion: (number: number) =>
    t(
      "mobile.documents.work-order-documents.workOrderDocumentsCopy.keepVersion",
      { number },
    ),
  issuedWith: (number: number) =>
    t(
      "mobile.documents.work-order-documents.workOrderDocumentsCopy.issuedWith",
      { number },
    ),
  waitingVersion: (number: number) =>
    t(
      "mobile.documents.work-order-documents.workOrderDocumentsCopy.waitingVersion",
      { number },
    ),
  keepOnPhones: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.keepOnPhones",
  ),
  started: (code: string, number: number) =>
    t("mobile.documents.work-order-documents.workOrderDocumentsCopy.started", {
      code,
      number,
    }),
  changed: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.changed",
  ),
  offlineLead: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.offlineLead",
  ),
  offlineBody: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.offlineBody",
  ),
  loadError: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.loadError",
  ),
  refreshError: t(
    "mobile.documents.work-order-documents.workOrderDocumentsCopy.refreshError",
  ),
};

const copy = workOrderDocumentsCopy;

export interface ReadingRow {
  id: string;
  kind: "instruction" | "technical";
  title: string;
  /** `PDF · v2 · 1.2 MB`, or a technical document's source and owner first. */
  detail: string;
  open: DocumentFile;
  safety: boolean;
  /** A safety procedure with no approved version: only those who manage documents see it. */
  muted: boolean;
  archived: boolean;
  /** Status words after the Safety procedure chip, in reading order. */
  status: string[];
  issued: VersionRef | null;
  waiting: WaitingVersion | null;
  useNewest: VersionRef | null;
  owner: DocumentOwner | null;
  keepOnPhones: boolean;
}

export interface ReadingList {
  /** `phone`: the copy saved after the last sync; it carries no powers. */
  from: "server" | "phone";
  instructions: ReadingRow[];
  groups: Array<{ source: DocumentSource; rows: ReadingRow[] }>;
  powers: DocumentPowers | null;
  maxFileBytes: number | null;
  count: number;
}

function instructionRow(row: InstructionRow): ReadingRow {
  return {
    id: row.id,
    kind: "instruction",
    title: row.title,
    detail: documentFileLine(row.open),
    open: row.open,
    safety: row.safety,
    muted: row.state.kind === "unapproved",
    archived: row.archived_at !== null,
    status: row.status.filter((word) => word !== copy.safety),
    issued:
      row.state.kind === "issued"
        ? { version_id: row.state.issued.id, number: row.state.issued.number }
        : null,
    waiting: row.state.waiting,
    useNewest: row.use_newest,
    owner: null,
    keepOnPhones: false,
  };
}

export function readingList(
  view: WorkOrderDocumentsView,
  answer: { powers: DocumentPowers; max_file_bytes: number } | null,
): ReadingList {
  const instructions = view.instructions.map(instructionRow);
  const groups = view.groups.map((group) => ({
    source: group.source,
    rows: group.documents.map(
      (document): ReadingRow => ({
        id: document.id,
        kind: "technical",
        title: document.title,
        detail: documentProvenance(document, group.source),
        open: document.newest,
        safety: false,
        muted: false,
        archived: false,
        status: document.open_notes ? [documentCopy.needsUpdate] : [],
        issued: null,
        waiting: null,
        useNewest: null,
        owner: document.owner,
        keepOnPhones: document.keep_on_phones,
      }),
    ),
  }));
  return {
    from: answer ? "server" : "phone",
    instructions,
    groups,
    powers: answer?.powers ?? null,
    maxFileBytes: answer?.max_file_bytes ?? null,
    count:
      instructions.length +
      groups.reduce((sum, group) => sum + group.rows.length, 0),
  };
}

/** DESIGN.md "Work order states (#173)": every status word keeps its glyph. */
export function statusIcon(
  word: string,
): "work-order" | "approval" | "history" | "note" {
  if (word === "Issued with work order") return "work-order";
  if (word === documentCopy.needsUpdate) return "note";
  if (word === "Archived") return "history";
  return "approval";
}

export function findRow(list: ReadingList, id: string): ReadingRow | null {
  return (
    list.instructions.find((row) => row.id === id) ??
    list.groups.flatMap((group) => group.rows).find((row) => row.id === id) ??
    null
  );
}

/** What a row's availability slot says, or nothing online for a file the phone doesn't keep. */
export type Availability =
  | { kind: "on_phone"; text: string }
  | { kind: "saving"; text: string }
  | { kind: "failed"; text: string }
  | { kind: "device_full"; text: string }
  | { kind: "connection_needed"; text: string };

export function availabilityOf(
  phone: PhoneCopy,
  online: boolean,
): Availability | null {
  switch (phone.kind) {
    case "on_phone":
      return { kind: "on_phone", text: copy.onPhone };
    case "saving":
      return { kind: "saving", text: copy.saving(phone.percent) };
    case "failed":
      return { kind: "failed", text: copy.failed };
    case "device_full":
      return { kind: "device_full", text: copy.deviceFull };
    case "connection_needed":
      return online
        ? null
        : { kind: "connection_needed", text: copy.connection };
  }
}

export interface RowActions {
  approve: VersionRef | null;
  use: VersionRef | null;
  /** The switch's value, or null when it isn't shown. */
  keep: boolean | null;
  replace: boolean;
  archive: boolean;
}

const NONE: RowActions = {
  approve: null,
  use: null,
  keep: null,
  replace: false,
  archive: false,
};

/**
 * The actions a row's screen offers. Each needs a connection and Hum's own
 * answer, so offline or from the saved copy there are none (hidden, never
 * greyed). Approve shows only on the waiting version itself, so the
 * approver has the file in front of them. `keepAllowed` is the person's
 * Keep on phones power for the document's owner.
 */
export function rowActions(
  row: ReadingRow,
  list: ReadingList,
  context: { online: boolean; viewing: string; keepAllowed: boolean },
): RowActions {
  if (!context.online || !list.powers) return NONE;
  if (row.kind === "technical")
    return {
      ...NONE,
      keep:
        context.keepAllowed && list.powers.keep_on_phones
          ? row.keepOnPhones
          : null,
    };
  const edit = list.powers.edit && !row.archived;
  return {
    approve:
      row.waiting?.approve && row.waiting.version_id === context.viewing
        ? row.waiting
        : null,
    use: row.useNewest && row.issued ? row.useNewest : null,
    keep: null,
    replace: edit,
    archive: edit,
  };
}

/** Add work instruction: editors, online, on work that isn't Closed or Cancelled. */
export function mayAddInstruction(
  list: ReadingList | null,
  online: boolean,
  status: string,
): boolean {
  return (
    online &&
    !!list?.powers?.edit &&
    status !== "closed" &&
    status !== "cancelled"
  );
}

type Refused = Answer<unknown, DocumentError>;

/** The inline line after Use vN fails. */
export function useVersionProblem(answer: Refused, code: string): string {
  if (answer.kind === "refused") {
    if ("issued_number" in answer.error)
      return copy.started(code, answer.error.issued_number);
    if (answer.error.error === "work_order_changed") return copy.changed;
    if (answer.error.error === "not_allowed")
      return t("mobile.documents.work-order-documents.useVersionProblem");
  }
  return t("mobile.documents.work-order-documents.useVersionProblem.2");
}

export function approveProblem(answer: Refused): string {
  return answer.kind === "refused" &&
    (answer.error.error === "not_allowed" ||
      answer.error.error === "document_approval_role_refused")
    ? t("mobile.documents.work-order-documents.approveProblem")
    : t("mobile.documents.work-order-documents.approveProblem.2");
}

export function keepProblem(answer: Refused): string {
  return answer.kind === "refused" && answer.error.error === "not_allowed"
    ? t("mobile.documents.work-order-documents.keepProblem")
    : t("mobile.documents.work-order-documents.keepProblem.2");
}

/**
 * A technical section's title: the asset's own, or the one record it comes
 * from by name ("From location Hall B"), else the source's general name when
 * several records share it (design lead, #426).
 */
export function technicalGroupTitle(group: {
  source: DocumentSource;
  rows: ReadingRow[];
}): string {
  const names = [
    ...new Set(
      group.rows.flatMap((row) => (row.owner ? [row.owner.name] : [])),
    ),
  ];
  const name = names.length === 1 ? names[0] : null;
  if (group.source === "asset" || !name) return groupTitles[group.source];
  if (group.source === "parent")
    return t("mobile.documents.work-order-documents.technicalGroupTitle", {
      name,
    });
  if (group.source === "asset_type")
    return t("mobile.documents.work-order-documents.technicalGroupTitle.2", {
      name,
    });
  return t("mobile.documents.work-order-documents.technicalGroupTitle.3", {
    name,
  });
}
