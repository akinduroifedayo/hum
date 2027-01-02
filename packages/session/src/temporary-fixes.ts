import { componentOffered } from "./close-out.ts";
import { mayLinkTo } from "./findings.ts";
import { isObject } from "./parse.ts";
import type { Action } from "./roles.ts";
import {
  isLocked,
  moveReasonProblem,
  type ReasonProblem,
  type WorkOrderStatus,
} from "./work-order-lifecycle.ts";
import {
  type WorkOrder,
  type WorkOrderEvent,
  type WorkOrderRefusal,
  workOrderEventOf,
} from "./work-orders.ts";

// Temporary fixes (#1726, Hum M6.5 section B). A remedy marked temporary stays
// outstanding until a linked, finished, lasting repair says Yes to that very
// fix, or a supervisor records that it was resolved elsewhere. People's
// statements are add-only records. Whether a fix is outstanding is worked out
// from them and the work orders' own events, and never stored, so reopening a
// repair needs no write here. The web, the phone and the server read it alike.
// What reaches Hum too late waits in the review queue and is no record until a
// supervisor accepts it, which never reopens the work order. While it waits it
// resolves nothing, and can only put a resolution in doubt (`waitsAgainst`).
// An inspection's recheck (`findings.ts`) is another question: neither one
// reads or answers the other.

/**
 * One temporary fix: the work order, and how many times it had come back from
 * Complete or Closed when the fix was made. A phone with no signal can name it
 * before Hum has seen it, and a second clamp after a reopening is a new fix.
 */
export interface FixRef {
  work_order_id: string;
  round: number;
}

interface Said {
  /** Made on the device, so a retry names the same command. */
  id: string;
  fix: FixRef;
  /** When the person decided, by their device's clock. */
  at: string;
}

export type TemporaryFixCommand =
  /** "Temporary fix" beside the remedy. It needs no follow-up. */
  | (Said & { kind: "mark" })
  /** A new or existing work order that is to fix it for good. */
  | (Said & { kind: "link"; repair_id: string })
  /** On the linked repair: did it resolve this fix? */
  | (Said & {
      kind: "answer";
      repair_id: string;
      /** The repair's round, so an answer never counts for a later completion. */
      repair_round: number;
      answer: "yes" | "no" | "unsure";
      /** The answers the person saw and is changing. */
      replaces: readonly string[];
    })
  /** Resolved elsewhere, with why. */
  | (Said & { kind: "resolve"; reason: string });

/** A command as Hum keeps it, with who said it. */
export type TemporaryFixRecord = TemporaryFixCommand & {
  site_id: string;
  by: string;
  by_name: string;
};
type RecordOf<K extends TemporaryFixRecord["kind"]> = Extract<
  TemporaryFixRecord,
  { kind: K }
>;

export type TemporaryFixEvent = Pick<
  WorkOrderEvent,
  "work_order_id" | "from_status" | "to_status" | "made_at" | "created_at"
> & {
  /**
   * `work_order_event.sync_seq`, the one order Hum keeps: taken while the work
   * order's row is locked, and never changed since, by a restore either. Text,
   * as the database driver gives it. `created_at` can tie or step back.
   */
  sync_seq: string | null;
  /** For a move this phone hasn't sent, its place in the phone's own queue. */
  queued: number | null;
};

/**
 * An event from a `work_order_event` row, as the database, a pull or a phone's
 * own copy holds it. A `WorkOrderEvent` has lost its `sync_seq`.
 */
export function temporaryFixEventOf(row: unknown): TemporaryFixEvent | null {
  const event = workOrderEventOf(row);
  if (!event) return null;
  const { work_order_id, from_status, to_status, made_at, created_at } = event;
  const seq = isObject(row) ? row.sync_seq : null;
  return {
    work_order_id,
    from_status,
    to_status,
    made_at,
    created_at,
    sync_seq:
      (typeof seq === "number" && Number.isSafeInteger(seq)) ||
      (typeof seq === "string" && /^\d+$/.test(seq))
        ? String(seq)
        : null,
    queued: null,
  };
}

/** A statement that reached Hum too late and waits for a supervisor. */
export interface WaitingTemporaryFix {
  /** Its entry in the review queue, which has its own rules on who reads it. */
  review_id: string;
  command: TemporaryFixCommand;
  /** Who said it, where that is known. Not everyone who reads the fix may be told. */
  said_by?: { id: string; name: string };
}

export interface TemporaryFixEvidence {
  records: readonly TemporaryFixRecord[];
  /** The events of every work order the records name. */
  events: readonly TemporaryFixEvent[];
  /** Until its decision is final. Without them nothing is known to wait. */
  waiting?: readonly WaitingTemporaryFix[];
}

/** Something waiting for review that takes away what a repair would resolve. */
export interface TemporaryFixDoubt {
  review_id: string;
  repair_id: string;
}

/** A report that speaks against a repair's Yes: recorded, or waiting for review. */
export interface TemporaryFixReport {
  /** The statement's own id, which stays the same once it is accepted. */
  id: string;
  /** "mark": the repair was itself temporary. Otherwise it didn't resolve this fix. */
  said: "mark" | "no" | "unsure";
  at: string;
  /** Null when the reader may not be told who. */
  by: string | null;
  by_name: string | null;
  awaiting_review: boolean;
  /** Its entry, while it waits. */
  review_id: string | null;
}

/** One answer ever recorded about a fix, whatever became of it. */
export interface TemporaryFixHistory {
  answer: RecordOf<"answer">;
  /** Whether it is part of what resolves the fix now. */
  counts: boolean;
  /** What speaks against a Yes, in the repair's round it was said of. */
  against: TemporaryFixReport[];
}

export interface TemporaryFix {
  fix: FixRef;
  marked: RecordOf<"mark">;
  /** Whether the temporary repair was ever finished. */
  finished: boolean;
  /** When; null while it isn't, or when the order of its events is lost. */
  finished_at: string | null;
  /** The linked repairs, whatever became of them. */
  repair_ids: string[];
  /** Every piece of evidence that resolves it now. */
  support: (RecordOf<"answer"> | RecordOf<"resolve">)[];
  /**
   * Why a repair that would resolve it doesn't now. Other evidence can still
   * resolve the fix.
   */
  doubts: TemporaryFixDoubt[];
  /**
   * Every answer given, as it was said, oldest first. An earlier Yes stays
   * here when a report, a later answer or a reopening stops it counting.
   */
  history: TemporaryFixHistory[];
  /** True while nothing resolves it. */
  outstanding: boolean;
}

const isDone = (status: WorkOrderStatus | null) =>
  status === "complete" || status === "closed";
const sameFix = (a: FixRef, b: FixRef) =>
  a.work_order_id === b.work_order_id && a.round === b.round;
const ofKind =
  <K extends TemporaryFixRecord["kind"]>(kind: K) =>
  (r: TemporaryFixRecord): r is RecordOf<K> =>
    r.kind === kind;
const byId = (a: { id: string }, b: { id: string }) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** One of each: a phone can hold its own queued mark or link beside another's. */
const firstOf = <R extends TemporaryFixRecord>(
  records: readonly R[],
  same: (a: R, b: R) => boolean,
) =>
  [...records]
    .sort(byId)
    .filter((r, n, all) => all.findIndex((o) => same(o, r)) === n);

/**
 * One work order's events, oldest first: Hum's by `sync_seq`, then this
 * phone's unsent ones as it queued them. Null when one has neither, or two
 * have the same, since no clock on them is an order.
 */
function inOrder(
  events: readonly TemporaryFixEvent[],
): readonly TemporaryFixEvent[] | null {
  const sent = events.filter((e) => e.sync_seq !== null);
  const unsent = events.filter((e) => e.sync_seq === null);
  const place = (e: TemporaryFixEvent) => BigInt(e.sync_seq ?? e.queued ?? 0);
  if (
    unsent.some((e) => e.queued === null) ||
    [sent, unsent].some((own) => new Set(own.map(place)).size < own.length)
  )
    return null;
  const byPlace = (a: TemporaryFixEvent, b: TemporaryFixEvent) =>
    place(a) < place(b) ? -1 : 1;
  return [...sent.sort(byPlace), ...unsent.sort(byPlace)];
}

/**
 * The round a work order is on, and when each finished round ended. Complete
 * and then Closed is one completion; Reopen and Move back both start a round.
 * How many there were needs no order. Which ended when does, so without one
 * each time of several is null.
 */
export function roundOf(
  workOrderId: string,
  events: readonly TemporaryFixEvent[],
): { round: number; finished: (string | null)[] } {
  const own = events.filter((e) => e.work_order_id === workOrderId);
  const isFinish = (e: TemporaryFixEvent) =>
    isDone(e.to_status) && !isDone(e.from_status);
  const finishes = own.filter(isFinish);
  const ordered = finishes.length > 1 ? inOrder(own) : own;
  return {
    // A change of priority has no status, and starts or ends nothing.
    round: own.filter(
      (e) => isDone(e.from_status) && e.to_status && !isDone(e.to_status),
    ).length,
    finished: ordered
      ? ordered.filter(isFinish).map((e) => e.made_at ?? e.created_at)
      : finishes.map(() => null),
  };
}

/** What is known of a remedy. Unmarked is unknown, never lasting. */
export function remedyOutcome(
  fix: FixRef,
  records: readonly TemporaryFixRecord[],
): "temporary" | "unknown" {
  return records.some((r) => r.kind === "mark" && sameFix(r.fix, fix))
    ? "temporary"
    : "unknown";
}

/** The answers that stand: two devices' differing ones both do, until replaced. */
function answersOn(
  fix: FixRef,
  repairId: string,
  repairRound: number,
  records: readonly TemporaryFixRecord[],
): RecordOf<"answer">[] {
  const given = records
    .filter(ofKind("answer"))
    .filter(
      (r) =>
        sameFix(r.fix, fix) &&
        r.repair_id === repairId &&
        r.repair_round === repairRound,
    );
  const replaced = new Set(given.flatMap((r) => r.replaces));
  return given.filter((r) => !replaced.has(r.id)).sort(byId);
}

/**
 * Whether a waiting statement speaks against a repair's Yes for a fix: the
 * repair was itself temporary in that round, or it didn't resolve this fix.
 * Counting a waiting No or "unsure" is the cautious reading, until the product
 * owner rules on it (#1726): keep only "mark" to let the Yes stand.
 */
const waitsAgainst = (
  said: TemporaryFixCommand,
  fix: FixRef,
  repair: FixRef,
): boolean => {
  const against = saidAgainst(said, fix, repair);
  return against === "mark" || against === "no" || against === "unsure";
};

/** What a statement says against a repair's Yes, or null when it says nothing. */
function saidAgainst(
  said: TemporaryFixCommand,
  fix: FixRef,
  repair: FixRef,
): TemporaryFixReport["said"] | null {
  if (said.kind === "mark") return sameFix(said.fix, repair) ? "mark" : null;
  return said.kind === "answer" &&
    said.answer !== "yes" &&
    sameFix(said.fix, fix) &&
    said.repair_id === repair.work_order_id &&
    said.repair_round === repair.round
    ? said.answer
    : null;
}

/** A fix's answers as they were said, each Yes with what speaks against it. */
function historyOf(
  fix: FixRef,
  support: TemporaryFix["support"],
  records: readonly TemporaryFixRecord[],
  waiting: readonly WaitingTemporaryFix[],
): TemporaryFixHistory[] {
  const given = records
    .filter(ofKind("answer"))
    .filter((r) => sameFix(r.fix, fix))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || byId(a, b));
  const replaced = new Set(given.flatMap((r) => r.replaces));
  const reports = [
    ...records
      .filter((r) => !replaced.has(r.id))
      .sort(byId)
      .map((r) => ({
        command: r as TemporaryFixCommand,
        said_by: { id: r.by, name: r.by_name },
        review_id: null,
      })),
    ...waiting,
  ];
  return given.map((answer) => {
    const { repair_id, repair_round } = answer;
    const repair = { work_order_id: repair_id, round: repair_round };
    return {
      answer,
      counts: support.includes(answer),
      against:
        answer.answer !== "yes"
          ? []
          : reports.flatMap(({ command, said_by, review_id }) => {
              const said = saidAgainst(command, fix, repair);
              return said === null
                ? []
                : [
                    {
                      id: command.id,
                      said,
                      at: command.at,
                      by: said_by?.id ?? null,
                      by_name: said_by?.name ?? null,
                      awaiting_review: review_id !== null,
                      review_id,
                    },
                  ];
            }),
    };
  });
}

/** Every fix marked, resolved or not, in the order of its work order and round. */
export function temporaryFixes({
  records,
  events,
  waiting = [],
}: TemporaryFixEvidence): TemporaryFix[] {
  return firstOf(records.filter(ofKind("mark")), (a, b) =>
    sameFix(a.fix, b.fix),
  )
    .map((marked) => {
      const { fix } = marked;
      const repairIds = [
        ...new Set(
          records
            .filter(ofKind("link"))
            .filter((r) => sameFix(r.fix, fix))
            .map((r) => r.repair_id),
        ),
      ].sort();
      const doubts: TemporaryFixDoubt[] = [];
      const support = [
        ...repairIds.flatMap((repair) => {
          const { round, finished } = roundOf(repair, events);
          const answers = answersOn(fix, repair, round, records);
          const resolves =
            finished.length > round &&
            remedyOutcome({ work_order_id: repair, round }, records) !==
              "temporary" &&
            answers.every((r) => r.answer === "yes");
          if (!resolves || answers.length === 0) return [];
          const against = waiting.filter(({ command }) =>
            waitsAgainst(command, fix, { work_order_id: repair, round }),
          );
          doubts.push(
            ...against.map(({ review_id }) => ({
              review_id,
              repair_id: repair,
            })),
          );
          return against.length === 0 ? answers : [];
        }),
        ...records
          .filter(ofKind("resolve"))
          .filter((r) => sameFix(r.fix, fix))
          .sort(byId),
      ];
      const { finished } = roundOf(fix.work_order_id, events);
      return {
        fix,
        marked,
        finished: finished.length > fix.round,
        finished_at: finished[fix.round] ?? null,
        repair_ids: repairIds,
        support,
        doubts,
        history: historyOf(fix, support, records, waiting),
        outstanding: support.length === 0,
      };
    })
    .sort(
      (a, b) =>
        byId({ id: a.fix.work_order_id }, { id: b.fix.work_order_id }) ||
        a.fix.round - b.fix.round,
    );
}

/** What to ask on a repair: each fix linked to it, with the answers so far. */
export function fixesAskedOn(
  repairId: string,
  { records, events }: TemporaryFixEvidence,
): {
  fix: FixRef;
  repair_round: number;
  /** Name these in `replaces` when the person changes the answer. */
  answers: RecordOf<"answer">[];
}[] {
  const { round } = roundOf(repairId, events);
  return firstOf(
    records.filter(ofKind("link")).filter((r) => r.repair_id === repairId),
    (a, b) => sameFix(a.fix, b.fix),
  ).map(({ fix }) => ({
    fix,
    repair_round: round,
    answers: answersOn(fix, repairId, round, records),
  }));
}

export type TemporaryFixRefusal =
  | {
      error:
        | "not_found"
        | "role_refused"
        | "id_taken"
        | Extract<
            WorkOrderRefusal,
            | "work_order_locked"
            | "work_order_status_changed"
            | "work_order_not_assigned"
            | "work_order_closeout_entry_invalid"
          >
        | "temporary_fix_missing"
        | "temporary_fix_not_linked"
        | "temporary_fix_repair_unlinkable";
    }
  | { error: "invalid"; field: "reason"; problem: ReasonProblem };

/** The record that answers the command, and whether it is new and to be kept. */
export type TemporaryFixDecision =
  | { record: TemporaryFixRecord; write: boolean }
  | TemporaryFixRefusal;

/** What was decided for a command id before. */
export interface TemporaryFixReceipt {
  person_id: string;
  command: TemporaryFixCommand;
  decision: TemporaryFixDecision;
}

/** A work order the person can open now, and what they may do on it. */
export type TemporaryFixOrder = Pick<
  WorkOrder,
  "id" | "site_id" | "status" | "work_type"
> & {
  may: (action: Action) => boolean;
  /** WO rule 8 (`mayWorkOn`): theirs, unassigned, or they supervise. */
  works_on: boolean;
};

export interface TemporaryFixContext extends TemporaryFixEvidence {
  person: { id: string; name: string };
  /** The site the command was sent for. */
  site_id: string;
  now: string;
  /**
   * Only the work orders this person can open at this moment. One that is
   * missing here is refused the same way whether it is hidden or never was.
   */
  orders: readonly TemporaryFixOrder[];
  /** The receipt kept for this command's id, or null the first time. */
  receipt: TemporaryFixReceipt | null;
  /**
   * It came too late, so a supervisor decides or has decided. The work orders
   * may have been finished, closed or reopened since: the statement is kept
   * for the round it names and changes neither. Everything else is asked.
   */
  late?: boolean;
}

/** Whether two commands say the very same thing. */
export const sameTemporaryFixCommand = (
  a: TemporaryFixCommand,
  b: TemporaryFixCommand,
): boolean => contentOf(a) === contentOf(b);

/** A command as text, whatever order its keys came back from storage in. */
const contentOf = (command: TemporaryFixCommand) =>
  JSON.stringify(command, (_key, value: unknown) =>
    isObject(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : value,
  );

/**
 * Judges one command by what the person may do and see now. Call it with the
 * work orders it names locked, and keep the receipt with the record.
 */
export function decideTemporaryFix(
  command: TemporaryFixCommand,
  context: TemporaryFixContext,
): TemporaryFixDecision {
  const { person, records, receipt } = context;
  if (receipt) {
    if (
      receipt.person_id !== person.id ||
      !sameTemporaryFixCommand(receipt.command, command)
    )
      return { error: "id_taken" };
    const { decision } = receipt;
    return "record" in decision ? { ...decision, write: false } : decision;
  }
  const hidden = temporaryFixAccess(command, context);
  if (hidden) return hidden;
  // The same mark or link from another device is the one there is, whatever
  // became of the work orders since. Only someone who could make it is told.
  const same = records.find(
    (r) =>
      r.kind === command.kind &&
      sameFix(r.fix, command.fix) &&
      (r.kind === "mark" ||
        (r.kind === "link" &&
          command.kind === "link" &&
          r.repair_id === command.repair_id)),
  );
  if (same) return { record: same, write: false };
  const refusal = refusalOf(command, context);
  if (refusal) return refusal;
  return {
    record: {
      ...command,
      ...(command.kind === "resolve" && { reason: command.reason.trim() }),
      at:
        Date.parse(command.at) <= Date.parse(context.now)
          ? command.at
          : context.now,
      site_id: context.site_id,
      by: person.id,
      by_name: person.name,
    },
    write: true,
  };
}

/** The work order at the command's site, if this person can read it now. */
const openOrder = (
  id: string,
  { site_id, orders }: Pick<TemporaryFixContext, "site_id" | "orders">,
) =>
  orders.find(
    (w) => w.id === id && w.site_id === site_id && w.may("readSiteRecords"),
  );

/**
 * Whether the person may send such a command now: what they can see, their
 * role and whose work it is. It says nothing of what was recorded before. The
 * server asks it before it repeats a stored answer.
 */
export function temporaryFixAccess(
  command: TemporaryFixCommand,
  context: Pick<TemporaryFixContext, "site_id" | "orders">,
): TemporaryFixRefusal | null {
  const source = openOrder(command.fix.work_order_id, context);
  if (!source) return { error: "not_found" };
  if (command.kind === "mark") return workRefusal(source);
  // The authority that closes work: Supervisor, Manager or Admin.
  if (command.kind === "resolve")
    return source.may("closeWorkOrders") ? null : { error: "role_refused" };
  const repair = openOrder(command.repair_id, context);
  if (!repair) return { error: "not_found" };
  return command.kind === "answer"
    ? workRefusal(repair)
    : source.may("planWorkOrders")
      ? null
      : workRefusal(source);
}

/** Why a new record can't be made, for someone `temporaryFixAccess` lets. */
function refusalOf(
  command: TemporaryFixCommand,
  context: TemporaryFixContext,
): TemporaryFixRefusal | null {
  const { fix } = command;
  const { records, late = false } = context;
  const source = openOrder(fix.work_order_id, context);
  if (!source) return { error: "not_found" };
  if (command.kind === "mark")
    // The work types that ask which component failed are the ones that ask this.
    return componentOffered(source.work_type)
      ? roundRefusal(source, fix.round, context)
      : { error: "work_order_closeout_entry_invalid" };

  const problem =
    command.kind === "resolve" ? moveReasonProblem(command.reason) : null;
  if (problem) return { error: "invalid", field: "reason", problem };
  if (remedyOutcome(fix, records) !== "temporary")
    return { error: "temporary_fix_missing" };
  if (command.kind === "resolve") return null;
  const repair = openOrder(command.repair_id, context);
  if (!repair) return { error: "not_found" };
  if (command.kind === "link")
    return repair.id === source.id || (!late && !mayLinkTo(repair.status))
      ? { error: "temporary_fix_repair_unlinkable" }
      : null;
  const linked = records.some(
    (r) =>
      r.kind === "link" && sameFix(r.fix, fix) && r.repair_id === repair.id,
  );
  return linked
    ? roundRefusal(repair, command.repair_round, context)
    : { error: "temporary_fix_not_linked" };
}

/** Who may say what was done: the person who may start and complete the work. */
const workRefusal = (order: TemporaryFixOrder): TemporaryFixRefusal | null =>
  !order.may("startAndCompleteWork")
    ? { error: "role_refused" }
    : order.works_on
      ? null
      : { error: "work_order_not_assigned" };

/**
 * Said with the close-out: under way or Complete, and in the round it names.
 * Late, also once locked, or about a round that ended since.
 */
function roundRefusal(
  order: TemporaryFixOrder,
  round: number,
  { events, late = false }: Pick<TemporaryFixContext, "events" | "late">,
): TemporaryFixRefusal | null {
  const now = roundOf(order.id, events).round;
  const locked = isLocked(order.status);
  if (late && (round < now || (locked && round === now))) return null;
  if (locked && !late) return { error: "work_order_locked" };
  return (order.status === "in_progress" || order.status === "complete") &&
    now === round
    ? null
    : { error: "work_order_status_changed" };
}

/** A link and an answer speak of the repair, the others of the fix's own work order. */
const isOfRepair = (kind: unknown) => kind === "link" || kind === "answer";

/** The work order a statement is late by: where the work it speaks of was done. */
export function temporaryFixJudgedBy(
  command: TemporaryFixCommand,
): string | null {
  // A resolution is said at any time, whatever became of its work order.
  return command.kind === "resolve"
    ? null
    : temporaryFixShownOn({ ...command, ...command.fix });
}

/**
 * The work order a late entry shows on, from the fields that were sent: the
 * one it was judged by, or for a resolution the one its fix was made on.
 */
export function temporaryFixShownOn(
  fields: Record<string, unknown>,
): string | null {
  const id = isOfRepair(fields.kind) ? fields.repair_id : fields.work_order_id;
  return typeof id === "string" ? id.toLowerCase() : null;
}

/**
 * The waiting mark and link this statement rests on, when Hum has no record of
 * them, in the order they must be accepted. Until then there is nothing to add
 * this one to.
 */
export function temporaryFixWaitsOn(
  command: TemporaryFixCommand,
  { records, waiting = [] }: Omit<TemporaryFixEvidence, "events">,
): WaitingTemporaryFix[] {
  if (command.kind === "mark") return [];
  const isMark = (c: TemporaryFixCommand) =>
    c.kind === "mark" && sameFix(c.fix, command.fix);
  const isLink = (c: TemporaryFixCommand) =>
    command.kind === "answer" &&
    c.kind === "link" &&
    sameFix(c.fix, command.fix) &&
    c.repair_id === command.repair_id;
  return [isMark, isLink].flatMap((needed) =>
    records.some(needed) ? [] : (waiting.find((w) => needed(w.command)) ?? []),
  );
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isRound = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) < 2 ** 31;

/**
 * A command from the fields a phone sends, or null when they aren't one. The
 * record's id is the command's. A field of another kind is refused, so nothing
 * a person said is dropped unseen.
 */
export function parseTemporaryFixFields(
  id: string,
  fields: Record<string, unknown>,
  madeAt: string,
): TemporaryFixCommand | null {
  const {
    work_order_id,
    round,
    kind,
    repair_id,
    repair_round,
    answer,
    replaces,
    reason,
    decided_at = madeAt,
    ...unknown
  } = fields;
  const at = typeof decided_at === "string" ? new Date(decided_at) : null;
  const year = at?.getUTCFullYear() ?? Number.NaN;
  if (
    Object.keys(unknown).length > 0 ||
    typeof work_order_id !== "string" ||
    !UUID.test(work_order_id) ||
    !isRound(round) ||
    !at ||
    !(year >= 2000 && year <= 9999)
  )
    return null;
  const said = {
    id: id.toLowerCase(),
    at: at.toISOString(),
    fix: { work_order_id: work_order_id.toLowerCase(), round },
  };
  const given = [
    ...(repair_id == null ? [] : ["repair_id"]),
    ...(repair_round == null ? [] : ["repair_round"]),
    ...(answer == null ? [] : ["answer"]),
    ...(replaces == null ? [] : ["replaces"]),
    ...(reason == null ? [] : ["reason"]),
  ].join();
  const repair =
    typeof repair_id === "string" && UUID.test(repair_id)
      ? repair_id.toLowerCase()
      : null;
  if (kind === "mark" && given === "") return { ...said, kind };
  if (kind === "link" && repair && given === "repair_id")
    return { ...said, kind, repair_id: repair };
  if (kind === "resolve" && typeof reason === "string" && given === "reason")
    return { ...said, kind, reason };
  if (
    kind === "answer" &&
    repair &&
    isRound(repair_round) &&
    (answer === "yes" || answer === "no" || answer === "unsure") &&
    (replaces == null ||
      (Array.isArray(replaces) &&
        replaces.every((r) => typeof r === "string" && UUID.test(r)))) &&
    reason == null
  )
    return {
      ...said,
      kind,
      repair_id: repair,
      repair_round,
      answer,
      replaces: (replaces ?? []).map((r: string) => r.toLowerCase()),
    };
  return null;
}
