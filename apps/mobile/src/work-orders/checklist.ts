import {
  type ChecklistFinding,
  type ChecklistFindingWork,
  type ChecklistResult,
  type ChecklistResultInput,
  type ChecklistSignoff,
  type ChecklistState,
  type ChecklistStep,
  type ChecklistStepKind,
  checklistFindings,
  checklistResultOf,
  checklistSignoffOf,
  checklistState,
  checklistStepOf,
  checklistValueOf,
  type FindingRecheck,
  type FindingResponse,
  type FindingResponseInput,
  findingIn,
  findingRecheckOf,
  findingResponseOf,
  isWorkOrderStatus,
  type LateChecklistResult,
  MAX_READING,
  mayLinkTo,
  maySignOff,
  microseconds,
  outsideLimitsLine,
  parseFindingResponseInput,
  parseReviewRow,
  readingLine,
  resultValueFor,
  type StepState,
  signedOffLine,
  siteClock,
  stepsHoldingComplete,
} from "@hum/session";
import type { Json, RefusalReason } from "@hum/sync";
import type { DeviceStore, LocalRecord, SyncState } from "@hum/sync/device";
import { checklistCopy as words } from "./copy.ts";
import { routeRowsOf } from "./route-rows.ts";

// Running a work order's checklist on the phone with no signal (#171; WO
// rule 22). Steps arrive read-only with the site's pull. Each result and
// the one sign-off are add-only creates with ids made here, so a resend
// names the same record and Hum applies it once. What counts, the counts
// and the close-out gate come from `checklistState` in @hum/session.

const STEP = "checklist_step";
const RESULT = "checklist_result";
const SIGNOFF = "checklist_signoff";
const RESPONSE = "checklist_finding_response";
const RECHECK = "checklist_finding_recheck";

export type ChecklistOrder = { id: string; site_id: string; status?: string };
type Order = ChecklistOrder;
type Person = { id: string; name: string };

const NOBODY: Person = { id: "", name: "" };

/** A result Hum refused (148-23): kept as entered until it's resent or discarded. */
export interface RefusedResult {
  result: ChecklistResult;
  change_id: string;
  reason: RefusalReason;
  detail: string | null;
}

/** An answer to a finding that Hum refused, waiting under Needs review. */
export type RefusedAnswer = Omit<RefusedResult, "result"> & {
  kind: FindingResponseInput["kind"];
};

export interface ChecklistOnPhone {
  /** The phone holds this work order's steps: the site was pulled, or steps are here. */
  known: boolean;
  canSign: boolean;
  /**
   * Pulled and queued results; refused ones never count. On a route's work
   * order the steps of a checkpoint skipped or left out are not in it, as
   * Hum counts them (#522).
   */
  state: ChecklistState;
  /** Every step, and every result that isn't refused: a route's checkpoints read their own. */
  steps: readonly ChecklistStep[];
  results: readonly ChecklistResult[];
  /** Per step id, its latest refused result. */
  refused: ReadonlyMap<string, RefusedResult>;
  /** Per result id, and the sign-off's id, its state while Hum hasn't confirmed it. */
  pending: ReadonlyMap<string, SyncState>;
  editableResults: ReadonlySet<string>;
  late: readonly LateChecklistResult[];
  signoffIssue: { changeId: string | null; text: string } | null;
  /** What people decided about its findings (#1701), but for a refused one. */
  responses: readonly FindingResponse[];
  /**
   * Beside a reason, when each follow-up from here reached Hum, to the
   * microsecond: a work order's own `created_at` stops at the millisecond.
   */
  raisedAt: ReadonlyMap<string, string>;
  /** Later readings and waivers of its abnormal readings (#1703), but for a refused one. */
  rechecks: readonly FindingRecheck[];
  refusedRechecks?: readonly (Omit<RefusedResult, "result"> & {
    entry: FindingRecheck;
  })[];
  /** Of those, the ones Hum sent while it knew of no repair: a phone can't tell alone. */
  noRepair: ReadonlySet<string>;
  /** Work raised from here or linked that was deleted or undone (#1703): no list shows it. */
  removed: readonly ChecklistFindingWork[];
  /** Beside a recheck, each work order's moves, as Hum and then this phone made them. */
  moves: ReadonlyMap<string, NonNullable<ChecklistFindingWork["moves"]>>;
  /**
   * Per step id, this phone's answers that Hum refused, oldest first. By step,
   * as another person's result can be the finding they were not taken for.
   */
  refusedAnswers: ReadonlyMap<string, readonly RefusedAnswer[]>;
}

const withSync = (store: DeviceStore, table: string, workOrderId: string) =>
  store
    .recordsWithSync(table)
    .filter((r) => r.record.data.work_order_id === workOrderId);

/**
 * A work order's checklist as this phone shows it: pulled steps, every
 * result Hum holds or this phone queued, the sign-off, and results waiting
 * in the review queue. Queued rows carry `me` as their author until Hum
 * stamps them.
 */
export function checklistOf(
  store: DeviceStore,
  order: Order,
  me: Person = NOBODY,
): ChecklistOnPhone {
  const steps = store
    .records(STEP)
    .filter((r) => r.data.work_order_id === order.id)
    .map((r) => checklistStepOf({ ...r.data, version: r.version }))
    .filter((s): s is ChecklistStep => s !== null);

  const results: ChecklistResult[] = [];
  const refused = new Map<string, RefusedResult>();
  const pending = new Map<string, SyncState>();
  for (const { record, sync, refusal } of withSync(store, RESULT, order.id)) {
    const result = checklistResultOf({
      created_by: me.id,
      recorded_by_name: me.name,
      ...record.data,
      id: record.id,
      site_id: record.site_id,
    });
    if (!result) continue;
    if (refusal) {
      refused.set(result.step_id, {
        result,
        change_id: refusal.change.change_id,
        reason: refusal.reason,
        detail: refusal.detail ?? null,
      });
      continue;
    }
    results.push(result);
    if (sync !== "synced") pending.set(result.id, sync);
  }

  // Hum keeps one sign-off; the one it holds wins over one still on this phone.
  const signoffRows = withSync(store, SIGNOFF, order.id);
  const signoffs = signoffRows
    .filter((r) => r.refusal === null)
    .map(({ record, sync }) => ({
      sync,
      signoff: checklistSignoffOf({
        created_by: me.id,
        signed_by_name: me.name,
        ...record.data,
        id: record.id,
        site_id: record.site_id,
      }),
    }))
    .filter(
      (s): s is { sync: SyncState; signoff: ChecklistSignoff } =>
        s.signoff !== null,
    )
    .sort(
      (a, b) =>
        (a.signoff.sync_seq ?? Number.MAX_SAFE_INTEGER) -
        (b.signoff.sync_seq ?? Number.MAX_SAFE_INTEGER),
    );
  const signoff = signoffs[0]?.signoff ?? null;
  if (signoffs[0] && signoffs[0].sync !== "synced")
    pending.set(signoffs[0].signoff.id, signoffs[0].sync);

  const late = lateResultsOf(store, order, me, signoff);
  const outbox = store.outbox();
  const resultOrder = new Map(
    outbox
      .filter(({ change }) => change.table === RESULT)
      .map(({ change, seq }) => [change.record_id, seq]),
  );
  results.sort(
    (a, b) => (resultOrder.get(a.id) ?? 0) - (resultOrder.get(b.id) ?? 0),
  );
  const failedSignoff = signoffRows.findLast((row) => row.refusal)?.refusal;
  const lateSignoff =
    outbox.some(
      ({ change, receipt }) =>
        change.table === SIGNOFF &&
        change.fields.work_order_id === order.id &&
        receipt?.outcome === "late",
    ) ||
    store.records("sync_conflict").some((record) => {
      const row = parseReviewRow(record.data);
      return (
        row?.detail &&
        row.table_name === SIGNOFF &&
        row.fields.work_order_id === order.id
      );
    });
  const route = routeRowsOf(store, order.id, me);
  const stepById = new Map(steps.map((s) => [s.id, s]));
  // Most checklists find nothing, so a tap there reads nothing more.
  const found = results.some((r) => {
    const step = stepById.get(r.step_id);
    return step !== undefined && findingIn(step, r) !== null;
  });
  const answered = outbox.some(
    ({ change }) =>
      change.table === RESPONSE && change.fields.work_order_id === order.id,
  );
  const answers =
    found || answered
      ? answersOf(store, order, me)
      : {
          responses: [],
          refused: new Map<string, RefusedAnswer[]>(),
          pending: [],
        };
  for (const [id, sync] of answers.pending) pending.set(id, sync);
  const rechecks: FindingRecheck[] = [];
  const refusedRechecks: (Omit<RefusedResult, "result"> & {
    entry: FindingRecheck;
  })[] = [];
  const noRepair = new Set<string>();
  if (found)
    for (const { record, sync, refusal } of withSync(
      store,
      RECHECK,
      order.id,
    )) {
      const recheck = findingRecheckOf({
        created_by: me.id,
        recorded_by_name: me.name,
        ...record.data,
        id: record.id,
        site_id: record.site_id,
      });
      if (!recheck) continue;
      if (refusal) {
        refusedRechecks.push({
          entry: recheck,
          change_id: refusal.change.change_id,
          reason: refusal.reason,
          detail: refusal.detail ?? null,
        });
        continue;
      }
      rechecks.push(recheck);
      if (record.data.no_repair === true) noRepair.add(recheck.id);
      if (sync !== "synced") pending.set(recheck.id, sync);
    }
  const state = checklistState({
    steps: stepsHoldingComplete(steps, route.checkpoints, route.results),
    results,
    signoff,
    late,
    attached: steps.length > 0,
  });
  return {
    known: steps.length > 0 || order.site_id in store.cursors(),
    canSign: me.id !== "" && maySignOff(state, me.id),
    state,
    steps,
    results,
    refused,
    pending,
    editableResults: new Set(
      outbox.flatMap(({ change, state, attempts, receipt }) =>
        change.table === RESULT &&
        change.fields.work_order_id === order.id &&
        (state === "saved_on_device" || state === "queued") &&
        attempts === 0 &&
        !receipt
          ? [change.record_id]
          : [],
      ),
    ),
    late,
    responses: answers.responses,
    raisedAt: new Map(
      found || answers.responses.some((r) => r.kind === "no_action")
        ? store
            .records("work_order")
            .flatMap(({ id, data }) =>
              data.follow_up_of === order.id &&
              typeof data.created_at === "string"
                ? [[id, data.created_at] as const]
                : [],
            )
        : [],
    ),
    rechecks,
    refusedRechecks,
    noRepair,
    // A list skips removed work, so a job it is told of but lacks stays unknown.
    removed: [
      ...new Set(
        answers.responses.flatMap((r) => r.linked_work_order_id ?? []),
      ),
    ]
      .flatMap((id) => store.record("work_order", id) ?? [])
      .concat(found ? raisedFrom(store, order.id) : [])
      .flatMap((r) => removedWork(r, order.id)),
    moves: found ? movesOf(store) : new Map(),
    refusedAnswers: answers.refused,
    signoffIssue: failedSignoff
      ? {
          changeId: failedSignoff.change.change_id,
          text:
            failedSignoff.detail === "checklist_signer_required"
              ? words.signoffByFinisher
              : words.signoffRefused,
        }
      : lateSignoff
        ? { changeId: null, text: words.signoffLate }
        : null,
  };
}

/**
 * Results Hum put in the review queue (WO rule 18): the open or decided
 * entry pulled since, or this phone's late receipt until then.
 */
function lateResultsOf(
  store: DeviceStore,
  order: Order,
  me: Person,
  signoff: ChecklistSignoff | null,
): LateChecklistResult[] {
  const late = new Map<string, LateChecklistResult>();
  for (const r of store.records("sync_conflict")) {
    const row = parseReviewRow(r.data);
    if (
      !row?.detail ||
      row.table_name !== RESULT ||
      row.fields.work_order_id !== order.id ||
      typeof row.fields.step_id !== "string"
    )
      continue;
    late.set(row.id, {
      review_id: row.id,
      step_id: row.fields.step_id,
      person_id: row.client_person_id,
      value: checklistValueOf(row.fields),
      late_reason: row.late_reason,
      late_at: row.late_at,
      status: row.status,
      resolution: row.resolution,
    });
  }
  for (const { change, receipt } of store.outbox()) {
    if (
      change.table !== RESULT ||
      receipt?.outcome !== "late" ||
      late.has(receipt.review_id) ||
      change.fields.work_order_id !== order.id ||
      typeof change.fields.step_id !== "string"
    )
      continue;
    late.set(receipt.review_id, {
      review_id: receipt.review_id,
      step_id: change.fields.step_id,
      person_id: me.id,
      value: checklistValueOf(change.fields),
      late_reason: signoff
        ? "signed_off"
        : order.status === "cancelled"
          ? "cancelled"
          : "closed",
      late_at: null,
      status: "open",
      resolution: null,
    });
  }
  return [...late.values()];
}

export type RecordResult =
  | { ok: true; id: string }
  | { ok: false; problem: "invalid" | "recorded" | "signed_off" };

/**
 * Records a step's result on the phone, with or without signal: Pass or
 * Fail, a reading (outside the limits is still a reading) or a note. While
 * this phone's earlier result for the step hasn't started uploading, the
 * new one takes its place (a mis-tap fixed before it leaves). Once a result
 * counts on Hum, the step keeps it.
 */
export function recordResult(
  store: DeviceStore,
  order: Order,
  step: Pick<ChecklistStep, "id" | "kind">,
  input: Pick<ChecklistResultInput, "outcome" | "reading" | "note">,
  now: string,
): RecordResult {
  const { state } = checklistOf(store, order);
  if (state.signoff) return { ok: false, problem: "signed_off" };
  if (order.status === "closed" || order.status === "cancelled")
    return { ok: false, problem: "invalid" };
  const row = state.sections
    .flatMap((section) => section.steps)
    .find((candidate) => candidate.step.id === step.id);
  const value = row && resultValueFor(row.step, input);
  if (!value) return { ok: false, problem: "invalid" };
  const counted = row.counted;
  if (counted) {
    const waiting = store
      .outbox()
      .find(
        (e) =>
          e.change.table === RESULT &&
          e.change.record_id === counted.id &&
          e.attempts === 0,
      );
    if (!waiting || !store.withdraw(waiting.change.change_id))
      return { ok: false, problem: "recorded" };
  }
  const fields: Record<string, Json> = {
    work_order_id: order.id,
    step_id: step.id,
    recorded_at: now,
  };
  if (value.kind === "pass_fail") fields.outcome = value.outcome;
  else if (value.kind === "reading") fields.reading = value.reading;
  else fields.note = value.note;
  const { record_id } = store.create(RESULT, order.site_id, fields);
  return { ok: true, id: record_id };
}

export type SignOffResult =
  | { ok: true; id: string }
  | { ok: false; problem: "incomplete" | "signed_off" };

/**
 * The person who completed the checklist signs it off (Q10), with or
 * without signal: once every required step has a result. Hum stamps their
 * name; the time is this phone's.
 */
export function signOffChecklist(
  store: DeviceStore,
  order: Order,
  now: string,
  person: Person,
): SignOffResult {
  const { state, canSign } = checklistOf(store, order, person);
  if (state.signoff) return { ok: false, problem: "signed_off" };
  if (order.status === "closed" || order.status === "cancelled" || !canSign)
    return { ok: false, problem: "incomplete" };
  const { record_id } = store.create(SIGNOFF, order.site_id, {
    work_order_id: order.id,
    signed_at: now,
  });
  return { ok: true, id: record_id };
}

// What the screen shows.

/** The step type's icon in the 20px lane (Quiet Flow states, #171). */
export const stepKindIcon = {
  pass_fail: "checklist",
  reading: "reading",
  note: "note",
} as const satisfies Record<ChecklistStepKind, string>;

export type Tone = "clear" | "redline" | "amber" | "secondary";

/** A step's result in words with its icon, never colour alone; null with none to show. */
export function stepLineOf(
  s: Pick<StepState, "step" | "status" | "counted">,
  showMissing: boolean,
): {
  icon: "status-complete" | "alert" | "warning" | "note";
  tone: Tone;
  text: string;
} | null {
  const value = s.counted?.value;
  switch (s.status) {
    case "pass":
      return { icon: "status-complete", tone: "clear", text: words.pass };
    case "fail":
      return { icon: "alert", tone: "redline", text: words.fail };
    case "in_limits":
      return value?.kind === "reading"
        ? {
            icon: "status-complete",
            tone: "clear",
            text: readingLine(s.step, value.reading),
          }
        : null;
    case "outside_limits":
      return value?.kind === "reading"
        ? {
            icon: "warning",
            tone: "amber",
            text: `${words.outsideLimits} · ${
              outsideLimitsLine(s.step, value.reading) ??
              readingLine(s.step, value.reading)
            }`,
          }
        : null;
    case "noted":
      return value?.kind === "note"
        ? { icon: "note", tone: "secondary", text: value.note }
        : null;
    case "blank":
      return showMissing && s.step.required
        ? { icon: "alert", tone: "redline", text: words.required }
        : null;
  }
}

export type ReadingInput =
  | { ok: true; reading: number }
  | { ok: false; problem: "blank" | "not_number" | "too_big" };

/** What the reading field holds: a number (a comma decimal too), or why not. */
export function readingInputOf(text: string): ReadingInput {
  const typed = text.trim();
  if (typed === "") return { ok: false, problem: "blank" };
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(typed))
    return { ok: false, problem: "not_number" };
  const reading = Number(typed.replace(",", "."));
  if (!Number.isFinite(reading) || Math.abs(reading) > MAX_READING)
    return { ok: false, problem: "too_big" };
  return { ok: true, reading };
}

export type ChecklistLoad = "ready" | "loading" | "unavailable" | "error";

/**
 * Which state the checklist shows (148-20, 24 to 27): the steps once the
 * phone holds them; before that a skeleton while a sync runs, a retry
 * after a failed one, and with no signal that it's unavailable here.
 */
export function checklistLoadOf(input: {
  known: boolean;
  connection: "online" | "offline";
  syncFailed: boolean;
}): ChecklistLoad {
  if (input.known) return "ready";
  if (input.connection === "offline") return "unavailable";
  return input.syncFailed ? "error" : "loading";
}

/** `Signed off by Dana Reyes · 10:52`, in the site's time. */
export function signedOffTextOf(
  signoff: ChecklistSignoff,
  timeZone: string,
): string {
  return words.signedOffAt(
    signedOffLine(signoff),
    siteClock(signoff.signed_at, timeZone),
  );
}

/** Answers to its findings, oldest first; one still on this phone comes last. */
function answersOf(
  store: DeviceStore,
  order: Order,
  me: Person,
): {
  responses: FindingResponse[];
  refused: Map<string, RefusedAnswer[]>;
  pending: [string, SyncState][];
} {
  const rows = withSync(store, RESPONSE, order.id);
  const refused = new Map<string, RefusedAnswer[]>();
  for (const { record, refusal } of rows) {
    const step =
      refusal &&
      store.record(RESULT, String(record.data.result_id))?.data.step_id;
    if (!refusal || typeof step !== "string") continue;
    refused.set(step, [
      ...(refused.get(step) ?? []),
      {
        change_id: refusal.change.change_id,
        reason: refusal.reason,
        detail: refusal.detail ?? null,
        kind: typeof record.data.reason === "string" ? "no_action" : "link",
      },
    ]);
  }
  const kept = rows.filter((r) => r.refusal === null);
  return {
    refused,
    pending: kept.flatMap(({ record, sync }) =>
      sync === "synced" ? [] : [[record.id, sync] as [string, SyncState]],
    ),
    responses: kept
      .map(({ record }) => ({
        seq: Number(record.data.sync_seq ?? Number.MAX_SAFE_INTEGER),
        response: findingResponseOf({
          created_by: me.id,
          decided_by_name: me.name,
          ...record.data,
          id: record.id,
          site_id: record.site_id,
        }),
      }))
      .sort((x, y) => x.seq - y.seq)
      .flatMap(({ response }) => response ?? []),
  };
}

const raisedFrom = (store: DeviceStore, workOrderId: string) =>
  store
    .records("work_order")
    .filter(
      ({ data }) =>
        data.follow_up_of === workOrderId &&
        typeof data.follow_up_step_id === "string",
    );

function removedWork(
  { id, data }: LocalRecord,
  workOrderId: string,
): ChecklistFindingWork[] {
  if (data.deleted_at == null) return [];
  return [
    {
      id,
      status: "cancelled",
      lead_id: null,
      follow_up_step_id:
        data.follow_up_of === workOrderId &&
        typeof data.follow_up_step_id === "string"
          ? data.follow_up_step_id
          : null,
      created_at: typeof data.created_at === "string" ? data.created_at : null,
      removed: true,
    },
  ];
}

/** Each work order's moves (#1703), and a Complete made here that Hum hasn't answered. */
function movesOf(
  store: Pick<DeviceStore, "confirmedRecords" | "records" | "outbox">,
  confirmed = false,
): ChecklistOnPhone["moves"] {
  const moves = new Map<string, { to: string; at: string }[]>();
  const add = (id: unknown, to: unknown, at: unknown) => {
    if (
      typeof id !== "string" ||
      typeof to !== "string" ||
      typeof at !== "string"
    )
      return;
    const known = moves.get(id);
    if (known) known.push({ to, at });
    else moves.set(id, [{ to, at }]);
  };
  for (const { data } of (confirmed
    ? store.confirmedRecords("work_order_event")
    : store.records("work_order_event")
  ).sort((a, b) => Number(a.data.sync_seq) - Number(b.data.sync_seq))) {
    // When it was made, as Hum reads it: never later than it arrived.
    const { made_at, created_at } = data;
    const sooner =
      typeof made_at === "string" &&
      microseconds(made_at) < microseconds(String(created_at));
    add(data.work_order_id, data.to_status, sooner ? made_at : created_at);
  }
  if (confirmed) return moves;
  for (const { change, receipt } of store.outbox())
    if (
      change.table === "work_order" &&
      change.op === "command" &&
      change.fields.kind === "complete" &&
      !receipt
    )
      add(change.record_id, "complete", change.made_at);
  return moves;
}

type StepWork = Pick<
  ChecklistFindingWork,
  "id" | "status" | "lead_id" | "follow_up_step_id"
> & {
  follow_up_of?: string | null;
  created_at?: string | null;
  refused_create?: true;
};

type FindingsOnPhone = Pick<
  ChecklistOnPhone,
  | "steps"
  | "results"
  | "responses"
  | "raisedAt"
  | "rechecks"
  | "noRepair"
  | "removed"
  | "moves"
>;

/**
 * Per step id, its finding (#1701) and the work shown at it: follow-ups
 * raised from the step, then work linked to it, then follow-ups Hum refused.
 * Work waiting to sync from this phone answers the finding; a refused
 * follow-up only shows, and never decides which answer stands.
 */
export function stepAnswers<W extends StepWork>(
  checklist: FindingsOnPhone,
  orders: readonly W[],
  workOrderId: string,
): {
  findings: ReadonlyMap<string, ChecklistFinding>;
  work: ReadonlyMap<string, readonly W[]>;
} {
  const work = followUpsByStep(orders, workOrderId);
  const stepOf = new Map(checklist.results.map((r) => [r.id, r.step_id]));
  // A phone can hold thousands of work orders: only these answer a finding.
  const near = new Set([...work.values()].flat());
  for (const { result_id, linked_work_order_id } of checklist.responses) {
    const step = stepOf.get(result_id);
    const linked = orders.find((w) => w.id === linked_work_order_id);
    if (!step || !linked) continue;
    near.add(linked);
    const shown = work.get(step) ?? [];
    if (!shown.includes(linked)) work.set(step, [...shown, linked]);
  }
  for (const [step, shown] of work)
    work.set(step, [
      ...shown.filter((w) => !w.refused_create),
      ...shown.filter((w) => w.refused_create),
    ]);
  const findings = checklistFindings({
    ...checklist,
    orders: [
      ...[...near].flatMap((w) =>
        w.refused_create
          ? []
          : [
              {
                ...w,
                created_at:
                  checklist.raisedAt.get(w.id) ?? w.created_at ?? null,
                moves: checklist.moves.get(w.id) ?? [],
              },
            ],
      ),
      ...checklist.removed.map((w) => ({
        ...w,
        moves: checklist.moves.get(w.id) ?? [],
      })),
    ],
  });
  return { findings: new Map(findings.map((f) => [f.step_id, f])), work };
}

/**
 * Why another follow-up can't be raised from a step now, or null: this phone
 * may have learned of its answer while the form was open.
 */
export function followUpProblem<W extends StepWork>(
  checklist: FindingsOnPhone,
  orders: readonly W[],
  raised: { follow_up_of: string; follow_up_step_id: string },
): "stepLinked" | "stepDecided" | null {
  const finding = stepAnswers(
    checklist,
    orders,
    raised.follow_up_of,
  ).findings.get(raised.follow_up_step_id);
  if (finding?.work_order_id && !finding.another_repair) return "stepLinked";
  return finding?.decision || finding?.settled_by ? "stepDecided" : null;
}

export type AnswerFindingResult =
  | { ok: true; id: string }
  | {
      ok: false;
      problem:
        | "invalid"
        | "linked"
        | "decided"
        | "needs_recheck"
        | "work_missing";
    };

/**
 * Links work to a finding or says why a failed step needs none, with or
 * without signal and after the inspection is finished. A repeat of the link
 * there is returns it. Hum judges it again when it arrives, and one that
 * lost to someone else's answer waits under Needs review.
 */
export function answerFinding<W extends StepWork>(
  store: DeviceStore,
  order: Order,
  resultId: string,
  answer: FindingResponseInput,
  orders: readonly W[],
  now: string,
): AnswerFindingResult {
  const checklist = checklistOf(store, order);
  const step = checklist.results.find((r) => r.id === resultId)?.step_id;
  const finding =
    step && stepAnswers(checklist, orders, order.id).findings.get(step);
  const input = parseFindingResponseInput(answer);
  if (!finding || !input) return { ok: false, problem: "invalid" };
  if (
    finding.work_order_id !== null &&
    (!finding.another_repair ||
      (input.kind === "link" &&
        finding.repairs?.some((r) => r.id === input.linked_work_order_id)))
  ) {
    const same =
      input.kind === "link" &&
      finding.work_order_id === input.linked_work_order_id &&
      checklist.responses.findLast(
        (r) => r.linked_work_order_id === finding.work_order_id,
      );
    return same ? { ok: true, id: same.id } : { ok: false, problem: "linked" };
  }
  if (input.kind === "no_action" && finding.kind === "reading")
    return { ok: false, problem: "needs_recheck" };
  if (finding.decision || finding.settled_by)
    return { ok: false, problem: "decided" };
  if (input.kind === "link") {
    const linked = orders.find((w) => w.id === input.linked_work_order_id);
    if (!linked || linked.id === order.id || !mayLinkTo(linked.status))
      return { ok: false, problem: "work_missing" };
  }
  const { record_id } = store.create(RESPONSE, order.site_id, {
    work_order_id: order.id,
    result_id: resultId,
    decided_at: now,
    ...input,
  });
  return { ok: true, id: record_id };
}

/** The work orders linked to each step, including creates waiting to sync. */
export function followUpsByStep<
  W extends { follow_up_of?: string | null; follow_up_step_id?: string | null },
>(orders: readonly W[], workOrderId: string): Map<string, W[]> {
  const out = new Map<string, W[]>();
  for (const work of orders) {
    if (work.follow_up_of !== workOrderId || !work.follow_up_step_id) continue;
    const linked = out.get(work.follow_up_step_id);
    if (linked) linked.push(work);
    else out.set(work.follow_up_step_id, [work]);
  }
  return out;
}

/** Batch the site once. Only pulled evidence can remove a step from Review. */
export function unassignedReadings(
  store: DeviceStore,
  siteId: string,
  jobs: readonly (StepWork & { code: string | null })[],
) {
  const visible = new Map(jobs.map((job) => [job.id, job]));
  return confirmedReadings(store, siteId).flatMap(({ finding: f, step }) => {
    const order = visible.get(f.inspection_id);
    return order &&
      f.open &&
      !f.responsible_id &&
      (!f.work_order_id || visible.has(f.work_order_id))
      ? [
          {
            table: "work_order",
            id: order.id,
            step: step.id,
            name: step.title,
            code: order.code,
          },
        ]
      : [];
  });
}

/** The same chronology for Inbox details and Review, excluding queued changes. */
export function confirmedReadings(
  store: Pick<DeviceStore, "confirmedRecords" | "records" | "outbox">,
  siteId: string,
  onlyStep?: string,
) {
  const held = (table: string) =>
    store.confirmedRecords(table).filter((r) => r.site_id === siteId);
  const steps = new Map(
    held(STEP).flatMap((r) => {
      if (onlyStep && r.id !== onlyStep) return [];
      const step = checklistStepOf({ ...r.data, version: r.version });
      return step?.kind === "reading" ? [[step.id, step] as const] : [];
    }),
  );
  if (!steps.size) return [];
  const results = held(RESULT).flatMap((r) => {
    const result = checklistResultOf(r.data);
    const step = result && steps.get(result.step_id);
    return result && step && findingIn(step, result) ? [result] : [];
  });
  if (!results.length) return [];
  const responses = held(RESPONSE).flatMap(
    (r) => findingResponseOf(r.data) ?? [],
  );
  const rows = held(RECHECK);
  const rechecks = rows.flatMap((r) => findingRecheckOf(r.data) ?? []);
  const noRepair = new Set(
    rows.filter((r) => r.data.no_repair === true).map((r) => r.id),
  );
  const moves = movesOf(store, true);
  const orders = held("work_order").flatMap(
    ({ id, data }): ChecklistFindingWork[] => {
      if (!isWorkOrderStatus(data.status)) return [];
      const removed = !!(data.deleted_at || data.undone_at);
      return [
        {
          id,
          removed,
          status: removed ? "cancelled" : data.status,
          lead_id: typeof data.lead_id === "string" ? data.lead_id : null,
          follow_up_step_id:
            typeof data.follow_up_step_id === "string"
              ? data.follow_up_step_id
              : null,
          created_at:
            typeof data.created_at === "string" ? data.created_at : null,
          moves: moves.get(id) ?? [],
        },
      ];
    },
  );
  return checklistFindings({
    steps: [...steps.values()],
    results,
    responses,
    rechecks,
    noRepair,
    orders,
  }).flatMap((finding) => {
    const step = steps.get(finding.step_id);
    return step ? [{ finding, step }] : [];
  });
}
