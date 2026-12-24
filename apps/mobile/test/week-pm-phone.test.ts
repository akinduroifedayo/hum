import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPlannerWeek,
  type SiteCrew,
  type SiteShift,
  type WeekPm,
  type WorkOrder,
  weekPmsKey,
  weekPmsStart,
} from "@hum/session";
import {
  asLoadedText,
  backBodyText,
  backlogFootText,
  codesText,
  groupActionsShown,
  groupActionText,
  inTurnText,
  moveInTurn,
  placementReading,
  readingLook,
  rowName,
  weekEmptyText,
  weekPmFormat,
  weekPmMetaText,
  weekPmsTake,
  weekPmsViewOf,
} from "../src/work-orders/week-pm-phone.ts";

// PMs in the planner's week on the phone (#533). Sample: Dallas Plant 02,
// week 51 (Mon 14 – Sun 20 Dec 2026); asset Case Sealer CS-3.

const W51 = "2026-12-14";
const W52 = "2026-12-21";
const SITE = "site-north";
const K51 = weekPmsKey(SITE, W51);
const K52 = weekPmsKey(SITE, W52);

const pm = (id: string, over: Partial<WeekPm> = {}): WeekPm => ({
  work_order_id: id,
  asset_id: "asset-cs3",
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

const noForecast = (id: string) =>
  pm(id, {
    due_on: null,
    due_reading: { value: 3250, unit: "hr", from: 3200, through: 3300 },
    governing: "meter",
    day: null,
    window: null,
    no_forecast: "no_readings",
  });

describe("the week's PM count and foot (#533)", () => {
  it("counts only PMs due this week, with no forecast second", () => {
    const pms = [
      pm("wo-1"),
      pm("wo-2"),
      noForecast("wo-3"),
      // Pulled in from another week: on the agenda, not in the count.
      pm("wo-4", { due_this_week: false }),
    ];
    assert.equal(weekPmMetaText(pms), "3 PMs due · 1 with no forecast");
    assert.equal(weekPmMetaText([pm("wo-1")]), "1 PM due");
    assert.equal(weekPmMetaText([]), "0 PMs due");
  });

  it("shows no count before the week's answer, never 0 PMs due", () => {
    assert.equal(weekPmMetaText(null), null);
    const empty = weekEmptyText(51, null);
    assert.equal(empty.title, "Nothing planned for week 51");
    assert.doesNotMatch(empty.body, /0 PMs/);
    assert.equal(
      empty.body,
      "Place work from the backlog, one shift at a time.",
    );
  });

  it("uses the web's empty-week copy with its singular", () => {
    assert.equal(
      weekEmptyText(52, []).body,
      "No PMs are due this week. Place work from the backlog, one shift at a time.",
    );
    assert.equal(
      weekEmptyText(52, [pm("wo-1")]).body,
      "1 PM is due this week. Place it from the backlog, one shift at a time.",
    );
    assert.equal(
      weekEmptyText(52, [pm("wo-1"), pm("wo-2")]).body,
      "2 PMs are due this week. Place them from the backlog, one shift at a time.",
    );
  });

  it("gives the Planner the PMs to place, and the Manager and Viewer only the count", () => {
    const cards = [
      { pm: pm("wo-1") },
      { pm: pm("wo-2") },
      { pm: null },
      { pm: noForecast("wo-3") },
      { pm: null },
    ];
    assert.equal(backlogFootText(cards, true), "Backlog 5 · 3 PMs to place");
    assert.equal(backlogFootText(cards, false), "Backlog 5");
    assert.equal(
      backlogFootText([{ pm: pm("wo-1") }], true),
      "Backlog 1 · 1 PM to place",
    );
    assert.equal(backlogFootText([{ pm: null }], true), "Backlog 1");
  });
});

describe("rows, groups and readings (#533)", () => {
  it("reads on time, early and late with an icon each, and no forecast neutral", () => {
    assert.deepEqual(readingLook({ reading: "on_time", noForecast: false }), {
      icon: "status-complete",
      iconTone: "clear",
      textTone: "clearText",
    });
    assert.equal(
      readingLook({ reading: "early", noForecast: false })?.icon,
      "early",
    );
    assert.deepEqual(readingLook({ reading: "late", noForecast: false }), {
      icon: "late",
      iconTone: "amber",
      textTone: "amberText",
    });
    const none = readingLook({ reading: null, noForecast: true });
    assert.equal(none?.icon, "no-forecast");
    assert.notEqual(none?.textTone, "amberText");
    assert.equal(readingLook({ reading: null, noForecast: false }), null);
  });

  it("names a row with its kind, reading and reason", () => {
    assert.equal(
      rowName({
        kind: "PM",
        title: "Monthly grease",
        code: "WO-2562",
        hours: 1,
        status: "Early here",
        reason: "Due Wed 23 · on time from Sun 20",
      }),
      "PM, Monthly grease, WO-2562, 1 hour, early here, due Wed 23, on time from Sun 20",
    );
  });

  it("builds the agenda's group and rows from the answer, and a missing PM as ordinary work", () => {
    const shift: SiteShift = {
      id: "s-day",
      site_id: SITE,
      name: "Day shift",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5],
      cycle_pattern: null,
      effective_on: "2026-11-30",
      archived_at: null,
      version: 1,
    };
    const crew: SiteCrew = {
      id: "c-a",
      site_id: SITE,
      name: "Crew A",
      shift_id: "s-day",
      member_ids: ["p-1"],
      archived_at: null,
      version: 1,
    };
    const order = (id: string, over: Partial<WorkOrder> = {}) =>
      ({
        id,
        site_id: SITE,
        code: id.toUpperCase(),
        title: `Check ${id}`,
        status: "scheduled",
        work_type: "preventive",
        priority: 3,
        asset_id: "asset-cs3",
        estimated_hours: 1,
        scheduled_day: "2026-12-16",
        scheduled_shift_id: "s-day",
        crew_id: "c-a",
        lead_id: null,
        assignee_ids: [],
        readiness: [],
        version: 1,
        ...over,
      }) as unknown as WorkOrder;
    const orders = [
      order("wo-1"),
      order("wo-2"),
      order("wo-3", { work_type: "corrective" }),
      order("wo-4"),
    ];
    const group = { group_key: "asset-cs3:2026-W51" };
    const week = buildPlannerWeek({
      weekStart: W51,
      orders,
      shifts: [shift],
      crews: [crew],
      assets: [{ id: "asset-cs3", code: "CS-3", name: "Case Sealer CS-3" }],
      // wo-4 is a PM the saved answer doesn't have.
      pms: [pm("wo-1", group), pm("wo-2", group)],
    });
    const tiles = week.rows[0]?.cells.find(
      (c) => c.day === "2026-12-16",
    )?.tiles;
    const grouped = tiles?.find((tile) => tile.kind === "pm_group");
    assert.equal(grouped?.kind === "pm_group" && grouped.orders.length, 2);
    const singles = tiles?.filter((tile) => tile.kind === "single") ?? [];
    assert.deepEqual(
      singles.map((tile) => tile.kind === "single" && tile.pm),
      [null, null],
    );
  });

  it("reads a placement for one PM, a group, and none without an answer", () => {
    const pms = new Map([
      ["wo-1", pm("wo-1")],
      ["wo-2", pm("wo-2")],
      ["wo-3", noForecast("wo-3")],
    ]);
    const pmOf = (id: string) => pms.get(id) ?? null;
    const shared = {
      kind: "days" as const,
      from: "2026-12-15",
      through: "2026-12-19",
      forecast: true,
      opened: false,
    };
    assert.equal(
      placementReading(["wo-1"], pmOf, "2026-12-16", null, W51)?.status,
      "On time",
    );
    assert.equal(
      placementReading(["wo-1"], pmOf, "2026-12-20", null, W51)?.reading,
      "late",
    );
    assert.equal(
      placementReading(["wo-1", "wo-2"], pmOf, "2026-12-16", shared, W51)
        ?.status,
      "Both on time",
    );
    assert.equal(
      placementReading(["wo-3"], pmOf, "2026-12-16", null, W51),
      null,
    );
    assert.equal(
      placementReading(["wo-1", "wo-9"], pmOf, "2026-12-16", shared, W51),
      null,
    );
  });

  it("writes meter readings with their unit", () => {
    assert.equal(weekPmFormat.reading(3250, "hr"), "3,250 hr");
    assert.equal(
      weekPmFormat.readingRange(14450, 14550, "hr"),
      "14,450–14,550\u00a0hr",
    );
    assert.equal(weekPmFormat.readingRange(1, 2, null), "1–2");
  });
});

describe("group actions (#533)", () => {
  it("says both only for two", () => {
    assert.equal(groupActionText("chooseShift", 2), "Choose shift for both");
    assert.equal(groupActionText("chooseShift", 3), "Choose shift for all 3");
    assert.equal(groupActionText("move", 2), "Move both");
    assert.equal(groupActionText("move", 3), "Move all 3");
    assert.equal(groupActionText("back", 2), "Move both back to Planned");
    assert.equal(codesText(["WO-1", "WO-2", "WO-3"]), "WO-1, WO-2 and WO-3");
    assert.equal(
      backBodyText(["WO-2556", "WO-2557"], "2026-12-16", "Day shift"),
      "This takes WO-2556 and WO-2557 off Wed 16 Dec · Day shift. The reason stays in each work order’s Activity.",
    );
  });

  it("shows group moves only to a role that may plan, while every member is Scheduled", () => {
    const scheduled = { status: "scheduled" as const };
    assert.equal(groupActionsShown([scheduled, scheduled], true), true);
    assert.equal(groupActionsShown([scheduled, scheduled], false), false);
    assert.equal(
      groupActionsShown([scheduled, { status: "in_progress" as const }], true),
      false,
    );
  });

  it("stops at the first refusal and says which moved and which did not", async () => {
    const tried: string[] = [];
    const outcome = await moveInTurn(["wo-1", "wo-2", "wo-3"], (id) => {
      tried.push(id);
      return id === "wo-2" ? { ok: false, error: "stale" } : { ok: true };
    });
    assert.deepEqual(tried, ["wo-1", "wo-2"]);
    assert.deepEqual(outcome.moved, ["wo-1"]);
    assert.deepEqual(outcome.untried, ["wo-3"]);
    const code = (id: string) => id.toUpperCase();
    assert.equal(
      inTurnText(outcome, code, "Hum couldn’t save this."),
      "WO-1 moved. WO-2 and WO-3 did not move. Hum couldn’t save this.",
    );
    const none = await moveInTurn(["wo-1"], async () => ({
      ok: false as const,
      error: "x",
    }));
    assert.equal(inTurnText(none, code, "Why."), "Why.");
  });
});

describe("the week's PM answer, online and offline (#533)", () => {
  const saved = { pms: [pm("wo-1")], savedAt: Date.UTC(2026, 11, 12, 15, 42) };

  it("offline with a saved answer shows it with when it loaded", () => {
    const held = weekPmsTake(
      weekPmsStart(K51),
      K51,
      K51,
      saved,
      { kind: "unreachable" },
      0,
    );
    const view = weekPmsViewOf({
      held,
      shownKey: K51,
      online: false,
      hasWork: true,
    });
    assert.equal(view.kind, "ready");
    assert.deepEqual(view.kind === "ready" && view.pms, saved.pms);
    assert.equal(view.kind === "ready" && view.asLoaded, saved.savedAt);
    assert.equal(
      asLoadedText(saved.savedAt, "America/Chicago"),
      "Week as loaded Sat 12 Dec, 09:42",
    );
  });

  it("offline with work but no saved answer shows the work with no count", () => {
    const view = weekPmsViewOf({
      held: weekPmsStart(K51),
      shownKey: K51,
      online: false,
      hasWork: true,
    });
    assert.deepEqual(view, {
      kind: "ready",
      pms: null,
      asLoaded: null,
      retry: false,
    });
    assert.equal(weekPmMetaText(view.kind === "ready" ? view.pms : []), null);
  });

  it("offline with nothing on the phone asks for a connection", () => {
    assert.deepEqual(
      weekPmsViewOf({
        held: weekPmsStart(K51),
        shownKey: K51,
        online: false,
        hasWork: false,
      }),
      { kind: "offline_empty" },
    );
  });

  it("online: the skeleton first, then the error block when nothing is held", () => {
    const start = weekPmsStart(K51);
    assert.deepEqual(
      weekPmsViewOf({
        held: start,
        shownKey: K51,
        online: true,
        hasWork: true,
      }),
      { kind: "loading" },
    );
    const failed = weekPmsTake(
      start,
      K51,
      K51,
      null,
      { kind: "unreachable" },
      0,
    );
    assert.deepEqual(
      weekPmsViewOf({
        held: failed,
        shownKey: K51,
        online: true,
        hasWork: false,
      }),
      { kind: "failed" },
    );
    // Work orders on the phone stay, without readings or a count.
    const kept = weekPmsViewOf({
      held: failed,
      shownKey: K51,
      online: true,
      hasWork: true,
    });
    assert.deepEqual(kept, {
      kind: "ready",
      pms: null,
      asLoaded: null,
      retry: true,
    });
    assert.equal(kept.kind === "ready" && weekPmMetaText(kept.pms), null);
  });

  it("a failed reload keeps the saved answer, with Try again", () => {
    const held = weekPmsTake(
      weekPmsStart(K51),
      K51,
      K51,
      saved,
      { kind: "refused", error: { error: "server" } },
      5,
    );
    assert.deepEqual(held.pms, saved.pms);
    const view = weekPmsViewOf({
      held,
      shownKey: K51,
      online: true,
      hasWork: true,
    });
    assert.equal(view.kind === "ready" && view.retry, true);
    assert.equal(view.kind === "ready" && view.asLoaded, null);
  });

  it("reconnect replaces the saved answer", () => {
    const fresh = [pm("wo-1"), pm("wo-2")];
    const held = weekPmsTake(
      weekPmsStart(K51),
      K51,
      K51,
      saved,
      { kind: "ok", value: fresh },
      9000,
    );
    assert.deepEqual(held.pms, fresh);
    assert.equal(held.loadedAt, 9000);
    const view = weekPmsViewOf({
      held,
      shownKey: K51,
      online: true,
      hasWork: true,
    });
    assert.deepEqual(view, {
      kind: "ready",
      pms: fresh,
      asLoaded: null,
      retry: false,
    });
  });

  it("ignores a late answer for another week", () => {
    const shown = weekPmsTake(
      weekPmsStart(K52),
      K52,
      K52,
      null,
      { kind: "ok", value: [pm("wo-9")] },
      1,
    );
    const late = weekPmsTake(
      shown,
      K52,
      K51,
      saved,
      { kind: "ok", value: [pm("wo-1")] },
      2,
    );
    assert.equal(late, shown);
  });
});
