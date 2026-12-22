import type { BacklogFilters } from "./backlog-report.ts";
import type { MonitorPosition, MonitorWidget } from "./monitor.ts";
import type {
  MonitorFailure,
  MonitorSlot,
  MonitorState,
} from "./monitor-controller.ts";
import type { Action } from "./roles.ts";
import { currentSite, mayHere, type Session } from "./sample-session.ts";
import { isDay } from "./schedule.ts";

/** In Home's order. Null leaves the right to the platform's own destination. */
const rules = {
  new_work_order: null,
  assign_work: "planWorkOrders",
  report_problem: "sendAppRequest",
  flag_equipment: "flagEquipment",
  request_triage: "triageRequests",
  work_order_review: "closeWorkOrders",
  conflict_review: "settleAnyConflict",
  purchase_approvals: "decidePurchases",
  people: "managePeople",
  site_settings: "editSites",
  inbox: null,
  my_requests: null,
} as const satisfies Record<string, Action | null>;

export type HomeShortcutId = keyof typeof rules;
export const homeShortcutIds = Object.keys(rules) as HomeShortcutId[];

export interface UnreadCount {
  count: number;
  /** There are more than `count`. */
  more: boolean;
}

/** An existing screen or form, which makes its own checks once open. */
export interface HomeDestination {
  open: () => void;
  openDay?: ((day: string) => void) | undefined;
  unread?: UnreadCount;
}

/** Only what this person can open now. */
export type HomeDestinations = {
  readonly [Id in HomeShortcutId]?: HomeDestination | undefined;
};

export interface HomeAccess {
  person_id: string;
  session: Session;
  destinations: HomeDestinations;
  /** Opens a work order's full record, which checks access to it again. */
  openJob?: ((id: string) => void) | undefined;
}

export interface HomeShortcut {
  id: HomeShortcutId;
  /** Null when there is none, or it isn't known. */
  unread: UnreadCount | null;
}

export interface HomeState {
  filters: BacklogFilters;
  follows: readonly MonitorWidget[];
  position: MonitorPosition;
  /** The job on show, if any. */
  job?: string;
  planner_day?: string;
}

function destinationOf(
  { session, destinations }: HomeAccess,
  id: HomeShortcutId,
): HomeDestination | null {
  const action = rules[id];
  if (session.guest || (action !== null && !mayHere(session, action)))
    return null;
  return destinations[id] ?? null;
}

type HomeVisitor = Pick<HomeAccess, "person_id" | "session">;

const visitorOf = ({ person_id, session }: HomeVisitor) =>
  JSON.stringify([
    person_id,
    session.currentSiteCode,
    mayHere(session, "readSiteRecords"),
  ]);

/** Remembers the Home someone left for another screen. */
export function createHomeReturn(read: () => HomeVisitor) {
  let visit: { visitor: string; home: HomeState } | null = null;
  return {
    leave(home: HomeState): void {
      visit = { visitor: visitorOf(read()), home };
    },
    /** The Home to return to, once. Null after the person, site or access changes. */
    back(): HomeState | null {
      const from = visit;
      visit = null;
      return from?.visitor === visitorOf(read()) ? from.home : null;
    },
  };
}

/** `read` answers with current rights, so each press is checked again. */
export function createHomeShortcuts({ read }: { read: () => HomeAccess }) {
  const visit = createHomeReturn(read);
  return {
    list(): HomeShortcut[] {
      const access = read();
      return homeShortcutIds.flatMap((id) => {
        const destination = destinationOf(access, id);
        if (!destination) return [];
        const { unread } = destination;
        return [{ id, unread: unread && unread.count > 0 ? unread : null }];
      });
    },
    /** False, opening nothing, when the person may no longer go there. */
    open(id: HomeShortcutId, home: HomeState): boolean {
      const access = read();
      const destination = destinationOf(access, id);
      if (!destination) return false;
      visit.leave(home);
      destination.open();
      return true;
    },
    /** As `open`, for a job's full record. Home comes back with that job. */
    openJob(job: string, home: HomeState): boolean {
      const { session, openJob } = read();
      if (!openJob || !(session.guest || mayHere(session, "readSiteRecords")))
        return false;
      visit.leave({ ...home, job });
      openJob(job);
      return true;
    },
    openDay(day: string, home: HomeState): boolean {
      const openDay = destinationOf(read(), "assign_work")?.openDay;
      if (!openDay || !isDay(day)) return false;
      visit.leave({ ...home, planner_day: day });
      openDay(day);
      return true;
    },
    back: visit.back,
  };
}

export interface HomeFigure {
  /** Null while unread, which isn't zero. */
  count: number | null;
  as_of: string | null;
  stale: boolean;
  failure: MonitorFailure | null;
}

export type HomeSummary = Record<
  "assigned_work" | "maintenance" | "low_stock" | "backlog",
  HomeFigure
>;

/** An Admin's compact summary. Purchases are never part of it. */
export function homeSummary(
  session: Session,
  { lost, widgets }: MonitorState,
): HomeSummary | null {
  if (lost !== null || session.guest || !mayHere(session, "managePeople"))
    return null;
  const site = currentSite(session).id;
  const figure = <T>(
    { value, stale, failure }: MonitorSlot<T>,
    count: (data: T) => number,
  ): HomeFigure =>
    value?.site_id === site
      ? { count: count(value.data), as_of: value.as_of, stale, failure }
      : { count: null, as_of: null, stale: false, failure };
  return {
    assigned_work: figure(widgets.assigned_work, (work) => work.orders.length),
    maintenance: figure(widgets.maintenance, (due) => due.rows.length),
    low_stock: figure(widgets.low_stock, (stock) => stock.items.length),
    backlog: figure(widgets.backlog, ({ after }) => after.orders.length),
  };
}
