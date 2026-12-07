import {
  addDays,
  capacityRatioText,
  dayLabel,
  formatHours,
  isoWeekNumber,
  MAX_UNLOCK_REASON_LENGTH,
  MAX_WORK_ORDER_REASON_LENGTH,
  moveReasonProblem,
  type PlannerWeekLock,
  type PlannerWeekModel,
  planFields,
  plannerWeekLockOf,
  type SiteCrew,
  type SiteShift,
  shownAt,
  siteClock,
  siteToday,
  unlockReasonOf,
  type WeekBaseline,
  type WeekReport,
  type WeekReportInput,
  type WeekScheduleChange,
  type WorkOrder,
  weekBaselineOf,
  weekReport,
  weekScheduleChangeOf,
  weekStartOf,
  workOrderEventOf,
  workOrderTimeOf,
} from "@hum/session";
import type { DeviceStore, SyncState } from "@hum/sync/device";

/**
 * Locked weeks on the phone (#175; WO rules 17 and 18). The lock, its
 * baselines and the recorded changes come from the synced `planner_week`,
 * `planner_week_baseline` and `planner_week_change` rows, so they show
 * offline. The report counts only what the server has: a move still on the
 * device shows in Schedule changes as pending and never in the band.
 */

/** The site's synced week rows. */
export interface WeekRows {
  weeks: PlannerWeekLock[];
  baselines: WeekBaseline[];
  changes: WeekScheduleChange[];
}

/** What `GET`, `POST …/lock` and `POST …/unlock` answer. */
export interface WeekAnswer {
  week: PlannerWeekLock | null;
  baseline: WeekBaseline | null;
  changes: WeekScheduleChange[];
}

export type PendingSync = Exclude<SyncState, "synced" | "needs_review">;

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
  breakInHours: number;
  baselines: BaselineRow[];
  /** Newest first: pending moves, then the current baseline's changes. */
  changes: ChangeRow[];
  /** Each earlier baseline's changes, newest baseline first. */
  earlier: Array<{ number: number; rows: ChangeRow[] }>;
  changeCount: number;
}

export const weekCopy = {
  locked: "Locked",
  options: "Week options",
  draftWeek: "Draft week",
  lockWeek: "Lock week…",
  unlockWeek: "Unlock week…",
  changes: "Schedule changes",
  needsConnection: "Locking and Draft week need a connection",
  compliance: "Schedule compliance",
  breakIn: "Break-in work",
  breakInWord: "Break-in",
  baseline: "Baseline",
  noBaselineWork: "No work in the baseline",
  outsideBaseline: "done outside the baseline",
  lockBody:
    "Hum measures schedule compliance and break-in work against this baseline. You can still move work; each move asks for a reason.",
  lockNote:
    "Locking needs a connection. Work done offline is never made late by a lock.",
  emptyBaselineRow: "No work orders in the baseline",
  emptyBaselineNote:
    "Compliance shows no percentage until the baseline has work.",
  lockAction: "Lock week",
  locking: "Locking…",
  lockFailed: "Couldn’t lock the week. Nothing changed.",
  tryAgain: "Try again",
  cancel: "Cancel",
  keepLocked: "Keep locked",
  unlockAction: "Unlock week",
  unlocking: "Unlocking…",
  unlockFailed: "Couldn’t unlock the week. Nothing changed.",
  reason: "Reason",
  unlockReasonMissing: "Add a reason to unlock.",
  moveReason: "Reason for the change",
  moveHelper: "The baseline stays as it was.",
  moveReasonMissing: "Add a reason for the change.",
  notInBaseline:
    "Not in the baseline · counts as break-in work when it’s done this week",
  noChanges: "No changes since the lock.",
  waiting: "Waiting for the server",
  backlog: "Backlog",
  weekUnlocked: "Week unlocked",
  syncWords: {
    saved_on_device: "Saved on device",
    queued: "Queued",
    uploading: "Uploading",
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
      .records(table)
      .filter((r) => r.site_id === siteId)
      .map((r) => parse(rowOf(r)))
      .filter((x): x is T => x !== null);
  return {
    weeks: read("planner_week", plannerWeekLockOf),
    baselines: read("planner_week_baseline", weekBaselineOf),
    changes: read("planner_week_change", weekScheduleChangeOf),
  };
}

/** The rows with a lock or unlock answer on top, until the pull catches up. */
export function withAnswer(rows: WeekRows, answer: WeekAnswer): WeekRows {
  const { week, baseline } = answer;
  const stored = week && rows.weeks.find((w) => w.id === week.id);
  const weeks =
    !week || (stored && stored.version >= week.version)
      ? rows.weeks
      : [...rows.weeks.filter((w) => w.id !== week.id), week];
  const baselines =
    baseline && !rows.baselines.some((b) => b.id === baseline.id)
      ? [...rows.baselines, baseline]
      : rows.baselines;
  const known = new Set(rows.changes.map((c) => c.id));
  return {
    weeks,
    baselines,
    changes: [
      ...rows.changes,
      ...answer.changes.filter((c) => !known.has(c.id)),
    ],
  };
}

/** Work orders with a plan change still on the device, and its sync state. */
export function pendingMovesOf(store: DeviceStore): Map<string, PendingSync> {
  const plan = new Set<string>(planFields);
  const out = new Map<string, PendingSync>();
  for (const entry of store.outbox()) {
    const { change } = entry;
    if (
      entry.state === "sent" ||
      change.table !== "work_order" ||
      change.op !== "update" ||
      !Object.keys(change.fields).some((f) => plan.has(f))
    )
      continue;
    out.set(change.record_id, entry.state);
  }
  return out;
}

/** Status moves and time the server has, for `weekReport`. */
export function reportInputsOf(
  store: DeviceStore,
): Pick<WeekReportInput, "events" | "times"> {
  return {
    events: store
      .records("work_order_event")
      .map((r) => workOrderEventOf(r.data))
      .filter((e) => e !== null),
    times: store
      .records("work_order_time")
      .filter((r) => r.version > 0)
      .map((r) => workOrderTimeOf(rowOf(r)))
      .filter((t) => t !== null),
  };
}

export interface WeekLockInput
  extends Pick<WeekReportInput, "events" | "times"> {
  weekStart: string;
  timeZone: string;
  rows: WeekRows;
  orders: readonly WorkOrder[];
  pending: ReadonlyMap<string, PendingSync>;
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
}

/** `Sat 5 Dec 11:40` at the site. */
export function siteMoment(at: string, timeZone: string): string {
  return `${dayLabel(siteToday(new Date(at), timeZone))} ${siteClock(at, timeZone)}`;
}

/** `Tue 8 · Day shift · Crew A`, or `Backlog` with no day. */
function placementText(
  day: string | null,
  shiftId: string | null,
  crewId: string | null,
  ctx: Pick<WeekLockInput, "shifts" | "crews">,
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

export function weekLockOf(input: WeekLockInput): WeekLockView {
  const { weekStart, timeZone, rows, orders, pending } = input;
  const week = rows.weeks.find((w) => w.week_start === weekStart) ?? null;
  const ordered = rows.baselines
    .filter((b) => b.week_start === weekStart)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const current = week
    ? (ordered.find((b) => b.id === week.baseline_id) ?? null)
    : null;
  const number = current ? ordered.indexOf(current) + 1 : ordered.length || 1;
  const state: WeekLockState = week
    ? {
        kind: week.locked ? "locked" : "unlocked",
        week,
        baseline: current,
        number,
      }
    : { kind: "never" };

  // A move still on the device never counts until the server has it.
  const reportOf = (baseline: WeekBaseline) =>
    weekReport({
      weekStart,
      timeZone,
      baseline,
      orders: orders.filter((o) => !pending.has(o.id)),
      events: input.events,
      times: input.times,
    });
  const report = current ? reportOf(current) : null;
  const breakIn = new Set(report?.breakIn.map((b) => b.work_order_id));
  const byId = new Map(orders.map((o) => [o.id, o]));
  const breakInHours = [...breakIn].reduce(
    (sum, id) => sum + (byId.get(id)?.estimated_hours ?? 0),
    0,
  );

  const baselines: BaselineRow[] = ordered
    .map((b, i) => {
      const isCurrent = b === current;
      const done = reportOf(b);
      return {
        number: i + 1,
        current: isCurrent,
        title: isCurrent ? `Baseline ${i + 1} · Current` : `Baseline ${i + 1}`,
        meta: [
          `Locked ${siteMoment(b.created_at, timeZone)} by ${b.locked_by_name}`,
          isCurrent && week?.unlocked_at
            ? `Unlocked ${siteMoment(week.unlocked_at, timeZone)} by ${week.unlocked_by_name}`
            : null,
          done
            ? `${done.completedCount} / ${done.baselineCount} complete`
            : null,
        ]
          .filter(Boolean)
          .join(" · "),
        unlockReason:
          isCurrent && week?.unlock_reason ? `“${week.unlock_reason}”` : null,
      };
    })
    .reverse();

  const baselineAt = (at: string) => {
    let found = ordered[0];
    for (const b of ordered) if (b.created_at <= at) found = b;
    return found;
  };
  const changeRow = (c: WeekScheduleChange): ChangeRow => {
    const order = byId.get(c.work_order_id);
    const entry = baselineAt(c.created_at)?.entries.find(
      (e) => e.work_order_id === c.work_order_id,
    );
    return {
      id: c.id,
      icon: entry ? "history" : "break-in",
      code: order?.code ?? entry?.code ?? null,
      title: order?.title ?? entry?.title ?? "",
      line: `${placementText(c.from_day, c.from_shift_id, c.from_crew_id, input)} → ${placementText(c.to_day, c.to_shift_id, c.to_crew_id, input)}`,
      who: `${c.actor_name} · ${siteMoment(shownAt(c), timeZone)}`,
      reason: c.reason,
      breakIn: breakIn.has(c.work_order_id),
      sync: null,
    };
  };
  const recorded = rows.changes
    .filter((c) => c.week_start === weekStart)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  // A pending move reads from the last placement the server recorded.
  const weekEnd = addDays(weekStart, 6);
  const inWeek = (day: string | null) =>
    day !== null && day >= weekStart && day <= weekEnd;
  const pendingRows: ChangeRow[] = week
    ? orders.flatMap((order): ChangeRow[] => {
        const sync = pending.get(order.id);
        const entry = current?.entries.find(
          (e) => e.work_order_id === order.id,
        );
        if (!sync || !(inWeek(order.scheduled_day) || entry)) return [];
        const last = recorded.find((c) => c.work_order_id === order.id);
        const from = last
          ? placementText(last.to_day, last.to_shift_id, last.to_crew_id, input)
          : entry
            ? placementText(entry.day, entry.shift_id, entry.crew_id, input)
            : weekCopy.backlog;
        return [
          {
            id: `pending:${order.id}`,
            icon: entry ? "history" : "break-in",
            code: order.code,
            title: order.title,
            line: `${from} → ${placementText(order.scheduled_day, order.scheduled_shift_id, order.crew_id, input)}`,
            who: null,
            reason: null,
            breakIn: false,
            sync,
          },
        ];
      })
    : [];

  const since = current?.created_at ?? "";
  const unlockRow: ChangeRow[] =
    week && !week.locked && week.unlocked_at
      ? [
          {
            id: `unlock:${week.id}`,
            icon: "lock",
            code: null,
            title: weekCopy.weekUnlocked,
            line: `${weekCopy.baseline} ${number}`,
            who: `${week.unlocked_by_name} · ${siteMoment(week.unlocked_at, timeZone)}`,
            reason: week.unlock_reason,
            breakIn: false,
            sync: null,
          },
        ]
      : [];
  const changes = [
    ...pendingRows,
    ...unlockRow,
    ...recorded.filter((c) => c.created_at >= since).map(changeRow),
  ];
  const earlier = ordered
    .filter((b) => b !== current && b.created_at < since)
    .map((b) => ({
      number: ordered.indexOf(b) + 1,
      rows: recorded
        .filter((c) => c.created_at < since && baselineAt(c.created_at) === b)
        .map(changeRow),
    }))
    .reverse();

  return {
    state,
    report,
    breakIn,
    breakInHours,
    baselines,
    changes,
    earlier,
    changeCount: recorded.length + pendingRows.length,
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
  const count = report.breakInCount;
  const lock = state.baseline
    ? `Locked ${siteMoment(state.baseline.created_at, timeZone)} by ${state.baseline.locked_by_name}`
    : "";
  const baseline =
    state.kind === "unlocked" && state.week.unlocked_at
      ? `Baseline ${state.number} · Unlocked ${siteMoment(state.week.unlocked_at, timeZone)} by ${state.week.unlocked_by_name}`
      : state.number > 1
        ? `Baseline ${state.number} · ${lock}`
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
            qualifier: `baseline work orders complete · ${percent(report.completedCount, report.baselineCount)}%`,
          },
    breakIn: {
      value:
        count === 0 ? "0" : `${count} · ${formatHours(view.breakInHours)} h`,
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
  return `site time, ${city}`;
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
    title: `Lock week ${isoWeekNumber(weekStart)}?`,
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
            : `${count} work order${count === 1 ? "" : "s"} in the baseline`,
      },
      {
        icon: "crew",
        text: `${crews} crew${crews === 1 ? "" : "s"} · ${capacityRatioText(planned, available)}`,
      },
      { icon: "history", text: `${backlog} left in the backlog` },
    ],
    body: weekCopy.lockBody,
    note: count === 0 ? weekCopy.emptyBaselineNote : weekCopy.lockNote,
    empty: count === 0,
  };
}

export function unlockTitle(weekStart: string): string {
  return `Unlock week ${isoWeekNumber(weekStart)}?`;
}

export function unlockBody(view: WeekLockView, timeZone: string): string {
  const baseline = view.state.kind === "never" ? null : view.state.baseline;
  const from = baseline
    ? `The baseline from ${siteMoment(baseline.created_at, timeZone)}`
    : "The baseline";
  return `${from} and its history stay. Hum keeps reporting against it until you lock again.`;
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
        : `Keep the reason under ${MAX_UNLOCK_REASON_LENGTH} characters.`,
  };
}

/** The line under `Reason for the change`, or null when it can be sent. */
export function moveReasonMessage(text: string): string | null {
  const problem = moveReasonProblem(text);
  if (problem === "blank") return weekCopy.moveReasonMissing;
  if (problem === "too_long")
    return `Keep the reason under ${MAX_WORK_ORDER_REASON_LENGTH} characters.`;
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
