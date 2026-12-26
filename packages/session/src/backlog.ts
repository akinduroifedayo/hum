import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  type BacklogLimits,
  backlogLimitSentences,
  parseBacklogLimits,
} from "./backlog-limits.ts";
import {
  labourEstimate,
  labourEstimateText,
  labourTotal,
} from "./labour-estimate.ts";
import { isObject, SessionViewError, str } from "./parse.ts";
import { isBacklogOrder } from "./planner-week.ts";
import { NEEDS_DAY_AND_SHIFT, needsDayAndShift } from "./schedule.ts";
import { sitePhotoTime } from "./sites.ts";
import { titleByOf } from "./words-by.ts";
import {
  isWorkOrderStatus,
  workOrderStatusLabels,
} from "./work-order-lifecycle.ts";
import { isPriority } from "./work-order-priority.ts";
import {
  headcountProblem,
  hoursProblem,
  type WorkOrder,
} from "./work-orders.ts";

export interface BacklogPlace {
  id: string;
  code: string | null;
  name: string;
}

export interface BacklogPerson {
  id: string;
  name: string;
}

export interface BacklogOrder
  extends Pick<
    WorkOrder,
    | "id"
    | "code"
    | "title"
    | "title_by"
    | "status"
    | "priority"
    | "scheduled_day"
    | "scheduled_shift_id"
    | "estimated_hours"
  > {
  planned_headcount: number | null;
  labour_hours_override: number | null;
  asset: BacklogPlace | null;
  /** The site's top location first, down to where the work is. Empty only in a comparison, when it wasn't recorded. */
  locations: BacklogPlace[];
  /** The lead, the others and the crew's members, each person once. A comparison leaves out those it has no record of. */
  assigned: BacklogPerson[];
  /**
   * When it was last opened, by the reading's date: its latest reopen, or else
   * its creation, by the device's clock when earlier. Null when neither is on
   * record; absent from an answer saved before Hum sent it.
   */
  opened_at?: string | null;
}

interface BacklogScope {
  site_id: string;
  as_of: string;
  definition: string;
}

/** The count and hours come from `orders`: neither has a field to disagree with. */
export interface Backlog extends BacklogScope {
  state: "available";
  orders: BacklogOrder[];
  /** The site's limits now, for a dated Backlog too (Metric target rule 11). */
  limits: BacklogLimits;
}

export interface BacklogUnavailable extends BacklogScope {
  state: "unavailable";
  reason: "before_history" | "incomplete_history";
  recorded_from: string | null;
}

export type BacklogAnswer = Backlog | BacklogUnavailable;

/** The most instants one Backlog history request may ask for. */
export const MAX_BACKLOG_HISTORY_INSTANTS = 24;

/** Backlog at each instant asked, in the order asked. */
export interface BacklogHistory {
  readings: BacklogAnswer[];
}

const strOrNull = (value: unknown, path: string) =>
  value === null ? null : str(value, path);

function numberOrNull(
  value: unknown,
  path: string,
  problem: (value: number) => unknown,
): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || problem(value))
    throw new SessionViewError(`${path} is not a usable number`);
  return value;
}

function timeOrNull(value: unknown, path: string): string | null {
  const at = strOrNull(value, path);
  if (at !== null && Number.isNaN(Date.parse(at)))
    throw new SessionViewError(`${path} is not a time`);
  return at;
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value;
}

function place(value: unknown, path: string): BacklogPlace {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return {
    id: str(value.id, `${path}.id`),
    code: strOrNull(value.code, `${path}.code`),
    name: str(value.name, `${path}.name`),
  };
}

function person(value: unknown): BacklogPerson {
  if (!isObject(value))
    throw new SessionViewError("order.assigned is not a person");
  return {
    id: str(value.id, "order.assigned.id"),
    name: str(value.name, "order.assigned.name"),
  };
}

export function parseBacklogOrder(value: unknown): BacklogOrder {
  if (!isObject(value)) throw new SessionViewError("order is not an object");
  const { status, priority } = value;
  if (!isWorkOrderStatus(status))
    throw new SessionViewError("order.status is not a status");
  if (!isPriority(priority))
    throw new SessionViewError("order.priority is not a priority");
  const read: BacklogOrder = {
    id: str(value.id, "order.id"),
    code: strOrNull(value.code, "order.code"),
    title: str(value.title, "order.title"),
    ...titleByOf(value),
    status,
    priority,
    scheduled_day: strOrNull(value.scheduled_day, "order.scheduled_day"),
    scheduled_shift_id: strOrNull(
      value.scheduled_shift_id,
      "order.scheduled_shift_id",
    ),
    estimated_hours: numberOrNull(
      value.estimated_hours,
      "order.estimated_hours",
      hoursProblem,
    ),
    planned_headcount: numberOrNull(
      value.planned_headcount,
      "order.planned_headcount",
      headcountProblem,
    ),
    labour_hours_override: numberOrNull(
      value.labour_hours_override,
      "order.labour_hours_override",
      hoursProblem,
    ),
    asset: value.asset === null ? null : place(value.asset, "order.asset"),
    locations: list(value.locations, "order.locations").map((l) =>
      place(l, "order.locations"),
    ),
    assigned: list(value.assigned, "order.assigned").map(person),
    ...(value.opened_at !== undefined && {
      opened_at: timeOrNull(value.opened_at, "order.opened_at"),
    }),
  };
  if (!isBacklogOrder(read))
    throw new SessionViewError("order is not in Backlog");
  if (new Set(read.assigned.map((p) => p.id)).size !== read.assigned.length)
    throw new SessionViewError("order.assigned lists a person twice");
  return read;
}

/** Throws on an unavailable or malformed answer, so neither reads as zero. */
export function parseBacklog(body: unknown): Backlog {
  if (!isObject(body) || body.state !== "available")
    throw new SessionViewError("backlog is not available");
  const as_of = str(body.as_of, "as_of");
  if (Number.isNaN(Date.parse(as_of)))
    throw new SessionViewError("as_of is not a time");
  const orders = list(body.orders, "orders").map(parseBacklogOrder);
  if (new Set(orders.map((o) => o.id)).size !== orders.length)
    throw new SessionViewError("orders lists a work order twice");
  return {
    state: "available",
    site_id: str(body.site_id, "site_id"),
    as_of,
    definition: str(body.definition, "definition"),
    orders,
    limits: parseBacklogLimits(body.limits),
  };
}

export function parseBacklogAnswer(body: unknown): BacklogAnswer {
  if (!isObject(body) || body.state !== "unavailable")
    return parseBacklog(body);
  const { reason } = body;
  if (reason !== "before_history" && reason !== "incomplete_history")
    throw new SessionViewError("reason is not a reason");
  return {
    state: "unavailable",
    site_id: str(body.site_id, "site_id"),
    as_of: str(body.as_of, "as_of"),
    definition: str(body.definition, "definition"),
    reason,
    recorded_from: strOrNull(body.recorded_from, "recorded_from"),
  };
}

/** Throws unless every instant asked has its own reading, in the order asked. */
export function parseBacklogHistory(
  body: unknown,
  instants: readonly string[],
): BacklogHistory {
  if (!isObject(body)) throw new SessionViewError("history is not an object");
  const readings = list(body.readings, "readings").map(parseBacklogAnswer);
  if (
    readings.length !== instants.length ||
    readings.some(
      ({ as_of }, index) =>
        Date.parse(as_of) !== Date.parse(instants[index] ?? ""),
    )
  )
    throw new SessionViewError("readings do not match the instants asked");
  if (new Set(readings.map(({ site_id }) => site_id)).size > 1)
    throw new SessionViewError("readings are not of one site");
  return { readings };
}

export const backlogCopy = perLanguage(() => ({
  title: t("session.backlog.title"),
  howCounted: t("session.backlog.howCounted"),
  orders: t("session.backlog.orders"),
  refresh: t("session.backlog.refresh"),
  clear: t("session.backlog.clear"),
  loading: t("session.backlog.loading"),
  loadFailed: t("session.backlog.loadFailed"),
  errorBody: t("session.backlog.errorBody"),
  offlineNothing: t("session.backlog.offlineNothing"),
  accessTitle: t("session.backlog.accessTitle"),
  accessBody: t("session.backlog.accessBody"),
  measure: t("session.backlog.measure"),
  measureCount: t("session.backlog.measureCount"),
  measureHours: t("session.backlog.measureHours"),
  showMissing: t("session.backlog.showMissing"),
  showAll: t("session.backlog.showAllOrders"),
  missingOrders: t("session.backlog.missingOrders"),
  noneMissing: t("session.backlog.noneMissing"),
}));

export const backlogDefinitionText = (backlog: Backlog): string =>
  [backlog.definition, ...backlogLimitSentences(backlog.limits)].join(" ");

export const backlogCountText = ({
  orders,
}: {
  orders: readonly BacklogOrder[];
}): string => t("session.backlog.count", { count: orders.length });

export const backlogPriorityText = (level: BacklogOrder["priority"]): string =>
  t("session.backlog.priority", { level });

export const backlogAssetText = ({ code, name }: BacklogPlace): string =>
  [code, name].filter(Boolean).join(" ");

export const backlogLocationText = (path: readonly BacklogPlace[]): string =>
  path.map((location) => location.name).join(" › ");

/** The known hours; work with no estimate at all isn't zero hours. */
export function backlogHoursText(orders: readonly BacklogOrder[]): string {
  const { hours, missing } = labourTotal(orders);
  return missing > 0 && missing === orders.length
    ? t("session.backlog.hoursUnknown")
    : t("session.backlog.hours", { hours: hours.toFixed(1) });
}

export const backlogLabourText = (orders: readonly BacklogOrder[]): string =>
  t("session.backlog.hoursLabelled", { hours: backlogHoursText(orders) });

export const backlogMissingText = (orders: readonly BacklogOrder[]): string =>
  t("session.backlog.missing", { count: labourTotal(orders).missing });

/** Every matching order, or only those left out of the hours. */
export const backlogShown = (
  orders: readonly BacklogOrder[],
  missingOnly: boolean,
): readonly BacklogOrder[] =>
  missingOnly
    ? orders.filter((order) => labourEstimate(order).kind === "missing")
    : orders;

export const backlogRefreshedText = (
  backlog: Backlog,
  timeZone: string,
): string =>
  t("session.backlog.refreshed", {
    at: sitePhotoTime(backlog.as_of, timeZone),
  });

export function backlogOrderFacts(order: BacklogOrder): string[] {
  return [
    backlogPriorityText(order.priority),
    workOrderStatusLabels[order.status],
    needsDayAndShift(order) ? NEEDS_DAY_AND_SHIFT : null,
    labourEstimateText(order),
    order.asset ? backlogAssetText(order.asset) : null,
    backlogLocationText(order.locations),
  ].filter((part): part is string => Boolean(part));
}
