import assert from "node:assert/strict";
import test from "node:test";
import { defaultPriorityTable } from "@hum/session";
import type { PlanSource } from "../src/import-plan.ts";
import {
  planWorkOrders,
  type SiteOrder,
} from "../src/import-work-order-plan.ts";

function file(
  name: string,
  source: string,
  first_file: string,
  title = "Inspect pump",
  said = true,
): PlanSource {
  return {
    name,
    from: { source, first_file, said, links: new Map() },
    table: {
      headers: ["ID", "Title", "Asset"],
      header_row: 1,
      rows: [{ row: 2, cells: ["W1", title, "Motor"] }],
    },
    mapping: {
      kind: "work_order",
      identify: 0,
      columns: [null, "name", "asset"],
      blanks: { status: "closed", priority: "normal", work_type: "corrective" },
    },
  };
}

function plan(files: PlanSource[], orders: SiteOrder[] = []) {
  return planWorkOrders(
    files,
    { site_id: "D02", priority_table: defaultPriorityTable, orders },
    {
      beside: () => ({}),
      asset: () => [
        {
          id: "motor",
          name: "Motor",
          location_id: "line",
          criticality: null,
          retired: false,
          ref: { by: "code", value: "M1" },
          refused: null,
        },
      ],
      location: () => [],
      nameOf: (id) => id,
    },
    { people: [], merges: [] },
    () => "",
    new Set(),
  );
}

test("one old number on two pages stays one order and conflicting titles still fail", () => {
  const a = file("a", "north", "pump");
  const b = file("b", "north", "pump");
  const [one] = plan([a, b]).outcomes;
  assert.equal(one?.result, "new");
  assert.equal(one?.origins?.length, 2);
  assert.equal(
    plan([a, file("b", "north", "pump", "Inspect fan")]).outcomes[0]?.reason
      ?.code,
    "rows_differ",
  );
});

test("W1 in separate systems or confirmed lists stays separate even with the same title", () => {
  const a = file("a", "north", "pump");
  for (const b of [
    file("b", "south", "pump"),
    file("b", "north", "fan", "Inspect fan"),
    file("b", "south", "pump", "Inspect fan", false),
  ]) {
    const result = plan([a, b]);
    assert.deepEqual(
      result.outcomes.map((o) => o.result),
      ["new", "new"],
    );
    assert.deepEqual(
      result.orders.map((o) => o.reviewed.source_id),
      ["W1", "W1"],
    );
  }
});

test("each system finds its own W1 on the next import", () => {
  const a = file("a", "north", "pump");
  const b = file("b", "south", "pump");
  const orders = plan([a, b]).orders.map(({ reviewed: { order } }, i) => ({
    ...order,
    id: String(i),
    code: `WO-${i}`,
    source_id: "W1",
    undone: false,
    lists: new Set([JSON.stringify([i === 0 ? "north" : "south", "pump"])]),
  }));
  assert.deepEqual(plan([b, a], orders).existing, ["0", "1"]);
  assert.equal(plan([b], orders.slice(0, 1)).outcomes[0]?.result, "new");
  const unknown = file("c", "third", "pump", undefined, false);
  for (const prior of [orders, orders.slice(0, 1)]) {
    const review = plan([unknown], prior);
    assert.equal(review.outcomes[0]?.reason?.code, "source_id_ambiguous");
    assert.deepEqual(review.existing, [null]);
  }
});
