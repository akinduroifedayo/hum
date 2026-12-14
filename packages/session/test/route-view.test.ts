import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PmCheckpointOutcome,
  PmCycleOutcome,
} from "../src/pm-schedule.ts";
import {
  newPmDraft,
  type PmScheduleDraft,
  pmDraftOf,
  pmSkipTarget,
  readPmRow,
} from "../src/pms.ts";
import {
  type RouteOutcome,
  type RouteRow,
  readRouteDetail,
  readRouteRow,
  routeDoneOf,
  routeDueDay,
  routeList,
  routeLiveStops,
  routeOutcomeLines,
  routePreview,
  routeRetiredStops,
  routesByAsset,
  routeView,
} from "../src/route-view.ts";
import { routeOutcomeCount } from "../src/routes.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = uuid(1);
const LINE = uuid(2);
const ROUTE = uuid(3);
const NAMES = [
  ["Conveyor", "CV-3"],
  ["Air Compressor", "AC-2"],
  ["Palletizer", "PZ-1"],
];
const asset = (i: number) => uuid(100 + i);

const stop = (i: number, state = "in_service") => ({
  position: i + 1,
  asset_id: asset(i),
  asset_name: NAMES[i]?.[0],
  asset_code: NAMES[i]?.[1],
  asset_state: state,
  place: { id: LINE, name: "Line 3" },
  retired_at: state === "retired" ? "2026-12-02T08:00:00.000Z" : null,
  checklist: [],
  readings: [{ meter_id: uuid(50), required: true }],
});

const location = {
  id: LINE,
  name: "Line 3",
  path: ["Packaging", "Line 3"],
};

const pm = (more: Record<string, unknown> = {}) => ({
  id: ROUTE,
  site_id: SITE,
  code: "PM-0210",
  kind: "route",
  asset_id: null,
  location_id: LINE,
  title: "Line 3 weekly walk",
  sub_type_id: null,
  mode: "fixed",
  interval_days: 7,
  start_on: "2026-12-07",
  lead_days: 2,
  estimated_hours: null,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
  switched_off: false,
  next_due_on: "2026-12-14",
  open_due_on: null,
  cycle_index: 3,
  version: 3,
  ...more,
});

const row = (more: Record<string, unknown> = {}): RouteRow => {
  const read = readRouteRow({
    ...pm(),
    location,
    stops: [stop(0), stop(1), stop(2)],
    open_work_order: null,
    last_outcome: null,
    ...more,
  });
  assert.ok(read);
  return read;
};

const cycle = (
  outcome: PmCycleOutcome,
  checkpoints: PmCycleOutcome[] = [],
  more: Partial<RouteOutcome> = {},
) => {
  const each = checkpoints.map(
    (o, i) => ({ asset_id: asset(i), outcome: o }) as PmCheckpointOutcome,
  );
  return {
    outcome,
    reason: null,
    skipped_by_name: null,
    checkpoints: each,
    counts: routeOutcomeCount(each),
    ...more,
  };
};
const said = (c: ReturnType<typeof cycle>) => {
  const { tone, title, detail, history } = routeOutcomeLines(c, row().stops);
  return { tone, title, detail, history };
};

describe("a route's answer", () => {
  it("reads a list row with its location, its stops and its open order", () => {
    const read = row({
      open_due_on: "2026-12-14",
      open_work_order: {
        id: uuid(9),
        code: "WO-2531",
        status: "in_progress",
        assigned_to: "Marco Vélez",
        progress: {
          done: 2,
          skipped: 0,
          left_out: 1,
          to_do: 5,
          total: 8,
          next: uuid(60),
        },
        checkpoints: [{ id: uuid(60), asset_id: asset(0), state: "active" }],
      },
    });
    assert.equal(read.asset_id, null);
    assert.deepEqual(read.location?.path, ["Packaging", "Line 3"]);
    assert.deepEqual(
      read.stops.map((s) => s.asset_code),
      ["CV-3", "AC-2", "PZ-1"],
    );
    assert.equal(read.open_work_order?.code, "WO-2531");
    assert.equal(read.open_work_order?.assigned_to, "Marco Vélez");
    assert.equal(read.open_work_order?.due_on, "2026-12-14");
    assert.equal(read.open_work_order?.cycle_index, 3);
    assert.ok(read.open_work_order?.progress);
    // The asset left out is in neither number.
    assert.deepEqual(routeDoneOf(read.open_work_order.progress), {
      done: 2,
      of: 7,
    });
  });

  it("reads a detail, newest cycle first, with the last one on the route", () => {
    const detail = readRouteDetail({
      pm: pm(),
      version: { id: uuid(70), number: 3, created_by_name: "Priya Nair" },
      location,
      stops: [stop(0), stop(1)],
      open_work_order: null,
      outcomes: [1, 2].map((n) => ({
        id: uuid(80 + n),
        cycle_index: n,
        due_on: "2026-12-07",
        ended_on: "2026-12-07",
        outcome: "on_time",
        checkpoints: [{ asset_id: asset(0), outcome: "on_time" }],
      })),
    });
    assert.deepEqual(
      detail?.outcomes.map((o) => o.cycle_index),
      [2, 1],
    );
    assert.equal(detail?.pm.last_outcome?.cycle_index, 2);
    assert.equal(detail?.pm.stops.length, 2);
    assert.equal(detail?.version?.number, 3);
  });

  it("never reads a route as an asset's PM, or an asset's PM as a route", () => {
    assert.equal(readPmRow(pm()), null);
    assert.equal(readRouteRow(pm({ kind: "asset", asset_id: asset(0) })), null);
  });
});

describe("what a route is now", () => {
  it("goes on while one asset is in service", () => {
    const view = routeView(
      row({ stops: [stop(0, "out_of_service"), stop(1)] }),
      0.1,
    );
    assert.equal(view.state, "on");
    assert.deepEqual(
      view.next.kind === "date" && view.next.due_on,
      "2026-12-14",
    );
    assert.equal(pmSkipTarget(view)?.cycle_index, 3);
  });

  it("has no next due while every asset is paused", () => {
    const view = routeView(
      row({
        stops: [stop(0, "out_of_service"), stop(1, "in_storage")],
      }),
      0.1,
    );
    assert.equal(view.state, "paused");
    assert.equal(view.next.kind, "not_scheduled");
    assert.equal(pmSkipTarget(view), null);
  });

  it("drops a Retired asset from the walk and keeps when", () => {
    const route = row({ stops: [stop(0), stop(1, "retired")] });
    assert.deepEqual(
      routeLiveStops(route).map((s) => s.asset_code),
      ["CV-3"],
    );
    assert.equal(
      routeRetiredStops(route)[0]?.retired_at?.slice(0, 10),
      "2026-12-02",
    );
    assert.equal(routesByAsset([route, row()]).get(asset(0)), 2);
    assert.equal(routesByAsset([route]).get(asset(1)), undefined);
  });

  it("says how far off the due day is, and its weekday only when it repeats", () => {
    assert.deepEqual(routeDueDay("2026-12-14", row(), "2026-12-12"), {
      in_days: 2,
      weekday: "Monday",
    });
    assert.equal(
      routeDueDay("2026-12-14", row({ interval_days: 10 }), "2026-12-12")
        .weekday,
      null,
    );
  });
});

describe("the list's routes", () => {
  const views = [
    row({ id: uuid(11), title: "Weekly walk", next_due_on: "2026-12-21" }),
    row({ id: uuid(12), title: "Guard check", next_due_on: "2026-12-14" }),
    row({ id: uuid(13), title: "Old walk", switched_off: true }),
  ].map((pm) => routeView(pm, 0.1));
  const titles = (
    query: string,
    state: "all" | "on" | "switched_off" = "all",
  ) => routeList(views, { query, state }).map(({ pm }) => pm.title);

  it("puts the soonest due first", () => {
    assert.deepEqual(titles("").slice(0, 2), ["Guard check", "Weekly walk"]);
  });

  it("finds a route by name, code or any place above it", () => {
    assert.deepEqual(titles("guard"), ["Guard check"]);
    assert.equal(titles("packaging").length, 3);
    assert.equal(titles("pm-0210").length, 3);
    assert.deepEqual(titles("boiler"), []);
  });

  it("keeps the schedule filter", () => {
    assert.deepEqual(titles("", "switched_off"), ["Old walk"]);
    assert.deepEqual(titles("old", "on"), []);
  });
});

describe("a route cycle's outcome", () => {
  it("is clear only when every counted checkpoint was on time", () => {
    assert.deepEqual(
      said(cycle("on_time", ["on_time", "on_time", "on_time"])),
      {
        tone: "clear",
        title: "3 of 3 on time",
        detail: null,
        history: null,
      },
    );
  });

  it("keeps a left-out checkpoint out of the total", () => {
    assert.deepEqual(said(cycle("on_time", ["on_time", "paused", "skipped"])), {
      tone: "amber",
      title: "1 of 2 on time",
      detail: "1 skipped · 1 left out, asset paused",
      history: "1 skipped · 1 left out, asset paused",
    });
  });

  it("names the late asset in history only", () => {
    const lines = said(cycle("late", ["on_time", "early", "late"]));
    assert.equal(lines.title, "1 of 3 on time");
    assert.equal(lines.detail, "1 early · 1 late");
    assert.equal(lines.history, "1 early · 1 late, Palletizer PZ-1");
  });

  it("keeps the count when a late asset is no longer on the route", () => {
    const c = cycle("late", ["late"]);
    assert.equal(routeOutcomeLines(c, []).history, "1 late");
  });

  it("gives who skipped a cycle and why, and no count", () => {
    assert.deepEqual(
      said(
        cycle("skipped", ["skipped", "skipped"], {
          reason: "Line 3 down for the changeover",
          skipped_by_name: "Dana Reyes",
        }),
      ),
      {
        tone: "neutral",
        title: "Cycle skipped",
        detail: "Dana Reyes · “Line 3 down for the changeover”",
        history: "Dana Reyes · “Line 3 down for the changeover”",
      },
    );
  });

  it("says every asset was paused", () => {
    const lines = said(cycle("paused", ["paused", "paused"]));
    assert.equal(lines.title, "Paused");
    assert.equal(lines.detail, "Every asset on the route is paused");
  });
});

describe("the builder's preview", () => {
  const draft = (more: Partial<PmScheduleDraft> = {}): PmScheduleDraft => ({
    ...newPmDraft("2026-12-04"),
    asset_id: null,
    title: "Line 3 weekly walk",
    start_on: "2026-12-07",
    interval_days: "7",
    lead_days: "2",
    ...more,
  });
  const at = { today: "2026-12-04", siteShare: 0.1 };

  it("gives three due points and the weekday orders open on", () => {
    assert.deepEqual(routePreview(draft(), at), {
      kind: "ready",
      due: ["2026-12-14", "2026-12-21", "2026-12-28"],
      rest: "repeats",
      opens: { kind: "weekday", weekday: "Saturday" },
      after_open: null,
    });
  });

  it("gives one due point when the rest follow a completion", () => {
    const preview = routePreview(draft({ mode: "floating" }), at);
    assert.ok(preview.kind === "ready");
    assert.deepEqual(preview.due, ["2026-12-14"]);
    assert.equal(preview.rest, "after_completion");
  });

  it("counts days when no one weekday fits every order", () => {
    const opens = (more: Partial<PmScheduleDraft>) => {
      const preview = routePreview(draft(more), at);
      return preview.kind === "ready" && preview.opens;
    };
    assert.deepEqual(opens({ interval_days: "10" }), { kind: "days", days: 2 });
    assert.deepEqual(opens({ lead_days: "0" }), { kind: "due_day" });
  });

  it("waits while the fields make no schedule", () => {
    assert.equal(routePreview(draft({ lead_days: "7" }), at).kind, "none");
  });

  it("starts an unchanged route at its saved next due, a changed one after its open order", () => {
    const saved = row({ next_due_on: "2026-12-21", open_due_on: null });
    const same = routePreview(pmDraftOf(saved), { ...at, current: saved });
    assert.equal(same.kind === "ready" && same.due[0], "2026-12-21");
    const busy = row({ next_due_on: null, open_due_on: "2026-12-14" });
    const changed = routePreview(
      { ...pmDraftOf(busy), interval_days: "14" },
      { ...at, current: busy },
    );
    assert.equal(changed.kind === "ready" && changed.after_open, "2026-12-14");
  });
});
