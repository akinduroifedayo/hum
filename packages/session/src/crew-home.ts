import { type CrewLeads, crewsLedBy } from "./crew-lead.ts";
import type { CrewTimers } from "./crew-time.ts";
import {
  createHomeReturn,
  type HomeAccess,
  type HomeState,
} from "./home-shortcuts.ts";
import type { MonitorOrder } from "./monitor.ts";
import type { MonitorFailure, MonitorState } from "./monitor-controller.ts";
import type { Role } from "./roles.ts";
import { currentSite, mayHere } from "./sample-session.ts";
import {
  byScheduledDay,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  siteToday,
} from "./schedule.ts";
import {
  byTodayOrder,
  holdsPersonalWork,
  openToday,
  todayLists,
} from "./today.ts";
import { notStartedStatuses } from "./work-order-lifecycle.ts";
import {
  type ReadinessCheckName,
  unmetChecks,
} from "./work-order-readiness.ts";
import { openHold, type WorkOrderHold } from "./work-order-time.ts";
import type { WorkOrder } from "./work-orders.ts";

// The crew a person leads or supervises, beside their own work (#1313).

export interface CrewOrder extends MonitorOrder {
  asset: string | null;
  location: string | null;
  scheduled_start_time: string | null;
  hold: { reason: string; since: string } | null;
  /** Readiness checks that apply and aren't met. */
  unmet: ReadinessCheckName[];
}

/** `unknown` whenever confirmed time can't tell: never a guess at Free. */
export type CrewMemberStatus =
  | { kind: "working"; order_id: string; since: string }
  | { kind: "free" }
  | { kind: "unknown" };

export interface CrewMemberWork {
  person_id: string;
  name: string;
  status: CrewMemberStatus;
  /** Work order ids, soonest first. */
  upcoming: string[];
  blocked: string[];
}

export type MyWork =
  | { kind: "idle" }
  | { kind: "next"; order_id: string }
  /** `since` is when the person's own timer started, or null while stopped. */
  | { kind: "active"; order_id: string; since: string | null };

export interface CrewHomeData {
  /** The site's calendar day it was read on. */
  today: string;
  /** Null for someone without a personal list, which isn't idle. */
  mine: MyWork | null;
  led: { id: string; name: string; blocked: string[] }[];
  supervised: { id: string; name: string; members: CrewMemberWork[] }[];
  attention: string[];
  /** Each work order named above, once. */
  orders: CrewOrder[];
}

export type PlacedOrder = WorkOrder & {
  asset_name: string | null;
  location_name: string | null;
};

export interface CrewHomeFacts {
  person_id: string;
  /** Every role held at the site, the company role included. */
  roles: readonly Role[];
  now: Date;
  time_zone: string;
  crews: readonly SiteCrew[];
  leads: readonly CrewLeads[];
  people: readonly SitePerson[];
  shifts: readonly SiteShift[];
  orders: readonly PlacedOrder[];
  holds: readonly WorkOrderHold[];
  /** Null when the reader may not see time. */
  timers: CrewTimers | null;
  /** Work orders the person has logged time on. */
  worked: ReadonlySet<string>;
}

export type CrewReason = "on_hold" | "not_ready" | "late" | "complete";

/** Why a job needs someone now. None for work that is simply under way or due. */
export function crewReasons(
  order: Pick<CrewOrder, "status" | "unmet" | "scheduled_day">,
  today: string,
): CrewReason[] {
  const { status, unmet, scheduled_day } = order;
  if (status === "on_hold") return ["on_hold"];
  if (status === "complete") return ["complete"];
  if (!notStartedStatuses.has(status) || scheduled_day === null) return [];
  return [
    ...(unmet.length > 0 && scheduled_day <= today
      ? (["not_ready"] as const)
      : []),
    ...(scheduled_day < today ? (["late"] as const) : []),
  ];
}

const isBlocked = (reasons: readonly CrewReason[]) =>
  reasons.includes("on_hold") || reasons.includes("not_ready");

const isPersonally = (order: WorkOrder, person: string) =>
  order.lead_id === person || order.assignee_ids.includes(person);

/** Another crew's work stays that crew's, whoever is on it. */
const isCrewWork = (order: WorkOrder, crew: SiteCrew) =>
  order.crew_id === null
    ? crew.member_ids.some((person) => isPersonally(order, person))
    : order.crew_id === crew.id;

const supervises = (roles: readonly Role[]) => roles.includes("Supervisor");
const leadsTeams = (roles: readonly Role[]) => roles.includes("Team lead");

export const hasCrewDuty = (roles: readonly Role[]): boolean =>
  supervises(roles) || leadsTeams(roles);

function crewOrderOf(
  order: PlacedOrder,
  holds: readonly WorkOrderHold[],
): CrewOrder {
  const hold =
    order.status === "on_hold"
      ? openHold(holds.filter((each) => each.work_order_id === order.id))
      : null;
  return {
    id: order.id,
    code: order.code,
    title: order.title,
    ...(order.title_by && { title_by: order.title_by }),
    status: order.status,
    priority: order.priority,
    finish_by: order.finish_by,
    scheduled_day: order.scheduled_day,
    ...(order.approval !== undefined && { approval: order.approval }),
    asset: order.asset_name,
    location: order.location_name,
    scheduled_start_time: order.scheduled_start_time,
    hold: hold && { reason: hold.reason, since: hold.started_at },
    unmet: unmetChecks(order.readiness),
  };
}

/** The job their timer runs on, else work in progress, else the next one (#864). */
function myWork(facts: CrewHomeFacts): MyWork {
  const { active, to_do } = openToday(
    todayLists(facts.orders, {
      personId: facts.person_id,
      crews: facts.crews,
      shifts: facts.shifts,
      now: facts.now,
      timeZone: facts.time_zone,
      worked: facts.worked,
      completions: new Map(),
    }),
    (order) => order.status,
  );
  const timer = facts.timers?.working.get(facts.person_id);
  const timed = active.find((order) => order.id === timer?.order_id);
  const current = timed ?? active[0];
  if (current)
    return {
      kind: "active",
      order_id: current.id,
      since: timed && timer ? timer.since : null,
    };
  const [next] = to_do;
  return next ? { kind: "next", order_id: next.id } : { kind: "idle" };
}

/** What a reader with a crew duty sees, and only the jobs it names. */
export function crewHomeData(facts: CrewHomeFacts): CrewHomeData {
  const { person_id, roles, timers } = facts;
  const today = siteToday(facts.now, facts.time_zone);
  const orders = [...facts.orders].sort(byTodayOrder);
  const shown = new Map(
    orders.map((order) => [order.id, crewOrderOf(order, facts.holds)]),
  );
  const reasons = new Map(
    [...shown].map(([id, order]) => [id, crewReasons(order, today)]),
  );
  const blocked = orders.filter((order) =>
    isBlocked(reasons.get(order.id) ?? []),
  );
  const idsOf = (list: readonly WorkOrder[]) => list.map((order) => order.id);

  const statusOf = (person: string): CrewMemberStatus => {
    if (!timers || timers.left_on.has(person)) return { kind: "unknown" };
    const timer = timers.working.get(person);
    if (!timer) return { kind: "free" };
    return shown.has(timer.order_id)
      ? { kind: "working", ...timer }
      : { kind: "unknown" };
  };
  const memberOf = ({ id, name }: SitePerson): CrewMemberWork => ({
    person_id: id,
    name,
    status: statusOf(id),
    upcoming: idsOf(
      orders
        .filter(
          (order) =>
            notStartedStatuses.has(order.status) &&
            order.scheduled_day !== null &&
            order.scheduled_day >= today &&
            isPersonally(order, id),
        )
        .sort(byScheduledDay),
    ),
    blocked: idsOf(blocked.filter((order) => isPersonally(order, id))),
  });

  const reader = facts.people.find((person) => person.id === person_id);
  const led =
    reader && leadsTeams(roles)
      ? crewsLedBy(facts.crews, facts.leads, reader).map((crew) => ({
          id: crew.id,
          name: crew.name,
          blocked: idsOf(blocked.filter((order) => isCrewWork(order, crew))),
        }))
      : [];
  const supervised = supervises(roles)
    ? facts.crews
        .filter(
          (crew) =>
            crew.archived_at === null && crew.member_ids.includes(person_id),
        )
        .map((crew) => ({
          id: crew.id,
          name: crew.name,
          members: crew.member_ids.flatMap((id) => {
            const person = facts.people.find((p) => p.id === id && p.active);
            return person ? [memberOf(person)] : [];
          }),
        }))
    : [];
  const attention = supervises(roles)
    ? idsOf(orders.filter((order) => reasons.get(order.id)?.length))
    : [];
  const mine = holdsPersonalWork(roles) ? myWork(facts) : null;

  const named = new Set([
    ...(mine && mine.kind !== "idle" ? [mine.order_id] : []),
    ...led.flatMap((crew) => crew.blocked),
    ...supervised.flatMap((crew) =>
      crew.members.flatMap(({ status, upcoming, blocked }) => [
        ...(status.kind === "working" ? [status.order_id] : []),
        ...upcoming,
        ...blocked,
      ]),
    ),
    ...attention,
  ]);
  return {
    today,
    mine,
    led,
    supervised,
    attention,
    orders: [...shown.values()].filter((order) => named.has(order.id)),
  };
}

export interface CrewRow {
  order: CrewOrder;
  reasons: CrewReason[];
}

export interface CrewMemberRow {
  person_id: string;
  name: string;
  status:
    | { kind: "working"; order: CrewOrder; elapsed_ms: number }
    | { kind: "free" }
    | { kind: "unknown" };
  upcoming: CrewOrder[];
  blocked: CrewRow[];
}

export type CrewHomeGroup =
  | {
      kind: "my_work";
      work:
        | { kind: "idle" }
        | { kind: "next"; order: CrewOrder }
        | { kind: "active"; order: CrewOrder; elapsed_ms: number | null };
      /** Draw a summary in the same place, so the crew takes priority. */
      compact: boolean;
    }
  | { kind: "blocked"; crews: { id: string; name: string; rows: CrewRow[] }[] }
  | {
      kind: "crew";
      crews: { id: string; name: string; members: CrewMemberRow[] }[];
    }
  | { kind: "attention"; rows: CrewRow[] };

export type CrewHomeView =
  | { state: "none" }
  | { state: "loading" }
  | { state: "failed"; failure: MonitorFailure }
  /** An earlier answer is withheld: access has gone unconfirmed too long. */
  | { state: "expired"; failure: MonitorFailure | null; refreshing: boolean }
  | {
      state: "ready";
      as_of: string;
      stale: boolean;
      failure: MonitorFailure | null;
      /** Groups side by side on web, one above the other on phones. */
      arrangement: "beside" | "stacked";
      groups: CrewHomeGroup[];
    };

export interface CrewHomeAccess
  extends Pick<HomeAccess, "person_id" | "session"> {
  monitor: MonitorState;
  surface: "web" | "phone";
  now: Date;
  /** The existing work order screen, which makes its own checks. */
  openOrder: (order_id: string) => void;
}

function groupsOf(
  data: CrewHomeData,
  roles: readonly Role[],
  {
    surface,
    now,
    stale,
  }: Pick<CrewHomeAccess, "surface" | "now"> & {
    stale: boolean;
  },
): CrewHomeGroup[] {
  const byId = new Map(data.orders.map((order) => [order.id, order]));
  const ordersOf = (ids: readonly string[]) =>
    ids.flatMap((id) => byId.get(id) ?? []);
  const rowsOf = (ids: readonly string[]): CrewRow[] =>
    ordersOf(ids).map((order) => ({
      order,
      reasons: crewReasons(order, data.today),
    }));
  const elapsed = (since: string) =>
    Math.max(0, now.getTime() - Date.parse(since));

  // Free and working need a fresh read (#861); the rest shows with its date.
  const statusOf = (status: CrewMemberStatus): CrewMemberRow["status"] => {
    if (stale) return { kind: "unknown" };
    if (status.kind !== "working") return status;
    const order = byId.get(status.order_id);
    return order
      ? { kind: "working", order, elapsed_ms: elapsed(status.since) }
      : { kind: "unknown" };
  };
  const mineOf = (
    mine: MyWork,
  ): Extract<CrewHomeGroup, { kind: "my_work" }>["work"] => {
    const order = mine.kind === "idle" ? undefined : byId.get(mine.order_id);
    if (!order || mine.kind === "idle") return { kind: "idle" };
    if (mine.kind === "next") return { kind: "next", order };
    const timed = mine.since !== null && !stale;
    return {
      kind: "active",
      order,
      elapsed_ms: timed && mine.since ? elapsed(mine.since) : null,
    };
  };

  const groups: CrewHomeGroup[] = [];
  const supervisor = supervises(roles);
  if (data.mine && holdsPersonalWork(roles)) {
    const work = mineOf(data.mine);
    groups.push({
      kind: "my_work",
      work,
      compact: supervisor && surface === "phone" && work.kind !== "active",
    });
  }
  if (supervisor) {
    if (data.supervised.length > 0)
      groups.push({
        kind: "crew",
        crews: data.supervised.map(({ id, name, members }) => ({
          id,
          name,
          members: members.map((member) => ({
            person_id: member.person_id,
            name: member.name,
            status: statusOf(member.status),
            upcoming: ordersOf(member.upcoming),
            blocked: rowsOf(member.blocked),
          })),
        })),
      });
    // It already holds every blocked job, so a led crew's list isn't repeated.
    groups.push({ kind: "attention", rows: rowsOf(data.attention) });
  } else if (data.led.length > 0) {
    groups.push({
      kind: "blocked",
      crews: data.led.map(({ id, name, blocked }) => ({
        id,
        name,
        rows: rowsOf(blocked),
      })),
    });
  }
  return groups;
}

/** Judged by the rights held now, so a role that went takes its groups at once. */
export function crewHomeView({
  session,
  monitor,
  surface,
  now,
}: Omit<CrewHomeAccess, "openOrder" | "person_id">): CrewHomeView {
  const roles = session.rolesAt[session.currentSiteCode] ?? [];
  if (
    monitor.lost !== null ||
    session.guest ||
    !mayHere(session, "readSiteRecords") ||
    !hasCrewDuty(roles)
  )
    return { state: "none" };
  const { value, stale, failure, refreshing, expired } = monitor.widgets.crew;
  if (expired) return { state: "expired", failure, refreshing };
  if (value?.site_id !== currentSite(session).id)
    return failure ? { state: "failed", failure } : { state: "loading" };
  return {
    state: "ready",
    as_of: value.as_of,
    stale,
    failure,
    arrangement: surface === "web" ? "beside" : "stacked",
    groups: groupsOf(value.data, roles, { surface, now, stale }),
  };
}

function ordersIn(group: CrewHomeGroup): CrewOrder[] {
  switch (group.kind) {
    case "my_work":
      return group.work.kind === "idle" ? [] : [group.work.order];
    case "blocked":
      return group.crews.flatMap(({ rows }) => rows.map((row) => row.order));
    case "crew":
      return group.crews.flatMap(({ members }) =>
        members.flatMap(({ status, upcoming, blocked }) => [
          ...(status.kind === "working" ? [status.order] : []),
          ...upcoming,
          ...blocked.map((row) => row.order),
        ]),
      );
    case "attention":
      return group.rows.map((row) => row.order);
  }
}

const isOnShow = (view: CrewHomeView, order_id: string) =>
  view.state === "ready" &&
  view.groups.flatMap(ordersIn).some((order) => order.id === order_id);

/**
 * One person's crew. Another person needs a new one, as they need a new
 * monitor. `read` answers with current rights, so each press is checked again.
 */
export function createCrewHome({ read }: { read: () => CrewHomeAccess }) {
  const { person_id } = read();
  const visit = createHomeReturn(read);
  const viewOf = (access: CrewHomeAccess): CrewHomeView =>
    access.person_id === person_id ? crewHomeView(access) : { state: "none" };
  return {
    view: (): CrewHomeView => viewOf(read()),
    /** False, opening nothing, when the job is no longer on show. */
    open(order_id: string, home: HomeState): boolean {
      const access = read();
      if (!isOnShow(viewOf(access), order_id)) return false;
      visit.leave(home);
      access.openOrder(order_id);
      return true;
    },
    back: visit.back,
  };
}
