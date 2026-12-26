import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { defaultPriorityTable, readImportCsv } from "@hum/session";
import {
  reviewWorkOrders,
  type WorkOrderReview,
  type WorkOrderRow,
} from "../src/import-work-orders.ts";
import {
  checkFixture,
  expectedGeneratedWorkOrder,
  fixtures,
  generatedWorkOrderKey,
} from "./import-fixtures/cases.ts";
import { generateWorkOrders } from "./import-fixtures/generate.ts";

const fan = {
  id: "A5",
  site_id: "site",
  location_id: "bay",
  state: "in_service",
  criticality: null,
} as const;
type Person = NonNullable<ReturnType<WorkOrderReview["person"]>>;
const known =
  (people: Record<string, Person>): WorkOrderReview["person"] =>
  (_, name) =>
    people[name] ?? null;

const review: WorkOrderReview = {
  site_id: "site",
  priority_table: defaultPriorityTable,
  assets: new Map([["Quench fan", [fan]]]),
  locations: new Map([["Bay", [{ id: "bay", site_id: "site" }]]]),
  statuses: new Map([
    ["Signed off", "closed"],
    ["Wrenching", "approved"],
    ["Queued", "approved"],
    ["Prepared", "planned"],
  ]),
  urgencies: new Map([
    ["Red", "high"],
    ["Routine", "normal"],
  ]),
  workTypes: new Map([
    ["Break-fix", "corrective"],
    ["Walkaround", "inspection"],
  ]),
  dates: new Map([
    ["30/09/2026", "2026-09-30"],
    ["2026-09-29", "2026-09-29"],
    ["04/05/2026", "2026-05-04"],
    ["May 5, 2026", "2026-05-05"],
  ]),
  person: known({
    "Vexa Quillbeam": { id: "p1", assignable: false },
    "Vexah Quillbeam": { id: "p2", assignable: false },
  }),
};

const row: WorkOrderRow = {
  origin: { source: "page", row: 2 },
  source_id: "W",
  title: "Check",
  asset: "Quench fan",
  status: "Prepared",
  priority: "Routine",
  work_type: "Walkaround",
};

test("a reviewed open status can only plan work", () => {
  const [result] = reviewWorkOrders([row], review);
  assert.ok(result?.result === "valid");
  assert.equal(result.order.status, "planned");
  assert.equal(result.order.priority, 3);
  assert.equal("timer" in result.order, false);
  assert.equal("readiness" in result.order, false);
});

test("one name on two rows is whoever each row was matched to, never the name's first", () => {
  const second = { source: "page", row: 3 };
  const orders = reviewWorkOrders(
    [
      { ...row, assigned_to: ["Moss", "Moss"] },
      { ...row, source_id: "W2", origin: second, assigned_to: ["Moss"] },
    ],
    {
      ...review,
      person: ({ origin, index = 0 }) => ({
        id: `row ${origin.row}, ${index}`,
        assignable: true,
      }),
    },
  );
  assert.deepEqual(
    orders.map((o) => o.result === "valid" && o.order.assignee_ids),
    [["row 2, 0", "row 2, 1"], ["row 3, 0"]],
  );
  const [held] = reviewWorkOrders([{ ...row, assigned_to: ["Moss"] }], {
    ...review,
    person: () => null,
  });
  assert.ok(held?.result === "error");
  assert.deepEqual(held.errors, [
    { origin: row.origin, field: "assigned_to", code: "unknown" },
  ]);
});

function csv(bytes: Buffer) {
  const table = readImportCsv(bytes);
  if ("problem" in table) assert.fail(table.problem);
  return table;
}

test("Atlas follows the reviewed choices, dates and exact people spellings", () => {
  const source = "atlas-work-order.csv";
  const bytes = readFileSync(
    new URL(`./import-fixtures/${source}`, import.meta.url),
  );
  const key = fixtures[source];
  checkFixture(bytes, key);
  const rows = csv(bytes).rows.map(({ row, cells }) => ({
    origin: { source, row },
    source_id: cells[0] ?? "",
    title: cells[1],
    status: cells[2],
    priority: cells[3],
    description: cells[4],
    due: cells[5],
    estimated_hours: cells[6],
    work_type: cells[8],
    location: cells[9],
    assigned_to: cells[12]?.split(";").filter(Boolean),
    asset: cells[13],
    completed_by: cells[14] ? [cells[14]] : [],
    completed_on: cells[15],
  }));
  const results = reviewWorkOrders(rows, review);
  assert.equal(results.length, key.rows.length);
  for (const [i, expected] of key.rows.entries()) {
    const result = results[i];
    assert.ok(result);
    assert.deepEqual(result.origins, [{ source, row: i + 2 }]);
    assert.equal(result.source_id, expected.id);
    if (expected.result === "error") {
      assert.ok(result.result === "error");
      assert.deepEqual(result.errors[0], {
        origin: result.origins[0],
        field: "status",
        code: "unmapped",
      });
      continue;
    }
    assert.ok(result.result === "valid");
    const { order, people } = result;
    const fields = expected.fields;
    assert.equal(order.title, fields.title);
    assert.equal(
      order.status,
      fields.status === "Closed" ? "closed" : "approved",
    );
    assert.equal(order.urgency, fields.priority.toLowerCase());
    assert.equal(order.priority, fields.priority === "High" ? 2 : 3);
    assert.equal(order.work_type, fields.workType.toLowerCase());
    assert.equal(order.due, fields.due);
    assert.equal(order.asset_id, fields.asset);
    assert.deepEqual(order.assignee_ids, []);
    if ("completedOn" in fields) {
      assert.equal(order.completed_on, fields.completedOn);
      assert.equal(order.imported, fields.imported);
      assert.deepEqual(people, [
        {
          origin: result.origins[0],
          field: "completed_by",
          name: fields.completedBy,
          person_id: "p1",
        },
      ]);
    } else if ("sourceAssignees" in fields) {
      assert.deepEqual(
        people.map((p) => p.name),
        fields.sourceAssignees,
      );
      assert.deepEqual(
        people.map((p) => p.person_id),
        ["p1", "p2"],
      );
    }
  }
});

test("only confirmed values count, including for safety work", () => {
  const [result] = reviewWorkOrders(
    [
      {
        ...row,
        status: "in_progress",
        priority: "high",
        work_type: "safety",
        due: "04/05/2026",
        assigned_to: ["Unknown Name"],
      },
    ],
    { ...review, dates: new Map() },
  );
  assert.ok(result?.result === "error");
  assert.deepEqual(
    result.errors.map((e) => e.field),
    ["assigned_to", "status", "priority", "work_type", "due"],
  );
  assert.equal(result.people[0]?.name, "Unknown Name");
  const [planned] = reviewWorkOrders(
    [{ ...row, status: "in_progress", assigned_to: ["Exact Name"] }],
    {
      ...review,
      statuses: new Map([["in_progress", "approved"]]),
      workTypes: new Map([["Walkaround", "safety"]]),
      person: known({ "Exact Name": { id: "active", assignable: true } }),
    },
  );
  assert.ok(planned?.result === "valid");
  assert.deepEqual(planned.order, {
    imported: true,
    site_id: "site",
    location_id: "bay",
    asset_id: "A5",
    title: "Check",
    description: null,
    estimated_hours: null,
    status: "approved",
    urgency: "normal",
    priority: 3,
    work_type: "safety",
    assignee_ids: ["active"],
    history: [],
  });
});

test("a named asset cannot fall back to a location; site and criticality govern priority", () => {
  const assets: WorkOrderReview["assets"] = new Map([
    ["two", [fan, { ...fan, id: "A6" }]],
    ["gone", [{ ...fan, state: "retired" as const }]],
    ["other", [{ ...fan, site_id: "other" }]],
    [
      "critical",
      [
        {
          ...fan,
          criticality: { safety: 5, quality: 1, production: 1, repairCost: 1 },
        },
      ],
    ],
  ]);
  const results = reviewWorkOrders(
    ["missing", "two", "gone", "other", "critical", ""].map((asset, i) => ({
      ...row,
      origin: { source: "a", row: i + 2 },
      source_id: null,
      location: "Bay",
      asset,
    })),
    {
      ...review,
      assets,
      priority_table: {
        ...defaultPriorityTable,
        normal: { A: 1, B: 2, C: 4, D: 4 },
      },
    },
  );
  assert.deepEqual(
    results.map((r) =>
      r.result === "error" ? r.errors[0]?.code : r.order.priority,
    ),
    ["unknown", "ambiguous", "retired", "elsewhere", 1, 4],
  );
});

test("pages reconcile by old ID, keep every origin and preserve distinct history without posting", () => {
  const first = {
    ...row,
    status: "Signed off",
    problem: "Rattle",
    cause: "Loose clip",
    remedy: "Refit",
    time_taken: "0 h",
    parts_used: "Clip x 2",
  };
  const second = { ...first, origin: { source: "next", row: 2 } };
  const third = {
    source_id: "W",
    origin: { source: "next", row: 3 },
    parts_used: "Seal",
    time_taken: "40 min",
  };
  const results = reviewWorkOrders([first, second, third], review);
  assert.equal(results.length, 1);
  const result = results[0];
  assert.ok(result?.result === "valid");
  assert.deepEqual(result.origins, [first.origin, second.origin, third.origin]);
  assert.equal(result.order.status, "closed");
  assert.equal(result.order.completed_on, undefined);
  assert.deepEqual(result.rows, [2, 2, 3]);
  assert.deepEqual(
    result.order.history.map((h) => h.origins),
    [[first.origin, second.origin], [third.origin]],
  );
  assert.deepEqual(
    result.order.history.map((h) => [
      h.problem,
      h.cause,
      h.remedy,
      h.time_taken,
      h.parts_used,
    ]),
    [
      ["Rattle", "Loose clip", "Refit", "0 h", "Clip x 2"],
      [undefined, undefined, undefined, "40 min", "Seal"],
    ],
  );
  assert.equal("stock" in result.order, false);
  assert.equal("cost" in result.order, false);
  for (const change of [
    { title: "Different" },
    { asset: "Other" },
    { status: "Prepared" },
    { priority: "Red" },
    { work_type: "Break-fix" },
  ]) {
    const [conflict] = reviewWorkOrders(
      [first, { ...second, ...change }, third],
      review,
    );
    assert.ok(conflict?.result === "error");
    assert.deepEqual(
      conflict.errors.map((e) => e.origin),
      result.origins,
    );
    assert.ok(conflict.errors.every((e) => e.code === "rows_differ"));
  }
});

test("a missing ID, invalid day or bad estimate holds only the affected order", () => {
  const results = reviewWorkOrders(
    [
      { ...row, source_id: " " },
      { ...row, source_id: "W2", due: "impossible" },
      { ...row, source_id: "W3", estimated_hours: "-3" },
      { ...row, source_id: "W4", estimated_hours: "1,25" },
    ].map((r, i) => ({ ...r, origin: { source: "page", row: i + 2 } })),
    { ...review, dates: new Map([["impossible", "2026-02-30"]]) },
  );
  assert.deepEqual(
    results.map((r) =>
      r.result === "valid" ? r.order.estimated_hours : r.errors,
    ),
    [
      [
        {
          origin: { source: "page", row: 2 },
          field: "source_id",
          code: "missing",
        },
      ],
      [{ origin: { source: "page", row: 3 }, field: "due", code: "invalid" }],
      [
        {
          origin: { source: "page", row: 4 },
          field: "estimated_hours",
          code: "invalid",
        },
      ],
      1.25,
    ],
  );
});

test("generated pages reconcile against every reviewed field after explicit placement, urgency and type", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "hum-1489-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  generateWorkOrders(directory);
  for (const [folder, { pages, rowsPerPage, headings }] of Object.entries(
    generatedWorkOrderKey.exports,
  )) {
    const rows: WorkOrderRow[] = [];
    for (let page = 1; page <= pages; page++) {
      const source = join(folder, `work-orders-${page}.csv`);
      const table = csv(readFileSync(join(directory, source)));
      assert.equal(table.headers.join(","), headings);
      for (const {
        row,
        cells: [source_id, title, status],
      } of table.rows)
        rows.push({
          origin: { source, row },
          source_id: source_id ?? "",
          title,
          status,
        });
    }
    const [held] = reviewWorkOrders(rows.slice(0, 1), review);
    assert.ok(held?.result === "error");
    assert.deepEqual(
      held.errors.map((e) => e.field),
      ["priority", "work_type", "location"],
    );
    const placed = rows.map((r) => ({
      ...r,
      location: "Bay",
      priority: "Routine",
      work_type: "Walkaround",
    }));
    const start = performance.now();
    const results = reviewWorkOrders(placed, review);
    t.diagnostic(
      `${results.length} records in ${Math.round(performance.now() - start)} ms (review only)`,
    );
    assert.equal(results.length, pages * rowsPerPage);
    for (const [i, result] of results.entries()) {
      const expected = expectedGeneratedWorkOrder(i + 1);
      assert.ok(result.result === "valid");
      assert.deepEqual(result.origins, [rows[i]?.origin]);
      assert.equal(result.source_id, expected.id);
      assert.equal(result.order.title, expected.title);
      assert.equal(
        result.order.status,
        expected.status === "Closed" ? "closed" : "approved",
      );
      if ("imported" in expected)
        assert.equal(result.order.imported, expected.imported);
    }
  }
});

test("different source words can confirm the same work order on two pages", () => {
  const [result] = reviewWorkOrders(
    [
      { ...row, status: "Queued", due: "04/05/2026" },
      {
        ...row,
        origin: { source: "next", row: 2 },
        status: "Wrenching",
        due: "2026-05-04",
      },
    ],
    {
      ...review,
      dates: new Map([...review.dates, ["2026-05-04", "2026-05-04"]]),
    },
  );
  assert.ok(result?.result === "valid");
  assert.equal(result.order.status, "approved");
  assert.equal(result.order.due, "2026-05-04");
  assert.equal(result.origins.length, 2);
});
