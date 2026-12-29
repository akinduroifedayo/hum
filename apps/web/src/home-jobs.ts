import {
  currentSite,
  type HoldReason,
  hasPersonalList,
  type MonitorFailure,
  type MonitorLoss,
  mayHere,
  monitorRefusal,
  openToday,
  type Role,
  type Session,
  type TimeCategory,
  todayLists,
  type WorkOrder,
  type WorkOrderDetail,
} from "@hum/session";
import {
  type HoldPanelView,
  holdPanelOf,
  type TimeStripView,
  timeStripOf,
} from "./work-order-hold-model.ts";
import type { WorkOrders } from "./work-orders/useWorkOrders.ts";
import type {
  SiteWorkOrdersView,
  WorkOrdersFailure,
} from "./work-orders-api.ts";
import type { DetailState } from "./work-orders-model.ts";

export interface HomeJobsInput {
  session: Session;
  personId: string;
  works: Pick<WorkOrders, "list" | "details">;
  /** The job the person picked or came back to. */
  chosen: string | null;
  holdReasons: readonly HoldReason[];
  now: Date;
}

export type HomeJobDetail =
  | { state: "loading" }
  | { state: "failed"; failure: MonitorFailure }
  | {
      state: "ready";
      detail: WorkOrderDetail;
      /** The same hold and timer the full record shows. */
      hold: HoldPanelView | null;
      time: TimeStripView;
      as_of: string;
      /** Why the last read failed; the rest is then an earlier answer. */
      failure: MonitorFailure | null;
    };

export type HomeJobs =
  | { state: "hidden" }
  | { state: "loading" }
  | { state: "failed"; failure: MonitorFailure }
  | { state: "lost"; loss: MonitorLoss }
  | {
      state: "ready";
      active: readonly WorkOrder[];
      to_do: readonly WorkOrder[];
      on_hold: readonly WorkOrder[];
      /** Null on an empty shift. */
      selected: { order: WorkOrder; detail: HomeJobDetail } | null;
      as_of: string;
      failure: MonitorFailure | null;
    };

function troubleOf(failure: WorkOrdersFailure): {
  loss: MonitorLoss | null;
  failure: MonitorFailure;
} {
  const refusal = monitorRefusal(failure.error);
  return {
    loss: refusal.kind === "lost" ? refusal.loss : null,
    failure: refusal.kind === "failed" ? refusal.reason : "failed",
  };
}

const isGone = (state: DetailState | undefined): boolean =>
  (state?.kind === "failed" || state?.kind === "stale") &&
  troubleOf(state.failure).loss !== null;

function detailOf(
  state: DetailState | undefined,
  view: SiteWorkOrdersView,
  { session, personId, holdReasons, now }: HomeJobsInput,
): HomeJobDetail {
  if (!state || state.kind === "loading") return { state: "loading" };
  if (state.kind === "failed")
    return { state: "failed", failure: troubleOf(state.failure).failure };
  const roles: Role[] = [
    ...(session.rolesAt[session.currentSiteCode] ?? []),
    ...(session.companyRole ? [session.companyRole] : []),
  ];
  const viewer = { id: personId, name: session.person.name, roles };
  const { time_zone } = currentSite(session);
  const at = now.toISOString();
  const { detail } = state;
  return {
    state: "ready",
    detail,
    hold: holdPanelOf(
      detail,
      holdReasons,
      viewer,
      (action) => mayHere(session, action),
      view.crews,
      time_zone,
      at,
    ),
    time: timeStripOf(detail, viewer, view.people, view.crews, time_zone, at),
    as_of: state.at,
    failure: state.kind === "stale" ? troubleOf(state.failure).failure : null,
  };
}

/**
 * A person's shift on Home, beside the job they are looking at. It reads the
 * same lists and details as the work order page, whose list carries neither
 * completions nor time logged on other people's work, so both are left out.
 */
export function homeJobsOf(input: HomeJobsInput): HomeJobs {
  const { session, personId, works, chosen, now } = input;
  const { list, details } = works;
  if (session.guest || !hasPersonalList({ guest: false, shown: session }))
    return { state: "hidden" };
  if (list.kind === "loading") return { state: "loading" };
  const trouble = list.kind === "failed" ? troubleOf(list.failure) : null;
  if (trouble?.loss) return { state: "lost", loss: trouble.loss };
  const { view, at } = list;
  if (!view || at === null)
    return { state: "failed", failure: trouble?.failure ?? "failed" };
  const site = currentSite(session);
  if (view.work_orders.some((order) => order.site_id !== site.id))
    return { state: "loading" };
  const jobs = openToday(
    todayLists(
      view.work_orders.filter((order) => !isGone(details[order.id])),
      {
        personId,
        crews: view.crews,
        shifts: view.shifts,
        now,
        timeZone: site.time_zone,
        worked: new Set(),
        completions: new Map(),
      },
    ),
    (order) => order.status,
  );
  const listed = [...jobs.active, ...jobs.to_do, ...jobs.on_hold];
  const order = listed.find(({ id }) => id === chosen) ?? listed[0];
  return {
    state: "ready",
    ...jobs,
    selected: order
      ? { order, detail: detailOf(details[order.id], view, input) }
      : null,
    as_of: at,
    failure: trouble?.failure ?? null,
  };
}

/**
 * The timer button beside a job, or null for none. Stopping needs a time type
 * to log under.
 */
export function timerButtonOf(
  { myTimer }: Pick<TimeStripView, "myTimer">,
  categories: readonly TimeCategory[],
): TimerPress["kind"] | null {
  if (myTimer.canStart) return "start";
  return myTimer.canStop && categories.length > 0 ? "stop" : null;
}

/**
 * Whether the page has a timer button beside `My shift`, even one that can't
 * be pressed now. Null until that is known; `categories` is null until read.
 */
export function timerShown(
  jobs: HomeJobs,
  categories: readonly TimeCategory[] | null,
): boolean | null {
  if (jobs.state === "loading") return null;
  const detail = jobs.state === "ready" ? jobs.selected?.detail : undefined;
  if (detail?.state === "loading") return null;
  if (detail?.state !== "ready") return false;
  if (categories === null && detail.time.myTimer.canStop) return null;
  return timerButtonOf(detail.time, categories ?? []) !== null;
}

export type TimerPress = { kind: "start" } | { kind: "stop"; category: string };

export type TimerAnswer =
  | { ok: true }
  | { ok: false; error: WorkOrdersFailure | { error: "not_offered" } };

export interface JobTimerInput extends HomeJobsInput {
  online: boolean;
  works: Pick<
    WorkOrders,
    "list" | "details" | "logTime" | "loadDetail" | "reload"
  >;
}

/** `read` answers with current rights and records, so each press is checked again. */
export function createJobTimer({ read }: { read: () => JobTimerInput }) {
  let busy = false;
  return async (id: string, press: TimerPress): Promise<TimerAnswer> => {
    const input = read();
    const jobs = homeJobsOf({ ...input, chosen: id });
    const job = jobs.state === "ready" ? jobs.selected : null;
    const timer =
      job?.order.id === id && job.detail.state === "ready"
        ? job.detail.time.myTimer
        : null;
    const offered = press.kind === "start" ? timer?.canStart : timer?.canStop;
    if (busy || !input.online || !offered)
      return { ok: false, error: { error: "not_offered" } };
    busy = true;
    try {
      const { works } = input;
      const result = await works.logTime(
        id,
        press.kind === "start"
          ? press
          : {
              kind: "stop",
              reason: "stopped_by_me",
              category: press.category,
            },
      );
      if (result.ok) return { ok: true };
      // An unanswered entry may still have been saved.
      works.loadDetail(id);
      works.reload();
      return { ok: false, error: result.error };
    } finally {
      busy = false;
    }
  };
}
