import { t } from "@hum/i18n/mobile";
import {
  compareFixes,
  creditedWords,
  parseSimilarFixes,
  partsCountForCloseOut,
  recordedProblem,
  type SimilarFix,
  type WorkOrder,
  type WorkOrderEvent,
  workOrderEventOf,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import type { SyncLane, Trigger } from "../sync/lane.ts";
import { formatPhoneDuration } from "./hold-model.ts";
import type { WorkOrderNode } from "./store.ts";
import type { PhoneWorkOrders } from "./WorkOrdersScreen";

export function similarReader(
  server: string,
  token: string,
  options: ApiOptions = {},
) {
  const call = apiCaller(server, () => null, options);
  return (id: string, signal: AbortSignal) =>
    call(
      `/api/work-orders/${encodeURIComponent(id)}/similar-fixes`,
      { method: "GET", secret: true, token, signal },
      parseSimilarFixes,
    );
}

/** Null means the sheet did not receive a completed attempt. */
export function fixSync(start: SyncLane["sync"]) {
  return (
    signal: AbortSignal,
    trigger: Trigger = "sync",
    onFailure?: () => void,
  ) =>
    new Promise<boolean | null>((resolve) => {
      if (signal.aborted) {
        resolve(false);
        return;
      }
      const abort = () => done(false);
      const limit = setTimeout(() => done(null), 30000);
      let settle: ReturnType<typeof setTimeout> | undefined;
      let waiting = true;
      function done(success: boolean | null) {
        waiting = false;
        clearTimeout(limit);
        clearTimeout(settle);
        signal.removeEventListener("abort", abort);
        resolve(success);
      }
      signal.addEventListener("abort", abort);
      start(trigger, (success, kind) => {
        if (!waiting) return;
        waiting = false;
        clearTimeout(limit);
        if (kind === "failed") onFailure?.();
        // Let the phone render the outbox and rows updated by this run first.
        settle = setTimeout(() => done(kind === "skipped" ? null : success), 0);
      });
    });
}

type Source = Pick<
  PhoneWorkOrders,
  | "orders"
  | "assets"
  | "guest"
  | "personId"
  | "may"
  | "closeOut"
  | "timeSheetOf"
  | "partIssueAccess"
  | "similar"
>;

export function visibleOrders(data: Omit<Source, "assets">, order: WorkOrder) {
  const siteReader = !data.guest && data.may("readSiteRecords");
  return new Map(
    data.orders
      .filter(
        (w) =>
          w.site_id === order.site_id &&
          (data.guest ? w.assignee_ids.includes(data.personId) : siteReader),
      )
      .map((w) => [w.id, w]),
  );
}

const finished = (w: WorkOrder) =>
  w.status === "complete" || w.status === "closed";

/** The listed work this phone holds and still sees as finished. */
export function liveFixes(
  data: Omit<Source, "assets">,
  order: WorkOrder,
  fixes: SimilarFix[],
) {
  const visible = visibleOrders(data, order);
  if (!visible.has(order.id)) return [];
  return fixes
    .filter((f) => {
      const w = visible.get(f.id);
      return f.id !== order.id && w && finished(w);
    })
    .slice(0, 3);
}

/** A work order's recorded problem as this phone shows it, unsent changes too. */
const problemOf = (data: Pick<Source, "closeOut">, w: WorkOrder) =>
  recordedProblem(data.closeOut?.shown(w.id));

/** The open work order's problem, where it orders the list: only on an asset. */
const openProblem = (data: Pick<Source, "closeOut">, order: WorkOrder) =>
  order.asset_id === null ? null : problemOf(data, order);

/** Whether finished work has the open work order's recorded problem, on its own asset. */
function problemMatch(data: Pick<Source, "closeOut">, order: WorkOrder) {
  const problem = openProblem(data, order);
  return problem === null
    ? null
    : (w: WorkOrder) =>
        w.asset_id === order.asset_id && problemOf(data, w) === problem;
}

const unsent = (w: WorkOrderNode) =>
  w.sync !== "synced" && w.sync !== "needs_review";

/**
 * The finished work Hum could list, each with what decides that, as this phone
 * holds it now. Work on an asset the phone can't place counts too, as does
 * whatever is in `listed`.
 */
function sourceMarks(
  data: Source,
  order: WorkOrder,
  listed: readonly SimilarFix[] = [],
) {
  const assets = new Map(data.assets.map((a) => [a.id, a]));
  const own = assets.get(order.asset_id ?? "");
  const ids = new Set(listed.map(({ id }) => id));
  const matches = problemMatch(data, order);
  const related = (w: WorkOrder) => {
    if (order.asset_id === null || w.asset_id === null)
      return (
        w.asset_id === order.asset_id && w.location_id === order.location_id
      );
    if (w.asset_id === order.asset_id) return true;
    const other = assets.get(w.asset_id);
    return (
      !own ||
      !other ||
      (!!own.asset_type_id && own.asset_type_id === other.asset_type_id)
    );
  };
  const marks = new Map([[order.id, order.status_since]]);
  for (const w of visibleOrders(data, order).values()) {
    if (w.id === order.id || w.version === 0 || !finished(w)) continue;
    if (!related(w) && !ids.has(w.id)) continue;
    const asset = assets.get(w.asset_id ?? "");
    marks.set(
      w.id,
      JSON.stringify([
        w.version,
        w.status,
        w.status_since,
        w.work_type,
        w.asset_id,
        w.location_id,
        asset?.asset_type_id,
        asset?.code,
        asset?.name,
        unsent(w),
        // A match can bring in work that wasn't listed, once Hum has it.
        matches && w.asset_id === order.asset_id
          ? [matches(w), w.details_unsent]
          : null,
      ]),
    );
  }
  return marks;
}

/** What a listed work order says that isn't on the work order itself. */
function wordsMark(data: Source, w: WorkOrderNode) {
  const notes = data.closeOut?.shown(w.id);
  // A fixed time, so a timer left running doesn't count as a change.
  const sheet = data.timeSheetOf(w.id, w.status_since);
  return JSON.stringify([
    notes?.version,
    notes?.problem,
    notes?.cause,
    notes?.remedy,
    notes?.parts_used,
    sheet.worked_ms,
    stock(data, w),
    // So its arrival at Hum counts as a change, whatever it said.
    w.details_unsent,
  ]);
}

function wordsMarks(data: Source, order: WorkOrder, ids: Iterable<string>) {
  const visible = visibleOrders(data, order);
  const marks = new Map<string, string>();
  for (const id of ids) {
    const w = visible.get(id);
    if (w) marks.set(id, wordsMark(data, w));
  }
  return marks;
}

const sameMarks = (
  a: ReadonlyMap<string, string>,
  b: ReadonlyMap<string, string>,
) => a.size === b.size && [...a].every(([id, mark]) => b.get(id) === mark);

/** What the phone held when it asked Hum for a list, to tell when it is out of date. */
export interface Basis {
  sources: Map<string, string>;
  words: Map<string, string>;
  /** The open work order's own recorded problem, which orders the list. */
  problem: string | null;
  /** A change to its details still waited to reach Hum, so Hum may have ranked by an older problem. */
  unsent: boolean;
}

/** Taken before asking. `last` is the list being replaced. */
export function basisOf(
  data: Source,
  order: WorkOrderNode,
  last: readonly SimilarFix[],
): Basis {
  const sources = sourceMarks(data, order);
  // The work Hum will most likely list, so a change while it answers shows.
  const visible = visibleOrders(data, order);
  const matches = problemMatch(data, order);
  const rank = (w: WorkOrder) => ({
    id: w.id,
    own: w.asset_id === order.asset_id,
    same_problem: matches?.(w) ?? false,
    same_type: w.work_type === order.work_type,
    at: Date.parse(w.status_since),
  });
  const likely = [...sources.keys()]
    .flatMap((id) => (id === order.id ? [] : (visible.get(id) ?? [])))
    .map(rank)
    .sort(compareFixes)
    .slice(0, 3);
  return {
    sources,
    words: wordsMarks(
      data,
      order,
      new Set([...likely, ...last].map(({ id }) => id)),
    ),
    problem: openProblem(data, order),
    unsent: !!order.details_unsent,
  };
}

/** The basis once Hum answered: listed work that has only just reached the phone counts as held. */
export function answeredBasis(
  asked: Basis,
  data: Source,
  order: WorkOrder,
  fixes: readonly SimilarFix[],
): Basis {
  const now = sourceMarks(data, order, fixes);
  const sources = new Map(asked.sources);
  const words = new Map<string, string>();
  for (const { id } of fixes) {
    const mark = now.get(id);
    if (mark !== undefined && !sources.has(id)) sources.set(id, mark);
    const said = asked.words.get(id);
    if (said !== undefined) words.set(id, said);
  }
  const unread = fixes.map(({ id }) => id).filter((id) => !words.has(id));
  for (const [id, mark] of wordsMarks(data, order, unread)) words.set(id, mark);
  return { ...asked, sources, words };
}

/** Whether the open work order's problem changed here and Hum doesn't have it yet. */
export const problemWaits = (
  basis: Basis,
  data: Source,
  order: WorkOrderNode,
): boolean =>
  !!order.details_unsent && basis.problem !== openProblem(data, order);

/** What changed on this phone since Hum gave a list: which work it could name, or what that work says. */
export function changedSince(
  basis: Basis,
  data: Source,
  order: WorkOrderNode,
  fixes: readonly SimilarFix[],
): "sources" | "words" | null {
  if (
    basis.problem !== openProblem(data, order) ||
    (basis.unsent && !order.details_unsent)
  )
    return "sources";
  if (!sameMarks(basis.sources, sourceMarks(data, order, fixes)))
    return "sources";
  const words = wordsMarks(
    data,
    order,
    fixes.map(({ id }) => id),
  );
  return sameMarks(basis.words, words) ? null : "words";
}

/** Rows whose details still agree with what the phone held when Hum was asked. */
export function currentFixes(
  data: Source,
  order: WorkOrder,
  fixes: SimilarFix[],
  basis: Basis,
) {
  const visible = visibleOrders(data, order);
  const live = liveFixes(data, order, fixes);
  const current = live.filter((fix) => {
    const source = visible.get(fix.id);
    const words = basis.words.get(fix.id);
    return (
      source &&
      !source.details_unsent &&
      (words === undefined || words === wordsMark(data, source))
    );
  });
  return { current, partial: current.length < live.length };
}

/** Whether a change made here to any of these still waits to reach Hum. */
export const waitsToSend = (
  orders: readonly WorkOrderNode[],
  fixes: readonly { id: string }[],
) =>
  orders.some(
    (w) =>
      (unsent(w) || w.details_unsent) && fixes.some(({ id }) => id === w.id),
  );

type Completion = Pick<
  WorkOrderEvent,
  "work_order_id" | "created_at" | "made_at" | "id" | "kind" | "to_status"
>;

export function completionDates(
  store: Pick<DeviceStore, "records">,
  pending: readonly WorkOrderEvent[],
) {
  const events = store
    .records("work_order_event")
    .flatMap(({ data }) =>
      data.to_status === "complete" ? (workOrderEventOf(data) ?? []) : [],
    );
  return latestCompletions([...events, ...pending]);
}

export function latestCompletions(events: readonly Completion[]) {
  const last = new Map<string, Completion>();
  for (const event of events) {
    if (event.kind !== "moved" || event.to_status !== "complete") continue;
    const prev = last.get(event.work_order_id);
    if (
      !prev ||
      (Date.parse(event.created_at) - Date.parse(prev.created_at) ||
        event.id.localeCompare(prev.id)) > 0
    )
      last.set(event.work_order_id, event);
  }
  return new Map(
    [...last].map(([id, e]) => [
      id,
      e.made_at && Date.parse(e.made_at) < Date.parse(e.created_at)
        ? e.made_at
        : e.created_at,
    ]),
  );
}

function stock(data: Omit<Source, "assets">, w: WorkOrder) {
  if (data.guest || data.partIssueAccess?.siteId !== w.site_id) return [];
  const issues =
    data.partIssueAccess.api.movements?.snapshot(w.site_id, {
      work_order_id: w.id,
    })?.issues ?? [];
  // The phone syncs movement quantities, but the catalogue needs signal.
  return issues
    .filter((i) => partsCountForCloseOut(i) && i.remaining_quantity > 0)
    .map((i) => ({
      quantity: i.remaining_quantity,
      name: t("mobile.similar.partUnknown"),
    }));
}

export type PhoneFix = Omit<SimilarFix, "completed_at"> & {
  completed_at: string | null;
  /** Has the open work order's recorded problem, so the AI lines count it (`countedFixes`). */
  same_problem?: true;
};

/** `listable` leaves work out before the limit of three, so the next in order takes its place. */
export function heldFixes(
  data: Omit<Source, "assets">,
  order: WorkOrder,
  now: string,
  listable: (w: WorkOrderNode) => boolean = () => true,
): PhoneFix[] {
  const visible = visibleOrders(data, order);
  if (!visible.has(order.id)) return [];
  const dates = data.similar?.completions();
  const completedAt = (w: WorkOrder) => dates?.get(w.id) ?? w.status_since;
  // A guest's phone gets no history, so it holds closed work without its
  // completion. The closing date never dates that work, nor puts it among
  // dated work; it only orders the undated.
  const undated = (w: WorkOrder) =>
    data.guest && w.status === "closed" && !dates?.has(w.id);
  const own = finished(order) ? Date.parse(completedAt(order)) : Infinity;
  const matches = problemMatch(data, order);
  return [...visible.values()]
    .filter(
      (w) =>
        w.id !== order.id &&
        w.version > 0 &&
        w.code &&
        finished(w) &&
        listable(w) &&
        w.asset_id === order.asset_id &&
        (order.asset_id !== null || w.location_id === order.location_id),
    )
    .map((w) => ({ w, at: completedAt(w), dated: !undated(w) }))
    .filter(
      ({ w, at }) =>
        Date.parse(at) < own || (Date.parse(at) === own && w.id < order.id),
    )
    .map((held) => ({
      ...held,
      rank: {
        id: held.w.id,
        own: true,
        same_problem: matches?.(held.w) ?? false,
        same_type: held.w.work_type === order.work_type,
        at: Date.parse(held.at),
        undated: !held.dated,
      },
    }))
    .sort((a, b) => compareFixes(a.rank, b.rank))
    .slice(0, 3)
    .map(({ w, at, dated, rank }) => {
      const notes = data.closeOut?.shown(w.id);
      const sheet = data.timeSheetOf(w.id, now);
      return {
        id: w.id,
        code: w.code ?? "",
        problem: notes?.problem?.text ?? w.title,
        ...(!notes?.problem && w.title_by ? { problem_by: w.title_by } : {}),
        ...(rank.same_problem ? { same_problem: true } : {}),
        cause: notes?.cause?.text ?? null,
        remedy: notes?.remedy?.text ?? null,
        parts: notes?.parts_used?.length
          ? notes.parts_used.map(({ name, quantity }) => ({ name, quantity }))
          : stock(data, w),
        worked_ms: data.guest
          ? (sheet.people.find((p) => p.person_id === data.personId)
              ?.total_ms ?? 0)
          : sheet.worked_ms,
        completed_at: dated ? at : null,
        other_asset: null,
      };
    });
}

export function fixText(fix: PhoneFix, here: string, zone: string) {
  const other = fix.other_asset;
  const where = other
    ? t("mobile.similar.same", { asset: other.code ?? other.name })
    : here;
  const date =
    fix.completed_at === null
      ? t("mobile.similar.dateUnknown")
      : new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: zone,
        }).format(new Date(fix.completed_at));
  const fields = [
    { label: t("mobile.similar.cause"), value: fix.cause },
    { label: t("mobile.similar.remedy"), value: fix.remedy },
    {
      label: t("mobile.similar.parts"),
      value: fix.parts
        .map(({ name, quantity }) =>
          t("mobile.similar.part", { name, quantity }),
        )
        .join(", "),
    },
    {
      label: t("mobile.similar.time"),
      value: fix.worked_ms > 0 ? formatPhoneDuration(fix.worked_ms) : null,
    },
  ].filter((row): row is { label: string; value: string } => !!row.value);
  const note =
    !fix.cause && !fix.remedy && !fix.parts.length
      ? t("mobile.similar.notes")
      : null;
  const label = [
    creditedWords(fix.problem, fix.problem_by),
    fix.code,
    where,
    date,
    note,
    ...fields.map((row) => `${row.label} ${row.value}`),
  ]
    .filter(Boolean)
    .join(". ");
  return { where, date, fields, note, label };
}
