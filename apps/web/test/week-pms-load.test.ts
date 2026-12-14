import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WeekPm } from "@hum/session";
import {
  weekPmsAnswered,
  weekPmsKey,
  weekPmsShown,
  weekPmsStart,
} from "../src/week-pms-load.ts";

// The week's PM answer as the planner holds it (#533).

const pm = (id: string): WeekPm => ({
  work_order_id: id,
  asset_id: "a-1",
  due_this_week: true,
  due_on: "2026-12-16",
  due_reading: null,
  forecast: null,
  governing: "time",
  day: "2026-12-16",
  window: {
    kind: "days",
    from: "2026-12-14",
    through: "2026-12-19",
    forecast: false,
    opened: false,
  },
  no_forecast: null,
  group_key: null,
});

const W51 = weekPmsKey("site-1", "2026-12-14");
const W52 = weekPmsKey("site-1", "2026-12-21");

describe("the week's PM answer (#533)", () => {
  it("shows nothing before the first answer", () => {
    assert.deepEqual(weekPmsShown(weekPmsStart(W51), W51), {
      pms: null,
      failed: false,
    });
  });

  it("shows the answer for the shown week", () => {
    const held = weekPmsAnswered(weekPmsStart(W51), W51, W51, {
      ok: true,
      value: [pm("wo-1")],
    });
    assert.deepEqual(weekPmsShown(held, W51), {
      pms: [pm("wo-1")],
      failed: false,
    });
  });

  it("drops a late answer for another week", () => {
    const start = weekPmsStart(W52);
    const held = weekPmsAnswered(start, W52, W51, {
      ok: true,
      value: [pm("wo-1")],
    });
    assert.equal(held, start);
    assert.equal(weekPmsShown(held, W52).pms, null);
  });

  it("keeps the last good answer when a reload fails", () => {
    const good = weekPmsAnswered(weekPmsStart(W51), W51, W51, {
      ok: true,
      value: [pm("wo-1")],
    });
    const failed = weekPmsAnswered(good, W51, W51, { ok: false });
    assert.deepEqual(weekPmsShown(failed, W51), {
      pms: [pm("wo-1")],
      failed: false,
    });
  });

  it("says the first answer failed, until one arrives", () => {
    const failed = weekPmsAnswered(weekPmsStart(W51), W51, W51, { ok: false });
    assert.deepEqual(weekPmsShown(failed, W51), { pms: null, failed: true });
    assert.equal(weekPmsShown(failed, W52).failed, false);
    const loaded = weekPmsAnswered(failed, W51, W51, { ok: true, value: [] });
    assert.deepEqual(weekPmsShown(loaded, W51), { pms: [], failed: false });
  });

  it("never carries one week's answer into another", () => {
    const good = weekPmsAnswered(weekPmsStart(W51), W51, W51, {
      ok: true,
      value: [pm("wo-1")],
    });
    assert.equal(weekPmsShown(good, W52).pms, null);
    const failed = weekPmsAnswered(good, W52, W52, { ok: false });
    assert.equal(weekPmsShown(failed, W52).pms, null);
  });
});
