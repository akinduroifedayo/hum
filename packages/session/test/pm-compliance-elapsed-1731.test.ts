import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PmComplianceEnded,
  type PmComplianceFacts,
  type PmComplianceStop,
  type PmState,
  pmComplianceChange,
  pmComplianceComparison,
  pmComplianceReport,
  pmDay,
} from "../src/index.ts";

const ended = (over: Partial<PmComplianceEnded> = {}): PmComplianceEnded => ({
  cycle: 1,
  due_day: pmDay("2026-11-30"),
  due_reading: null,
  governing: "time",
  outcome: "on_time",
  ended_day: pmDay("2026-11-30"),
  work_order: { id: "wo-1", number: "WO-1", window_days: 1 },
  checkpoints: [],
  stops: [],
  reason: null,
  by: null,
  at: null,
  // 16:00 in Dallas.
  happened_at: "2026-11-30T22:00:00.000Z",
  switched_off_at: null,
  ...over,
});

const facts = (
  before: Partial<PmComplianceEnded>,
  over: Partial<PmComplianceFacts["pms"][number]> = {},
): PmComplianceFacts => ({
  range: { from: pmDay("2026-12-01"), to: pmDay("2026-12-30") },
  today: pmDay("2026-12-30"),
  target: null,
  pms: [
    {
      id: "pm-1",
      number: "PM-1",
      name: "Inspect seals",
      kind: over.kind ?? "asset",
      mode: "fixed",
      asset_id: "pump-1",
      state: null,
      open: null,
      versions: [{ day: pmDay("2026-01-01"), default_crew_id: null }],
      ended: [ended(before)],
      switches: [],
      switched_off: null,
      ...over,
    },
  ],
  assets: [{ id: "pump-1", name: "Feed pump 1", code: "FP-01" }],
  crews: [],
});

const until = (instant: string, day = "2026-11-30") => ({
  instant,
  day: pmDay(day),
});
const NOVEMBER = { from: pmDay("2026-11-01"), to: pmDay("2026-11-30") };
const ONE_AM = until("2026-11-30T07:00:00.000Z");
const FIVE_PM = until("2026-11-30T23:00:00.000Z");

function previous(f: PmComplianceFacts, cut?: ReturnType<typeof until>) {
  const report = pmComplianceReport(f);
  const { previous } = pmComplianceComparison(f, NOVEMBER, report, cut);
  return { due: previous.due, on_time: previous.on_time };
}

describe("the earlier PM cycles as far in as now", () => {
  it("leaves out a completion made later that day", () => {
    assert.deepEqual(previous(facts({}), ONE_AM), { due: 0, on_time: 0 });
    assert.deepEqual(previous(facts({}), FIVE_PM), { due: 1, on_time: 1 });
  });

  it("never reports a fall made of work that wasn't done yet", () => {
    const f = facts({});
    const report = pmComplianceReport(f);
    const comparison = pmComplianceComparison(f, NOVEMBER, report, ONE_AM);
    assert.deepEqual(pmComplianceChange({ rate: 0 }, comparison), {
      kind: "nothing_due_before",
    });
  });

  it("counts a completion at the exact moment and not a millisecond after", () => {
    const at = (instant: string) => previous(facts({}), until(instant)).due;
    assert.equal(at("2026-11-30T21:59:59.999Z"), 0);
    assert.equal(at("2026-11-30T22:00:00.000Z"), 1);
    assert.equal(at("2026-11-30T22:00:00.001Z"), 1);
  });

  it("counts an earlier day's completion however late Hum heard of it", () => {
    const heardLater = {
      ended_day: pmDay("2026-11-28"),
      happened_at: "2026-12-04T15:00:00.000Z",
    };
    assert.deepEqual(previous(facts(heardLater), ONE_AM), {
      due: 1,
      on_time: 1,
    });
  });

  it("counts a cycle finished later as late once its window had passed", () => {
    const late: Partial<PmComplianceEnded> = {
      due_day: pmDay("2026-11-20"),
      outcome: "late",
      ended_day: pmDay("2026-12-05"),
      happened_at: "2026-12-05T18:00:00.000Z",
    };
    assert.deepEqual(previous(facts(late), ONE_AM), { due: 1, on_time: 0 });
    // Skipped since: still late then.
    assert.deepEqual(previous(facts({ ...late, outcome: "skipped" }), ONE_AM), {
      due: 1,
      on_time: 0,
    });
    // Still inside its window then, so it didn't count yet.
    const inside = { ...late, due_day: pmDay("2026-11-29") };
    assert.deepEqual(previous(facts(inside), ONE_AM), { due: 0, on_time: 0 });
  });

  it("scores a route's stops by what was done by then", () => {
    const stop = (asset_id: string, at: string): PmComplianceStop => ({
      asset_id,
      status: "done",
      day: pmDay(at.slice(0, 10)),
      reason: null,
      by: null,
      at,
    });
    const route = facts(
      {
        due_day: pmDay("2026-11-20"),
        outcome: "late",
        ended_day: pmDay("2026-12-05"),
        happened_at: "2026-12-05T18:00:00.000Z",
        checkpoints: [
          { asset_id: "a", outcome: "on_time" },
          { asset_id: "b", outcome: "late" },
          { asset_id: "c", outcome: "paused" },
        ],
        stops: [
          stop("a", "2026-11-20T18:00:00.000Z"),
          stop("b", "2026-12-05T18:00:00.000Z"),
        ],
      },
      { kind: "route", asset_id: null },
    );
    assert.deepEqual(previous(route, ONE_AM), { due: 2, on_time: 1 });
  });

  it("counts an order open since then as late from the day its window passed", () => {
    const state = (due: string) =>
      ({
        plan: {
          mode: "fixed",
          time: { interval_days: 30, lead_days: 4, tolerance_share: 0.1 },
          meter: null,
        },
        time_start: pmDay(due) - 30,
        time_due: pmDay(due),
        meter_start: null,
        meter_due: null,
        reading: null,
        ended: false,
        stops: [],
        open: {
          cycle: 2,
          due_day: pmDay(due),
          due_reading: null,
          created_day: pmDay(due) - 4,
          checkpoints: [],
        },
      }) as unknown as PmState;
    const open = (due: string) =>
      facts(
        {},
        {
          ended: [],
          state: state(due),
          open: {
            work_order: { id: "wo-2", number: "WO-2", window_days: 3 },
            stops: [],
            asset_changes: {},
          },
        },
      );
    assert.deepEqual(previous(open("2026-11-20"), ONE_AM), {
      due: 1,
      on_time: 0,
    });
    // Late now, but its window closed on 2 December.
    assert.deepEqual(previous(open("2026-11-29"), ONE_AM), {
      due: 0,
      on_time: 0,
    });
    // Without a moment to stop at, it is late as Hum sees it now.
    assert.deepEqual(previous(open("2026-11-29")), { due: 1, on_time: 0 });
  });

  it("changes nothing for whole days", () => {
    assert.deepEqual(previous(facts({})), { due: 1, on_time: 1 });
    const report = pmComplianceReport(facts({}));
    const whole = pmComplianceComparison(facts({}), NOVEMBER, report);
    assert.equal("until" in whole.previous, false);
  });
});
