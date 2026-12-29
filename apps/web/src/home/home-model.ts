import {
  type BacklogOrder,
  type BacklogView,
  type CrewHomeGroup,
  type CrewHomeView,
  type CrewRow,
  daysBetween,
  duplicateHomeWidget,
  type HomeLayoutContent,
  type HomeWidget,
  hasCrewDuty,
  hasPersonalList,
  homePinSettings,
  homeReportPinFilters,
  type MonitorPin,
  mayHere,
  mayReadShortages,
  moveHomePin,
  openSavedBacklogView,
  type PmComplianceViewSettings,
  requesterOnly,
  type Session,
  setHomeWidget,
  siteToday,
  type TimeCategory,
  type WorkOrder,
} from "@hum/session";
import { type HomeJobs, timerShown } from "../home-jobs.ts";
import { copyName } from "../reports/library/report-library-model.ts";
import type { PinnedChart } from "../reports/viewer/report-viewer.ts";
import type { WidgetStart } from "./home-widget-author.ts";

export type HomeSectionId =
  | "guest"
  | "requests"
  | "my_shift"
  | "crew"
  | "planner"
  | "shortages"
  | "site"
  | "site_work"
  | "pm"
  | "backlog"
  | "admin";

/**
 * The sections a person's roles give them at this site, each once and in a
 * fixed order. A saved layout never adds to or takes from this list.
 */
export function homeSections(session: Session): HomeSectionId[] {
  if (session.guest) return ["guest"];
  if (requesterOnly(session)) return ["requests"];
  if (!mayHere(session, "readSiteRecords")) return [];
  const held = session.rolesAt[session.currentSiteCode] ?? [];
  const crew = hasCrewDuty(held);
  const plans = mayHere(session, "planWorkOrders");
  const site = held.includes("Manager") || held.includes("Viewer");
  const duties: HomeSectionId[] = [];
  if (crew) duties.push("crew");
  else if (hasPersonalList({ guest: false, shown: session }))
    duties.push("my_shift");
  if (plans) duties.push("planner");
  if (mayReadShortages(session)) duties.push("shortages");
  if (site) duties.push("site");
  if (
    held.includes("Viewer") &&
    held.every((role) => role === "Viewer" || role === "Requester")
  )
    duties.push("site_work");
  // Site performance already shows both, so neither appears twice.
  if (!site && (plans || held.includes("Supervisor")))
    duties.push("pm", "backlog");
  if (duties.length === 0) duties.push("admin");
  if (held.includes("Requester")) duties.push("requests");
  return duties;
}

/** The buttons Home can fill, one at a time. Every other button is outlined. */
export type FilledButton = "timer" | "review" | "report" | "first_week";

/**
 * The first button the page has is the filled one. A button is null while the
 * page can't tell yet whether it has it: then none after it is filled, so no
 * fill moves once it is known. While Home is customized only `Save` is filled.
 */
export function filledButton(
  has: Readonly<Record<"timer" | "review" | "first_week", boolean | null>>,
  customizing: boolean,
): FilledButton | null {
  if (customizing) return null;
  for (const button of ["timer", "review", "first_week"] as const) {
    if (has[button]) return button;
    if (has[button] === null) return null;
  }
  return null;
}

/** Whether each of a workspace's buttons is on the page, from what its cards draw. */
export function homeButtons({
  session,
  sections,
  jobs,
  categories,
  crew,
  opens,
  firstWeekStep,
}: {
  session: Session;
  sections: readonly HomeSectionId[];
  jobs: HomeJobs;
  /** Null until they are read. */
  categories: readonly TimeCategory[] | null;
  crew: CrewHomeView;
  /** Whether the person can open a work order. Without that a row has no button. */
  opens: boolean;
  firstWeekStep: boolean;
}): Parameters<typeof filledButton>[0] {
  return {
    timer: sections.includes("my_shift") && timerShown(jobs, categories),
    review:
      sections.includes("crew") &&
      (crew.state === "loading"
        ? null
        : opens && (crewAttention(crew, session)?.reviews.length ?? 0) > 0),
    first_week: firstWeekStep,
  };
}

export interface AgedOrder {
  order: BacklogOrder;
  days: number;
}

/** Each job's age in the site's days, oldest first; one with no known start is kept apart. */
export function agedBacklog(
  orders: readonly BacklogOrder[],
  records: readonly Pick<WorkOrder, "id" | "target_from">[],
  timeZone: string,
  now: Date,
): { aged: AgedOrder[]; unknown: BacklogOrder[] } {
  const starts = new Map(records.map((each) => [each.id, each.target_from]));
  const today = siteToday(now, timeZone);
  const aged: AgedOrder[] = [];
  const unknown: BacklogOrder[] = [];
  for (const order of orders) {
    const start = starts.get(order.id);
    if (start === undefined) unknown.push(order);
    else {
      const day = siteToday(new Date(start), timeZone);
      aged.push({ order, days: Math.max(0, daysBetween(day, today)) });
    }
  }
  aged.sort(
    (a, b) =>
      b.days - a.days ||
      a.order.priority - b.order.priority ||
      a.order.id.localeCompare(b.order.id),
  );
  return { aged, unknown };
}

export type BacklogSplit = "all" | "high" | "other";

export const isHighPriority = ({
  priority,
}: Pick<BacklogOrder, "priority">): boolean => priority <= 2;

export const splitBacklog = <T extends Pick<BacklogOrder, "priority">>(
  orders: readonly T[],
  split: BacklogSplit,
): T[] =>
  orders.filter(
    (order) => split === "all" || isHighPriority(order) === (split === "high"),
  );

/** The four ages Home sorts a backlog into, in whole days. */
export const homeAges = [
  { id: "week", from: 0, to: 7 },
  { id: "fortnight", from: 8, to: 14 },
  { id: "month", from: 15, to: 30 },
  { id: "older", from: 31, to: null },
] as const;
export type HomeAge = (typeof homeAges)[number]["id"];

export interface AgeRow {
  age: (typeof homeAges)[number];
  /** The work orders this row counts and opens, oldest first. */
  jobs: AgedOrder[];
  /** Shares of the longest bar in the whole backlog, so a split keeps the scale. */
  highShare: number;
  otherShare: number;
}

const inAge =
  ({ from, to }: AgeRow["age"]) =>
  ({ days }: AgedOrder) =>
    days >= from && (to === null || days <= to);

/** Every age in order, an empty one included. */
export function ageRows(
  aged: readonly AgedOrder[],
  split: BacklogSplit,
): AgeRow[] {
  const longest = Math.max(
    1,
    ...homeAges.map((age) => aged.filter(inAge(age)).length),
  );
  const kept = new Set(
    splitBacklog(
      aged.map(({ order }) => order),
      split,
    ),
  );
  return homeAges.map((age) => {
    const jobs = aged.filter((job) => inAge(age)(job) && kept.has(job.order));
    const high = jobs.filter(({ order }) => isHighPriority(order)).length;
    return {
      age,
      jobs,
      highShare: high / longest,
      otherShare: (jobs.length - high) / longest,
    };
  });
}

/** The work orders beside the ages: one age's own, or every one, unknown ages last. */
export function listedBacklog(
  { aged, unknown }: ReturnType<typeof agedBacklog>,
  split: BacklogSplit,
  age: HomeAge | null,
): { order: BacklogOrder; days: number | null }[] {
  const open = ageRows(aged, split).find((row) => row.age.id === age);
  if (open) return open.jobs;
  const kept = new Set(
    splitBacklog([...aged.map(({ order }) => order), ...unknown], split),
  );
  return [
    ...aged.filter(({ order }) => kept.has(order)),
    ...unknown
      .filter((order) => kept.has(order))
      .map((order) => ({ order, days: null })),
  ];
}

/** Attention rows, with those waiting to be reviewed taken out for whoever may close them. */
export function splitAttention(
  rows: readonly CrewRow[],
  mayReview: boolean,
): { reviews: CrewRow[]; attention: CrewRow[] } {
  const waits = ({ reasons }: CrewRow) =>
    mayReview && reasons.includes("complete");
  return {
    reviews: rows.filter(waits),
    attention: rows.filter((row) => !waits(row)),
  };
}

/** What needs someone in a crew they lead, or null where Home has no such card. */
export function crewAttention(view: CrewHomeView, session: Session) {
  if (view.state !== "ready") return null;
  const waiting = view.groups.find((group) => group.kind === "attention");
  return waiting
    ? splitAttention(waiting.rows, mayHere(session, "closeWorkOrders"))
    : null;
}

/** Where the person's own job stands, or null for someone without personal work. */
export type OwnJob = "running" | "waiting" | null;

export function ownJobOf(groups: readonly CrewHomeGroup[]): OwnJob {
  const mine = groups.find((group) => group.kind === "my_work");
  if (!mine) return null;
  return mine.work.kind === "active" ? "running" : "waiting";
}

export type CrewPart = "my_work" | "reviews" | "crew";

export type HomeDuty =
  | { id: "my_shift" | "site" | "planner" | "shortages" | "admin" }
  | { id: "crew"; show: readonly CrewPart[] };

/**
 * The duties' cards in reading order, the main work first. A running job has
 * the crew right under it. Otherwise site measures come before the crew.
 */
export function homeDuties(
  sections: readonly HomeSectionId[],
  job: OwnJob,
): HomeDuty[] {
  const held = (...ids: Exclude<HomeDuty["id"], "crew">[]): HomeDuty[] =>
    ids.filter((id) => sections.includes(id)).map((id) => ({ id }));
  const crew = (...show: CrewPart[]): HomeDuty => ({ id: "crew", show });
  const running = job === "running";
  const rest = held("planner", "shortages", "admin");
  if (!sections.includes("crew")) return [...held("my_shift", "site"), ...rest];
  if (!sections.includes("site"))
    return [
      running
        ? crew("my_work", "crew", "reviews")
        : crew("my_work", "reviews", "crew"),
      ...rest,
    ];
  return [
    ...(running
      ? [crew("my_work", "crew"), ...held("site")]
      : [...(job ? [crew("my_work")] : []), ...held("site"), crew("crew")]),
    ...rest,
    crew("reviews"),
  ];
}

export type PinReport =
  | { kind: "backlog"; view: BacklogView }
  | { kind: "pm_compliance"; settings: PmComplianceViewSettings }
  | { kind: "report"; report_id: string; pinned: PinnedChart };

/**
 * The report behind a pin, with the filters its figures were read with. Null
 * when it isn't open to the person, or for a widget, which has no report.
 */
export function pinReport(shown: MonitorPin): PinReport | null {
  if ("widget" in shown) return null;
  const { home } = shown;
  if ("report_pin" in shown) {
    const { report_pin: pin } = shown;
    if (pin.state !== "available") return null;
    const changed = homeReportPinFilters(pin, home).filter(
      ({ from }) => from !== "source",
    );
    return {
      kind: "report",
      report_id: pin.report_id,
      pinned: {
        chart: pin.chart_id,
        filters: Object.fromEntries(
          changed.map(({ field, value }) => [field, value]),
        ),
      },
    };
  }
  const { pin } = shown;
  if (pin.state !== "available") return null;
  return pin.kind === "backlog"
    ? {
        kind: "backlog",
        view: openSavedBacklogView({ settings: homePinSettings(pin, home) }),
      }
    : { kind: "pm_compliance", settings: homePinSettings(pin, home) };
}

/** An unsaved copy of a widget, to open in the widget panel under its own id. */
export function homeWidgetCopy(widget: HomeWidget, id: string): WidgetStart {
  const { revision, chart, home } = duplicateHomeWidget(widget, id);
  return {
    id,
    revision,
    chart: { ...chart, title: copyName(chart.title) },
    home,
  };
}

/** Drops one widget where another is, in that one's section. */
export function dropOnHome<C extends HomeLayoutContent>(
  content: C,
  pinId: string,
  targetId: string,
): C {
  const to = content.placements.findIndex(({ pin_id }) => pin_id === targetId);
  const known = content.placements.some(({ pin_id }) => pin_id === pinId);
  if (pinId === targetId || to < 0 || !known) return content;
  const look = content.design.widgets.find(({ pin_id }) => pin_id === targetId);
  return {
    ...content,
    placements: moveHomePin(content.placements, pinId, to),
    design: setHomeWidget(content.design, pinId, {
      section_id: look?.section_id ?? null,
    }),
  };
}
