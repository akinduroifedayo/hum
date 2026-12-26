import { t } from "@hum/i18n/mobile";
import {
  addDays,
  dayLabel,
  isoWeekNumber,
  MAX_UNLOCK_REASON_LENGTH,
  MAX_WORK_ORDER_REASON_LENGTH,
  moveReasonProblem,
  type NumberedBaseline,
  type PlannerWeekLock,
  type PlannerWeekModel,
  type WordsBy as Program,
  placementFields,
  plannerWeekLockOf,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  shownAt,
  siteClock,
  siteToday,
  unlockReasonOf,
  type WeekBaseline,
  type WeekHistoryItem,
  type WeekLockEvent,
  type WeekReport,
  type WeekReportInput,
  type WeekScheduleChange,
  type WorkOrder,
  weekBaselineOf,
  weekHistory,
  weekLockEventOf,
  weekReport,
  weekScheduleChangeOf,
  weekStartOf,
  workOrderEventOf,
  workOrderHoldOf,
  workOrderOf,
  workOrderTimeOf,
} from "@hum/session";
import type { DeviceStore, SyncState } from "@hum/sync/device";
import { capacityText, exactHours } from "./week-hours.ts";

/**
 * Locked weeks on the phone (#175; WO rules 17 and 18). The lock, its
 * baselines and the recorded changes come from the synced `planner_week`,
 * `planner_week_baseline`, `planner_week_change` and `planner_week_event` rows, so they show
 * offline. The report counts only what the server has: a move still on the
 * device shows in Schedule changes as pending and never in the band.
 */

/** The site's synced week rows. */
export interface WeekRows {
  weeks: PlannerWeekLock[];
  baselines: WeekBaseline[];
  changes: WeekScheduleChange[];
  events: WeekLockEvent[];
}

/** What `GET`, `POST …/lock` and `POST …/unlock` answer. */
export interface WeekAnswer {
  week: PlannerWeekLock | null;
  baselines: NumberedBaseline[];
  changes: WeekScheduleChange[];
  events: WeekLockEvent[];
}

export type PendingSync = Exclude<SyncState, "synced" | "needs_review">;
export interface PendingMove {
  sync: PendingSync;
  reason: string | null;
}

export type WeekLockState =
  | { kind: "never" }
  | {
      kind: "locked" | "unlocked";
      week: PlannerWeekLock;
      /** Null until the baseline row reaches the phone. */
      baseline: WeekBaseline | null;
      /** 1 for the week's first lock. */
      number: number;
    };

export interface ChangeRow {
  id: string;
  /** `history` for a move, `break-in` for added work, `lock` for an unlock. */
  icon: "history" | "break-in" | "lock";
  code: string | null;
  title: string;
  title_by?: Program | undefined;
  line: string;
  /** `Priya Nair · Sat 5 Dec 11:40`; null for a change still on the device. */
  who: string | null;
  reason: string | null;
  breakIn: boolean;
  /** Set while the change waits on the device. */
  sync: PendingSync | null;
}

export interface BaselineRow {
  number: number;
  current: boolean;
  title: string;
  meta: string;
  /** The reason the week was unlocked from this baseline, quoted. */
  unlockReason: string | null;
}

export interface WeekLockView {
  state: WeekLockState;
  report: WeekReport | null;
  breakIn: ReadonlySet<string>;
  baselines: BaselineRow[];
  /** Newest first: pending moves, then the current baseline's changes. */
  changes: ChangeRow[];
  /** Each earlier baseline's changes, newest baseline first. */
  earlier: Array<{ number: number; rows: ChangeRow[] }>;
  changeCount: number;
}

export const weekCopy = {
  locked: t("mobile.work-orders.week-lock.weekCopy.locked"),
  options: t("mobile.work-orders.week-lock.weekCopy.options"),
  draftWeek: t("mobile.work-orders.week-lock.weekCopy.draftWeek"),
  lockWeek: t("mobile.work-orders.week-lock.weekCopy.lockWeek"),
  unlockWeek: t("mobile.work-orders.week-lock.weekCopy.unlockWeek"),
  changes: t("mobile.work-orders.week-lock.weekCopy.changes"),
  changesFailed: t("mobile.work-orders.week-lock.weekCopy.changesFailed"),
  needsConnection: t("mobile.work-orders.week-lock.weekCopy.needsConnection"),
  compliance: t("mobile.work-orders.week-lock.weekCopy.compliance"),
  breakIn: t("mobile.work-orders.week-lock.weekCopy.breakIn"),
  breakInWord: t("mobile.work-orders.week-lock.weekCopy.breakInWord"),
  baseline: t("mobile.work-orders.week-lock.weekCopy.baseline"),
  noBaselineWork: t("mobile.work-orders.week-lock.weekCopy.noBaselineWork"),
  outsideBaseline: t("mobile.work-orders.week-lock.weekCopy.outsideBaseline"),
  lockBody: t("mobile.work-orders.week-lock.weekCopy.lockBody"),
  lockNote: t("mobile.work-orders.week-lock.weekCopy.lockNote"),
  emptyBaselineRow: t("mobile.work-orders.week-lock.weekCopy.emptyBaselineRow"),
  emptyBaselineNote: t(
    "mobile.work-orders.week-lock.weekCopy.emptyBaselineNote",
  ),
  lockAction: t("mobile.work-orders.week-lock.weekCopy.lockAction"),
  locking: t("mobile.work-orders.week-lock.weekCopy.locking"),
  lockFailed: t("mobile.work-orders.week-lock.weekCopy.lockFailed"),
  tryAgain: t("mobile.work-orders.week-lock.weekCopy.tryAgain"),
  cancel: t("mobile.work-orders.week-lock.weekCopy.cancel"),
  keepLocked: t("mobile.work-orders.week-lock.weekCopy.keepLocked"),
  unlockAction: t("mobile.work-orders.week-lock.weekCopy.unlockAction"),
  unlocking: t("mobile.work-orders.week-lock.weekCopy.unlocking"),
  unlockFailed: t("mobile.work-orders.week-lock.weekCopy.unlockFailed"),
  reason: t("mobile.work-orders.week-lock.weekCopy.reason"),
  unlockReasonMissing: t(
    "mobile.work-orders.week-lock.weekCopy.unlockReasonMissing",
  ),
  moveReason: t("mobile.work-orders.week-lock.weekCopy.moveReason"),
  moveHelper: t("mobile.work-orders.week-lock.weekCopy.moveHelper"),
  moveReasonMissing: t(
    "mobile.work-orders.week-lock.weekCopy.moveReasonMissing",
  ),
  notInBaseline: t("mobile.work-orders.week-lock.weekCopy.notInBaseline"),
  noChanges: t("mobile.work-orders.week-lock.weekCopy.noChanges"),
  waiting: t("mobile.work-orders.week-lock.weekCopy.waiting"),
  backlog: t("mobile.work-orders.week-lock.weekCopy.backlog"),
  weekLocked: t("mobile.work-orders.week-lock.weekCopy.weekLocked"),
  weekUnlocked: t("mobile.work-orders.week-lock.weekCopy.weekUnlocked"),
  syncWords: {
    saved_on_device: t(
      "mobile.work-orders.week-lock.weekCopy.syncWords.saved_on_device",
    ),
    queued: t("mobile.work-orders.week-lock.weekCopy.syncWords.queued"),
    uploading: t("mobile.work-orders.week-lock.weekCopy.syncWords.uploading"),
  } satisfies Record<PendingSync, string>,
} as const;

const rowOf = (r: {
  id: string;
  site_id: string;
  version: number;
  data: Record<string, unknown>;
}) => ({ ...r.data, id: r.id, site_id: r.site_id, version: r.version });

/** The site's week rows as the phone last pulled them. */
export function weekRowsOf(store: DeviceStore, siteId: string): WeekRows {
  const read = <T>(table: string, parse: (row: unknown) => T | null): T[] =>
    store
      .confirmedRecords(table)
      .filter((r) => r.site_id === siteId)
      .map((r) => parse(rowOf(r)))
      .filter((x): x is T => x !== null);
  return {
    weeks: read("planner_week", plannerWeekLockOf),
    baselines: read("planner_week_baseline", weekBaselineOf),
    changes: read("planner_week_change", weekScheduleChangeOf),
    events: read("planner_week_event", weekLockEventOf),
  };
}

/** The rows with a lock or unlock answer on top, until the pull catches up. */
export function withAnswer(rows: WeekRows, answer: WeekAnswer): WeekRows {
  const { week } = answer;
  const stored = week && rows.weeks.find((w) => w.id === week.id);
  const merge = <T extends { id: string }>(pulled: T[], latest: T[]): T[] => {
    const known = new Set(pulled.map((row) => row.id));
    return [...pulled, ...latest.filter((row) => !known.has(row.id))];
  };
  return {
    weeks:
      !week || (stored && stored.version >= week.version)
        ? rows.weeks
        : [...rows.weeks.filter((w) => w.id !== week.id), week],
    baselines: merge(
      rows.baselines,
      answer.baselines.map((b) => b.baseline),
    ),
    changes: merge(rows.changes, answer.changes),
    events: merge(rows.events, answer.events),
  };
}

/** Work orders with a plan change still on the device, and its sync state. */
export function pendingMovesOf(
  store: DeviceStore,
  siteId: string,
): Map<string, PendingMove> {
  const plan = new Set<string>(placementFields);
  const out = new Map<string, PendingMove>();
  for (const entry of store.outbox()) {
    const { change } = entry;
    if (
      change.site_id !== siteId ||
      (entry.state === "sent" && !entry.awaitingCopy) ||
      change.table !== "work_order" ||
      change.op !== "update" ||
      !Object.keys(change.fields).some((f) => plan.has(f))
    )
      continue;
    out.set(change.record_id, {
      sync: entry.state === "sent" ? "uploading" : entry.state,
      reason: change.reason ?? null,
    });
  }
  return out;
}

export type ConfirmedWeekOrder = Pick<
  WorkOrder,
  | "id"
  | "scheduled_day"
  | "scheduled_shift_id"
  | "crew_id"
  | "lead_id"
  | "status"
>;

type ConfirmedReportInputs = Pick<
  WeekReportInput,
  "events" | "times" | "holds"
> & {
  confirmedOrders: readonly ConfirmedWeekOrder[];
};

/** The site's pulled work orders, status events, holds and time for the reports. */
export function reportInputsOf(
  store: DeviceStore,
  siteId: string,
): ConfirmedReportInputs {
  const read = (table: string) =>
    store.confirmedRecords(table).filter((r) => r.site_id === siteId);
  return {
    confirmedOrders: read("work_order")
      .map((r) => workOrderOf(rowOf(r)))
      .filter((o) => o !== null),
    events: read("work_order_event")
      .map((r) => workOrderEventOf(rowOf(r)))
      .filter((e) => e !== null),
    holds: read("work_order_hold")
      .map((r) => workOrderHoldOf(rowOf(r)))
      .filter((h) => h !== null),
    times: read("work_order_time")
      .map((r) => workOrderTimeOf(rowOf(r)))
      .filter((t) => t !== null),
  };
}

export interface WeekLockInput extends ConfirmedReportInputs {
  weekStart: string;
  timeZone: string;
  rows: WeekRows;
  orders: readonly WorkOrder[];
  pending: ReadonlyMap<string, PendingMove>;
  answer: WeekAnswer | null;
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  people: readonly Pick<SitePerson, "id" | "name">[];
}

/** The record and search pills reflect work in any week that is still locked. */
export function breakInOrdersOf(
  rows: WeekRows,
  timeZone: string,
  { confirmedOrders, events, times, holds }: ConfirmedReportInputs,
): ReadonlySet<string> {
  const baselines = new Map(rows.baselines.map((b) => [b.id, b]));
  const ids = new Set<string>();
  for (const week of rows.weeks) {
    if (!week.locked) continue;
    const report = weekReport({
      weekStart: week.week_start,
      timeZone,
      baseline: baselines.get(week.baseline_id) ?? null,
      orders: confirmedOrders,
      events,
      times,
      holds,
    });
    for (const item of report?.breakIn ?? []) ids.add(item.work_order_id);
  }
  return ids;
}

/** `Sat 5 Dec 11:40` at the site. */
export function siteMoment(at: string, timeZone: string): string {
  return `${dayLabel(siteToday(new Date(at), timeZone))} ${siteClock(at, timeZone)}`;
}

interface Placement {
  day: string | null;
  shiftId: string | null;
  crewId: string | null;
  leadId: string | null;
}

type PlacementNames = Pick<WeekLockInput, "shifts" | "crews" | "people">;

/** `Tue 8 · Day shift · Crew A`, or `Backlog` with no day. */
function placementText(
  { day, shiftId, crewId }: Placement,
  ctx: PlacementNames,
): string {
  if (day === null) return weekCopy.backlog;
  return [
    dayLabel(day).split(" ").slice(0, 2).join(" "),
    ctx.shifts.find((s) => s.id === shiftId)?.name,
    ctx.crews.find((c) => c.id === crewId)?.name,
  ]
    .filter(Boolean)
    .join(" · ");
}

const placementOf = (order: ConfirmedWeekOrder | undefined): Placement => ({
  day: order?.scheduled_day ?? null,
  shiftId: order?.scheduled_shift_id ?? null,
  crewId: order?.crew_id ?? null,
  leadId: order?.lead_id ?? null,
});

/** From where to where. The lead is named when nothing else changed. */
function moveText(from: Placement, to: Placement, ctx: PlacementNames): string {
  const was = placementText(from, ctx);
  const now = placementText(to, ctx);
  if (was !== now || from.leadId === to.leadId) return `${was} → ${now}`;
  const led = (place: string, id: string | null) =>
    [
      place,
      id === null
        ? t("mobile.work-orders.draft-week.draftCopy.noLead")
        : ctx.people.find((p) => p.id === id)?.name,
    ]
      .filter(Boolean)
      .join(" · ");
  return `${led(was, from.leadId)} → ${led(now, to.leadId)}`;
}

export function weekLockOf(input: WeekLockInput): WeekLockView {
  const { weekStart, timeZone, rows, orders, pending, confirmedOrders } = input;
  const week = rows.weeks.find((w) => w.week_start === weekStart) ?? null;
  const history = weekHistory({
    baselines: rows.baselines.filter((b) => b.week_start === weekStart),
    events: rows.events.filter((e) => e.week_start === weekStart),
    changes: rows.changes.filter((c) => c.week_start === weekStart),
    report: {
      weekStart,
      timeZone,
      orders: confirmedOrders,
      events: input.events,
      times: input.times,
      holds: input.holds,
    },
  });
  const current = history.baselines.find(
    (b) => b.baseline.id === week?.baseline_id,
  );
  const number = current?.number ?? 1;
  const state: WeekLockState = week
    ? {
        kind: week.locked ? "locked" : "unlocked",
        week,
        baseline: current?.baseline ?? null,
        number,
      }
    : { kind: "never" };
  const reportOf = (b: NumberedBaseline) =>
    input.answer?.baselines.find((row) => row.baseline.id === b.baseline.id)
      ?.report ?? b.report;
  const report = current ? reportOf(current) : null;
  const breakIn = new Set(
    week?.locked ? report?.breakIn.map((b) => b.work_order_id) : [],
  );
  const byId = new Map(orders.map((o) => [o.id, o]));
  const confirmedById = new Map(confirmedOrders.map((o) => [o.id, o]));

  const baselines = history.baselines.map((b): BaselineRow => {
    const isCurrent = b === current;
    const unlock = rows.events.find(
      (e) => e.baseline_id === b.baseline.id && e.kind === "unlocked",
    );
    const unlockedAt =
      unlock?.created_at ?? (isCurrent ? week?.unlocked_at : null);
    const unlockedBy =
      unlock?.actor_name ?? (isCurrent ? week?.unlocked_by_name : null);
    const unlockReason =
      unlock?.reason ?? (isCurrent ? week?.unlock_reason : null);
    const done = reportOf(b);
    return {
      number: b.number,
      current: isCurrent,
      title: isCurrent
        ? t("mobile.work-orders.week-lock.weekLockOf.baselines.title", {
            number: b.number,
          })
        : t("mobile.work-orders.week-lock.weekLockOf.baselines.title.2", {
            number: b.number,
          }),
      meta: [
        t("mobile.work-orders.week-lock.weekLockOf.baselines.meta", {
          siteMoment: siteMoment(b.baseline.created_at, timeZone),
          locked_by_name: b.baseline.locked_by_name,
        }),
        unlockedAt
          ? t("mobile.work-orders.week-lock.weekLockOf.baselines.meta.2", {
              siteMoment: siteMoment(unlockedAt, timeZone),
              unlockedBy: String(unlockedBy),
            })
          : null,
        t("mobile.work-orders.week-lock.weekLockOf.baselines.meta.3", {
          completedCount: done.completedCount,
          baselineCount: done.baselineCount,
        }),
      ]
        .filter(Boolean)
        .join(" · "),
      unlockReason: unlockReason ? `“${unlockReason}”` : null,
    };
  });

  const byNumber = new Map(history.baselines.map((b) => [b.number, b]));
  const changeRow = (item: WeekHistoryItem): ChangeRow => {
    if (item.kind === "event") {
      const { event } = item;
      return {
        id: event.id,
        icon: "lock",
        code: null,
        title:
          event.kind === "locked" ? weekCopy.weekLocked : weekCopy.weekUnlocked,
        line: `${weekCopy.baseline} ${item.baseline}`,
        who: `${event.actor_name} · ${siteMoment(event.created_at, timeZone)}`,
        reason: event.reason,
        breakIn: false,
        sync: null,
      };
    }
    const c = item.change;
    const order = byId.get(c.work_order_id);
    const entry = byNumber
      .get(item.baseline)
      ?.baseline.entries.find((e) => e.work_order_id === c.work_order_id);
    const added = !entry;
    return {
      id: c.id,
      icon: added ? "break-in" : "history",
      code: order?.code ?? entry?.code ?? null,
      title: order?.title ?? entry?.title ?? "",
      title_by: order ? order.title_by : entry?.title_by,
      line: moveText(
        {
          day: c.from_day,
          shiftId: c.from_shift_id,
          crewId: c.from_crew_id,
          leadId: c.from_lead_id,
        },
        {
          day: c.to_day,
          shiftId: c.to_shift_id,
          crewId: c.to_crew_id,
          leadId: c.to_lead_id,
        },
        input,
      ),
      who: `${c.actor_name} · ${siteMoment(shownAt(c), timeZone)}`,
      reason: c.reason,
      breakIn: added,
      sync: null,
    };
  };

  const weekEnd = addDays(weekStart, 6);
  const inWeek = (day: string | null | undefined) =>
    day != null && day >= weekStart && day <= weekEnd;
  const pendingRows: ChangeRow[] = week
    ? orders.flatMap((order): ChangeRow[] => {
        const move = pending.get(order.id);
        const from = confirmedById.get(order.id);
        if (
          !move ||
          !(week.locked || move.reason) ||
          !(inWeek(order.scheduled_day) || inWeek(from?.scheduled_day))
        )
          return [];
        const added = !current?.baseline.entries.some(
          (e) => e.work_order_id === order.id,
        );
        return [
          {
            id: `pending:${order.id}`,
            icon: added ? "break-in" : "history",
            code: order.code,
            title: order.title,
            title_by: order.title_by,
            line: moveText(placementOf(from), placementOf(order), input),
            who: null,
            reason: move.reason,
            breakIn: false,
            sync: move.sync,
          },
        ];
      })
    : [];

  const rowsFor = (n: number) =>
    history.items.filter((item) => item.baseline === n).map(changeRow);
  const changes = [...pendingRows, ...rowsFor(number)];
  const earlier = history.baselines
    .filter((b) => b !== current)
    .map((b) => ({ number: b.number, rows: rowsFor(b.number) }));

  return {
    state,
    report,
    breakIn,
    baselines,
    changes,
    earlier,
    changeCount: history.items.length + pendingRows.length,
  };
}

export type BandReadout =
  | { kind: "ratio"; value: string; qualifier: string }
  | { kind: "empty"; value: string };

export interface WeekBand {
  compliance: BandReadout;
  breakIn: { value: string; qualifier: string; zero: boolean };
  baseline: string;
}

/** The three readouts of a week with a baseline; null before its first lock. */
export function weekBandOf(
  view: WeekLockView,
  timeZone: string,
): WeekBand | null {
  const { state, report } = view;
  if (state.kind === "never" || !report) return null;
  const count = report.breakInWorkedCount;
  const hours = report.breakInWorkedMs / (60 * 60_000);
  const lock = state.baseline
    ? t("mobile.work-orders.week-lock.weekBandOf.lock", {
        siteMoment: siteMoment(state.baseline.created_at, timeZone),
        locked_by_name: state.baseline.locked_by_name,
      })
    : "";
  const baseline =
    state.kind === "unlocked" && state.week.unlocked_at
      ? t("mobile.work-orders.week-lock.weekBandOf.baseline", {
          number: state.number,
          siteMoment: siteMoment(state.week.unlocked_at, timeZone),
          unlocked_by_name: String(state.week.unlocked_by_name),
        })
      : state.number > 1
        ? t("mobile.work-orders.week-lock.weekBandOf.baseline.2", {
            number: state.number,
            lock,
          })
        : lock;
  // Rounded down, so 100% means every baseline work order is done.
  const percent = (done: number, of: number) => Math.floor((done / of) * 100);
  return {
    compliance:
      report.baselineCount === 0
        ? { kind: "empty", value: weekCopy.noBaselineWork }
        : {
            kind: "ratio",
            value: `${report.completedCount} / ${report.baselineCount}`,
            qualifier: t(
              "mobile.work-orders.week-lock.weekBandOf.compliance.qualifier",
              { percent: percent(report.completedCount, report.baselineCount) },
            ),
          },
    breakIn: {
      value: count === 0 ? "0" : `${count} · ${exactHours(hours)} h`,
      qualifier: weekCopy.outsideBaseline,
      zero: count === 0,
    },
    baseline,
  };
}

export type PreviewIcon =
  | "site"
  | "planner-week"
  | "work-order"
  | "crew"
  | "history";

export interface LockPreview {
  title: string;
  rows: Array<{ icon: PreviewIcon; text: string }>;
  body: string;
  note: string;
  empty: boolean;
}

/** `Mon 7 – Sun 13 Dec`, or `Mon 28 Dec – Sun 3 Jan` across a month. */
export function weekSpan(weekStart: string): string {
  const start = dayLabel(weekStart);
  const end = dayLabel(addDays(weekStart, 6));
  const month = (label: string) => label.split(" ")[2];
  return month(start) === month(end)
    ? `${start.split(" ").slice(0, 2).join(" ")} – ${end}`
    : `${start} – ${end}`;
}

/** `site time, Chicago`. */
export function siteTimeWords(timeZone: string): string {
  const city = timeZone.split("/").at(-1)?.replaceAll("_", " ") ?? timeZone;
  return t("mobile.work-orders.week-lock.siteTimeWords", { city });
}

/**
 * The lock dialog: the site, the week, the work its baseline would hold
 * (every work order scheduled in it and not Cancelled, as the server's
 * baseline takes), the crews' hours and what stays in the backlog.
 */
export function lockPreviewOf(input: {
  week: PlannerWeekModel;
  orders: readonly WorkOrder[];
  weekStart: string;
  siteName: string;
  timeZone: string;
}): LockPreview {
  const { week, weekStart } = input;
  const end = addDays(weekStart, 6);
  const count = input.orders.filter(
    (o) =>
      o.status !== "cancelled" &&
      o.scheduled_day !== null &&
      o.scheduled_day >= weekStart &&
      o.scheduled_day <= end,
  ).length;
  const crews = new Set(
    week.rows
      .filter((r) => r.crew && r.cells.some((c) => c.working))
      .map((r) => r.crew?.id),
  ).size;
  const planned = week.days.reduce((s, d) => s + d.plannedHours, 0);
  const available = week.days.reduce((s, d) => s + d.availableHours, 0);
  const backlog = week.backlogAll.length;
  return {
    title: t("mobile.work-orders.week-lock.lockPreviewOf.title", {
      isoWeekNumber: isoWeekNumber(weekStart),
    }),
    rows: [
      { icon: "site", text: input.siteName },
      {
        icon: "planner-week",
        text: `${weekSpan(weekStart)} · ${siteTimeWords(input.timeZone)}`,
      },
      {
        icon: "work-order",
        text:
          count === 0
            ? weekCopy.emptyBaselineRow
            : t("mobile.work-orders.week-lock.lockPreviewOf.rows.text.2", {
                countText: count,
                value:
                  count === 1
                    ? ""
                    : t("mobile.work-orders.week-lock.lockPreviewOf.rows.text"),
              }),
      },
      {
        icon: "crew",
        text: t("mobile.work-orders.week-lock.lockPreviewOf.rows.text.3", {
          crews,
          value:
            crews === 1
              ? ""
              : t("mobile.work-orders.week-lock.lockPreviewOf.rows.text"),
          capacityRatioText: capacityText(planned, available),
        }),
      },
      {
        icon: "history",
        text: t("mobile.work-orders.week-lock.lockPreviewOf.rows.text.4", {
          backlog,
        }),
      },
    ],
    body: weekCopy.lockBody,
    note: count === 0 ? weekCopy.emptyBaselineNote : weekCopy.lockNote,
    empty: count === 0,
  };
}

export function unlockTitle(weekStart: string): string {
  return t("mobile.work-orders.week-lock.unlockTitle", {
    isoWeekNumber: isoWeekNumber(weekStart),
  });
}

export function unlockBody(view: WeekLockView, timeZone: string): string {
  const baseline = view.state.kind === "never" ? null : view.state.baseline;
  const from = baseline
    ? t("mobile.work-orders.week-lock.unlockBody.from", {
        siteMoment: siteMoment(baseline.created_at, timeZone),
      })
    : t("mobile.work-orders.week-lock.unlockBody.from.2");
  return t("mobile.work-orders.week-lock.unlockBody", { from });
}

/** What the unlock sends, or the line to show under the field. */
export function unlockReason(
  text: string,
): { ok: true; reason: string } | { ok: false; message: string } {
  const reason = unlockReasonOf(text);
  if (reason) return { ok: true, reason };
  return {
    ok: false,
    message:
      text.trim() === ""
        ? weekCopy.unlockReasonMissing
        : t("mobile.work-orders.week-lock.unlockReason.message", {
            MAX_UNLOCK_REASON_LENGTH,
          }),
  };
}

/** The line under `Reason for the change`, or null when it can be sent. */
export function moveReasonMessage(text: string): string | null {
  const problem = moveReasonProblem(text);
  if (problem === "blank") return weekCopy.moveReasonMissing;
  if (problem === "too_long")
    return t("mobile.work-orders.week-lock.moveReasonMessage", {
      MAX_WORK_ORDER_REASON_LENGTH,
    });
  return null;
}

/**
 * What the placement sheet adds for a move that touches a locked week:
 * the reason field when the old or new day is in one, and the preview line
 * when the work isn't in the new week's baseline.
 */
export function lockedMoveOf(
  rows: WeekRows,
  order: Pick<WorkOrder, "id" | "scheduled_day">,
  toDay: string,
): { reason: boolean; notInBaseline: boolean } {
  const lockedWeek = (day: string | null) =>
    day === null
      ? null
      : (rows.weeks.find(
          (w) => w.locked && w.week_start === weekStartOf(day),
        ) ?? null);
  const target = lockedWeek(toDay);
  const baseline =
    target && rows.baselines.find((b) => b.id === target.baseline_id);
  return {
    reason: target !== null || lockedWeek(order.scheduled_day) !== null,
    notInBaseline:
      target !== null &&
      !baseline?.entries.some((e) => e.work_order_id === order.id),
  };
}

export interface WeekActions {
  draftWeek: boolean;
  lock: boolean;
  unlock: boolean;
  /** `Schedule changes · N` once the week has been locked. */
  changes: number | null;
  /** `Locking and Draft week need a connection`, for a Planner offline. */
  offlineNote: boolean;
}

/**
 * Who sees which week action. Only a Planner locks, unlocks or drafts, and
 * only with a connection; Draft week also needs the server's `available`
 * (a Planner where AI is on) and an unlocked week. Everyone who reads the
 * week sees its changes.
 */
export function weekActionsOf(input: {
  mayLock: boolean;
  mayPlan: boolean;
  online: boolean;
  state: WeekLockState["kind"];
  draftAvailable: boolean;
  changeCount: number;
}): WeekActions {
  const { mayLock, online, state } = input;
  return {
    draftWeek:
      input.mayPlan && online && input.draftAvailable && state !== "locked",
    lock: mayLock && online && state !== "locked",
    unlock: mayLock && online && state === "locked",
    changes: state === "never" ? null : input.changeCount,
    offlineNote: !online && (mayLock || input.mayPlan),
  };
}
