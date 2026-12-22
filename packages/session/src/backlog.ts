import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { isObject, SessionViewError, str } from "./parse.ts";
import { isBacklogOrder } from "./planner-week.ts";
import { NEEDS_DAY_AND_SHIFT, needsDayAndShift } from "./schedule.ts";
import { sitePhotoTime } from "./sites.ts";
import {
  isWorkOrderStatus,
  workOrderStatusLabels,
} from "./work-order-lifecycle.ts";
import { isPriority } from "./work-order-priority.ts";
import type { WorkOrder } from "./work-orders.ts";

export interface BacklogPlace {
  id: string;
  code: string | null;
  name: string;
}

export interface BacklogOrder
  extends Pick<
    WorkOrder,
    | "id"
    | "code"
    | "title"
    | "status"
    | "priority"
    | "scheduled_day"
    | "scheduled_shift_id"
  > {
  asset: BacklogPlace | null;
  /** The site's top location first, down to where the work is. Empty only in a comparison, when it wasn't recorded. */
  locations: BacklogPlace[];
}

interface BacklogScope {
  site_id: string;
  as_of: string;
  definition: string;
}

/** The count is `orders.length`: it has no field of its own to disagree with. */
export interface Backlog extends BacklogScope {
  state: "available";
  orders: BacklogOrder[];
}

export interface BacklogUnavailable extends BacklogScope {
  state: "unavailable";
  reason: "before_history" | "incomplete_history";
  recorded_from: string | null;
}

export type BacklogAnswer = Backlog | BacklogUnavailable;

const strOrNull = (value: unknown, path: string) =>
  value === null ? null : str(value, path);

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

function order(value: unknown): BacklogOrder {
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
    status,
    priority,
    scheduled_day: strOrNull(value.scheduled_day, "order.scheduled_day"),
    scheduled_shift_id: strOrNull(
      value.scheduled_shift_id,
      "order.scheduled_shift_id",
    ),
    asset: value.asset === null ? null : place(value.asset, "order.asset"),
    locations: list(value.locations, "order.locations").map((l) =>
      place(l, "order.locations"),
    ),
  };
  if (!isBacklogOrder(read))
    throw new SessionViewError("order is not in Backlog");
  return read;
}

/** Throws on an unavailable or malformed answer, so neither reads as zero. */
export function parseBacklog(body: unknown): Backlog {
  if (!isObject(body) || body.state !== "available")
    throw new SessionViewError("backlog is not available");
  const as_of = str(body.as_of, "as_of");
  if (Number.isNaN(Date.parse(as_of)))
    throw new SessionViewError("as_of is not a time");
  const orders = list(body.orders, "orders").map(order);
  if (new Set(orders.map((o) => o.id)).size !== orders.length)
    throw new SessionViewError("orders lists a work order twice");
  return {
    state: "available",
    site_id: str(body.site_id, "site_id"),
    as_of,
    definition: str(body.definition, "definition"),
    orders,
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

export const backlogCopy = perLanguage(() => ({
  title: t("session.backlog.title"),
  noTarget: t("session.backlog.noTarget"),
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
}));

export const backlogCountText = (backlog: Backlog): string =>
  t("session.backlog.count", { count: backlog.orders.length });

export const backlogRefreshedText = (
  backlog: Backlog,
  timeZone: string,
): string =>
  t("session.backlog.refreshed", {
    at: sitePhotoTime(backlog.as_of, timeZone),
  });

export function backlogOrderFacts(order: BacklogOrder): string[] {
  return [
    t("session.backlog.priority", { level: order.priority }),
    workOrderStatusLabels[order.status],
    needsDayAndShift(order) ? NEEDS_DAY_AND_SHIFT : null,
    order.asset
      ? [order.asset.code, order.asset.name].filter(Boolean).join(" ")
      : null,
    order.locations.map((location) => location.name).join(" › "),
  ].filter((part): part is string => Boolean(part));
}
