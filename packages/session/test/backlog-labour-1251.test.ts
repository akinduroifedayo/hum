import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type BacklogOrder,
  backlogHoursText,
  backlogLabourText,
  backlogMissingText,
  backlogOrderFacts,
  backlogShown,
  calculatedLabourText,
  draftChanges,
  draftFields,
  draftOf,
  draftProblems,
  emptyDraft,
  headcountProblem,
  type LabourPlan,
  labourEstimate,
  labourTotal,
  parseBacklog,
  workOrderFieldsProblem,
  workOrderOf,
} from "../src/index.ts";

const plan = (
  estimated_hours: number | null,
  planned_headcount: number | null = null,
  labour_hours_override: number | null = null,
): LabourPlan => ({
  estimated_hours,
  planned_headcount,
  labour_hours_override,
});

const order = (
  id: string,
  labour: LabourPlan = plan(null),
  over: Partial<BacklogOrder> = {},
): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: "Inspect belt",
  status: "approved",
  priority: 2,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: labour.estimated_hours,
  planned_headcount: labour.planned_headcount ?? null,
  labour_hours_override: labour.labour_hours_override ?? null,
  asset: null,
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Line 3" }],
  assigned: [],
  ...over,
});

const answer = (orders: unknown[]) => ({
  state: "available",
  site_id: "site-1",
  as_of: "2026-12-21T15:00:00.000Z",
  definition: "Counts work orders.",
  orders,
  limits: { count: null, hours: null },
});

const workOrder = (over: Record<string, unknown> = {}) => {
  const read = workOrderOf({
    id: "00000000-0000-4000-8000-000000000001",
    site_id: "00000000-0000-4000-8000-000000000d02",
    code: "WO-0001",
    asset_id: null,
    location_id: "00000000-0000-4000-8000-0000000000b1",
    title: "Inspect belt",
    work_type: "corrective",
    status: "approved",
    status_since: "2026-12-21T15:00:00.000Z",
    urgency: "normal",
    priority: 3,
    target_from: "2026-12-21T15:00:00.000Z",
    finish_by: "2026-12-28T15:00:00.000Z",
    created_by: "planner",
    created_at: "2026-12-21T15:00:00.000Z",
    estimated_hours: 2.5,
    ...over,
  });
  assert.ok(read);
  return read;
};

describe("one work order's labour", () => {
  it("multiplies duration by crew size exactly", () => {
    assert.deepEqual(labourEstimate(plan(2.5, 4)), {
      kind: "calculated",
      hundredths: 1000,
    });
    assert.deepEqual(labourEstimate(plan(1.1, 3)), {
      kind: "calculated",
      hundredths: 330,
    });
  });

  it("uses the planner's hours, and the calculation again once cleared", () => {
    assert.deepEqual(labourEstimate(plan(2.5, 4, 7.25)), {
      kind: "override",
      hundredths: 725,
    });
    assert.deepEqual(labourEstimate(plan(null, null, 7.25)), {
      kind: "override",
      hundredths: 725,
    });
    assert.deepEqual(labourEstimate(plan(2.5, 4, null)), {
      kind: "calculated",
      hundredths: 1000,
    });
  });

  it("names each missing input and never reads it as zero", () => {
    assert.deepEqual(labourEstimate(plan(null, 2)), {
      kind: "missing",
      missing: ["estimated_hours"],
    });
    assert.deepEqual(labourEstimate(plan(2)), {
      kind: "missing",
      missing: ["planned_headcount"],
    });
    assert.deepEqual(labourEstimate({ estimated_hours: null }), {
      kind: "missing",
      missing: ["estimated_hours", "planned_headcount"],
    });
  });
});

describe("Backlog hours", () => {
  it("sums exact hours, then rounds the total half up once", () => {
    const total = (...hours: number[]) =>
      labourTotal(hours.map((h) => plan(null, null, h)));
    assert.deepEqual(total(0.1, 149.95), { hours: 150.1, missing: 0 });
    assert.deepEqual(total(150.04), { hours: 150, missing: 0 });
    assert.deepEqual(total(150.05), { hours: 150.1, missing: 0 });
    assert.deepEqual(total(0.04, 0.04, 0.04), { hours: 0.1, missing: 0 });
  });

  it("keeps the known hours beside the missing count", () => {
    const orders = [
      order("1", plan(2.5, 2)),
      order("2", plan(3)),
      order("3", plan(null, null, 1.25)),
    ];
    assert.deepEqual(labourTotal(orders), { hours: 6.3, missing: 1 });
    assert.equal(backlogHoursText(orders), "6.3 h");
    assert.equal(backlogMissingText(orders), "1 missing estimate");
    assert.deepEqual(
      backlogShown(orders, true).map((o) => o.id),
      ["2"],
    );
    assert.equal(backlogShown(orders, false).length, 3);
  });

  it("reads an empty Backlog as zero hours with none missing", () => {
    assert.deepEqual(labourTotal([]), { hours: 0, missing: 0 });
    assert.equal(backlogHoursText([]), "0.0 h");
    assert.equal(backlogMissingText([]), "0 missing estimates");
  });

  it("never reads a Backlog with no estimates as zero hours", () => {
    const orders = [order("1"), order("2", plan(3))];
    assert.equal(backlogHoursText(orders), "No estimates");
    assert.equal(backlogLabourText(orders), "Labour hours: No estimates");
    assert.equal(backlogMissingText(orders), "2 missing estimates");
    assert.equal(
      backlogLabourText([...orders, order("3", plan(1.5, 2))]),
      "Labour hours: 3.0 h",
    );
  });

  it("shows each row's own exact hours, or what it needs", () => {
    const fact = (labour: LabourPlan) =>
      backlogOrderFacts(order("1", labour))[2];
    assert.equal(fact(plan(2.25, 3)), "6.75 h");
    assert.equal(fact(plan(2.25, 3, 5)), "5 h set by a planner");
    assert.equal(fact(plan(null, 3)), "Needs a duration");
    assert.equal(fact(plan(2)), "Needs a crew size");
    assert.equal(fact(plan(null)), "Needs a duration and crew size");
  });

  it("refuses an answer that leaves out or breaks a labour field", () => {
    const { planned_headcount: _, ...without } = order("1");
    for (const bad of [
      without,
      { ...order("1"), estimated_hours: "2.5" },
      { ...order("1"), planned_headcount: 1.5 },
      { ...order("1"), labour_hours_override: 0 },
    ])
      assert.throws(() => parseBacklog(answer([bad])));
    const good = answer([order("1", plan(2.5, 2, 6))]);
    assert.deepEqual(parseBacklog(good), good);
  });
});

describe("planning the labour", () => {
  it("takes a positive whole crew size and hours like the duration's", () => {
    for (const good of [null, 1, 12, 999])
      assert.equal(headcountProblem(good), null, String(good));
    for (const bad of [0, -1, 1.5, 1000, Number.NaN])
      assert.equal(headcountProblem(bad), "not_headcount", String(bad));
    assert.deepEqual(workOrderFieldsProblem({ planned_headcount: 0 }), {
      field: "planned_headcount",
      problem: "not_headcount",
    });
    assert.deepEqual(workOrderFieldsProblem({ labour_hours_override: 0 }), {
      field: "labour_hours_override",
      problem: "not_hours",
    });
    for (const typed of ["0", "1.5", "-2", "two", "1000", "1e2"])
      assert.equal(
        draftProblems(emptyDraft({ headcount: typed }), true).headcount,
        "not_headcount",
        typed,
      );
    assert.equal(
      draftProblems(emptyDraft({ labour_override: "0" }), true).labour_override,
      "not_hours",
    );
  });

  it("shows the calculation while the planner types", () => {
    const typed = (hours: string, headcount: string) =>
      calculatedLabourText(emptyDraft({ hours, headcount }));
    assert.equal(typed("2,5", "4"), "Hum calculates 10 h");
    for (const [hours, headcount] of [
      ["", "4"],
      ["2.5", ""],
      ["x", "4"],
      ["2.5", "1.5"],
    ] as const)
      assert.equal(
        typed(hours, headcount),
        "Hum calculates this from duration and crew size",
      );
  });

  it("sends only what changed, and null to clear the planner's hours", () => {
    const bare = workOrder();
    assert.deepEqual(draftChanges(draftOf(bare), bare), {});
    assert.deepEqual(draftChanges({ ...draftOf(bare), headcount: "3" }, bare), {
      planned_headcount: 3,
    });
    const planned = workOrder({
      planned_headcount: 3,
      labour_hours_override: "7.25",
    });
    assert.equal(planned.labour_hours_override, 7.25);
    assert.deepEqual(draftChanges(draftOf(planned), planned), {});
    assert.deepEqual(
      draftChanges({ ...draftOf(planned), labour_override: "" }, planned),
      { labour_hours_override: null },
    );
  });

  it("creates with only the labour fields the planner filled in", () => {
    const blank = draftFields(emptyDraft({ title: "Inspect belt" }));
    assert.ok(!("planned_headcount" in blank));
    assert.ok(!("labour_hours_override" in blank));
    assert.partialDeepStrictEqual(
      draftFields(emptyDraft({ headcount: "2", labour_override: "4,5" })),
      { planned_headcount: 2, labour_hours_override: 4.5 },
    );
  });
});
