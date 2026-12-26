import { t } from "@hum/i18n/mobile";
import {
  type DocumentError,
  type DocumentFile,
  type DocumentOwner,
  type DocumentPowers,
  type DocumentSource,
  documentFileLine,
  documentProvenance,
  fileViewOf,
  type InstructionRow,
  type VersionRef,
  type WaitingVersion,
  type WorkOrderDocuments,
  type WorkOrderDocumentsView,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import { documentCopy, groupTitles, sizeOnOneLine } from "./model.ts";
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
  approveNeedsPdf: t("mobile.documents.approveNeedsPdf"),
  approveRefused: t("mobile.documents.approveRefused"),
  approveMismatch: t("mobile.documents.approveMismatch"),
  approveFailed: t("mobile.documents.approveFailed"),
  review: (number: number) => t("mobile.documents.reviewVersion", { number }),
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
    detail: sizeOnOneLine(documentFileLine(row.open)),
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
        detail: sizeOnOneLine(documentProvenance(document, group.source)),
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

/**
 * The list a work order's screens read: Hum's current answer, else what the
 * phone saved, else the last answer. Only the current answer carries powers:
 * after a refresh that failed, nothing acts on what Hum said before.
 */
export function listToRead(source: {
  online: boolean;
  failed: boolean;
  answer: WorkOrderDocuments | null;
  saved: WorkOrderDocumentsView | null;
}): ReadingList | null {
  const { answer, saved } = source;
  if (source.online && answer && !source.failed)
    return readingList(answer, answer);
  if (saved) return readingList(saved, null);
  if (!answer) return null;
  return { ...readingList(answer, answer), powers: null, maxFileBytes: null };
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

/** One file in the viewer’s per-opening directory. */
export interface RenderedCopy {
  versionId: string;
  uri: string;
  digest: string;
}

export interface RowActions {
  /** The version to approve, with the digest of the file rendered on screen. */
  approve: (VersionRef & { digest: string }) | null;
  /** The waiting version is a type Hum can't preview, so it can't be approved here. */
  needsPdf: boolean;
  use: VersionRef | null;
  /** The switch's value, or null when it isn't shown. */
  keep: boolean | null;
  replace: boolean;
  archive: boolean;
}

/** Keeps a pending work-order document action disabled through its answer. */
export async function runDocumentAction(
  working: { current: boolean },
  setBusy: (busy: boolean) => void,
  submit: () => Promise<void>,
) {
  if (working.current) return;
  working.current = true;
  setBusy(true);
  try {
    await submit();
  } finally {
    working.current = false;
    setBusy(false);
  }
}

const NONE: RowActions = {
  approve: null,
  needsPdf: false,
  use: null,
  keep: null,
  replace: false,
  archive: false,
};

/** The version on screen is the waiting one Hum lets this person approve. */
export function approvesOnScreen(row: ReadingRow, viewing: string): boolean {
  return row.waiting?.approve === true && row.waiting.version_id === viewing;
}

/**
 * The actions a row's screen offers. Each needs a connection and Hum's own
 * answer, so offline or from the saved copy there are none (hidden, never
 * greyed). Approve shows only on the waiting version itself, only when Hum
 * can preview it (PDF, image or a PM's imported text; `previewable`), and only once its file has
 * rendered (`shown`, the copy and its digest). Hum checks that
 * digest against the stored version. A waiting version Hum can't preview asks for a PDF or image
 * instead. `keepAllowed` is the person's Keep on phones power for the
 * document's owner.
 */
export function rowActions(
  row: ReadingRow,
  list: ReadingList,
  context: {
    online: boolean;
    viewing: string;
    previewable: boolean;
    shown: RenderedCopy | null;
    refusedUri?: string | null;
    keepAllowed: boolean;
  },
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
  const waiting = approvesOnScreen(row, context.viewing) ? row.waiting : null;
  return {
    approve:
      waiting &&
      context.previewable &&
      context.shown?.versionId === context.viewing &&
      context.shown.uri !== context.refusedUri
        ? {
            version_id: waiting.version_id,
            number: waiting.number,
            digest: context.shown.digest,
          }
        : null,
    needsPdf: waiting !== null && !context.previewable,
    use: row.useNewest && row.issued ? row.useNewest : null,
    keep: null,
    replace: edit,
    archive: edit,
  };
}

/** The version comparison carries the issued label when Use vN is offered. */
export function viewerVersion(row: ReadingRow, use: RowActions["use"]) {
  const change =
    use && row.issued
      ? { target: use, issued: copy.issuedWith(row.issued.number) }
      : null;
  return {
    status: change
      ? row.status.filter((word) => statusIcon(word) !== "work-order")
      : row.status,
    change,
  };
}

/** How a row leads to its waiting version: `Review vN`, or the line asking for a PDF or image. */
export type WaitingEntry =
  | { kind: "review"; version: VersionRef; icon: "file" | "image" }
  | { kind: "needs_pdf" }
  | null;

/**
 * The way in to a row's waiting version, online. A waiting version that
 * isn't a PDF, an image or a PM's imported text can't be approved, so its approver gets the line
 * asking for one and nothing to review. Otherwise `Review vN` shows only
 * when the waiting version isn't the one already open (`viewing`; on the
 * list, the version the row opens), with the waiting file's own icon. Hum's
 * answer names the waiting file's type; without it only a row that opens the
 * waiting version knows it, and the row shows the plain file icon.
 */
export function waitingEntry(
  row: ReadingRow,
  online: boolean,
  viewing = row.open.id,
): WaitingEntry {
  const waiting = row.waiting;
  if (!waiting || !online) return null;
  const file =
    waiting.mime_type !== undefined
      ? { ...waiting, mime_type: waiting.mime_type }
      : waiting.version_id === row.open.id
        ? row.open
        : null;
  const view = file && fileViewOf(file);
  if (view === "download") return { kind: "needs_pdf" };
  return !waiting.approve || waiting.version_id === viewing
    ? null
    : {
        kind: "review",
        version: { version_id: waiting.version_id, number: waiting.number },
        icon: view === "image" ? "image" : "file",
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

/**
 * What an upload form keeps once it opens (#702): the size limit from Hum's
 * current answer. Offline the list has no powers and no limit, so the route
 * keeps what the form opened with, and the open form disables Upload itself
 * (DESIGN.md Actions that need a connection). `may` is the entry point's own
 * permission, checked online.
 */
export function formOpening(
  list: ReadingList | null,
  may: boolean,
): { maxBytes: number } | null {
  return may && list?.maxFileBytes != null
    ? { maxBytes: list.maxFileBytes }
    : null;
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

/**
 * The inline line after Approve vN fails. Hum no longer offering the
 * approval, a copy on this phone that isn't Hum's file, and a file type
 * that can't be approved each say so; anything else asks to try again.
 */
export function approveProblem(answer: Refused) {
  if (answer.kind !== "refused")
    return { text: copy.approveFailed, invalidate: false };
  switch (answer.error.error) {
    case "not_allowed":
    case "document_approval_role_refused":
    case "document_version_not_waiting":
    case "document_archived":
      return { text: copy.approveRefused, invalidate: true };
    case "document_digest_mismatch":
      return { text: copy.approveMismatch, invalidate: true };
    case "document_not_approvable":
      return { text: copy.approveNeedsPdf, invalidate: true };
    default:
      return { text: copy.approveFailed, invalidate: false };
  }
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

/**
 * The copy the viewer has drawn:
 * reachable, rendered, no error. Null until then, and for a copy nobody
 * hashed (only the approver's is). A download doesn't count.
 */
export function shownCopy(state: {
  reachable: boolean;
  loaded: boolean;
  error: boolean;
  copy: RenderedCopy | null;
}): RenderedCopy | null {
  return state.reachable && state.loaded && !state.error ? state.copy : null;
}
