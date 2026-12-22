import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type BacklogOrder,
  backlogOrderFacts,
  isBacklogOrder,
  parseBacklog,
  type WorkOrderStatus,
  workOrderStatuses,
} from "../src/index.ts";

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
  asset: { id: "as-1", code: "AST-0001", name: "Filler F-1" },
  locations: [
    { id: "loc-1", code: "LOC-0001", name: "Packaging" },
    { id: "loc-2", code: "LOC-0002", name: "Line 3" },
  ],
  assigned: [],
  ...over,
});

const answer = (orders: unknown[], over: Record<string, unknown> = {}) => ({
  state: "available",
  site_id: "site-1",
  as_of: "2026-12-21T15:00:00.000Z",
  definition: "Counts work orders.",
  orders,
  limits: { count: null, hours: null },
  ...over,
});

const day = "2026-12-22";
const shift = "shift-1";

describe("who is in Backlog", () => {
  it("judges every status, with and without a full schedule", () => {
    const included = (full: boolean) =>
      workOrderStatuses.filter((status) =>
        isBacklogOrder({
          status,
          scheduled_day: full ? day : null,
          scheduled_shift_id: full ? shift : null,
        }),
      );
    assert.deepEqual(included(false), ["approved", "planned", "scheduled"]);
    assert.deepEqual(included(true), ["approved", "planned"]);
  });

  it("keeps a Scheduled order missing either half", () => {
    const scheduled = (
      scheduled_day: string | null,
      scheduled_shift_id: string | null,
    ) =>
      isBacklogOrder({
        status: "scheduled",
        scheduled_day,
        scheduled_shift_id,
      });
    assert.equal(scheduled(null, shift), true);
    assert.equal(scheduled(day, null), true);
    assert.equal(scheduled(day, shift), false);
  });
});

describe("reading the Backlog answer", () => {
  it("keeps the date, the definition and the evidence", () => {
    const body = answer([order(), order({ id: "wo-2", asset: null })]);
    assert.deepEqual(parseBacklog(body), body);
  });

  it("reads an empty Backlog as zero orders", () => {
    assert.deepEqual(parseBacklog(answer([])).orders, []);
  });

  it("never reads an unavailable or malformed answer as empty", () => {
    for (const body of [
      null,
      {},
      { error: "server_error" },
      answer([], { state: "unavailable", reason: "before_history" }),
      answer([], { orders: undefined }),
      answer([], { as_of: "yesterday" }),
    ])
      assert.throws(() => parseBacklog(body));
  });

  it("refuses an order that isn't in Backlog, or is listed twice", () => {
    const outside: WorkOrderStatus = "in_progress";
    assert.throws(() => parseBacklog(answer([order({ status: outside })])));
    assert.throws(() =>
      parseBacklog(
        answer([
          order({
            status: "scheduled",
            scheduled_day: day,
            scheduled_shift_id: shift,
          }),
        ]),
      ),
    );
    assert.throws(() => parseBacklog(answer([order(), order()])));
  });
});

describe("a Backlog row", () => {
  it("names the priority, status, asset and location path", () => {
    assert.deepEqual(backlogOrderFacts(order()), [
      "P2",
      "Approved",
      "3 h",
      "AST-0001 Filler F-1",
      "Packaging › Line 3",
    ]);
  });

  it("says why a Scheduled order is here", () => {
    assert.deepEqual(
      backlogOrderFacts(order({ status: "scheduled", asset: null })),
      ["P2", "Scheduled", "Needs a day and shift", "3 h", "Packaging › Line 3"],
    );
  });
});
