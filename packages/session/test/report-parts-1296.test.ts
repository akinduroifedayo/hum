import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SessionViewError } from "../src/parse.ts";
import {
  type PartUsageReportMovement,
  type PartUsageReportView,
  parsePartUsageReport,
  partUsageEvidence,
  partUsageFigure,
  partUsageReport,
} from "../src/report-parts.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const seal = { id: id(1), code: "PRT-1", name: "Seal", stock_unit: "each" };
const belt = { id: id(2), code: "PRT-2", name: "Belt", stock_unit: "each" };
const oil = { id: id(3), code: "PRT-3", name: "Oil", stock_unit: "litre" };
const main = { id: id(11), name: "Main store" };
const line = { id: id(12), name: "Line store" };

function movement(
  n: number,
  kind: "issue" | "return",
  quantity: string,
  over: Partial<PartUsageReportMovement> = {},
): PartUsageReportMovement {
  return {
    id: id(100 + n),
    kind,
    made_at: `2026-12-${String(n).padStart(2, "0")}T08:00:00.000000Z`,
    quantity,
    part: seal,
    storeroom: main,
    bin: { id: id(21), name: "A1" },
    original_issue:
      kind === "return"
        ? { id: id(99), made_at: "2026-11-30T08:00:00.000000Z" }
        : null,
    work_order: null,
    asset: null,
    cost_centre: "Sample outage",
    pending: false,
    ...over,
  };
}

const view = (over: Partial<PartUsageReportView> = {}) => ({
  filters: { part: null, storeroom: null },
  group: null,
  sort: { field: "date", direction: "desc" } as const,
  ...over,
});
const wire = (movements: unknown[]) => ({
  as_of: "2026-12-22T08:00:00.000Z",
  range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
  movements,
});
const ids = (rows: readonly PartUsageReportMovement[]) =>
  rows.map((row) => row.id);

describe("parts usage quantities", () => {
  it("gives two net from three issued and one returned", () => {
    const { total } = partUsageReport(
      [movement(1, "issue", "3.000"), movement(2, "return", "1.000")],
      view(),
    );
    assert.deepEqual(total, {
      units: ["each"],
      usage: { issued: "3.000", returned: "1.000", netUsed: "2.000" },
      issues: 1,
      returns: 1,
    });
    assert.deepEqual(partUsageFigure("parts_issued", total), {
      value: 3,
      records: 1,
      counted: 1,
    });
    assert.deepEqual(partUsageFigure("parts_returned", total), {
      value: 1,
      records: 1,
      counted: 1,
    });
    assert.deepEqual(partUsageFigure("parts_net_used", total), {
      value: 2,
      records: 2,
      counted: 2,
    });
  });

  it("adds decimals exactly and keeps a net return negative", () => {
    const sums = partUsageReport(
      [movement(1, "issue", "0.100"), movement(2, "issue", "0.200")],
      view(),
    );
    assert.equal(sums.total.usage?.netUsed, "0.300");
    const returned = partUsageReport([movement(1, "return", "0.050")], view());
    assert.deepEqual(returned.total.usage, {
      issued: "0.000",
      returned: "0.050",
      netUsed: "-0.050",
    });
  });

  it("shows zero for a period with no movements", () => {
    const { total, groups } = partUsageReport([], view({ group: "part" }));
    assert.equal(partUsageFigure("parts_net_used", total).value, 0);
    assert.deepEqual(groups, []);
  });

  it("never adds quantities held in different stock units", () => {
    const { total, groups } = partUsageReport(
      [
        movement(1, "issue", "3.000"),
        movement(2, "issue", "1.500", { part: oil }),
      ],
      view({ group: "part" }),
    );
    assert.deepEqual(total.units, ["each", "litre"]);
    assert.equal(total.usage, null);
    assert.deepEqual(partUsageFigure("parts_issued", total), {
      value: null,
      records: 2,
      counted: 0,
    });
    assert.deepEqual(
      groups.map(({ units, usage }) => [units, usage?.issued]),
      [
        [["each"], "3.000"],
        [["litre"], "1.500"],
      ],
    );
  });
});

describe("parts usage groups and movements", () => {
  const all = [
    movement(1, "issue", "3.000"),
    movement(2, "return", "1.000"),
    movement(3, "issue", "4.000", { storeroom: line }),
    movement(4, "return", "2.000", { part: belt }),
  ];

  it("shows both quantities for each part and storeroom", () => {
    const { groups } = partUsageReport(all, view({ group: "part_storeroom" }));
    assert.deepEqual(
      groups.map(({ label, usage }) => [
        label,
        usage?.issued,
        usage?.returned,
        usage?.netUsed,
      ]),
      [
        ["PRT-1 Seal · Line store", "4.000", "0.000", "4.000"],
        ["PRT-1 Seal · Main store", "3.000", "1.000", "2.000"],
        ["PRT-2 Belt · Main store", "0.000", "2.000", "-2.000"],
      ],
    );
  });

  it("opens exactly the movements behind each figure", () => {
    const report = partUsageReport(all, view({ group: "part_storeroom" }));
    for (const group of report.groups)
      for (const measure of [
        "parts_issued",
        "parts_returned",
        "parts_net_used",
      ] as const)
        assert.equal(
          partUsageEvidence(report, measure, group).length,
          partUsageFigure(measure, group).records,
        );
    const sealInMain = report.groups[1];
    assert.ok(sealInMain);
    assert.deepEqual(
      ids(partUsageEvidence(report, "parts_net_used", sealInMain)),
      [id(102), id(101)],
    );
    assert.deepEqual(
      ids(partUsageEvidence(report, "parts_issued", sealInMain)),
      [id(101)],
    );
    assert.equal(partUsageEvidence(report, "parts_net_used").length, 4);
  });

  it("combines filters and sorts without changing the totals", () => {
    const filters = { part: seal.id, storeroom: main.id };
    const oldest = partUsageReport(
      all,
      view({ filters, sort: { field: "date", direction: "asc" } }),
    );
    assert.deepEqual(ids(oldest.movements), [id(101), id(102)]);
    assert.equal(oldest.total.usage?.netUsed, "2.000");
    const byStore = partUsageReport(
      all,
      view({ sort: { field: "storeroom", direction: "asc" } }),
    );
    assert.deepEqual(ids(byStore.movements), [
      id(103),
      id(104),
      id(102),
      id(101),
    ]);
  });
});

describe("reading a parts usage answer", () => {
  it("keeps a valid answer whole", () => {
    const answer = wire([
      movement(1, "issue", "3.000", {
        work_order: { id: id(31), code: "WO-1" },
        asset: { id: id(32), code: "AST-1", name: "Filler" },
        cost_centre: null,
      }),
      movement(2, "return", "1.000"),
    ]);
    assert.deepEqual(
      parsePartUsageReport(JSON.parse(JSON.stringify(answer))),
      answer,
    );
  });

  it("refuses transfers, repeats and quantities it can't trust", () => {
    const issue = movement(1, "issue", "3.000");
    for (const movements of [
      [{ ...issue, kind: "transfer_out" }],
      [issue, issue],
      [{ ...issue, quantity: "-3.000" }],
      [{ ...issue, quantity: 3 }],
      [{ ...issue, made_at: "yesterday" }],
      [{ ...movement(2, "return", "1.000"), original_issue: null }],
      [{ ...issue, part: { ...seal, stock_unit: null } }],
    ])
      assert.throws(
        () => parsePartUsageReport(wire(movements)),
        SessionViewError,
      );
    assert.throws(
      () => parsePartUsageReport({ error: "not_found" }),
      SessionViewError,
    );
  });
});
