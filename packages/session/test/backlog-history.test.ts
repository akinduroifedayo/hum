import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogOrder,
  type BacklogUnavailable,
  parseBacklogHistory,
  parseBacklogOrder,
} from "../src/index.ts";

const FIRST = "2026-12-07T06:00:00.000Z";
const SECOND = "2026-12-14T06:00:00.000Z";

const order = (over: Partial<BacklogOrder> = {}): BacklogOrder => ({
  id: "wo-1",
  code: "WO-0001",
  title: "Inspect belt",
  status: "approved",
  priority: 2,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  asset: null,
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Packaging" }],
  assigned: [],
  ...over,
});

const available = (as_of: string, site_id = "site-1"): Backlog => ({
  state: "available",
  site_id,
  as_of,
  definition: "Counts work orders.",
  orders: [order({ opened_at: "2026-12-01T06:00:00.000Z" })],
  limits: { count: null, hours: null },
});

const unavailable = (as_of: string): BacklogUnavailable => ({
  state: "unavailable",
  site_id: "site-1",
  as_of,
  definition: "Counts work orders.",
  reason: "before_history",
  recorded_from: SECOND,
});

describe("reading Backlog history", () => {
  it("keeps every reading in the order asked, unavailable ones too", () => {
    const body = { readings: [available(SECOND), unavailable(FIRST)] };
    assert.deepEqual(parseBacklogHistory(body, [SECOND, FIRST]), body);
  });

  it("matches an instant however its zero seconds are written", () => {
    const body = { readings: [available(FIRST)] };
    assert.deepEqual(parseBacklogHistory(body, ["2026-12-07T06:00Z"]), body);
  });

  it("refuses readings that are missing, extra, out of order or malformed", () => {
    for (const body of [
      null,
      {},
      { readings: null },
      { readings: [] },
      { readings: [available(FIRST)] },
      { readings: [available(SECOND), available(FIRST)] },
      { readings: [available(FIRST), available(SECOND), available(SECOND)] },
      { readings: [available(FIRST), { error: "not_found" }] },
      { readings: [available(FIRST), available(SECOND, "site-2")] },
    ])
      assert.throws(() => parseBacklogHistory(body, [FIRST, SECOND]));
  });
});

describe("when a Backlog order was opened", () => {
  it("keeps the time, a null, and an older answer that says neither", () => {
    for (const read of [
      order({ opened_at: FIRST }),
      order({ opened_at: null }),
      order(),
    ])
      assert.deepEqual(parseBacklogOrder(read), read);
  });

  it("refuses a time it can't read", () => {
    for (const opened_at of ["yesterday", 1, {}])
      assert.throws(() => parseBacklogOrder({ ...order(), opened_at }));
  });
});
