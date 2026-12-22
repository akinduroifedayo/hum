import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Action,
  type Backlog,
  type BacklogChangeAnswer,
  type BacklogOrder,
  type CrewRow,
  can,
  type MonitorPin,
  type MonitorSlot,
  openingBacklogView,
  type Role,
  type ShortageRow,
  type ShortageView,
  sampleSession,
  type WorkOrder,
  withRole,
} from "@hum/session";
import type {
  ReadSiteFigure,
  SiteMeasure,
} from "@hum/session/site-performance";
import {
  backlogAges,
  barShare,
  complianceTiles,
  TILES_MAX,
  tileRows,
} from "../src/home/backlog-ages.ts";
import { figureRow, measureRows, widgetFace } from "../src/home/figures.ts";
import { backlogAskFrom, phoneHomeKey } from "../src/home/phone-home.ts";
import { type RoleTodayInput, roleTodayOf } from "../src/home/role-today.ts";
import { blockedText, storeGroups } from "../src/home/stores.ts";

const TZ = "America/Chicago";
const NOW = new Date("2026-12-03T18:00:00.000Z");
const ME = "a0000000-0000-4000-8000-000000000001";

const job = (
  id: string,
  priority: BacklogOrder["priority"] = 3,
): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: { id: "as-1", code: "AST-0001", name: "Filler F-1" },
  locations: [],
  assigned: [],
});
const backlog = (orders: BacklogOrder[], count: number | null): Backlog => ({
  state: "available",
  site_id: "s1",
  as_of: NOW.toISOString(),
  definition: "Definition words.",
  orders,
  limits: { count, hours: null },
});

describe("work order ages on Home", () => {
  it("counts site days, oldest first, and never calls an unknown age zero", () => {
    const { jobs, unknown } = backlogAges(
      [job("new"), job("old"), job("missing")],
      [
        // 11 pm on 1 December at the site.
        { id: "new", created_at: "2026-12-02T05:00:00.000Z" },
        { id: "old", created_at: "2026-11-03T18:00:00.000Z" },
      ],
      "2026-12-03",
      TZ,
    );
    assert.deepEqual(
      jobs.map(({ id, days }) => [id, days]),
      [
        ["old", 30],
        ["new", 2],
      ],
    );
    assert.equal(unknown, 1);
  });

  it("keeps a bar visible for a job made today", () => {
    assert.ok(barShare(0, 0) > 0);
    assert.ok(barShare(0, 30) > 0);
    assert.equal(barShare(30, 30), 1);
  });
});

describe("PM tiles", () => {
  it("draws one tile per due PM and pads the last row", () => {
    const tiles = complianceTiles(10, 12);
    assert.ok(tiles);
    assert.equal(tiles.filter(Boolean).length, 10);
    const rows = tileRows(tiles, 10);
    assert.deepEqual(
      rows.map(({ cells }) => cells.length),
      [10, 10],
    );
    assert.equal(rows[1]?.cells.filter(({ met }) => met === null).length, 8);
    assert.equal(complianceTiles(1, TILES_MAX + 1), null);
  });
});

function input(roles: Role[], over: Partial<RoleTodayInput> = {}) {
  const shown = {
    ...sampleSession,
    rolesAt: { [sampleSession.currentSiteCode]: roles },
  };
  const waiting = {
    ...job("1", 2),
    site_id: "s1",
    status: "complete",
    status_since: "2026-12-01T08:00:00.000Z",
    created_at: "2026-11-23T18:00:00.000Z",
    lead_id: ME,
    crew_id: null,
    estimated_hours: 1.5,
    readiness: [],
  } as unknown as WorkOrder;
  const given: RoleTodayInput = {
    shown,
    guest: false,
    personId: ME,
    siteName: "Sample Plant",
    timeZone: TZ,
    now: NOW,
    may: (action: Action) => roles.some((role) => can(role, action)),
    sync: { syncedAt: NOW.getTime(), online: true, syncError: false },
    backlog: {
      status: "ok",
      saved: { savedAt: NOW.getTime(), value: backlog([job("1")], 5) },
    },
    workOrders: {
      orders: [waiting],
      schedule: {
        shifts: [],
        crews: [],
        people: [
          { id: ME, name: "Rowan Pike", roles: ["Supervisor"], active: true },
        ],
      },
      crewTime: null,
      flagged: () => null,
      placeName: () => "Filler F-1",
    },
    requests: null,
    ...over,
  };
  return given;
}

describe("a Supervisor's Home", () => {
  it("leads with the lifted review, then the measures", () => {
    const today = roleTodayOf(input(["Supervisor"]));
    assert.deepEqual(
      today.sections.map(({ kind }) => kind),
      ["review", "backlog"],
    );
    assert.equal(today.lift, "approval");
    const [review, measure] = today.sections;
    assert.partialDeepStrictEqual(review, {
      kind: "review",
      lifted: true,
      rows: [
        {
          place: "Filler F-1",
          owner: "Rowan Pike",
          priority: 2,
          estimatedHours: 1.5,
        },
      ],
    });
    assert.partialDeepStrictEqual(measure, {
      ages: { jobs: [{ id: "1", days: 10 }], unknown: 0 },
    });
  });

  it("gives the lift to running personal work", () => {
    const today = roleTodayOf(
      input(["Technician", "Supervisor"], { plateInProgress: true }),
    );
    assert.equal(today.lift, "personalWork");
    assert.partialDeepStrictEqual(
      today.sections.find(({ kind }) => kind === "review"),
      { lifted: false },
    );
  });

  it("draws no ages before this phone's first sync", () => {
    const today = roleTodayOf(
      input(["Manager"], {
        sync: { syncedAt: null, online: true, syncError: false },
      }),
    );
    assert.partialDeepStrictEqual(
      today.sections.find(({ kind }) => kind === "backlog"),
      { ages: null },
    );
  });
});

const read = (over: Partial<ReadSiteFigure>): ReadSiteFigure => ({
  id: "downtime",
  state: "read",
  value: 12,
  target: { state: "off_target", applied: 8, entered: 8 },
  change: {
    state: "changed",
    before: 9,
    amount: 3,
    before_left_out: 0,
  },
  left_out: 0,
  definition: [],
  money: null,
  ...over,
});

describe("site measures on Home", () => {
  it("says value, target, state and change, and colors only a current read", () => {
    assert.deepEqual(figureRow(read({}), true), {
      id: "downtime",
      label: "Downtime",
      value: "12 h",
      target: "Target at most 8 h",
      state: "Off target",
      tone: "amber",
      change: "Up from 9 h",
      notes: [],
    });
    const old = figureRow(read({}), false);
    assert.equal(old.state, "Off target");
    assert.equal(old.tone, null);
  });

  it("tells missing history from no change, and no data from zero", () => {
    const change = (given: ReadSiteFigure["change"]) =>
      figureRow(read({ change: given }), true).change;
    const none = change({
      state: "changed",
      before: 12,
      amount: 0,
      before_left_out: 0,
    });
    const missing = change({ state: "missing_history", recorded_from: null });
    assert.notEqual(none, missing);
    assert.equal(figureRow(read({ value: null }), true).value, "No data");
    assert.equal(figureRow(read({ value: 0 }), true).value, "0 h");
  });

  it("keeps a hidden cost target hidden", () => {
    const row = figureRow(
      read({
        id: "cost",
        target: null,
        money: { currency: "USD", excludes_labour: true },
      }),
      true,
    );
    assert.equal(row.target, null);
    assert.equal(row.state, null);
    assert.deepEqual(row.notes, ["Labour cost not included"]);
  });

  it("puts the largest miss first and skips measures shown above", () => {
    const of = (measure: SiteMeasure) => ({ measure, figures: [] });
    const rows = measureRows(
      {
        status: "ready",
        lead: { ...of("downtime"), leading: "downtime" },
        measures: [of("pm_compliance"), of("backlog"), of("cost")],
      },
      ["pm_compliance", "backlog"],
    );
    assert.deepEqual(
      rows.map(({ measure }) => measure),
      ["downtime", "cost"],
    );
  });
});

const slot = (
  data: MonitorPin | null,
  over: Partial<MonitorSlot<MonitorPin>> = {},
): MonitorSlot<MonitorPin> => ({
  value: data && {
    site_id: "s1",
    as_of: NOW.toISOString(),
    filters: openingBacklogView.filters,
    data,
  },
  failure: null,
  refreshing: false,
  stale: false,
  expired: false,
  ...over,
});
const pinned = (count: number): MonitorPin => ({
  pin: {
    id: "pin-1",
    kind: "backlog",
    view_id: "view-1",
    link: "linked",
    state: "available",
    name: "Line backlog",
    settings: openingBacklogView,
  },
  home: {},
  backlog: backlog([job("1"), job("2")], count),
  compliance: null,
});

describe("a pinned widget", () => {
  it("carries its warning, fresh or stale, so no layout can hide it", () => {
    const fresh = widgetFace("pin-1", slot(pinned(1)));
    assert.equal(fresh.state, "shown");
    assert.equal(fresh.name, "Line backlog");
    assert.match(String(fresh.warning), /Over target/);
    const stale = widgetFace("pin-1", slot(pinned(1), { stale: true }));
    assert.match(String(stale.warning), /Over target/);
    assert.ok(stale.lines.every(({ tone }) => tone === null));
    assert.equal(widgetFace("pin-1", slot(pinned(9))).warning, null);
  });

  it("shows no number while unread, failed, expired or removed", () => {
    const removed: MonitorPin = {
      pin: {
        id: "pin-1",
        kind: "backlog",
        view_id: "view-1",
        link: "linked",
        state: "source_removed",
      },
      home: {},
      backlog: null,
      compliance: null,
    };
    for (const [given, state] of [
      [slot(null), "loading"],
      [slot(null, { failure: "failed" }), "failed"],
      [slot(null, { expired: true }), "expired"],
      [slot(removed), "source_removed"],
    ] as const) {
      const face = widgetFace("pin-1", given);
      assert.equal(face.state, state);
      assert.equal(face.value, null);
    }
  });

  it("uses the layout's own title when it has one", () => {
    assert.equal(
      widgetFace("pin-1", slot(pinned(9)), "Night shift").name,
      "Night shift",
    );
  });
});

describe("a Storekeeper's cards", () => {
  const short: ShortageRow = {
    key: "row-1",
    kind: "stockout",
    part: {
      id: "p1",
      code: "PRT-0001",
      name: "Example seal",
      stock_unit: "ea",
    },
    storeroom: { id: "sr1", name: "Main store" },
    bins: [],
    on_hand: 0,
    available: 0,
    on_order: 0,
    minimum: 2,
    jobs: [],
    jobs_today: 1,
    delivery: { state: "unknown" },
    orders: null,
  };
  const view: ShortageView = {
    stockouts: [short],
    low_stock: [],
    job_short: [],
    affected_jobs: 1,
    kits: [
      {
        work_order_id: "wo-1",
        code: "WO-1",
        title: "Fit seal",
        status: "scheduled",
        scheduled_day: "2026-12-03",
        lines: 2,
        short: 1,
      },
    ],
    orders: null,
    receipts: null,
    empty: false,
  };

  it("puts shortages first and says when a delivery date isn't known", () => {
    const groups = storeGroups(view, () => true);
    assert.deepEqual(
      groups.map(({ id }) => id),
      ["stockouts", "kits"],
    );
    assert.ok(groups[0]?.rows[0]?.facts.includes("On order, no delivery date"));
  });

  it("opens a pick list only while this person may", () => {
    const target = (may: boolean) =>
      storeGroups(view, () => may).at(-1)?.rows[0]?.target;
    assert.deepEqual(target(true), {
      kind: "pick_list",
      work_order_id: "wo-1",
    });
    assert.equal(target(false), null);
  });
});

it("says every reason a job is blocked, with the hold's own reason", () => {
  const order = {
    hold: { reason: "Waiting for parts", since: NOW.toISOString() },
    unmet: ["parts_kitted", "machine_available"],
  } as CrewRow["order"];
  const text = blockedText({
    order,
    reasons: ["on_hold", "not_ready", "late"],
  });
  assert.match(
    text,
    /^On hold: Waiting for parts · Not ready: [^,·]+, [^,·]+ · Late$/,
  );
  assert.equal(blockedText({ order, reasons: ["complete"] }), "Complete");
});

describe("asking about the backlog from Home", () => {
  const THEN = "2026-11-26T18:00:00.000Z";
  const reading = (
    ai: boolean,
    before: BacklogChangeAnswer["before"],
    stale = false,
  ): MonitorSlot<BacklogChangeAnswer> => ({
    value: {
      site_id: "s1",
      as_of: NOW.toISOString(),
      filters: openingBacklogView.filters,
      data: {
        before,
        after: backlog([job("1")], 5),
        insight: { ai, hidden: false, offered: false },
      },
    },
    failure: null,
    refreshing: false,
    stale,
    expired: false,
  });
  const then: Backlog = { ...backlog([], 5), as_of: THEN };

  it("isn't offered until Hum says Ask Hum would answer here", () => {
    assert.equal(backlogAskFrom(reading(false, then)), undefined);
    assert.equal(
      backlogAskFrom({ ...reading(true, then), value: null, expired: true }),
      undefined,
    );
  });

  it("compares with the card's own date, and with none it can't show", () => {
    assert.equal(backlogAskFrom(reading(true, then)), THEN);
    assert.equal(backlogAskFrom(reading(true, then, true)), null);
    assert.equal(
      backlogAskFrom(
        reading(true, {
          state: "unavailable",
          site_id: "s1",
          as_of: THEN,
          definition: "Definition words.",
          reason: "before_history",
          recorded_from: null,
        }),
      ),
      null,
    );
  });
});

it("opens Home's reads again for another role, and never for a guest", () => {
  const manager = withRole(sampleSession, "Manager");
  const key = phoneHomeKey(manager, ME);
  assert.ok(key);
  assert.equal(phoneHomeKey(manager, ME), key);
  assert.notEqual(phoneHomeKey(withRole(sampleSession, "Viewer"), ME), key);
  assert.equal(
    phoneHomeKey({ ...manager, guest: { ends_on: "2026-12-31" } }, ME),
    null,
  );
  assert.equal(phoneHomeKey(null, ME), null);
});
