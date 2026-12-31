import { t } from "@hum/i18n/mobile";
import {
  approvalStopsStart,
  creditedWords,
  dayLabel,
  hasUnmetChecks,
  initials,
  isAssignedTo,
  isLocked,
  NEEDS_DAY_AND_SHIFT,
  namesOf,
  openHold,
  type WordsBy as Program,
  permitBlocksStart,
  type ReadinessCheckName,
  type StartReadiness,
  searchWorkOrders,
  siteDayTime,
  siteToday,
  startReadiness,
  unmetChecks,
  type WorkOrderHold,
  type WorkOrderStatus,
  workOrderLists,
  workOrderStatusLabels,
} from "@hum/session";
import { isUnfinished } from "@hum/session/work-movement";
import { workOrderStatusIcon } from "@hum/tokens";
import type { Pill } from "../locations/view.ts";
import type { IconName } from "../shell/icons";
import {
  approvalSpoken,
  approvalStateOf,
  quietApprovalOf,
} from "./approval.ts";
import { workOrderCopy } from "./copy.ts";
import { oldDueDay } from "./imported-days.ts";
import { workOrderPill } from "./media.ts";
import {
  codeOf,
  metaLine,
  type PhoneSchedule,
  placeParts,
  planMeta,
  unbroken,
} from "./model.ts";
import { readinessLineOf } from "./readiness.ts";
import { checkIcon } from "./readiness-lines.ts";
import type { WorkOrderNode } from "./store.ts";

export type ListTab = "open" | "waiting" | "closed";
export const listSorts = ["finish", "priority", "title", "code"] as const;
export type ListSort = (typeof listSorts)[number];

export interface ListChoice {
  tab: ListTab;
  query: string;
  /** What the person picked, or null for the tab's own order. */
  sort: ListSort | null;
  mine: boolean;
  unplanned: boolean;
  /** Only work that is complete, so ready to close. */
  complete: boolean;
  plan: boolean;
  /** Only the statuses a `Right now` count on the Work report is made of. */
  counted: CountedWork | null;
  /** The report's filters. Each has its own chip, and goes by itself. */
  scope: readonly CountedScope[];
}

/** One `Right now` count: its rule, and when it was counted. */
export interface CountedWork {
  kind: "unfinished" | "overdue" | "on_hold";
  asOf: string;
  label: string;
}

export interface CountedScope {
  field: "asset" | "location" | "priority" | "assignee";
  /** What it keeps: one ID, or a location's and every one under it. */
  ids: ReadonlySet<string>;
  label: string;
}

export const startingChoice: ListChoice = {
  tab: "open",
  query: "",
  sort: null,
  mine: false,
  unplanned: false,
  complete: false,
  plan: false,
  counted: null,
  scope: [],
};

export const completeWork: ListChoice = { ...startingChoice, complete: true };

export const isNarrowed = (choice: ListChoice): boolean =>
  choice.mine ||
  choice.unplanned ||
  choice.complete ||
  choice.counted !== null ||
  choice.scope.length > 0;

/** What the rows need to know of the site. `PhoneWorkOrders` has it all. */
export interface ListSite {
  orders: readonly WorkOrderNode[];
  assets: readonly {
    id: string;
    name: string;
    code: string | null;
    location_id?: string | null;
    downtime?: { restarted_at: string | null } | null;
  }[];
  places: readonly { id: string; name: string }[];
  holds: readonly WorkOrderHold[];
  schedule: PhoneSchedule;
  timeZone: string;
  personId: string;
  guest?: boolean;
  week?: { breakIn?: ReadonlySet<string> };
}

export const sortNames = (): Record<ListSort, string> => ({
  finish: t("mobile.work-orders.list.byFinish"),
  priority: t("mobile.register.byPriority"),
  title: t("mobile.register.byTitle"),
  code: t("mobile.register.byCode"),
});

/** History keeps the order it has had; the open tabs start by finish time. */
export const defaultSort = (tab: ListTab): ListSort =>
  tab === "closed" ? "priority" : "finish";

/** Past its finish time with work still to do. */
export function isLate(
  order: { status: WorkOrderStatus; finish_by: string },
  now: number,
): boolean {
  return (
    order.status !== "complete" &&
    !isLocked(order.status) &&
    Date.parse(order.finish_by) < now
  );
}

/** Late first, then by finish time. Equal ones stay in the order they came. */
export function byFinish(now: number) {
  return (
    a: { status: WorkOrderStatus; finish_by: string },
    b: { status: WorkOrderStatus; finish_by: string },
  ) =>
    Number(isLate(b, now)) - Number(isLate(a, now)) ||
    Date.parse(a.finish_by) - Date.parse(b.finish_by);
}

/** `Wed 23`, with its month only when that isn't the site's month now. */
export function siteDayText(
  day: string,
  timeZone: string,
  now: number,
): { text: string; full: string } {
  const full = dayLabel(day);
  const thisMonth =
    day.slice(0, 7) === siteToday(new Date(now), timeZone).slice(0, 7);
  return {
    text: thisMonth ? full.slice(0, full.lastIndexOf(" ")) : full,
    full,
  };
}

export function finishDayOf(
  order: Pick<WorkOrderNode, "status" | "finish_by" | "imported">,
  timeZone: string,
  now: number,
): { text: string; full: string; late: boolean } {
  return {
    ...siteDayText(
      oldDueDay(order) ?? siteToday(new Date(order.finish_by), timeZone),
      timeZone,
      now,
    ),
    late: isLate(order, now),
  };
}

type Counted = Pick<
  WorkOrderNode,
  | "status"
  | "finish_by"
  | "asset_id"
  | "location_id"
  | "priority"
  | "lead_id"
  | "assignee_ids"
  | "crew_id"
>;

/** Whether an order is in the count, by the rule Hum counts it with. */
export const isCounted = (
  { status, finish_by }: Counted,
  { kind, asOf }: CountedWork,
): boolean =>
  kind === "on_hold"
    ? status === "on_hold"
    : isUnfinished(status) &&
      (kind === "unfinished" || Date.parse(finish_by) < Date.parse(asOf));

/** Whether one of the report's filters keeps an order, as Hum applies it. */
export function isInScope(
  order: Counted,
  { field, ids }: CountedScope,
  site: {
    placeOf: (assetId: string) => string | null;
    crews: PhoneSchedule["crews"];
  },
): boolean {
  switch (field) {
    case "asset":
      return order.asset_id !== null && ids.has(order.asset_id);
    case "location": {
      const place = order.asset_id
        ? site.placeOf(order.asset_id)
        : order.location_id;
      return place !== null && ids.has(place);
    }
    case "priority":
      return ids.has(String(order.priority));
    case "assignee":
      return [...ids].some((id) => isAssignedTo(order, id, site.crews));
  }
}

export interface WorkList {
  rows: WorkOrderNode[];
  counts: Record<ListTab, number>;
  sort: ListSort;
  /** How many each filter leaves, with the search and the other filters on. */
  mine: number;
  unplanned: number;
  complete: number;
  /** Whether the filter is worth offering on this tab. */
  offers: { mine: boolean; unplanned: boolean; complete: boolean };
}

export function workListOf(
  site: ListSite,
  choice: ListChoice,
  now: number,
): WorkList {
  const { open, closed } = workOrderLists(site.orders);
  const tabs = { open, waiting: open.filter(hasUnmetChecks), closed };
  const inTab = tabs[choice.tab];
  const places = new Map(site.places.map((p) => [p.id, p.name]));
  const assets = new Map(site.assets.map((a) => [a.id, a]));
  const found = searchWorkOrders(inTab, choice.query, (w) => {
    const asset = w.asset_id ? assets.get(w.asset_id) : null;
    return [asset?.name, asset?.code, places.get(w.location_id)].join(" ");
  });
  const mine = (w: WorkOrderNode) =>
    isAssignedTo(w, site.personId, site.schedule.crews);
  const { counted, scope } = choice;
  const at = {
    placeOf: (id: string) => assets.get(id)?.location_id ?? null,
    crews: site.schedule.crews,
  };
  const keeps = (on: Pick<ListChoice, "mine" | "unplanned" | "complete">) =>
    found.filter(
      (w) =>
        (!counted || isCounted(w, counted)) &&
        scope.every((each) => isInScope(w, each, at)) &&
        (!on.mine || mine(w)) &&
        (!on.unplanned || Boolean(w.unplanned)) &&
        (!on.complete || w.status === "complete"),
    );
  const rows = keeps(choice);
  const sort = choice.sort ?? defaultSort(choice.tab);
  if (sort === "finish") rows.sort(byFinish(now));
  if (sort === "priority") rows.sort((a, b) => a.priority - b.priority);
  if (sort === "title") rows.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "code")
    rows.sort((a, b) =>
      codeOf(a).localeCompare(codeOf(b), undefined, { numeric: true }),
    );
  return {
    rows,
    counts: {
      open: open.length,
      waiting: tabs.waiting.length,
      closed: closed.length,
    },
    sort,
    mine: keeps({ ...choice, mine: true }).length,
    unplanned: keeps({ ...choice, unplanned: true }).length,
    complete: keeps({ ...choice, complete: true }).length,
    offers: {
      mine: !site.guest && (choice.mine || inTab.some(mine)),
      unplanned: choice.unplanned || inTab.some((w) => w.unplanned),
      complete: choice.complete || inTab.some((w) => w.status === "complete"),
    },
  };
}

/** The choice with this sort. The tab's own order is no choice at all. */
export function withSort(choice: ListChoice, sort: ListSort): ListChoice {
  return { ...choice, sort: sort === defaultSort(choice.tab) ? null : sort };
}

export const withoutFilters = (choice: ListChoice): ListChoice => ({
  ...startingChoice,
  tab: choice.tab,
  query: choice.query,
});

export type FilterKey =
  | "counted"
  | CountedScope["field"]
  | "sort"
  | "mine"
  | "unplanned"
  | "complete"
  | "plan";

/** What is on, as its removable chip says it. Marks the filter icon too. */
export function activeFilters(
  choice: ListChoice,
): { key: FilterKey; label: string; without: ListChoice }[] {
  const on: { key: FilterKey; label: string; without: ListChoice }[] = [];
  if (choice.counted)
    on.push({
      key: "counted",
      label: choice.counted.label,
      without: { ...choice, counted: null },
    });
  for (const { field, label } of choice.scope)
    on.push({
      key: field,
      label,
      without: {
        ...choice,
        scope: choice.scope.filter((each) => each.field !== field),
      },
    });
  if (choice.mine)
    on.push({
      key: "mine",
      label: t("mobile.work-orders.list.mine"),
      without: { ...choice, mine: false },
    });
  if (choice.unplanned)
    on.push({
      key: "unplanned",
      label: t("mobile.work-orders.list.unplanned"),
      without: { ...choice, unplanned: false },
    });
  if (choice.complete)
    on.push({
      key: "complete",
      label: workOrderStatusLabels.complete,
      without: { ...choice, complete: false },
    });
  if (choice.sort !== null && choice.sort !== defaultSort(choice.tab))
    on.push({
      key: "sort",
      label: t("mobile.work-orders.list.sortedBy", {
        sort: sortNames()[choice.sort],
      }),
      without: { ...choice, sort: null },
    });
  if (choice.plan)
    on.push({
      key: "plan",
      label: t("mobile.work-orders.list.plan"),
      without: { ...choice, plan: false },
    });
  return on;
}

export type StateTone = "amber" | "strong" | "focus" | "clear" | "quiet";
export interface RowState {
  icon: IconName;
  label: string;
  tone: StateTone;
}

const checkWord = (check: ReadinessCheckName): string =>
  check === "permit_or_lockout"
    ? t("mobile.register.permit")
    : check === "parts_kitted"
      ? t("mobile.register.kit")
      : check === "machine_available"
        ? t("mobile.register.machine")
        : t("mobile.register.tools");

type Checked = Pick<WorkOrderNode, "status" | "readiness" | "approval">;

/** The first unmet check, permit or lockout before the rest, with `+N`. */
export function unmetState(order: Checked): RowState | null {
  if (!hasUnmetChecks(order)) return null;
  const unmet = unmetChecks(order.readiness);
  const permit = permitBlocksStart(order.readiness);
  const first = permit ? "permit_or_lockout" : unmet[0];
  if (!first) return null;
  const more =
    unmet.length > 1
      ? t("mobile.workQueue.otherChecks", { count: unmet.length - 1 })
      : "";
  return {
    icon: checkIcon[first],
    label: `${checkWord(first)}${more}`,
    tone: "amber",
  };
}

const saysItsStatus = (status: WorkOrderStatus) =>
  status === "on_hold" || status === "in_progress" || status === "complete";

export function rowStateOf(order: Checked): RowState {
  if (saysItsStatus(order.status)) return statusState(order.status);
  const approval = approvalStopsStart(order.approval)
    ? approvalStateOf(order)
    : null;
  return approval ?? unmetState(order) ?? statusState(order.status);
}

/** The status itself, icon and word in one colour. */
export function statusState(status: WorkOrderStatus): RowState {
  return {
    icon: workOrderStatusIcon[status],
    label: workOrderStatusLabels[status],
    tone:
      status === "on_hold"
        ? "amber"
        : status === "in_progress"
          ? "focus"
          : status === "complete"
            ? "clear"
            : "quiet",
  };
}

export interface ThirdItem {
  key:
    | "sync"
    | "status"
    | "approval"
    | "hold"
    | "check"
    | "stopped"
    | "plan"
    | "breakIn"
    | "unplanned";
  icon?: IconName;
  label: string;
  tone: StateTone | Pill["tone"];
}

/** A change still on its way, or one that needs the person's review. */
export function syncItemOf(
  sync: WorkOrderNode["sync"],
  media: WorkOrderNode["media"],
): ThirdItem | null {
  const pill = workOrderPill(sync, media);
  return (
    pill && {
      key: "sync",
      label: pill.label,
      tone: pill.tone,
      ...(pill.tone === "redline" ? { icon: "alert" as const } : {}),
    }
  );
}

/**
 * The third line, in reading order: what needs the person's review first,
 * then warnings, then facts, then a change still on its way.
 */
export function thirdLineOf(
  order: Checked & Pick<WorkOrderNode, "sync" | "media" | "unplanned">,
  flags: { stopped: boolean; needsDayAndShift: boolean; breakIn: boolean },
): ThirdItem[] {
  const sync = syncItemOf(order.sync, order.media);
  const first = order.sync === "needs_review";
  const check =
    order.status === "on_hold" || order.status === "in_progress"
      ? unmetState(order)
      : null;
  const approval = quietApprovalOf(order);
  const items: (ThirdItem | null | false)[] = [
    first && sync,
    check && { key: "check", ...check },
    flags.stopped && {
      key: "stopped",
      icon: "machine-access",
      label: t("mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label.2"),
      tone: "redline",
    },
    flags.needsDayAndShift && {
      key: "plan",
      icon: "warning",
      label: NEEDS_DAY_AND_SHIFT,
      tone: "amber",
    },
    approval && { key: "approval", ...approval },
    flags.breakIn && {
      key: "breakIn",
      label: t("mobile.work-orders.list.breakIn"),
      tone: "quiet",
    },
    Boolean(order.unplanned) && {
      key: "unplanned",
      label: t("mobile.work-orders.list.unplanned"),
      tone: "quiet",
    },
    !first && sync,
  ];
  return items.filter((item): item is ThirdItem => Boolean(item));
}

/** All a list row draws, with no list state: any screen can show one. */
export interface WorkRow {
  id: string;
  title: string;
  title_by?: Program | undefined;
  cancelled: boolean;
  /** Null once the work is over, when no bars show. */
  priority: WorkOrderNode["priority"] | null;
  day: { text: string; late: boolean };
  /** The machine, or the place when there is none. */
  where: string;
  state: RowState;
  lead: string | null;
  third: ThirdItem[];
  /** The lines `Plan` adds. */
  plan: { text: string | null; start: StartReadiness | null } | null;
  spoken: string;
}

/** The lead's name, or null with none or one this phone doesn't know. */
export function leadNameOf(
  order: Pick<WorkOrderNode, "lead_id">,
  people: ListSite["schedule"]["people"],
): string | null {
  return order.lead_id ? (namesOf([order.lead_id], people)[0] ?? null) : null;
}

export function workRowOf(
  order: WorkOrderNode,
  site: ListSite,
  {
    now,
    plan: showPlan,
    large,
  }: { now: number; plan: boolean; large: boolean },
): WorkRow {
  const asset = order.asset_id
    ? site.assets.find((a) => a.id === order.asset_id)
    : undefined;
  const stopped = asset?.downtime?.restarted_at === null;
  const breakIn = site.week?.breakIn?.has(order.id) ?? false;
  const location = placeParts(order, site.assets, site.places);
  const plan = planMeta(order, site.schedule, large);
  const needsDayAndShift = plan?.needsDayAndShift ?? false;
  const start = hasUnmetChecks(order) ? startReadiness(order.readiness) : null;
  const lead = leadNameOf(order, site.schedule.people);
  // Finished imported work whose file gave no due day has none (#1489).
  const day =
    oldDueDay(order) === null ? null : finishDayOf(order, site.timeZone, now);
  const hold =
    order.status === "on_hold"
      ? openHold(site.holds.filter((h) => h.work_order_id === order.id))
      : null;
  return {
    id: order.id,
    title: unbroken(order.title),
    title_by: order.title_by,
    cancelled: order.status === "cancelled",
    priority: isLocked(order.status) ? null : order.priority,
    day: { text: day?.text ?? "", late: day?.late ?? false },
    where: asset?.name || unbroken(metaLine(location, large)),
    state: rowStateOf(order),
    lead: lead && initials(lead),
    third: thirdLineOf(order, { stopped, needsDayAndShift, breakIn }),
    plan: showPlan ? { text: plan?.text ?? null, start } : null,
    spoken: [
      codeOf(order),
      creditedWords(order.title, order.title_by),
      day &&
        (day.late
          ? t("mobile.work-orders.list.late", { day: day.full })
          : t("mobile.work-orders.list.finish", { day: day.full })),
      workOrderStatusLabels[order.status],
      approvalSpoken(order),
      hold &&
        t("mobile.work-orders.list.heldFor", {
          reason: hold.reason,
          time: siteDayTime(hold.started_at, site.timeZone),
        }),
      ...location,
      workOrderCopy.priority(order.priority),
      needsDayAndShift ? NEEDS_DAY_AND_SHIFT : null,
      plan?.text,
      start ? readinessLineOf(order) : null,
      order.unplanned ? t("mobile.work-orders.list.unplanned") : null,
      workOrderPill(order.sync, order.media)?.label,
      stopped
        ? t("mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label.2")
        : null,
      breakIn
        ? t("mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label.3")
        : null,
    ]
      .filter(Boolean)
      .join(", "),
  };
}

/** What the third line says of the plan, in words, for a row that speaks its own label. */
export function planningWords(
  order: Pick<WorkOrderNode, "id"> & Parameters<typeof planMeta>[0],
  site: Pick<ListSite, "schedule" | "week">,
): string[] {
  const words: string[] = [];
  if (planMeta(order, site.schedule, false)?.needsDayAndShift)
    words.push(NEEDS_DAY_AND_SHIFT);
  if (site.week?.breakIn?.has(order.id))
    words.push(t("mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label.3"));
  return words;
}

/** The list's row on Home: a time for the finish day, and why it is held. */
export function homeRowOf(
  order: WorkOrderNode,
  site: ListSite,
  {
    time,
    held,
    spoken,
    large,
  }: {
    time: string | null;
    held: { icon: IconName; label: string } | null;
    spoken: string;
    large: boolean;
  },
): WorkRow {
  const row = workRowOf(order, site, { now: 0, plan: false, large });
  return {
    ...row,
    day: { text: time ?? "", late: false },
    third: held
      ? [{ key: "hold", tone: "amber", ...held }, ...row.third]
      : row.third,
    spoken,
  };
}

/** The work order this person's own timer runs on, and since when. */
export function runningJobOf<W extends { id: string; status: WorkOrderStatus }>(
  orders: readonly W[],
  personId: string,
  sheetOf: (id: string) => {
    people: readonly { person_id: string; running: string | null }[];
  },
): { order: W; since: string } | null {
  for (const order of orders) {
    if (order.status !== "in_progress") continue;
    const since = sheetOf(order.id).people.find(
      (p) => p.person_id === personId,
    )?.running;
    if (since) return { order, since };
  }
  return null;
}

/** `0:42:18`. A clock set back reads zero, never a minus. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
