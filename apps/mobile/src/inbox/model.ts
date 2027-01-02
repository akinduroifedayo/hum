import { t } from "@hum/i18n/mobile";
import { recordText } from "@hum/i18n/session";
import {
  type AcceptEffect,
  acceptEffect,
  type ConflictDetail,
  can,
  correctionFor,
  type FieldReview,
  fieldReviewsOf,
  isApprovalHold,
  isNoteEffect,
  type Keep,
  type LateReason,
  linkableWork,
  MAX_CHECKLIST_NOTE,
  type MovementReviewDecision,
  type WordsBy as Program,
  parseConflictCommand,
  parseConflictRow,
  parseReviewRow,
  pendingStockReview,
  type ReviewDetail,
  type ReviewMarker,
  type ReviewRow,
  type Role,
  recheckReview,
  type TemporaryFixCodes,
  temporaryFixShownOn,
  UNDO_MS,
  type WasNow,
  WORK_ORDER_ENTRY_TABLES,
  wasNowOf,
  wordsByOf,
} from "@hum/session";
import type { Json } from "@hum/sync";
import type {
  DeviceStore,
  FollowUpRecovery,
  OutboxState,
  RefusedChange,
} from "@hum/sync/device";
import {
  type MovementBalanceReview,
  movementBalanceReview,
} from "../parts/part-issue-review.ts";
import { decidedFirst, quotedTitle, raisedOrders } from "../requests/model.ts";
import { confirmedReadings, readingInputOf } from "../work-orders/checklist.ts";
import { enteredLines } from "./entered.ts";

/** What the Inbox needs of the phone's sync store. */
export type InboxStore = Pick<
  DeviceStore,
  | "records"
  | "record"
  | "confirmedRecords"
  | "outbox"
  | "notApplied"
  | "recoveries"
  | "followUpMovedTo"
>;

export interface RecordRef {
  step?: string;
  inspection?: ReturnType<typeof recheckReview>;
  commentId?: string;
  table: string;
  id: string;
  code: string | null;
  name: string;
  /** The program whose words the name is. */
  by?: Program | undefined;
}

/** A choice saved on this phone that Hum hasn't settled yet. */
export interface Choice {
  change_id: string;
  conflict_id: string;
  keep: Keep;
  value: unknown;
  state: OutboxState;
  /** When the person chose, by this phone's clock. */
  made_at: string;
}

export type InboxItem =
  | {
      kind: "clash";
      id: string;
      conflict: ConflictDetail;
      record: RecordRef;
      /** Hum's value now, as this phone last pulled it, and its field version. */
      now: { value: unknown; version: number };
      choice: Choice | null;
    }
  | {
      kind: "not_applied";
      id: string;
      refusal: RefusedChange;
      record: RecordRef | null;
      /** A refused triage decision (#168): who decided the request first. */
      decided?: { state: string; by: string | null } | null;
      movementBalance?: MovementBalanceReview;
      /** What was recorded on a refused follow-up, and where it can go (#1701). */
      move?: FollowUpMove;
      /** The one job all of it moved to, while this phone holds that job. */
      movedTo?: string;
      /** What was entered, in readable words, where its fields aren't. */
      lines?: WasNow[];
    }
  | {
      kind: "settled_first";
      id: string;
      attempt: RefusedChange;
      conflict: ConflictDetail | null;
      record: RecordRef | null;
    };

/** A late entry decision made on this phone (#77), until Hum makes it final. */
export interface Decision {
  change_id: string;
  review_id: string;
  kind: "accept" | "reject";
  /** A reject's reason, as sent. */
  reason: string | null;
  state: OutboxState;
  /** When the person decided, by this phone's clock. */
  made_at: string;
}

export interface LateItem {
  id: string;
  entry: ReviewDetail;
  /** The record as this phone holds it; null for a new record not in Hum. */
  record: RecordRef | null;
  /** The codes of the jobs an entry about a temporary fix names, when this phone may open them. */
  fixCodes?: TemporaryFixCodes;
  proposed?: string;
  /** The record's state and version now, as this phone last pulled it. */
  now: {
    state: string | null;
    assetRetired?: boolean;
    version: number;
    fields?: Record<string, unknown>;
  };
  decision: Decision | null;
}

export interface Inbox {
  unassigned?: RecordRef[];
  documentNotes?: readonly {
    noteId: string;
    note: string;
    versionNumber: number;
    refusal: { reason: string } | null;
  }[];
  items: InboxItem[];
  needsReview: number;
  review: LateItem[];
  /** This person's own late entries: open ones, and ones decided this week. */
  sent: LateItem[];
  /**
   * The person may not settle clashes here (a Viewer): the Inbox holds only
   * their own not applied changes, each with Discard only.
   */
  discardOnly: boolean;
}

export const SENT_SHOWN_MS = 7 * 24 * 60 * 60 * 1000;

/** The program a request's text or a work order's title still quotes (#1475). */
function programOf(
  store: InboxStore,
  table: string,
  data: Record<string, unknown>,
  id: string,
  siteId: string,
): Program | undefined {
  if (table === "request") return wordsByOf(data.raised_by);
  return table === "work_order" && typeof data.title === "string"
    ? (quotedTitle(raisedOrders(store, siteId).get(id), data.title).title_by ??
        wordsByOf(data.title_by))
    : undefined;
}

function recordRef(
  store: InboxStore,
  table: string,
  id: string,
): RecordRef | null {
  const record = store.record(table, id);
  if (!record) return null;
  const by = programOf(store, table, record.data, id, record.site_id);
  return {
    table,
    id,
    ...(by && { by }),
    code: typeof record.data.code === "string" ? record.data.code : null,
    name:
      typeof record.data.name === "string"
        ? recordText(record.data.name_message_key, record.data.name)
        : typeof record.data.title === "string"
          ? record.data.title
          : table === "request" && typeof record.data.description === "string"
            ? record.data.description
            : "",
  };
}

/** Where entries of a refused follow-up can go, and which go together. */
export interface FollowUpMove {
  /** What one press moves, as recorded. */
  entries: RefusedChange[];
  /** Jobs that answer the step and this phone holds; a cancelled one only when there is no other. */
  destinations: (RecordRef & { locked: "closed" | "cancelled" | null })[];
  /**
   * Set when a reason, not other work, answered the step: the person chooses
   * a job from `jobsToChoose` (Ife, 2026-12-30). It never answers the step.
   */
  choose: ChooseFrom | null;
}

/** The refused follow-up whose entries go to a job the person chooses. */
export type ChooseFrom = Pick<
  FollowUpRecovery,
  "order_id" | "site_id" | "source_id" | "step_id"
>;

/**
 * The jobs a person can choose for what was recorded on a refused follow-up:
 * those a finding can be linked to, in the same order, without the inspection
 * and the follow-up itself. `orders` are what this phone holds at the site.
 */
export function jobsToChoose<
  W extends Parameters<typeof linkableWork>[0][number],
>(
  store: Pick<InboxStore, "record">,
  orders: readonly W[],
  { order_id, site_id, source_id, step_id }: ChooseFrom,
): W[] {
  const inspection = source_id ? store.record("work_order", source_id) : null;
  // On a route the step is about its checkpoint's asset.
  const checkpoint = store.record("checklist_step", step_id)?.data
    .checkpoint_id;
  const asset =
    (typeof checkpoint === "string"
      ? store.record("work_order_checkpoint", checkpoint)?.data.asset_id
      : null) ?? inspection?.data.asset_id;
  return linkableWork(
    orders,
    {
      id: source_id ?? "",
      site_id,
      location_id: String(inspection?.data.location_id ?? ""),
    },
    typeof asset === "string" ? asset : null,
  ).filter((w) => w.id !== order_id);
}

/**
 * The jobs that answer a refused follow-up's step, for its entries to move
 * to: the one Hum named and any other this phone has pulled for the step, so
 * a person who lost and regained access, or whose job was cancelled and
 * raised again, still finds one. Only a job this phone holds shows, so
 * nothing unreadable is named. A cancelled one shows only where work answered
 * the step first: beside a reason, it was cancelled before.
 */
function destinationsOf(
  store: InboxStore,
  recovery: FollowUpRecovery,
): FollowUpMove["destinations"] {
  const ids = new Set<string>();
  if (recovery.accepted_id) ids.add(recovery.accepted_id);
  for (const { id, data } of store.records("work_order"))
    if (data.follow_up_step_id === recovery.step_id) ids.add(id);
  for (const { data, version } of store.records("checklist_finding_response"))
    if (
      version > 0 &&
      data.step_id === recovery.step_id &&
      typeof data.linked_work_order_id === "string"
    )
      ids.add(data.linked_work_order_id);
  ids.delete(recovery.order_id);
  const found = [...ids].flatMap((id) => {
    const record = store.record("work_order", id);
    const ref = recordRef(store, "work_order", id);
    if (!record || !ref || record.version === 0 || record.data.deleted_at)
      return [];
    const { status, created_at } = record.data;
    const locked =
      status === "closed" || status === "cancelled"
        ? (status as "closed" | "cancelled")
        : null;
    return [{ ref: { ...ref, locked }, at: String(created_at ?? "") }];
  });
  const live = found.filter(({ ref }) => ref.locked !== "cancelled");
  return (live.length > 0 || recovery.answer === "decided" ? live : found)
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ ref }) => ref);
}

/** The entries that can't stand apart: a comment with its photos and edits, a cost with its receipt. */
function together(
  entries: readonly RefusedChange[],
  { change }: RefusedChange,
): RefusedChange[] {
  const named = new Set(Object.values(change.fields));
  return entries.filter(
    ({ change: other }) =>
      other.change_id === change.change_id ||
      named.has(other.record_id) ||
      Object.values(other.fields).includes(change.record_id),
  );
}

function followUpMove(
  store: InboxStore,
  recoveries: readonly FollowUpRecovery[],
  refusal: RefusedChange,
): FollowUpMove | undefined {
  const { change } = refusal;
  for (const recovery of recoveries) {
    const entries =
      change.table === "work_order" && change.record_id === recovery.order_id
        ? change.op === "create"
          ? recovery.entries
          : []
        : recovery.entries.some((e) => e.change.change_id === change.change_id)
          ? together(recovery.entries, refusal)
          : [];
    if (entries.length === 0) continue;
    const destinations = destinationsOf(store, recovery);
    const { answer, order_id, site_id, source_id, step_id } = recovery;
    return {
      entries,
      destinations,
      choose:
        answer === "decided" && destinations.length === 0
          ? { order_id, site_id, source_id, step_id }
          : null,
    };
  }
  return undefined;
}

/** Where everything recorded on a refused follow-up went, if this phone may name it. */
function movedToOf(
  store: InboxStore,
  { table, record_id }: RefusedChange["change"],
): string | null {
  if (table !== "work_order") return null;
  const id = store.followUpMovedTo(record_id);
  const job = id ? store.record("work_order", id) : undefined;
  return typeof job?.data.code === "string" && !job.data.deleted_at
    ? job.data.code
    : null;
}

function entryOrderId(
  table: string,
  id: string,
  fields?: Record<string, unknown>,
): string | null {
  if (table === "work_order" || table === "work_order_closeout") return id;
  if (table === "media" && fields?.comment_id) return null;
  if (table === "temporary_fix_record")
    return fields ? temporaryFixShownOn(fields) : null;
  return (WORK_ORDER_ENTRY_TABLES.includes(table) ||
    table === "checklist_finding_response" ||
    table === "checklist_finding_recheck" ||
    table === "part_movement") &&
    typeof fields?.work_order_id === "string"
    ? fields.work_order_id
    : null;
}

/** A work order this phone holds that wasn't removed since, by its id as sent. */
function openJob(store: Pick<InboxStore, "record">, id: unknown) {
  const job =
    typeof id === "string"
      ? store.record("work_order", id.toLowerCase())
      : null;
  return job && !job.data.deleted_at ? job : undefined;
}

function reviewCodesOf(
  store: Pick<InboxStore, "record">,
  { table_name, fields, site_id }: ReviewDetail,
): Pick<LateItem, "fixCodes" | "proposed"> {
  if (table_name === "checklist_finding_response" && fields.kind === "link") {
    const job = openJob(store, fields.linked_work_order_id);
    return job &&
      job.site_id === site_id &&
      !job.data.undone_at &&
      typeof job.data.code === "string"
      ? { proposed: job.data.code }
      : {};
  }
  return table_name === "temporary_fix_record"
    ? {
        fixCodes: {
          fix: openJob(store, fields.work_order_id)?.data.code,
          answering: openJob(store, temporaryFixShownOn(fields))?.data.code,
        },
      }
    : {};
}

/** Entries belonging to a work order link back to that work order. */
function entryRecord(
  store: InboxStore,
  table: string,
  id: string,
  fields: Record<string, unknown>,
  proposed?: string,
): RecordRef | null {
  if (
    table === "comment" ||
    table === "comment_version" ||
    (table === "media" && fields.comment_id)
  ) {
    const comment =
      table === "comment_version" && typeof fields.comment_id === "string"
        ? (store.record("comment", fields.comment_id)?.data ?? fields)
        : fields;
    for (const parent of ["work_order", "request", "asset"] as const) {
      const key = comment[`${parent}_id`];
      if (typeof key === "string") return recordRef(store, parent, key);
    }
  }
  // A stop is named by its machine: its work order may be one nobody may see.
  if (table === "asset_downtime") {
    const asset =
      fields.asset_id ?? store.record("asset_downtime", id)?.data.asset_id;
    return typeof asset === "string" ? recordRef(store, "asset", asset) : null;
  }
  // A statement about a temporary fix is on a job, or on nothing to open.
  if (table === "temporary_fix_record") {
    const job = temporaryFixShownOn(fields);
    return job && openJob(store, job)
      ? recordRef(store, "work_order", job)
      : null;
  }
  const orderId = entryOrderId(table, id, fields);
  if (
    orderId &&
    (table === "checklist_finding_recheck" ||
      table === "checklist_finding_response") &&
    typeof fields.result_id === "string"
  ) {
    const record = recordRef(store, "work_order", orderId);
    const result = store.record("checklist_result", fields.result_id);
    if (!record || !result || result.data.work_order_id !== orderId)
      return record;
    const steps = store
      .records("checklist_step")
      .filter((s) => s.data.work_order_id === orderId && !s.data.deleted_at)
      .sort(
        (a, b) =>
          Number(a.data.position) - Number(b.data.position) ||
          a.id.localeCompare(b.id),
      );
    const index = steps.findIndex((s) => s.id === result.data.step_id);
    const step = steps[index];
    if (!step) return record;
    const truth = confirmedReadings(store, step.site_id, step.id)[0]?.finding;
    const settlement = truth?.rechecks.find((r) => r.id === truth.settled_by);
    const current = settlement ?? truth?.rechecks.at(-1);
    const repair = truth?.work_order_id
      ? store
          .confirmedRecords("work_order")
          .find((r) => r.id === truth.work_order_id)?.data
      : undefined;
    return {
      ...record,
      step: step.id,
      inspection: recheckReview(fields, {
        step: step.id,
        number: index + 1,
        title: step.data.title,
        first: result.data.reading,
        firstAt: result.data.recorded_at,
        firstBy: result.data.recorded_by_name,
        unit: step.data.reading_unit,
        repair: repair?.code,
        status: repair?.status,
        settled_kind: settlement?.kind,
        proposed,
        current: current?.reason ?? current?.reading,
        by: current?.recorded_by_name,
        at: current?.recorded_at,
      }),
    };
  }
  return orderId
    ? recordRef(store, "work_order", orderId)
    : recordRef(store, table, id);
}

/** What a clash is on: a clash in a work order's entry, its close-out too, is on that work order. */
const clashRecord = (
  store: InboxStore,
  {
    table_name: table,
    record_id: id,
  }: { table_name: string; record_id: string },
) => entryRecord(store, table, id, store.record(table, id)?.data ?? {});

/**
 * This phone's recent choices, by the change that carried each: when it was
 * made. Hum's settled conflict names that change, so a choice keeps its Undo
 * after the sync drops it from the outbox. One per open store.
 */
export type RecentChoices = Map<string, string>;

/** Notes a choice just made, and forgets those past their Undo time. */
export function rememberChoice(
  recent: RecentChoices,
  changeId: string,
  now: number,
): void {
  for (const [id, at] of recent)
    if (now - Date.parse(at) >= UNDO_MS) recent.delete(id);
  recent.set(changeId, new Date(now).toISOString());
}

function choices(store: InboxStore): {
  chosen: Map<string, Choice>;
  undone: Set<string>;
} {
  const latest = new Map<string, Choice | null>();
  const undone = new Set<string>();
  for (const { change, state, receipt } of store.outbox()) {
    if (change.table !== "sync_conflict" || change.op !== "command") continue;
    if (receipt?.outcome === "refused" || receipt?.outcome === "late") continue;
    const command = parseConflictCommand(change.fields);
    if (command?.kind === "settle")
      latest.set(change.record_id, {
        change_id: change.change_id,
        conflict_id: change.record_id,
        keep: command.keep,
        value: command.value,
        state,
        made_at: change.made_at,
      });
    else if (command?.kind === "undo") {
      latest.set(change.record_id, null);
      undone.add(command.change_id);
    }
  }
  return {
    chosen: new Map(
      [...latest].filter((e): e is [string, Choice] => e[1] !== null),
    ),
    undone,
  };
}

/**
 * The choice shown on a conflict Hum settled with this phone's choice: that
 * choice, a later one, or none while an undo waits to open it again.
 * Undefined when another person or device chose, or this phone forgot it.
 */
function settledHere(
  conflict: ConflictDetail,
  { chosen, undone }: ReturnType<typeof choices>,
  recent: ReadonlyMap<string, string>,
): Choice | null | undefined {
  const by = conflict.resolved_change_id;
  if (!by || !conflict.resolution) return undefined;
  const latest = chosen.get(conflict.id);
  if (latest?.change_id === by || undone.has(by)) return latest ?? null;
  const madeAt = recent.get(by);
  return madeAt === undefined
    ? undefined
    : {
        change_id: by,
        conflict_id: conflict.id,
        keep: conflict.resolution,
        value: conflict.resolved_value,
        state: "sent",
        made_at: madeAt,
      };
}

/**
 * Each late entry's decision on this phone, unless it was refused or an
 * undo took it back, and the decisions an undo waiting on this phone takes
 * back.
 */
function decisions(store: InboxStore): {
  pending: Map<string, Decision>;
  undone: Set<string>;
} {
  const pending = new Map<string, Decision>();
  const undone = new Set<string>();
  for (const { change, state, receipt } of store.outbox()) {
    if (change.table !== "sync_conflict" || change.op !== "command") continue;
    if (receipt?.outcome === "refused") continue;
    const command = parseConflictCommand(change.fields);
    if (command?.kind === "accept" || command?.kind === "reject")
      pending.set(change.record_id, {
        change_id: change.change_id,
        review_id: change.record_id,
        kind: command.kind,
        reason: command.kind === "reject" ? command.reason : null,
        state,
        made_at: change.made_at,
      });
    else if (command?.kind === "undo") {
      undone.add(command.change_id);
      if (pending.get(change.record_id)?.change_id === command.change_id)
        pending.delete(change.record_id);
    }
  }
  return { pending, undone };
}

/**
 * The decision a reviewer sees on an entry Hum holds as decided: this
 * phone's own, kept while its Undo shows even after the sync drops it from
 * the outbox; null while an undo waits to open it again. Undefined when
 * someone else decided it, Hum made it final, or this phone forgot it.
 */
function decidedHere(
  entry: ReviewDetail,
  { pending, undone }: ReturnType<typeof decisions>,
  recent: ReadonlyMap<string, string>,
): Decision | null | undefined {
  const by = entry.resolved_change_id;
  if (!entry.pending || !by || !entry.resolution) return undefined;
  if (undone.has(by)) return null;
  const local = pending.get(entry.id);
  if (local?.change_id === by) return local;
  const madeAt = recent.get(by);
  return madeAt === undefined
    ? undefined
    : {
        change_id: by,
        review_id: entry.id,
        kind: entry.resolution === "rejected" ? "reject" : "accept",
        reason: entry.reject_reason,
        state: "sent",
        made_at: madeAt,
      };
}

function lateItems(
  store: InboxStore,
  siteId: string,
  personId: string,
  reviewer: boolean,
  now: number,
  recent: ReadonlyMap<string, string>,
): Pick<Inbox, "review" | "sent"> {
  const local = decisions(store);
  const review: LateItem[] = [];
  const sent: LateItem[] = [];
  for (const row of store.records("sync_conflict")) {
    const entry = parseReviewRow(row.data);
    if (!entry?.detail || entry.site_id !== siteId) continue;
    const target = store.record(entry.table_name, entry.record_id);
    const fields =
      entry.table_name === "part_movement"
        ? { ...entry.fields, ...target?.data }
        : entry.fields;
    const partId = entry.table_name === "part_movement" ? fields.part_id : null;
    const part =
      typeof partId === "string" ? store.record("part", partId) : undefined;
    const orderId = entryOrderId(entry.table_name, entry.record_id, fields);
    const order = !orderId
      ? undefined
      : entry.table_name === "temporary_fix_record"
        ? openJob(store, orderId)
        : store.record("work_order", orderId);
    const assetId =
      entry.table_name === "part_movement"
        ? (target?.data.asset_id ?? order?.data.asset_id)
        : entry.table_name === "asset_downtime"
          ? (target?.data.asset_id ?? fields.asset_id)
          : order?.data.asset_id;
    const asset =
      typeof assetId === "string" ? store.record("asset", assetId) : undefined;
    const decision =
      entry.status === "open"
        ? (local.pending.get(entry.id) ?? null)
        : decidedHere(entry, local, recent);
    const codes = reviewCodesOf(store, entry);
    const item: LateItem = {
      id: entry.id,
      entry,
      record: entryRecord(
        store,
        entry.table_name,
        entry.record_id,
        fields,
        codes.proposed,
      ),
      ...codes,
      now: {
        state:
          typeof order?.data.status === "string"
            ? order.data.status
            : typeof target?.data.state === "string"
              ? target.data.state
              : typeof target?.data.status === "string"
                ? target.data.status
                : null,
        ...(asset?.data.state === "retired" ? { assetRetired: true } : {}),
        version: target?.version ?? 0,
        ...(target
          ? {
              fields: part
                ? { ...target.data, part_name: part.data.name }
                : target.data,
            }
          : {}),
      },
      decision: decision ?? null,
    };
    if (reviewer && decision !== undefined) review.push(item);
    if (
      entry.client_person_id === personId &&
      (entry.status === "open" ||
        now - Date.parse(entry.resolved_at ?? "") < SENT_SHOWN_MS)
    )
      sent.push(item);
  }
  const oldest = (a: LateItem, b: LateItem) =>
    a.entry.client_received_at.localeCompare(b.entry.client_received_at);
  return { review: review.sort(oldest), sent: sent.sort(oldest) };
}

/** What a late entry changed, as its row, its sheet and its record show it. */
export function comparisonOf({
  entry,
  fixCodes,
  proposed,
}: Pick<LateItem, "entry" | "fixCodes" | "proposed">): WasNow[] {
  return wasNowOf(entry, { ...fixCodes, proposed });
}

export function acceptEffectOf(item: LateItem): AcceptEffect {
  return acceptEffect(item.entry, item.now.state, item.now.assetRetired);
}

export function acceptsAsNote(item: LateItem): boolean {
  return isNoteEffect(acceptEffectOf(item));
}

/**
 * What a decision does, for its collapsed row: kept as a note, applied,
 * or rejected with its reason. Hum's own word wins once it has decided.
 */
export function decisionEffect(
  item: LateItem,
  decision: Decision,
): { kind: "note" | "accept" } | { kind: "reject"; reason: string } {
  if (decision.kind === "reject")
    return { kind: "reject", reason: decision.reason ?? "" };
  if (item.entry.resolution === "noted") return { kind: "note" };
  if (item.entry.resolution === "accepted") return { kind: "accept" };
  return { kind: acceptsAsNote(item) ? "note" : "accept" };
}

/** A decided entry stays in the review queue while its Undo shows, or while it waits for Hum. */
export function lateShownAt(item: LateItem, now: number): boolean {
  return (
    item.entry.status === "open" ||
    item.decision === null ||
    mayUndo(item.decision, now)
  );
}

export function decisionFields(
  item: LateItem,
  decision: MovementReviewDecision,
): Record<string, Json> {
  return decision.kind === "accept"
    ? { kind: "accept", seen: item.now.version }
    : {
        kind: "reject",
        reason: decision.reason.trim(),
        ...(decision.recharge && { recharge: decision.recharge }),
      };
}

/** Show the record's own entries and entries belonging to its work order. */
function onRecord(
  store: Pick<InboxStore, "record">,
  entry: ReviewMarker & { fields?: Record<string, unknown> },
  table: string,
  id: string,
): boolean {
  if (entry.table_name === table && entry.record_id === id) return true;
  if (table !== "work_order") return false;
  const movement =
    entry.table_name === "part_movement"
      ? store.record("part_movement", entry.record_id)
      : undefined;
  return (
    entryOrderId(
      entry.table_name,
      entry.record_id,
      movement?.data ?? entry.fields,
    ) === id
  );
}

/** One open late entry as its record shows it (#153). */
export interface LateCard {
  id: string;
  why: LateReason;
  name: string | null;
  /** The device's time, never later than Hum's receipt (Foundation rule 13). */
  made: { at: string; clockAhead: boolean };
  received: string;
  rows: WasNow[];
}

function lateCardRows(
  store: Pick<InboxStore, "record">,
  entry: ReviewDetail,
): WasNow[] {
  if (entry.table_name !== "part_movement")
    return comparisonOf({ entry, ...reviewCodesOf(store, entry) });
  const movement = pendingStockReview({
    ...entry.fields,
    ...store.record("part_movement", entry.record_id)?.data,
  });
  return movement
    ? [{ field: movement.movement, was: null, now: movement.quantity }]
    : [];
}

export function lateOf(
  store: Pick<InboxStore, "record" | "records">,
  inbox: Inbox,
  table: string,
  id: string,
): {
  open: number;
  itemId: string | null;
  rejected: string | null;
  cards: LateCard[];
  held: number;
} | null {
  const open = store
    .records("sync_conflict")
    .map((r) => parseReviewRow(r.data))
    .filter(
      (e): e is ReviewRow =>
        e !== null && e.status === "open" && onRecord(store, e, table, id),
    );
  const decidable = inbox.review.find(
    (i) => onRecord(store, i.entry, table, id) && !i.decision,
  );
  const rejected = inbox.sent
    .filter(
      (i) =>
        onRecord(store, i.entry, table, id) &&
        i.entry.resolution === "rejected" &&
        !i.entry.pending,
    )
    .at(-1);
  if (open.length === 0 && !rejected) return null;
  return {
    open: open.length,
    itemId: decidable?.id ?? null,
    rejected: rejected?.entry.reject_reason ?? null,
    cards: open.flatMap((entry) =>
      entry.detail
        ? [
            {
              id: entry.id,
              why: entry.late_reason,
              name: entry.client_name,
              made: madeAt(entry.client_made_at, entry.client_received_at),
              received: entry.client_received_at,
              rows: lateCardRows(store, entry),
            },
          ]
        : [],
    ),
    held: open.filter((entry) => entry.detail && isApprovalHold(entry)).length,
  };
}

/**
 * Whether these roles get a Conflict Inbox at all: anyone who may settle a
 * clash, or a Viewer for their own not applied changes (#259). Requesters
 * have none, not even the tab: their refused changes show on the request
 * (Settings rule 14).
 */
export const hasInbox = (held: readonly Role[]): boolean =>
  held.some((r) => can(r, "settleOwnConflict")) || held.includes("Viewer");

/**
 * The Conflict Inbox on this phone for one site (Foundation rule 14).
 * Requesters have none. Viewers see only their own not applied changes, to
 * discard (WO rule 21, #259). Clashes are the conflict rows this person may see in full
 * (their own, or everyone's for a Supervisor, Manager or Admin); not applied
 * items are this phone's own refused changes.
 * A clash or late entry Hum settled with one of `recent` stays, so its
 * Undo can show.
 */
export function inboxOf(
  store: InboxStore,
  siteId: string,
  held: readonly Role[],
  recent: ReadonlyMap<string, string> = new Map(),
  personId = "",
  now = Date.now(),
): Inbox {
  const maySettle = held.some((r) => can(r, "settleOwnConflict"));
  if (!hasInbox(held))
    return {
      items: [],
      needsReview: 0,
      review: [],
      sent: lateItems(store, siteId, personId, false, now, recent).sent,
      discardOnly: false,
    };
  const local = choices(store);
  const items: InboxItem[] = [];
  for (const record of maySettle ? store.records("sync_conflict") : []) {
    const conflict = parseConflictRow(record.data);
    if (!conflict?.detail || conflict.site_id !== siteId) continue;
    const choice =
      conflict.status === "open"
        ? (local.chosen.get(conflict.id) ?? null)
        : settledHere(conflict, local, recent);
    if (choice === undefined) continue;
    const target = store.record(conflict.table_name, conflict.record_id);
    const ref = clashRecord(store, conflict);
    if (!target || !ref) continue;
    items.push({
      kind: "clash",
      id: conflict.id,
      conflict,
      record: ref,
      now: {
        value: target.data[conflict.field] ?? null,
        version: target.field_versions[conflict.field] ?? 0,
      },
      choice,
    });
  }
  const recoveries = store.recoveries();
  for (const refusal of store.notApplied()) {
    const { change } = refusal;
    if (change.site_id !== siteId) continue;
    const move = followUpMove(store, recoveries, refusal);
    // A refused comment shows in its thread. One on a refused follow-up has
    // no page to show on once that is discarded.
    // Its edits and photos go with it.
    if (
      (change.table === "comment" && !move) ||
      change.table === "comment_version" ||
      (change.table === "media" &&
        move?.entries.some((e) => e.change.table === "comment"))
    )
      continue;
    if (
      change.table === "sync_conflict" &&
      refusal.reason === "settled_first"
    ) {
      if (!maySettle) continue;
      const row = store.record("sync_conflict", change.record_id);
      const conflict = row ? parseConflictRow(row.data) : null;
      items.push({
        kind: "settled_first",
        id: change.change_id,
        attempt: refusal,
        conflict: conflict?.detail ? conflict : null,
        record: conflict ? clashRecord(store, conflict) : null,
      });
      continue;
    }
    const conflict =
      change.table === "sync_conflict"
        ? parseConflictRow(
            store.record("sync_conflict", change.record_id)?.data,
          )
        : null;
    const movementBalance = movementBalanceReview(store, refusal);
    const movedTo = move ? null : movedToOf(store, change);
    const lines = enteredLines(store, change);
    items.push({
      kind: "not_applied",
      id: change.change_id,
      refusal,
      ...(movementBalance && { movementBalance }),
      ...(move && { move }),
      ...(movedTo && { movedTo }),
      ...(lines && { lines }),
      record: conflict
        ? clashRecord(store, conflict)
        : entryRecord(store, change.table, change.record_id, change.fields),
      ...(change.table === "request"
        ? { decided: decidedFirst(store, refusal) }
        : {}),
    });
  }
  if (!maySettle)
    return {
      items,
      needsReview: items.length,
      review: [],
      sent: [],
      discardOnly: true,
    };
  const late = lateItems(
    store,
    siteId,
    personId,
    held.some((r) => can(r, "settleAnyConflict")),
    now,
    recent,
  );
  return {
    items,
    needsReview:
      items.filter(
        (i) =>
          (i.kind === "clash" && i.choice === null) || i.kind === "not_applied",
      ).length + late.review.filter((i) => i.decision === null).length,
    ...late,
    discardOnly: false,
  };
}

/** The changes Discard drops: a comment's edits and photos go with it. */
export function discardedWith({
  refusal: { change },
  move,
}: Extract<InboxItem, { kind: "not_applied" }>): string[] {
  return change.table === "comment" && move
    ? move.entries.map((e) => e.change.change_id)
    : [change.change_id];
}

const LINED = new Set([
  "work_order_time",
  "media",
  "comment",
  "comment_version",
  "asset_downtime",
  "part_movement",
]);

/** What was recorded, in the Review queue's words, never as ids or digests. */
export function recordedLines(entries: readonly RefusedChange[]): WasNow[] {
  return entries.flatMap(({ change: { table, op, fields } }) =>
    LINED.has(table)
      ? wasNowOf({
          table_name: table,
          op: op === "update" ? op : "create",
          fields,
          late_was: null,
        })
      : table === "work_order_other_cost"
        ? [
            {
              field: String(fields.description ?? ""),
              was: null,
              now: fields.amount ?? null,
            },
          ]
        : table === "serial_spare_action" ||
            table === "serial_spare_repair_cycle"
          ? [
              {
                field: t("mobile.inbox.entered.spare"),
                was: null,
                now:
                  table === "serial_spare_action"
                    ? t("mobile.inbox.entered.spareChanged")
                    : t("mobile.inbox.entered.spareRepaired"),
              },
            ]
          : [],
  );
}

/** What a not applied item offers (DESIGN.md, Work sheet, not applied). */
export type NotAppliedChoices =
  | { correct: true; fields: string[] }
  | { correct: false };

/**
 * A value that wasn't valid can be corrected and resent: the fields the
 * person entered that the Inbox can edit as text. Anything else (a field
 * they may not change, a record that's gone, a refused command or choice,
 * or an Inbox that is discard only) can only be discarded.
 */
export function notAppliedChoices(
  refusal: RefusedChange,
  mayCorrect = true,
): NotAppliedChoices {
  const { change } = refusal;
  if (
    !mayCorrect ||
    refusal.reason !== "invalid" ||
    (change.op !== "create" && change.op !== "update")
  )
    return { correct: false };
  // Of a close-out, only a failed component is corrected here (#1725).
  if (change.table === "work_order_closeout")
    return refusal.detail === "work_order_closeout_entry_invalid" &&
      change.fields.component
      ? { correct: true, fields: ["component"] }
      : { correct: false };
  // A checkpoint is done or skipped again on its work order (#522).
  if (
    change.table === "checkpoint_result" ||
    change.table === "checklist_finding_recheck"
  )
    return { correct: false };
  // A step has its job already, or its finding its answer (#1701).
  if (
    change.table === "checklist_finding_response" ||
    refusal.detail === "checklist_finding_linked" ||
    refusal.detail === "checklist_finding_decided"
  )
    return { correct: false };
  if (change.table === "checklist_result") {
    if (refusal.detail !== "checklist_result_invalid")
      return { correct: false };
    const field =
      typeof change.fields.note === "string"
        ? "note"
        : typeof change.fields.reading === "number"
          ? "reading"
          : null;
    return field ? { correct: true, fields: [field] } : { correct: false };
  }
  const fields = Object.keys(change.fields).filter((f) => {
    const kind = correctionFor(change.table, f);
    return kind === "text" || kind === "date";
  });
  return fields.length > 0 ? { correct: true, fields } : { correct: false };
}

export function correctedChecklistValue(
  field: string,
  typed: string,
): { value: Json } | null {
  if (field === "reading") {
    const reading = readingInputOf(typed);
    return reading.ok ? { value: reading.reading } : null;
  }
  const text = typed.trim();
  return field === "note" &&
    text.length > 0 &&
    text.length <= MAX_CHECKLIST_NOTE
    ? { value: text }
    : null;
}

/**
 * The time a device says it made a change, honestly: never later than when
 * Hum received it (Foundation rule 13).
 */
export function madeAt(
  made: string | null,
  received: string,
): { at: string; clockAhead: boolean } {
  if (!made || Number.isNaN(Date.parse(made)))
    return { at: received, clockAhead: false };
  return Date.parse(made) > Date.parse(received)
    ? { at: received, clockAhead: true }
    : { at: made, clockAhead: false };
}

/** Undo shows for 10 seconds after a choice or decision, and while one made offline waits to send. */
export function mayUndo(
  choice: Pick<Choice, "state" | "made_at">,
  now: number,
): boolean {
  return (
    choice.state === "saved_on_device" ||
    choice.state === "queued" ||
    now - Date.parse(choice.made_at) < UNDO_MS
  );
}

/** A clash Hum settled shows while its Undo does, or while an undo opens it again. */
export function shownAt(item: InboxItem, now: number): boolean {
  return (
    item.kind !== "clash" ||
    item.conflict.status === "open" ||
    item.choice === null ||
    mayUndo(item.choice, now)
  );
}

/** The command a choice sends: what it keeps, and the version of Hum's value the person saw. */
export function settleFields(
  item: Extract<InboxItem, { kind: "clash" }>,
  keep: Keep,
  value?: Json,
): Record<string, Json> {
  return keep === "corrected"
    ? { kind: "settle", keep, value: value ?? null, seen: item.now.version }
    : { kind: "settle", keep, seen: item.now.version };
}

/**
 * What a record page shows while it needs review (DESIGN.md, On a record):
 * the fields with an open clash, which anyone who reads the record sees,
 * and the Inbox item this person may settle, if any. Null when nothing is
 * waiting on it.
 */
export function reviewOf(
  store: Pick<InboxStore, "records">,
  inbox: Inbox,
  table: string,
  id: string,
): { fields: string[]; itemId: string | null } | null {
  const fields = store
    .records("sync_conflict")
    .map((r) => parseConflictRow(r.data))
    .filter(
      (c) =>
        c !== null &&
        c.status === "open" &&
        c.table_name === table &&
        c.record_id === id,
    )
    .map((c) => c?.field ?? "");
  const waiting = inbox.items.filter(
    (i) =>
      i.record?.table === table &&
      i.record.id === id &&
      ((i.kind === "clash" && i.choice === null) || i.kind === "not_applied"),
  );
  // One that can be corrected leads: what was refused after it needed it.
  const item =
    waiting.find(
      (i) =>
        i.kind === "not_applied" &&
        i.refusal.change.table === "work_order_closeout" &&
        notAppliedChoices(i.refusal).correct,
    ) ?? waiting[0];
  if (fields.length === 0 && !item) return null;
  return { fields: [...new Set(fields)], itemId: item?.id ?? null };
}

export function clashesOf(
  store: Pick<InboxStore, "records">,
  inbox: Inbox,
  table: string,
  id: string,
): FieldReview[] {
  const settleable = new Set(
    inbox.items.flatMap((i) =>
      i.kind === "clash" && i.choice === null ? [i.id] : [],
    ),
  );
  const rows = store
    .records("sync_conflict")
    .map((r) => parseConflictRow(r.data))
    .filter((c) => c !== null);
  return fieldReviewsOf(rows, table, id, settleable);
}
