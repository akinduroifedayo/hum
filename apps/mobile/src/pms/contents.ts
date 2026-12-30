import {
  type ChecklistStepField,
  type ChecklistStepFields,
  type ChecklistStepKind,
  type ChecklistStepProblem,
  checklistStepKindLabels,
  checklistStepProblem,
  type DocumentFile,
  dayLabel,
  type InstructionRow,
  limitsLine,
  normaliseStepFields,
  type OwnerDocuments,
  type PmAfterSave,
  type PmAnyOpenOrder,
  type PmApplyRefusal,
  type PmCarriesRefusal,
  type PmPartDraft,
  type PmStatusReceipt,
  type PmVersionEntry,
  pmContentsOf,
  pmInstructionState,
  pmInstructionsLine,
  pmVersionIntervalNote,
  sitePhotoTime,
  workOrderStatusLabels,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { DocumentsApi } from "../documents/api.ts";
import { approveProblem } from "../documents/work-order-documents.ts";
import type { PmDetail } from "./api.ts";
import { pmCopy } from "./copy.ts";
import type { PmSaveFailure } from "./model.ts";

export interface StepDraft {
  section: string;
  kind: ChecklistStepKind;
  title: string;
  required: boolean;
  min: string;
  max: string;
  unit: string;
}

const numberText = (value: number | null) =>
  value === null ? "" : String(value);

export function stepDraftOf(
  step: ChecklistStepFields | null,
  section = "",
): StepDraft {
  if (!step)
    return {
      section,
      kind: "pass_fail",
      title: "",
      required: false,
      min: "",
      max: "",
      unit: "",
    };
  return {
    section: step.section,
    kind: step.kind,
    title: step.title,
    required: step.required,
    min: numberText(step.reading_min),
    max: numberText(step.reading_max),
    unit: step.reading_unit ?? "",
  };
}

export type StepDraftProblem = ChecklistStepProblem | "not_number";

const limitOf = (typed: string): number | null | undefined => {
  const text = typed.trim().replace(",", ".");
  if (text === "") return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
};

/** The step a draft makes, or the first problem beside the field it is about. */
export function stepOfDraft(
  draft: StepDraft,
):
  | { ok: true; step: ChecklistStepFields }
  | { ok: false; field: ChecklistStepField; problem: StepDraftProblem } {
  const reading = draft.kind === "reading";
  const min = reading ? limitOf(draft.min) : null;
  const max = reading ? limitOf(draft.max) : null;
  if (min === undefined)
    return { ok: false, field: "reading_min", problem: "not_number" };
  if (max === undefined)
    return { ok: false, field: "reading_max", problem: "not_number" };
  const step = normaliseStepFields({
    section: draft.section,
    kind: draft.kind,
    title: draft.title,
    required: draft.required,
    reading_min: min,
    reading_max: max,
    reading_unit: reading ? draft.unit : null,
  });
  const problem = checklistStepProblem(step);
  return problem ? { ok: false, ...problem } : { ok: true, step };
}

export function stepProblemText(
  field: ChecklistStepField,
  problem: StepDraftProblem,
): string {
  if (problem === "too_long")
    return field === "title"
      ? pmCopy.stepProblems.titleTooLong
      : field === "section"
        ? pmCopy.stepProblems.sectionTooLong
        : pmCopy.stepProblems.unitTooLong;
  return pmCopy.stepProblems[problem];
}

/** `Reading · Limits 0–5 kPa · Required`, the line under a step. */
export function stepLine(step: ChecklistStepFields): string {
  return [
    checklistStepKindLabels[step.kind],
    step.kind === "reading"
      ? (limitsLine(step) ?? step.reading_unit ?? null)
      : null,
    step.required ? pmCopy.required : null,
  ]
    .filter((part): part is string => part !== null && part !== "")
    .join(" · ");
}

/**
 * The checklist or parts problem to show: Hum's refusal after a save, else
 * the draft's own once a save was tried.
 */
export function contentsProblem(
  check: PmCarriesRefusal | null,
  failure: PmSaveFailure | null,
  attempted: boolean,
): PmCarriesRefusal | null {
  if (failure?.kind === "contents") return failure.refusal;
  return attempted ? check : null;
}

/** The words for a refusal at one step or part, or for the whole list. */
function carriedProblemText(refusal: PmCarriesRefusal): string {
  const words =
    refusal.field === "checklist" ? pmCopy.carriedStep : pmCopy.carriedPart;
  return (
    (words as Record<string, string | undefined>)[refusal.problem] ??
    words.invalid
  );
}

/** A refusal about the whole list rather than one row, for a note on the page. */
export function listProblem(
  refusal: PmCarriesRefusal | null,
  field: "checklist" | "parts",
): string | null {
  return refusal?.field === field && refusal.index === undefined
    ? carriedProblemText(refusal)
    : null;
}

export function stepProblemAt(
  refusal: PmCarriesRefusal | null,
  index: number,
): string | null {
  return refusal?.field === "checklist" && refusal.index === index
    ? carriedProblemText(refusal)
    : null;
}

type PartFieldProblem = { field: "name" | "quantity"; text: string };

const partFieldProblem = (refusal: PmCarriesRefusal): PartFieldProblem => ({
  field: refusal.problem === "quantity" ? "quantity" : "name",
  text: carriedProblemText(refusal),
});

/** One part's own problem, judged alone (the row shows it under its field). */
export function partRowProblem(part: PmPartDraft): PartFieldProblem | null {
  const result = pmContentsOf({ checklist: [], parts: [part] });
  return "field" in result ? partFieldProblem(result) : null;
}

export function partRefusalAt(
  refusal: PmCarriesRefusal | null,
  index: number,
): PartFieldProblem | null {
  return refusal?.field === "parts" && refusal.index === index
    ? partFieldProblem(refusal)
    : null;
}

export function linkedPmInstructions(
  detail: Pick<PmDetail, "instructions" | "linked_procedures">,
) {
  const linked = new Set(detail.linked_procedures);
  return detail.instructions.filter((row) => linked.has(row.document_id));
}

export interface PmInstructionItem {
  id: string;
  title: string;
  /** The version waiting for approval where Hum shows it, or the one to open. */
  newest: DocumentFile;
  /** The version a work order is issued, or null. */
  issued: number | null;
  /** `newest` is a safety procedure's version waiting for approval. */
  waiting: boolean;
  line: string;
  /** The newest file's name, who added it and when: titles can repeat. */
  file: string;
}

/** Hum's instruction rows, each with the file the viewer opens here. */
export function pmInstructionItems(
  list: Pick<OwnerDocuments<"pm">, "documents" | "instructions">,
  timeZone: string,
): PmInstructionItem[] {
  return (list.instructions ?? []).map((row) => {
    const { state } = row;
    const number = state.kind === "issued" ? state.issued.number : null;
    const line = pmInstructionState({
      title: row.title,
      safety: row.safety,
      number,
    });
    // Hum names each document's newest file to every reader, but only the row
    // says which versions this one may see.
    const waits = [
      row.open,
      list.documents.find((d) => d.id === row.id)?.newest,
    ].find((f) => f !== undefined && f.id === state.waiting?.version_id);
    const newest = waits ?? row.open;
    const { created_by_name, verified_at: created_at } = newest;
    return {
      id: row.id,
      title: row.title,
      newest,
      file: `${newest.file_name} · ${versionByLine({ created_at, created_by_name }, timeZone)}`,
      issued: number,
      waiting: waits !== undefined,
      line:
        state.waiting && number !== null
          ? pmCopy.waitingLine(line, state.waiting.number)
          : line,
    };
  });
}

/**
 * What Edit PM says of the instructions behind its row: the issued ones, then
 * how many wait for approval. The PM's detail lists only what is issued, so
 * without its documents this never says there are none.
 */
export function pmInstructionsSummary(
  documents: RemoteView<Pick<OwnerDocuments<"pm">, "instructions">>,
  detail: Pick<PmDetail, "instructions" | "linked_procedures"> | null,
): string | undefined {
  if (documents.kind !== "ready" && documents.kind !== "cached") {
    if (documents.kind !== "gone" && detail?.instructions.length)
      return pmInstructionsLine(detail.instructions);
    if (documents.kind === "loading") return undefined;
    return documents.kind === "needs_connection"
      ? pmCopy.noConnection
      : pmCopy.loadFailedTitle;
  }
  const rows = documents.value.instructions ?? [];
  const issued = [
    ...rows.flatMap(({ title, safety, state }) =>
      state.kind === "issued"
        ? [{ title, safety, number: state.issued.number }]
        : [],
    ),
    ...(detail ? linkedPmInstructions(detail) : []),
  ];
  const waiting = rows.filter(({ state }) => state.waiting !== null).length;
  if (issued.length === 0 && waiting === 0)
    return detail ? pmInstructionsLine([]) : undefined;
  return [
    issued.length > 0 && pmInstructionsLine(issued),
    waiting > 0 && pmCopy.instructionsWaiting(waiting),
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * What approving a version does to its PM when it replaces a safety text an
 * import brought in (Import rule 25); null for any other.
 */
export function replacementWarning(
  versions: readonly Pick<
    DocumentFile,
    "id" | "number" | "mime_type" | "imported_text"
  >[],
  versionId: string,
) {
  const version = versions.find((v) => v.id === versionId);
  if (!version || !versions.some((v) => v.imported_text && v !== version))
    return null;
  const switchesOff = version.mime_type === "application/pdf";
  return {
    switchesOff,
    note: switchesOff
      ? pmCopy.replacesImported(version.number)
      : pmCopy.replacesImportedNotPdf(version.number),
  };
}

/**
 * Approves a version on a PM. A lost answer can follow a saved approval, so
 * Hum's rows settle it: only that exact file issued counts as approved, and
 * Waiting can race a POST that has yet to acquire the PM lock. A legacy
 * approval still needs a fresh PM read to establish the switch position.
 */
export async function approvePmInstruction(
  api: Pick<DocumentsApi, "approvePm">,
  version: { id: string; digest: string; document: string; pm: string },
  reread: () => Promise<Pick<
    OwnerDocuments<"pm">,
    "instructions" | "pm_status" | "owner"
  > | null>,
): Promise<
  | { kind: "approved"; status: PmStatusReceipt | "pending" | "unchanged" }
  | { kind: "unknown"; status: "ambiguous" }
  | {
      kind: "refused";
      text: string;
      status: "unchanged" | "ambiguous";
      waiting: boolean;
    }
> {
  const answer = await api.approvePm(version.id, version.digest);
  if (answer.kind === "ok") {
    // POST returns document detail even on an idempotent retry. Before
    // pm_status it proves approval, never the PM's current switch position.
    const { pm_status, owner, id, versions } = answer.value;
    const legacy =
      pm_status === undefined &&
      owner?.kind === "pm" &&
      owner.id === version.pm &&
      id === version.document &&
      versions.some(
        (file) => file.id === version.id && file.digest === version.digest,
      ) &&
      replacementWarning(versions, version.id)?.switchesOff;
    return {
      kind: "approved",
      status: pm_status ?? (legacy ? "pending" : "unchanged"),
    };
  }
  const documents = await reread();
  const rows: readonly InstructionRow[] = documents?.instructions ?? [];
  const refused = {
    kind: "refused",
    text: approveProblem(answer).text,
    status: answer.kind === "unreachable" ? "ambiguous" : "unchanged",
    waiting: false,
  } as const;
  if (
    documents?.owner.kind === "pm" &&
    documents.owner.id === version.pm &&
    rows.some(
      ({ id, state }) =>
        id === version.document && state.waiting?.version_id === version.id,
    )
  ) {
    return { ...refused, waiting: true };
  }
  const issued =
    documents?.owner.kind === "pm" &&
    documents.owner.id === version.pm &&
    rows.some(
      ({ id, state }) =>
        id === version.document &&
        state.kind === "issued" &&
        state.issued.id === version.id &&
        state.issued.digest === version.digest &&
        state.issued.approval !== null,
    );
  if (issued)
    return { kind: "approved", status: documents?.pm_status ?? "pending" };
  return answer.kind === "unreachable"
    ? { kind: "unknown", status: "ambiguous" }
    : refused;
}

export interface Loaded<T> {
  value: T;
  /** ISO time it loaded. */
  at: string;
}

/** One read that several places on screen show, so they never disagree. */
export interface SharedRead<T> {
  view(online: boolean): RemoteView<T>;
  /** Asks Hum again: what it holds then, or null without an answer. */
  read(
    load: () => Promise<Answer<T, { error: string }>>,
  ): Promise<{ value: T | null; lost: "session_ended" | "signed_out" | null }>;
  /** Drops the copy and every answer still on its way. */
  forget(): void;
  /** Calls back on each change, until the function it returns is called. */
  watch(changed: () => void): () => void;
}

/**
 * The answer to the latest question counts, whoever asked and whether or not
 * they are still on screen. A refusal drops the copy, and only an answer asked
 * for after it brings one back: one it overtook is asked for again.
 */
export function sharedRead<T>(): SharedRead<T> {
  let kept: Loaded<T> | null = null;
  let status: RemoteStatus = "loading";
  let asked = 0;
  /** The question the copy answers. */
  let answered = 0;
  /** Questions up to this one can't bring a copy back. */
  let closed = 0;
  const watching = new Set<() => void>();
  const set = (next: RemoteStatus) => {
    status = next;
    for (const changed of watching) changed();
  };
  const none = { value: null, lost: null };
  const shared: SharedRead<T> = {
    view: (online) => remoteView(kept, status, online),
    async read(load) {
      const question = ++asked;
      if (status !== "gone") set("loading");
      const answer = await load();
      const next = readStatus(answer);
      if (next === "signed_out") {
        const ended =
          answer.kind === "refused" && answer.error.error === "session_ended";
        return { value: null, lost: ended ? "session_ended" : "signed_out" };
      }
      if (next === "gone") {
        const overtaken = answered > question;
        kept = null;
        closed = asked;
        set("gone");
        return overtaken ? shared.read(load) : none;
      }
      if (answer.kind !== "ok") {
        if (question === asked && status !== "gone") set("failed");
        return none;
      }
      if (question <= closed) return shared.read(load);
      if (question > answered) {
        answered = question;
        kept = { value: answer.value, at: new Date().toISOString() };
        set("ok");
      }
      return { value: kept?.value ?? null, lost: null };
    },
    forget() {
      kept = null;
      closed = asked;
      set("loading");
    },
    watch(changed) {
      watching.add(changed);
      return () => watching.delete(changed);
    },
  };
  return shared;
}

export interface PmReadCache {
  accepts(detail: PmDetail): boolean;
  get<T>(key: string): Loaded<T> | null;
  put<T>(key: string, value: T, at: Date): void;
  /** A PM's own documents: what waits in them shows only as Hum last allowed. */
  documents(pmId: string): SharedRead<OwnerDocuments<"pm">>;
  /** The role that could see what waits is gone. */
  forgetDocuments(): void;
}

export function pmReadCache(origin?: string): PmReadCache {
  const accepts = (detail: PmDetail) =>
    !origin || !detail.install_id || detail.install_id === origin;
  const kept = new Map<string, Loaded<unknown>>();
  const documents = new Map<string, SharedRead<OwnerDocuments<"pm">>>();
  return {
    documents(pmId) {
      const read = documents.get(pmId) ?? sharedRead();
      documents.set(pmId, read);
      return read;
    },
    forgetDocuments() {
      for (const read of documents.values()) read.forget();
    },
    accepts,
    get: <T>(key: string) => (kept.get(key) as Loaded<T> | undefined) ?? null,
    put: (key, value, at) => {
      // The form, instructions and PM page can finish their reads out of order.
      if (key.startsWith("detail:")) {
        if (!accepts(value as PmDetail)) return;
        const previous = kept.get(key)?.value as PmDetail | undefined;
        if (previous && previous.pm.version > (value as PmDetail).pm.version)
          return;
      }
      kept.set(key, { value, at: at.toISOString() });
    },
  };
}

export type RemoteStatus = "loading" | "ok" | "failed" | "gone";

export type RemoteView<T> =
  | { kind: "loading" }
  | { kind: "ready"; value: T }
  /** An older copy, because the refresh failed or there is no connection. */
  | { kind: "cached"; value: T; offline: boolean; at: string }
  | { kind: "needs_connection" }
  | { kind: "failed" }
  /** Hum answered that this person may no longer see it. */
  | { kind: "gone" };

export function remoteView<T>(
  cached: Loaded<T> | null,
  status: RemoteStatus,
  online: boolean,
): RemoteView<T> {
  if (status === "gone") return { kind: "gone" };
  if (cached) {
    if (status === "ok" || (status === "loading" && online))
      return { kind: "ready", value: cached.value };
    return {
      kind: "cached",
      value: cached.value,
      offline: !online,
      at: cached.at,
    };
  }
  if (!online) return { kind: "needs_connection" };
  return status === "failed" ? { kind: "failed" } : { kind: "loading" };
}

export type RemoteSubject = "history" | "version" | "instructions" | "stale";

/** The note over an older copy: board 11's `History didn’t refresh`. */
export function cachedNote(
  view: Extract<RemoteView<unknown>, { kind: "cached" }>,
  subject: RemoteSubject,
  timeZone: string,
): { title: string; body: string } {
  const when = sitePhotoTime(view.at, timeZone);
  return {
    title: view.offline ? pmCopy.noConnection : pmCopy.notRefreshed[subject],
    body: pmCopy.showingFrom[subject](when),
  };
}

/** `Priya Nair · 8 Dec 2026, 10:41`, a version's author and site time. */
export function versionByLine(
  version: { created_at: string; created_by_name: string | null },
  timeZone: string,
): string {
  const when = sitePhotoTime(version.created_at, timeZone);
  return version.created_by_name
    ? pmCopy.byAt(version.created_by_name, when)
    : when;
}

export const versionRowLines = (
  version: PmVersionEntry,
  timeZone: string,
): string =>
  [versionByLine(version, timeZone), pmVersionIntervalNote(version)]
    .filter(Boolean)
    .join("\n");

export const orderName = (order: Pick<PmAnyOpenOrder, "code">) =>
  order.code ?? pmCopy.openWorkOrder;

/** `WO-1130 · Scheduled`, the order a question is about. */
export function orderLine(order: PmAnyOpenOrder): string {
  return order.status
    ? pmCopy.orderStatus(orderName(order), workOrderStatusLabels[order.status])
    : orderName(order);
}

export type AfterSaveWords =
  | { kind: "ask"; title: string; body: string }
  | { kind: "started"; title: string; body: string }
  | { kind: "message"; text: string };

const dueDay = (order: PmAnyOpenOrder) =>
  order.due_on === null ? null : pmCopy.due(dayLabel(order.due_on));

const joined = (parts: readonly (string | null)[]) =>
  parts.filter((part): part is string => part !== null).join(" · ");

/** `due` names a meter order's points; without it the line takes the due day. */
export function afterSaveWords(
  outcome: PmAfterSave,
  due?: string,
): AfterSaveWords | null {
  switch (outcome.kind) {
    case "none":
      return null;
    case "ask":
      return {
        kind: "ask",
        title: pmCopy.applyTitle,
        body: [
          outcome.from === null
            ? pmCopy.applyBodyNew(outcome.to)
            : pmCopy.applyBody(outcome.from, outcome.to),
          orderLine(outcome.order),
          joined([
            outcome.from === null
              ? pmCopy.version(outcome.to)
              : pmCopy.versionChange(outcome.from, outcome.to),
            due ?? dueDay(outcome.order),
          ]),
        ].join("\n"),
      };
    case "started":
      return {
        kind: "started",
        title: pmCopy.keepsTitle,
        body: [
          pmCopy.keepsBody,
          orderLine(outcome.order),
          joined([
            outcome.keeps === null ? null : pmCopy.keepsVersion(outcome.keeps),
            due ?? dueDay(outcome.order),
          ]),
        ].join("\n"),
      };
    case "not_allowed":
      return {
        kind: "message",
        text:
          outcome.keeps === null
            ? pmCopy.notAllowedKeeps(orderName(outcome.order))
            : pmCopy.notAllowedKeepsVersion(
                orderName(outcome.order),
                outcome.keeps,
              ),
      };
  }
}

/**
 * Why `Update work order` did nothing, with the version the order really
 * has now (`now`: the PM's open order after the refusal, if any).
 */
export function applyRefusalText(
  refusal: PmApplyRefusal | "unreachable" | "failed",
  asked: PmAnyOpenOrder,
  now: Pick<PmAnyOpenOrder, "id" | "code" | "version"> | null,
): string {
  const reason =
    refusal === "started"
      ? pmCopy.applyRefused.started(orderName(asked))
      : refusal === "order_changed"
        ? pmCopy.applyRefused.order_changed
        : refusal === "pm_changed"
          ? pmCopy.applyRefused.pm_changed
          : refusal === "not_allowed"
            ? pmCopy.applyRefused.not_allowed
            : refusal === "unreachable"
              ? pmCopy.applyRefused.unreachable
              : pmCopy.applyRefused.failed;
  const same = now && now.id === asked.id ? now : null;
  if (!same || same.version === null) return reason;
  return [reason, pmCopy.orderHasVersion(orderName(same), same.version)].join(
    "\n",
  );
}

/** How a REST read ended, for `remoteView`; a signed-out answer is the shell's. */
export function readStatus(
  answer:
    | { kind: "ok" }
    | { kind: "refused"; error: { error: string } }
    | {
        kind: "unreachable";
      },
): RemoteStatus | "signed_out" {
  if (answer.kind === "ok") return "ok";
  if (answer.kind === "unreachable") return "failed";
  switch (answer.error.error) {
    case "not_found":
    case "role_refused":
      return "gone";
    case "signed_out":
    case "session_ended":
      return "signed_out";
    default:
      return "failed";
  }
}
