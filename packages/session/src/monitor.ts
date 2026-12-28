import { type Backlog, parseBacklog } from "./backlog.ts";
import {
  type BacklogCause,
  type BacklogChange,
  type BacklogChangeAnswer,
  type BacklogChangeView,
  compareBacklog,
  parseBacklogChange,
  supportsBacklogCause,
} from "./backlog-change.ts";
import {
  BACKLOG_MEASURES,
  type BacklogMeasure,
  backlogJudgement,
} from "./backlog-limits.ts";
import {
  type BacklogFilterField,
  type BacklogFilters,
  backlogFilterFields,
  openingBacklogView,
} from "./backlog-report.ts";
import { parseBacklogFilters } from "./backlog-view.ts";
import type {
  CrewHomeData,
  CrewMemberStatus,
  CrewMemberWork,
  CrewOrder,
  MyWork,
} from "./crew-home.ts";
import { type HomeFilters, parseHomeFilters } from "./home-filter.ts";
import {
  type BacklogPinCard,
  backlogPinCard,
  type HomePin,
  type PmPinCard,
  parseHomePin,
  pmPinCard,
} from "./home-pin.ts";
import {
  type HomeReportPin,
  type HomeReportPinCard,
  homeReportPinCard,
  parseHomeReportPin,
} from "./home-report-pin.ts";
import {
  type HomeWidget,
  type HomeWidgetCard,
  homeWidgetCard,
  parseHomeWidget,
} from "./home-widget.ts";
import {
  amount,
  unreadable as fail,
  list,
  object,
  str,
  strOrNull,
} from "./parse.ts";
import {
  type PmComplianceAnswer,
  parsePmComplianceAnswer,
} from "./pm-compliance-view.ts";
import { type PmRecoveryAnswer, parsePmRecoveryAnswer } from "./pm-recovery.ts";
import { parseReportResult, type ReportResult } from "./report-builder.ts";
import { SavedViewProblem } from "./saved-view.ts";
import { type TitleBy, titleByOf } from "./words-by.ts";
import { workOrderApprovalOf } from "./work-order-approval.ts";
import { isWorkOrderStatus } from "./work-order-lifecycle.ts";
import { isPriority } from "./work-order-priority.ts";
import { isReadinessCheck } from "./work-order-readiness.ts";
import {
  type WorkOrder,
  type WorkOrderEvent,
  workOrderEventOf,
} from "./work-orders.ts";

/**
 * Each widget with the Home filters it can apply truthfully. Stock has no
 * asset or place, pins keep their own filters, Backlog's warnings judge the
 * whole site, and a filtered crew would show someone at work as having none.
 */
const filterFields = {
  assigned_work: ["asset", "location", "priority", "assignee"],
  maintenance: ["asset", "location", "priority"],
  low_stock: [],
  recent_activity: ["asset", "location", "priority"],
  backlog: [],
  pins: [],
  crew: [],
} as const satisfies Record<string, readonly BacklogFilterField[]>;

export type MonitorWidget = keyof typeof filterFields;
export const monitorWidgets = Object.keys(filterFields) as MonitorWidget[];

const fieldsOf = (widget: MonitorWidget): readonly BacklogFilterField[] =>
  filterFields[widget];

export const mayFollowHome = (widget: MonitorWidget): boolean =>
  fieldsOf(widget).length > 0;

export interface MonitorFollowing {
  follows: boolean;
  /** What the widget is read with. */
  filters: BacklogFilters;
  applied: BacklogFilterField[];
  /** Home filters in use that this widget can't apply. */
  ignored: BacklogFilterField[];
}

export function monitorFollowing(
  widget: MonitorWidget,
  home: BacklogFilters,
  asked: boolean,
): MonitorFollowing {
  const follows = asked && mayFollowHome(widget);
  const used = follows
    ? backlogFilterFields.filter((field) => home[field] !== null)
    : [];
  const applied = used.filter((field) => fieldsOf(widget).includes(field));
  return {
    follows,
    filters: {
      ...openingBacklogView.filters,
      ...Object.fromEntries(applied.map((field) => [field, home[field]])),
    },
    applied,
    ignored: used.filter((field) => !applied.includes(field)),
  };
}

/** Throws a `SavedViewProblem` on a field the widget can't apply. */
export function parseMonitorFilters(
  widget: MonitorWidget,
  given: Record<string, unknown>,
): BacklogFilters {
  const known: readonly string[] = fieldsOf(widget);
  const unsupported = Object.keys(given).find(
    (field) => !known.includes(field),
  );
  if (unsupported !== undefined)
    throw new SavedViewProblem(
      backlogFilterFields.find((field) => field === unsupported) ?? "filters",
    );
  return parseBacklogFilters({ ...openingBacklogView.filters, ...given });
}

const pathAt = (site: string) =>
  `/api/sites/${encodeURIComponent(site)}/monitor`;

export function monitorPath(
  site: string,
  widget: MonitorWidget,
  filters: BacklogFilters,
): string {
  const query = backlogFilterFields
    .flatMap((field) => {
      const value = filters[field];
      return value === null ? [] : [`${field}=${encodeURIComponent(value)}`];
    })
    .join("&");
  const path = `${pathAt(site)}/${widget}`;
  return query ? `${path}?${query}` : path;
}

export const monitorPinPath = (site: string, id: string): string =>
  `${pathAt(site)}/pins/${encodeURIComponent(id)}`;

export type MonitorOrder = Pick<
  WorkOrder,
  | "id"
  | "code"
  | "title"
  | "title_by"
  | "status"
  | "priority"
  | "finish_by"
  | "scheduled_day"
  | "approval"
>;

export interface MonitorWork {
  /** The reader's own work, or everyone's for those who run or watch the site. */
  scope: "mine" | "site";
  orders: MonitorOrder[];
}

export interface MonitorStockItem {
  target_id: string;
  part: { id: string; code: string; name: string; stock_unit: string };
  storeroom: { id: string; name: string };
  available: number;
  minimum: number;
  /** Null when only a minimum is set. */
  maximum: number | null;
}

export interface MonitorActivity {
  event: WorkOrderEvent;
  order: { code: string | null; title: string } & TitleBy;
}

/**
 * A standalone widget or a published chart, listed by id alone. Its own read
 * says what it shows, so one that can't be read leaves the list working.
 */
export interface MonitorChartPin {
  id: string;
  kind: "widget" | "report";
}
export type MonitorListedPin = HomePin | MonitorChartPin;

export interface MonitorData {
  assigned_work: MonitorWork;
  maintenance: PmRecoveryAnswer;
  low_stock: { items: MonitorStockItem[] };
  recent_activity: { events: MonitorActivity[] };
  backlog: BacklogChangeAnswer;
  pins: MonitorListedPin[];
  crew: CrewHomeData;
}

interface ReadWithHome {
  /** The person's Home filters it was read with, for a pin told to follow them. */
  home: HomeFilters;
}

/** A saved view's pin with the report it shows; both are null when neither could be read. */
export interface MonitorViewPin extends ReadWithHome {
  pin: HomePin;
  backlog: Backlog | null;
  compliance: PmComplianceAnswer | null;
}

/** A standalone widget with its chart's result; null when none fits it as it is now. */
export interface MonitorWidgetPin extends ReadWithHome {
  widget: HomeWidget;
  result: ReportResult | null;
}

/** A published chart with its result; one no longer open to the person never has any. */
export interface MonitorReportPin extends ReadWithHome {
  report_pin: HomeReportPin;
  result: ReportResult | null;
}

export type MonitorPin = MonitorViewPin | MonitorWidgetPin | MonitorReportPin;

export interface MonitorReading<T> {
  site_id: string;
  /** When the server read it: the widget's last successful refresh. */
  as_of: string;
  filters: BacklogFilters;
  data: T;
}

function parseOrder(value: unknown): MonitorOrder {
  const order = object(value, "order");
  const { status, priority } = order;
  if (!isWorkOrderStatus(status)) return fail("order.status");
  if (!isPriority(priority)) return fail("order.priority");
  return {
    id: str(order.id, "order.id"),
    code: strOrNull(order.code, "order.code"),
    title: str(order.title, "order.title"),
    ...titleByOf(order),
    status,
    priority,
    finish_by: str(order.finish_by, "order.finish_by"),
    scheduled_day: strOrNull(order.scheduled_day, "order.scheduled_day"),
    ...(order.approval !== undefined && {
      approval: workOrderApprovalOf(order.approval),
    }),
  };
}

function parseWork(value: unknown): MonitorWork {
  const work = object(value, "work");
  const { scope } = work;
  if (scope !== "mine" && scope !== "site") return fail("work.scope");
  return { scope, orders: list(work.orders, "work.orders").map(parseOrder) };
}

export function parseMonitorPart(value: unknown): MonitorStockItem["part"] {
  const part = object(value, "part");
  return {
    id: str(part.id, "part.id"),
    code: str(part.code, "part.code"),
    name: str(part.name, "part.name"),
    stock_unit: str(part.stock_unit, "part.stock_unit"),
  };
}

export function parseMonitorStoreroom(
  value: unknown,
): MonitorStockItem["storeroom"] {
  const storeroom = object(value, "storeroom");
  return {
    id: str(storeroom.id, "storeroom.id"),
    name: str(storeroom.name, "storeroom.name"),
  };
}

function parseStockItem(value: unknown): MonitorStockItem {
  const item = object(value, "item");
  return {
    target_id: str(item.target_id, "item.target_id"),
    part: parseMonitorPart(item.part),
    storeroom: parseMonitorStoreroom(item.storeroom),
    available: amount(item.available, "item.available"),
    minimum: amount(item.minimum, "item.minimum"),
    maximum:
      item.maximum === null ? null : amount(item.maximum, "item.maximum"),
  };
}

function parseActivity(value: unknown): MonitorActivity {
  const activity = object(value, "activity");
  const order = object(activity.order, "activity.order");
  return {
    event: workOrderEventOf(activity.event) ?? fail("activity.event"),
    order: {
      code: strOrNull(order.code, "activity.order.code"),
      title: str(order.title, "activity.order.title"),
      ...titleByOf(order),
    },
  };
}

const texts = (value: unknown, path: string) =>
  list(value, path).map((each) => str(each, path));
function instant(value: unknown, path: string): string {
  const at = str(value, path);
  return Number.isNaN(Date.parse(at)) ? fail(path) : at;
}

function parseCrewOrder(value: unknown): CrewOrder {
  const order = object(value, "order");
  const hold = order.hold === null ? null : object(order.hold, "order.hold");
  return {
    ...parseOrder(order),
    asset: strOrNull(order.asset, "order.asset"),
    location: strOrNull(order.location, "order.location"),
    scheduled_start_time: strOrNull(
      order.scheduled_start_time,
      "order.scheduled_start_time",
    ),
    hold: hold && {
      reason: str(hold.reason, "hold.reason"),
      since: instant(hold.since, "hold.since"),
    },
    unmet: list(order.unmet, "order.unmet").map((check) =>
      isReadinessCheck(check) ? check : fail("order.unmet"),
    ),
  };
}

function parseMemberStatus(value: unknown): CrewMemberStatus {
  const status = object(value, "member.status");
  switch (status.kind) {
    case "free":
    case "unknown":
      return { kind: status.kind };
    case "working":
      return {
        kind: "working",
        order_id: str(status.order_id, "status.order_id"),
        since: instant(status.since, "status.since"),
      };
    default:
      return fail("member.status");
  }
}

function parseMember(value: unknown): CrewMemberWork {
  const member = object(value, "member");
  return {
    person_id: str(member.person_id, "member.person_id"),
    name: str(member.name, "member.name"),
    status: parseMemberStatus(member.status),
    upcoming: texts(member.upcoming, "member.upcoming"),
    blocked: texts(member.blocked, "member.blocked"),
  };
}

function parseMyWork(value: unknown): MyWork {
  const mine = object(value, "mine");
  switch (mine.kind) {
    case "idle":
      return { kind: "idle" };
    case "next":
      return { kind: "next", order_id: str(mine.order_id, "mine.order_id") };
    case "active":
      return {
        kind: "active",
        order_id: str(mine.order_id, "mine.order_id"),
        since: mine.since === null ? null : instant(mine.since, "mine.since"),
      };
    default:
      return fail("mine");
  }
}

function parseCrew(value: unknown) {
  const crew = object(value, "crew");
  const id = str(crew.id, "crew.id");
  return { crew, id, name: str(crew.name, "crew.name") };
}

function parseCrewHome(value: unknown): CrewHomeData {
  const home = object(value, "home");
  return {
    today: str(home.today, "home.today"),
    mine: home.mine === null ? null : parseMyWork(home.mine),
    led: list(home.led, "home.led").map((each) => {
      const { crew, id, name } = parseCrew(each);
      return { id, name, blocked: texts(crew.blocked, "crew.blocked") };
    }),
    supervised: list(home.supervised, "home.supervised").map((each) => {
      const { crew, id, name } = parseCrew(each);
      const members = list(crew.members, "crew.members").map(parseMember);
      return { id, name, members };
    }),
    attention: texts(home.attention, "home.attention"),
    orders: list(home.orders, "home.orders").map(parseCrewOrder),
  };
}

function parseListedPin(value: unknown): MonitorListedPin {
  const pin = object(value, "pin");
  return pin.kind === "widget" || pin.kind === "report"
    ? { id: str(pin.id, "pin.id"), kind: pin.kind }
    : parseHomePin(pin);
}

function parseListedPins(value: unknown): MonitorListedPin[] {
  const pins = list(object(value, "pins").pins, "pins").map(parseListedPin);
  return new Set(pins.map(({ id }) => id)).size === pins.length
    ? pins
    : fail("pins");
}

const parsers: { [W in MonitorWidget]: (data: unknown) => MonitorData[W] } = {
  assigned_work: parseWork,
  maintenance: parsePmRecoveryAnswer,
  low_stock: (data) => ({
    items: list(object(data, "stock").items, "items").map(parseStockItem),
  }),
  recent_activity: (data) => ({
    events: list(object(data, "activity").events, "events").map(parseActivity),
  }),
  backlog: parseBacklogChange,
  pins: parseListedPins,
  crew: parseCrewHome,
};

export function parseMonitorReading<T>(
  body: unknown,
  asked: { site: string; filters: BacklogFilters },
  parse: (data: unknown) => T,
): MonitorReading<T> {
  const given = object(body, "answer");
  const as_of = str(given.as_of, "as_of");
  if (Number.isNaN(Date.parse(as_of))) return fail("as_of");
  const site_id = str(given.site_id, "site_id");
  if (site_id !== asked.site) return fail("site_id");
  const filters = parseBacklogFilters(given.filters);
  if (backlogFilterFields.some((f) => filters[f] !== asked.filters[f]))
    return fail("filters");
  return { site_id, as_of, filters, data: parse(given.data) };
}

/** Throws on an answer for another site or other filters, or one it can't read. */
export const parseMonitorAnswer = <W extends MonitorWidget>(
  widget: W,
  body: unknown,
  asked: { site: string; filters: BacklogFilters },
): MonitorReading<MonitorData[W]> =>
  parseMonitorReading(body, asked, parsers[widget]);

function parseMonitorPin(data: unknown): MonitorPin {
  const given = object(data, "pin");
  const home = parseHomeFilters({ filters: given.home });
  const result = () =>
    given.result === null ? null : parseReportResult(given.result);
  if (given.widget !== undefined)
    return { widget: parseHomeWidget(given.widget), home, result: result() };
  if (given.report_pin !== undefined) {
    const report_pin = parseHomeReportPin(given.report_pin);
    if (report_pin.state === "unavailable" && given.result !== null)
      return fail("pin.result");
    return { report_pin, home, result: result() };
  }
  return {
    pin: parseHomePin(given.pin),
    home,
    backlog: given.backlog === null ? null : parseBacklog(given.backlog),
    compliance:
      given.compliance === null
        ? null
        : parsePmComplianceAnswer(given.compliance),
  };
}

const placedPin = (shown: MonitorPin) => {
  if ("widget" in shown) return shown.widget;
  return "report_pin" in shown ? shown.report_pin : shown.pin;
};

export const parseMonitorPinAnswer = (
  body: unknown,
  { site, id }: { site: string; id: string },
): MonitorReading<MonitorPin> =>
  parseMonitorReading(
    body,
    { site, filters: openingBacklogView.filters },
    (data) => {
      const shown = parseMonitorPin(data);
      return placedPin(shown).id === id ? shown : fail("pin.id");
    },
  );

export type MonitorPinCard =
  | BacklogPinCard
  | PmPinCard
  | HomeWidgetCard
  | HomeReportPinCard;

/** The card Home shows for the same pin and figures. */
export function monitorPinCard(shown: MonitorPin): MonitorPinCard {
  const { home } = shown;
  if ("widget" in shown)
    return homeWidgetCard(shown.widget, home, shown.result && [shown.result]);
  if ("report_pin" in shown)
    return homeReportPinCard(
      shown.report_pin,
      home,
      shown.result && [shown.result],
    );
  const { pin, backlog, compliance } = shown;
  return pin.kind === "backlog"
    ? backlogPinCard(pin, backlog, home)
    : pmPinCard(pin, () => compliance, home);
}

export function monitorPinFollowsHome(shown: MonitorPin): boolean {
  if ("widget" in shown) return shown.widget.home.length > 0;
  const pin = "report_pin" in shown ? shown.report_pin : shown.pin;
  return (
    pin.state === "available" &&
    Object.values(pin.filters ?? {}).some((rule) => rule?.from === "home")
  );
}

export type MonitorSection = "warnings" | "insight" | MonitorWidget;

export interface MonitorWarning {
  readonly measure: BacklogMeasure;
  readonly limit: number;
}

export interface MonitorView {
  /** The leading one first. Null while Backlog is unread, which isn't "none". */
  readonly warnings: readonly MonitorWarning[] | null;
  /** The recorded change and its jobs, for use by hand whatever AI says. */
  readonly evidence: BacklogChange | null;
  /** The same change when it is worth offering as an observation. */
  readonly insight: BacklogChange | null;
  readonly sections: readonly MonitorSection[];
}

function warningsOf({ orders, limits }: Backlog): MonitorWarning[] {
  const judged = backlogJudgement(orders, limits, "whole_site");
  const measures =
    judged.lead === "hours" ? (["hours", "count"] as const) : BACKLOG_MEASURES;
  return measures.flatMap((measure) => {
    const target = judged[measure];
    return target.state === "off_target"
      ? [{ measure, limit: target.limit }]
      : [];
  });
}

/** No setting reaches the warnings: they come from the site's limits alone. */
export function monitorView(answer: BacklogChangeAnswer | null): MonitorView {
  const warnings = answer && warningsOf(answer.after);
  const evidence =
    answer?.before.state === "available"
      ? compareBacklog(answer.before, answer.after)
      : null;
  const offer = answer?.insight;
  const insight = offer?.ai && offer.offered && !offer.hidden ? evidence : null;
  return {
    warnings,
    evidence,
    insight,
    sections: [
      ...(warnings?.length === 0 ? [] : (["warnings"] as const)),
      "assigned_work",
      ...(insight ? (["insight"] as const) : []),
      "maintenance",
      "low_stock",
      "recent_activity",
      "backlog",
      "pins",
    ],
  };
}

/** Possible causes that still stand on jobs the reader may see now. */
export const monitorCauses = (
  evidence: BacklogChange,
  causes: readonly BacklogCause[],
): BacklogCause[] =>
  causes.filter((cause) => supportsBacklogCause(evidence, cause));

export interface MonitorPosition {
  section: MonitorSection;
  offset: number;
}

/** What View jobs, Open in Reports and Ask Hum open with, and where to return. */
export interface MonitorContext {
  site_id: string;
  from: string;
  to: string;
  filters: BacklogFilters;
  view: BacklogChangeView;
  return_to: MonitorPosition;
}

export const monitorContext = (
  { before, after }: BacklogChange,
  view: BacklogChangeView,
  return_to: MonitorPosition,
): MonitorContext => ({
  site_id: after.site_id,
  from: before.as_of,
  to: after.as_of,
  filters: openingBacklogView.filters,
  view,
  return_to,
});
