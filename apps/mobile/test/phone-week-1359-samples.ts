import type {
  PlannerWeekLock,
  SiteCrew,
  SitePerson,
  SiteShift,
  WeekBaseline,
  WeekConflicts,
  WeekPm,
  WeekScheduleChange,
  WorkOrder,
} from "@hum/session";
import {
  type WeekAnswer,
  type WeekRows,
  weekLockOf,
} from "../src/work-orders/week-lock.ts";
import type { WeekPmsView } from "../src/work-orders/week-pm-phone.ts";
import type { Look } from "./draw-part.ts";
import { heard, tap, typeIn } from "./phone-requests-1358-draw.ts";
import { at } from "./phone-week-1359-draw.ts";
import type { Drawn } from "./render-bar.ts";

// Invented work at an invented site: Dallas Plant 02, week 51 (Mon 14 to
// Sun 20 Dec 2026), site time Chicago. Today is Wed 16.

export const SITE = "site-1";
export const WEEK = "2026-12-14";
export const TZ = "America/Chicago";

const shift = (
  id: string,
  name: string,
  start: string,
  end: string,
  days: number[],
): SiteShift => ({
  id,
  site_id: SITE,
  name,
  start_time: start,
  end_time: end,
  rotation_kind: "weekly",
  days_of_week: days,
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
  version: 1,
});
export const shifts = [
  shift("s-day", "Day shift", "06:00", "14:00", [1, 2, 3, 4, 5]),
  shift("s-late", "Late shift", "14:00", "22:00", [1, 2, 3, 4]),
  shift("s-weekend", "Weekend shift", "06:00", "18:00", [6, 7]),
];

const crew = (id: string, name: string, shiftId: string): SiteCrew => ({
  id,
  site_id: SITE,
  name,
  shift_id: shiftId,
  member_ids: [],
  archived_at: null,
  version: 1,
});
export const crews = [
  crew("c-a", "Crew A", "s-day"),
  crew("c-b", "Crew B", "s-late"),
  crew("c-w", "Weekend crew", "s-weekend"),
];
export const people: SitePerson[] = [
  { id: "p-1", name: "Dana Reyes", roles: ["Technician"], active: true },
  { id: "p-2", name: "Luis Romero", roles: ["Technician"], active: true },
] as SitePerson[];

const check = (name: string) =>
  ({
    check: name,
    met: false,
    note: null,
    applied_by_name: "Priya Nair",
    applied_by_role: "Planner",
    applied_at: "2026-12-10T09:00:00Z",
    marked_by: null,
    marked_by_name: null,
    marked_by_role: null,
    marked_at: null,
  }) as WorkOrder["readiness"][number];

export const order = (
  id: string,
  over: Partial<WorkOrder> = {},
): WorkOrder => ({
  id,
  site_id: SITE,
  code: id.toUpperCase(),
  asset_id: "a-cs3",
  location_id: "l-1",
  title: `Work ${id}`,
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: 2,
  urgency: "normal",
  priority: 3,
  priority_overridden: false,
  target_from: "2026-12-10T00:00:00Z",
  finish_by: "2026-12-20T00:00:00Z",
  status: "scheduled",
  status_since: "2026-12-10T00:00:00Z",
  lead_id: null,
  assignee_ids: [],
  crew_id: "c-a",
  scheduled_day: "2026-12-16",
  scheduled_shift_id: "s-day",
  scheduled_start_time: null,
  readiness: [],
  created_at: "2026-12-09T00:00:00Z",
  created_by: "p-9",
  version: 3,
  ...over,
});

const waiting = {
  crew_id: null,
  scheduled_day: null,
  scheduled_shift_id: null,
} as const;

/** Wed 16: Crew A carries 9 of 8 h, Crew B a quarter of an hour. */
export const placed = [
  order("wo-2556", {
    title: "Grease the infeed bearings",
    work_type: "preventive",
    estimated_hours: 1,
    priority: 2,
  }),
  order("wo-2557", {
    title: "Check the belt tension",
    work_type: "preventive",
    estimated_hours: 0.5,
    priority: 2,
  }),
  order("wo-2562", {
    title: "Monthly gearbox oil check",
    work_type: "preventive",
    asset_id: "a-pk1",
    estimated_hours: 1.5,
  }),
  order("wo-1004", {
    title: "Fix the leak on the filler",
    asset_id: "a-fl2",
    estimated_hours: 6,
    readiness: [check("parts_kitted"), check("permit_or_lockout")],
  }),
  order("wo-1005", {
    title: "Replace a guard switch",
    estimated_hours: 0.25,
    crew_id: "c-b",
    scheduled_shift_id: "s-late",
  }),
  order("wo-1006", {
    title: "Align the outfeed rollers",
    estimated_hours: null,
    crew_id: "c-b",
    scheduled_shift_id: "s-late",
  }),
  order("wo-1007", {
    title: "Swap the labeller belt",
    scheduled_day: "2026-12-17",
    estimated_hours: 4,
  }),
];
export const backlog = [
  order("wo-2601", {
    ...waiting,
    title: "Weekly filter change",
    work_type: "preventive",
    asset_id: "a-pk1",
    status: "planned",
    estimated_hours: 2,
    priority: 1,
  }),
  order("wo-2602", {
    ...waiting,
    title: "Clean the sensor heads",
    work_type: "preventive",
    asset_id: "a-fl2",
    status: "planned",
    estimated_hours: 0.75,
    priority: 2,
  }),
  order("wo-2603", {
    ...waiting,
    title: "Check the nozzle seals",
    work_type: "preventive",
    asset_id: "a-fl2",
    status: "planned",
    estimated_hours: 1,
    priority: 2,
  }),
  order("wo-2604", {
    ...waiting,
    title: "Repair the case sealer door",
    status: "approved",
    estimated_hours: 0.25,
    readiness: [check("parts_kitted")],
  }),
  order("wo-2605", {
    ...waiting,
    title: "Trace the air leak",
    status: "planned",
    estimated_hours: null,
    priority: 4,
  }),
];

const pm = (id: string, over: Partial<WeekPm> = {}): WeekPm => ({
  work_order_id: id,
  asset_id: "a-cs3",
  due_this_week: true,
  due_on: "2026-12-16",
  due_reading: null,
  forecast: null,
  governing: "time",
  day: "2026-12-16",
  window: {
    kind: "days",
    from: "2026-12-15",
    through: "2026-12-19",
    forecast: false,
    opened: false,
  },
  no_forecast: null,
  group_key: null,
  ...over,
});
export const pms = [
  pm("wo-2556", { group_key: "cs3" }),
  pm("wo-2557", { group_key: "cs3" }),
  pm("wo-2562", {
    asset_id: "a-pk1",
    due_on: "2026-12-20",
    day: "2026-12-20",
    window: {
      kind: "days",
      from: "2026-12-18",
      through: "2026-12-22",
      forecast: false,
      opened: false,
    },
  }),
  pm("wo-2601", {
    asset_id: "a-pk1",
    due_on: null,
    due_reading: { value: 3250, unit: "hr", from: 3200, through: 3300 },
    governing: "meter",
    day: null,
    window: null,
    no_forecast: "no_readings",
  }),
  pm("wo-2602", { asset_id: "a-fl2", group_key: "fl2" }),
  pm("wo-2603", { asset_id: "a-fl2", group_key: "fl2" }),
];

const entry = (o: WorkOrder) => ({
  work_order_id: o.id,
  code: o.code as string,
  title: o.title,
  day: o.scheduled_day as string,
  shift_id: o.scheduled_shift_id as string,
  crew_id: o.crew_id,
  lead_id: null,
  hours: o.estimated_hours ?? 0,
});
const first: WeekBaseline = {
  id: "b-1",
  site_id: SITE,
  week_start: WEEK,
  entries: placed.slice(0, 3).map(entry),
  locked_by_name: "Priya Nair",
  created_by: "p-9",
  created_at: "2026-12-11T20:20:00.000Z",
};
const second: WeekBaseline = {
  ...first,
  id: "b-2",
  entries: placed.filter((o) => o.id !== "wo-1004").map(entry),
  created_at: "2026-12-12T16:02:00.000Z",
};
const lock: PlannerWeekLock = {
  id: "w-1",
  site_id: SITE,
  week_start: WEEK,
  locked: true,
  baseline_id: "b-2",
  locked_at: second.created_at,
  locked_by: "p-9",
  locked_by_name: "Priya Nair",
  unlocked_at: null,
  unlocked_by: null,
  unlocked_by_name: null,
  unlock_reason: null,
  version: 3,
};
const change = (
  id: string,
  workOrder: string,
  when: string,
  from: string | null,
  to: string | null,
  reason: string,
): WeekScheduleChange => ({
  id,
  site_id: SITE,
  week_start: WEEK,
  work_order_id: workOrder,
  from_day: from,
  from_shift_id: from && "s-day",
  from_crew_id: from && "c-a",
  from_lead_id: null,
  to_day: to,
  to_shift_id: to && "s-day",
  to_crew_id: to && "c-a",
  to_lead_id: null,
  reason,
  actor_name: "Priya Nair",
  made_at: null,
  made_offline: false,
  created_by: "p-9",
  created_at: when,
});
const event = (baseline: WeekBaseline, id: string) => ({
  id,
  site_id: SITE,
  week_start: WEEK,
  kind: "locked" as const,
  baseline_id: baseline.id,
  reason: null,
  actor_name: "Priya Nair",
  created_by: "p-9",
  created_at: baseline.created_at,
});
export const lockedRows: WeekRows = {
  weeks: [lock],
  baselines: [second, first],
  events: [
    event(second, "e-3"),
    {
      ...event(first, "e-2"),
      kind: "unlocked",
      reason: "Line 2 down for retool",
      created_at: "2026-12-12T15:10:00.000Z",
    },
    event(first, "e-1"),
  ],
  changes: [
    change(
      "x-1",
      "wo-2562",
      "2026-12-12T10:00:00.000Z",
      "2026-12-15",
      "2026-12-16",
      "Parts late",
    ),
    change(
      "x-2",
      "wo-1007",
      "2026-12-12T17:40:00.000Z",
      "2026-12-16",
      "2026-12-17",
      "Crew A short-handed",
    ),
    change(
      "x-3",
      "wo-1004",
      "2026-12-12T18:00:00.000Z",
      null,
      "2026-12-16",
      "Leak on the filler",
    ),
  ],
} as WeekRows;
export const unlockedRows: WeekRows = {
  ...lockedRows,
  weeks: [
    {
      ...lock,
      locked: false,
      unlocked_at: "2026-12-13T15:00:00.000Z",
      unlocked_by: "p-9",
      unlocked_by_name: "Priya Nair",
      unlock_reason: "Line 2 down for retool",
    },
  ],
};
const noRows: WeekRows = { weeks: [], baselines: [], changes: [], events: [] };

export interface Over {
  orders?: WorkOrder[];
  crews?: SiteCrew[];
  people?: SitePerson[];
  shifts?: SiteShift[];
  rows?: WeekRows;
  pending?: Parameters<typeof weekLockOf>[0]["pending"];
  may?: string[];
  /** Null with no signal. */
  online?: boolean;
  syncError?: string | null;
  pms?: WeekPm[] | null;
  view?: WeekPmsView;
  conflicts?: WeekConflicts | null;
  conflictsNote?: "failed" | "offline";
  api?: Record<string, unknown>;
  props?: Record<string, unknown>;
  data?: Record<string, unknown>;
}

export const planner = ["planWorkOrders", "lockWeek"];

/** What the week is given, and the names its file reads from the phone. */
export function weekOf(
  over: Over = {},
  said: string[] = [],
  asked: unknown[][] = [],
) {
  const online = over.online ?? true;
  const orders = over.orders ?? [...placed, ...backlog];
  const api = online
    ? Object.fromEntries(
        Object.entries({
          draftAvailable: async () => ({ kind: "ok", value: true }),
          draft: () => new Promise(() => {}),
          lock: () => new Promise(() => {}),
          unlock: () => new Promise(() => {}),
          confirm: () => new Promise(() => {}),
          move: () => new Promise(() => {}),
          schedule: async () => ({ kind: "ok", value: null }),
          ...over.api,
        }).map(([name, call]) => [
          name,
          (...args: unknown[]) => {
            if (name !== "draftAvailable") asked.push([name, ...args]);
            return (call as (...a: unknown[]) => unknown)(...args);
          },
        ]),
      )
    : null;
  const may = over.may ?? planner;
  const siteShifts = over.shifts ?? shifts;
  const siteCrews = over.crews ?? crews;
  const data = {
    orders,
    assets: [
      { id: "a-cs3", code: "CS-3", name: "Case Sealer CS-3" },
      { id: "a-pk1", code: "PK-1", name: "Palletiser PK-1" },
      { id: "a-fl2", code: "FL-2", name: "Filler FL-2" },
    ],
    places: [{ id: "l-1", code: "L1", name: "Line 1", path: "Line 1" }],
    siteName: "Dallas Plant 02",
    timeZone: TZ,
    may: (action: string) => may.includes(action),
    schedule: {
      shifts: siteShifts,
      crews: siteCrews,
      people: over.people ?? people,
    },
    revision: 1,
    move: (id: string, move: unknown) => {
      asked.push(["phone move", id, move]);
      return { ok: true };
    },
    plan: (id: string, ...rest: unknown[]) => {
      asked.push(["phone plan", id, ...rest]);
      return { ok: true };
    },
    week: {
      api,
      saved: null,
      refresh: () => asked.push(["refresh"]),
      read: (weekStart: string, answer: WeekAnswer | null) => {
        const rows = weekStart === WEEK ? (over.rows ?? noRows) : noRows;
        return {
          rows,
          view: weekLockOf({
            weekStart,
            timeZone: TZ,
            rows,
            orders,
            confirmedOrders: orders,
            events: [],
            holds: [],
            times: [],
            pending: over.pending ?? new Map(),
            answer,
            shifts: siteShifts,
            crews: siteCrews,
            people: [],
          } as unknown as Parameters<typeof weekLockOf>[0]),
        };
      },
    },
    ...over.data,
  };
  const answer = over.pms === undefined ? pms : over.pms;
  const names = {
    useWeekPms: () => ({
      pms: answer,
      viewOf: () =>
        over.view ?? {
          kind: "ready",
          pms: answer,
          asLoaded: null,
          retry: false,
        },
      retry: () => asked.push(["ask for the PMs again"]),
    }),
    useWeekConflicts: () => ({
      answer: over.conflicts ?? null,
      note: over.conflictsNote ?? null,
      retry: () => asked.push(["check for conflicts again"]),
    }),
    useShellStatus: () => ({
      sync: { kind: "synced", ago: "just-now" },
      connection: online ? "online" : "offline",
      syncError: over.syncError ?? null,
    }),
  };
  const props = {
    data,
    onClose: () => said.push("(closed)"),
    onOpenOrder: (id: string) => said.push(`(opened ${id})`),
    onMessage: (text: string) => said.push(text),
    ...over.props,
  };
  return { props, names };
}

/** The week, open on the phone: what it draws now, and what a press gives. */
export async function openWeek(look: Look = {}, over: Over = {}) {
  const said: string[] = [];
  const asked: unknown[][] = [];
  const { props, names } = weekOf(over, said, asked);
  const show = at(
    "work-orders/PlannerWeekScreen.tsx",
    "PlannerWeekScreen",
    look,
    names,
  );
  const week = {
    said,
    asked,
    drawn: undefined as unknown as Drawn,
    async settle() {
      week.drawn = show(props);
      for (let i = 0; i < 4; i++) await Promise.resolve();
      await new Promise((done) => setTimeout(done, 0));
      week.drawn = show(props);
      return week.drawn;
    },
    async type(label: string, text: string) {
      typeIn(week.drawn, label, text);
      return week.settle();
    },
    async tap(...labels: string[]) {
      for (const label of labels) {
        tap(week.drawn, label);
        await week.settle();
      }
      return week;
    },
  };
  await week.settle();
  return week;
}

/** What a sheet over the week says: the page behind it ends at its Backlog. */
export function sheetOf(drawn: Drawn): string[] {
  const all = heard(drawn);
  const page = all.findIndex((line) => line.startsWith("[Backlog "));
  return all.slice(page + 1);
}

const PAIR =
  "2 PMs on one asset, Case Sealer CS-3, 1.5 hours, both on time, shared window Tue 15 to Sat 19";
const EDIT = "Edit placement, WO-2601, Weekly filter change";
const BACKLOG = "Backlog 5 · 3 PMs to place";
const never = () => new Promise(() => {});
const down = async () => ({ kind: "unreachable" });
const ok = (value: unknown) => async () => ({ kind: "ok", value });
const place = (
  id: string,
  day: string,
  shiftId = "s-day",
  crewId: string | null = "c-a",
) => ({
  work_order_id: id,
  day,
  shift_id: shiftId,
  crew_id: crewId,
  reason: "Room on this shift.",
});
/** Thursday, where 2 h more puts Crew A over its 8 h. */
const drafted = {
  kind: "placements",
  placements: [
    place("wo-2602", "2026-12-16", "s-late", "c-b"),
    place("wo-2603", "2026-12-16", "s-late", "c-b"),
    place("wo-2601", "2026-12-17"),
  ],
  held: [
    {
      work_order_id: "wo-2605",
      reason: { kind: "no_forecast", reason: "no_readings" },
    },
  ],
};
const locked = { rows: lockedRows };
const busyThursday = [
  ...placed.map((o) =>
    o.id === "wo-1007" ? { ...o, estimated_hours: 7.5 } : o,
  ),
  ...backlog,
];

type Opened = Awaited<ReturnType<typeof openWeek>>;
type Show = (look?: Look) => Promise<string[]>;
const page =
  (over: Over = {}, then?: (week: Opened) => Promise<unknown>): Show =>
  async (look) => {
    const week = await openWeek(look, over);
    await then?.(week);
    return heard(week.drawn);
  };
const sheet =
  (over: Over, then: (week: Opened) => Promise<unknown>): Show =>
  async (look) => {
    const week = await openWeek(look, over);
    await then(week);
    return sheetOf(week.drawn);
  };
const press =
  (...labels: string[]) =>
  (week: Opened) =>
    week.tap(...labels);

/** Each screen in each of its states, by name. */
export const shows: Record<string, Show> = {
  "the week": page(),
  "another day": page({}, press("Thu 17 Dec, 4 / 16 h")),
  "the next week": page({}, press("Next week")),
  "a locked week": page(locked),
  "a locked week, its summary open": page(locked, press("Week summary")),
  "an unlocked week": page({ rows: unlockedRows }),
  "reports not loaded": page({
    rows: { ...lockedRows, baselines: [] },
    syncError: "offline",
  }),
  "someone who only reads": page({ ...locked, may: [] }),
  "nothing scheduled": page({ orders: backlog }),
  "nothing scheduled, someone who only reads": page({
    orders: backlog,
    may: [],
  }),
  loading: page({ view: { kind: "loading" } as WeekPmsView }),
  "not loaded": page({ view: { kind: "failed" } as WeekPmsView }),
  "no signal, nothing kept": page({
    online: false,
    view: { kind: "offline_empty" } as WeekPmsView,
  }),
  "no signal, the last copy": page({
    online: false,
    view: {
      kind: "ready",
      pms,
      asLoaded: Date.UTC(2026, 11, 16, 15, 12),
      retry: false,
    } as WeekPmsView,
  }),
  "PMs not refreshed": page({
    view: { kind: "ready", pms, asLoaded: null, retry: true } as WeekPmsView,
  }),
  "a draft on its way": page({}, press("Week options", "Draft week")),
  "a draft that failed": page(
    { api: { draft: down } },
    press("Week options", "Draft week"),
  ),
  "a draft with nothing to place": page(
    { api: { draft: ok({ kind: "placements", placements: [], held: [] }) } },
    press("Week options", "Draft week"),
  ),
  "week options": sheet({}, press("Week options")),
  "week options, locked": sheet(locked, press("Week options")),
  "week options, no signal": sheet(
    { ...locked, online: false },
    press("Week options"),
  ),
  "week options, someone who only reads": sheet(
    { ...locked, may: [] },
    press("Week options"),
  ),
  backlog: sheet({}, press(BACKLOG)),
  "backlog, someone who only reads": sheet({ may: [] }, press("Backlog 5")),
  "an empty backlog": sheet({ orders: placed }, press("Backlog 0")),
  placing: sheet({}, press(BACKLOG, "Choose shift")),
  "placing, over capacity": sheet(
    { orders: busyThursday },
    press(BACKLOG, "Choose shift", "Thu 17 Dec"),
  ),
  "placing, a crew off shift": sheet(
    {},
    press(BACKLOG, "Choose shift", "Sat 19 Dec"),
  ),
  "placing two PMs": sheet({}, press(BACKLOG, "Choose shift for both")),
  "placing in a locked week": sheet(locked, press(BACKLOG, "Choose shift")),
  "a pair of PMs": sheet({}, press(PAIR)),
  "a pair of PMs, someone who only reads": sheet({ may: [] }, press(PAIR)),
  "a pair of PMs, back to the backlog": sheet(
    locked,
    press(PAIR, "Back to backlog"),
  ),
  locking: sheet({}, press("Week options", "Lock week…")),
  "locking, on its way": sheet(
    { api: { lock: never } },
    press("Week options", "Lock week…", "Lock week"),
  ),
  "locking, failed": sheet(
    { api: { lock: down } },
    press("Week options", "Lock week…", "Lock week"),
  ),
  unlocking: sheet(locked, press("Week options", "Unlock week…")),
  "a draft": sheet(
    { api: { draft: ok(drafted) } },
    press("Week options", "Draft week"),
  ),
  "a draft over capacity": sheet(
    { orders: busyThursday, api: { draft: ok(drafted) } },
    press("Week options", "Draft week"),
  ),
  "a draft, moving one": sheet(
    { api: { draft: ok(drafted) } },
    press("Week options", "Draft week", EDIT),
  ),
  "a draft, one moved over capacity": sheet(
    { api: { draft: ok(drafted) } },
    press("Week options", "Draft week", EDIT, "Wed 16 Dec", "Update proposal"),
  ),
  "a draft Hum didn’t take": sheet(
    {
      api: {
        draft: ok(drafted),
        confirm: async () => ({
          kind: "refused",
          error: {
            error: "draft_invalid",
            rows: [
              { work_order_id: "wo-2601", reason: "Crew A is off on Thu 17." },
            ],
          },
        }),
      },
    },
    press("Week options", "Draft week", "Confirm Draft week"),
  ),
  "a draft, not sent": sheet(
    { api: { draft: ok(drafted), confirm: down } },
    press("Week options", "Draft week", "Confirm Draft week"),
  ),
  "schedule changes": sheet(
    locked,
    press("Week options", "Schedule changes · 6"),
  ),
  "schedule changes, one saved on this phone": sheet(
    {
      ...locked,
      orders: [
        ...placed.map((o) =>
          o.id === "wo-2562" ? { ...o, scheduled_day: "2026-12-18" } : o,
        ),
        ...backlog,
      ],
      pending: new Map([
        ["wo-2562", { sync: "saved_on_device", reason: "Oil arrives Friday" }],
      ]),
    },
    press("Week options", "Schedule changes · 7"),
  ),
  "schedule changes, reports not loaded": sheet(
    { rows: { ...lockedRows, baselines: [] }, syncError: "offline" },
    press("Week options", "Schedule changes · 6"),
  ),
};
