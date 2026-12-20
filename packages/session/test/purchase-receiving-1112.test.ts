import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parsePurchaseReceiving,
  purchaseReceiptInput,
  purchaseReceiptsPath,
  receiptFault,
  receiptQuantities,
  receivingJobs,
} from "../src/purchase-receiving.ts";
import {
  allocatedLineName,
  groupAllocationDraft,
  type PurchaseRequestRecord,
} from "../src/purchase-requests.ts";
import {
  purchaseDestinationLabel,
  purchaseJobLabel,
} from "../src/purchasing.ts";

test("purchase receiving review keeps damage, held and due separate", () => {
  const terms = { packSize: 12, outstanding: 12 };
  assert.deepEqual(
    receiptQuantities({ packs: 1, looseUnits: 0, damagedUnits: 2 }, terms),
    { delivered: 12, accepted: 10, damaged: 2, held: 0, due: 2 },
  );
  const excess = { packs: 1, looseUnits: 2, damagedUnits: 0 };
  assert.deepEqual(receiptQuantities(excess, terms), {
    delivered: 14,
    accepted: 12,
    damaged: 0,
    held: 2,
    due: 0,
  });
  assert.equal(
    receiptQuantities(excess, { ...terms, wholePackOnly: true }),
    null,
  );
  assert.equal(
    receiptQuantities({ packs: 1, looseUnits: 0, damagedUnits: 13 }, terms),
    null,
  );
  assert.equal(
    purchaseReceiptsPath("site a", "order b"),
    "/api/sites/site%20a/purchase-orders/order%20b/receipts",
  );
  assert.deepEqual(purchaseReceiptInput("operation", 12, excess), {
    operation_id: "operation",
    due_before: 12,
    packs: 1,
    loose_units: 2,
    damaged_units: 0,
  });
});

test("linked work orders read as code and title, never as a raw id", () => {
  const id = "263d96ee-0c5d-4a53-9c57-5d1a5a1f0c11";
  const other = "12936be2-6b0f-4a44-8d1c-0a2f6c9e7b22";
  const answer = {
    enabled: true,
    due: 3,
    request_id: "request",
    jobs: [id, other],
    history: [],
  };
  const named = { work_order_id: id, units: 3, code: "WO-0001", title: "Seal" };
  const parsed = parsePurchaseReceiving({ ...answer, job_names: [named] });
  assert.deepEqual(receivingJobs(parsed), [
    { id, label: "WO-0001 · Seal" },
    { id: other, label: "Work order" },
  ]);
  // A server from before the names still opens, without printing the id.
  for (const older of [answer, { ...answer, job_names: [null] }])
    assert.deepEqual(
      receivingJobs(parsePurchaseReceiving(older)).map(({ label }) => label),
      ["Work order", "Work order"],
    );
  assert.equal(purchaseJobLabel({ code: "WO-0001" }), "Work order");
});

test("a direct purchase names its work order by code and title", () => {
  const to = {
    line_kind: "item" as const,
    part_id: "part",
    work_order_id: "263d96ee-0c5d-4a53-9c57-5d1a5a1f0c11",
  };
  assert.equal(
    purchaseDestinationLabel({
      ...to,
      work_order_code: "WO-0001",
      work_order_title: "Seal",
    }),
    "WO-0001 · Seal",
  );
  assert.equal(
    purchaseDestinationLabel({ ...to, work_order_code: "WO-0001" }),
    "WO-0001",
  );
  assert.equal(purchaseDestinationLabel(to), "Work order");
});

test("two requests for one part stay apart in the order editor", () => {
  const lines = [
    { id: "a", part_name: "V-Belt", request_id: "request-1" },
    { id: "b", part_name: "V-Belt", request_id: "request-2" },
  ];
  assert.equal(allocatedLineName(lines, "a"), "V-Belt · request-1");
  assert.equal(allocatedLineName(lines, "b"), "V-Belt · request-2");
});

test("a wrong quantity points at the field to correct", () => {
  const terms = { packSize: 12 };
  const none = { packs: 0, looseUnits: 0, damagedUnits: 0 };
  assert.equal(
    receiptFault({ ...none, packs: 1, damagedUnits: 13 }, terms),
    "damagedUnits",
  );
  assert.equal(
    receiptFault({ ...none, packs: 1, looseUnits: 1.5 }, terms),
    "looseUnits",
  );
  assert.equal(
    receiptFault({ ...none, packs: -1, looseUnits: 1 }, terms),
    "packs",
  );

  const source = {
    id: "request",
    version: 1,
    allocation_remaining: 8,
    allocation_jobs: [{ work_order_id: "job", units: 8 }],
  } as unknown as PurchaseRequestRecord;
  const vendors = new Map([
    ["one", "vendor-1"],
    ["two", "vendor-2"],
  ]);
  const check = (...rows: [offer: string, units: string, job?: string][]) =>
    groupAllocationDraft(
      [source],
      {
        request: rows.map(([offer, units, job]) => ({
          offer,
          units,
          jobs: (job === undefined ? {} : { job }) as Record<string, string>,
        })),
      },
      vendors,
    );
  const at = (row: number, field: string) => ({
    invalid: "request",
    row,
    field,
  });
  assert.deepEqual(check(["", "8"]), at(0, "offer"));
  assert.deepEqual(check(["one", "x"]), at(0, "units"));
  assert.deepEqual(check(["one", "7", "8"]), at(0, "job"));
  assert.deepEqual(check(["one", "7", "x"]), at(0, "job"));
  assert.deepEqual(check(["one", "4"], ["one", "4"]), at(1, "offer"));
  assert.deepEqual(check(["one", "4"], ["two", "5"]), at(1, "units"));
  assert.deepEqual(check(), at(0, "offer"));
  assert.deepEqual(check(["one", "9"], ["two", "1"]), at(0, "units"));
  assert.ok("orders" in check(["one", "4", "4"], ["two", "4", "4"]));
});

test("the flagged field is the first one no later entry can make right", () => {
  const source = {
    id: "request",
    version: 1,
    allocation_remaining: 3,
    allocation_jobs: [
      { work_order_id: "first", units: 2 },
      { work_order_id: "second", units: 1 },
    ],
  } as unknown as PurchaseRequestRecord;
  const vendors = new Map([
    ["one", "vendor-1"],
    ["two", "vendor-2"],
  ]);
  const fields = ["offer", "units", "first", "second"];
  const amounts = ["", "1", "2", "3", "4"];
  const rows = ["", "one", "two"].flatMap((offer) =>
    amounts.flatMap((units) =>
      amounts.flatMap((first) =>
        amounts.map((second) => [offer, units, first, second] as const),
      ),
    ),
  );
  const review = (drafts: (typeof rows)[number][]) =>
    groupAllocationDraft(
      [source],
      {
        // Typed last field first: the form order decides, not the typing order.
        request: drafts.map(([offer, units, first, second]) => ({
          offer,
          units,
          jobs: { second, first },
        })),
      },
      vendors,
    );
  const drafts = [
    ...rows.map((row) => [row]),
    ...rows
      .filter(
        (row) => "orders" in review([row]) || row[1] === "4" || row[2] === "3",
      )
      .flatMap((one) => rows.map((two) => [one, two])),
  ];
  const start = (entered: string[], end: number) =>
    JSON.stringify(entered.slice(0, end));
  const starts = new Set<string>();
  const refused: [string[], number][] = [];
  for (const draft of drafts) {
    const entered = draft.flat();
    const result = review(draft);
    if ("orders" in result) {
      for (let end = 0; end <= entered.length; end++)
        starts.add(start(entered, end));
      // A second vendor may be chosen before its units prove too many.
      for (const offer of vendors.keys())
        if (draft.length === 1 && offer !== entered[0])
          starts.add(start([...entered, offer], entered.length + 1));
    } else
      refused.push([
        entered,
        result.row * fields.length + fields.indexOf(result.field),
      ]);
  }
  assert.ok(starts.size > 100 && refused.length > 1000);
  const wrong = refused.filter(
    ([entered, at]) =>
      !starts.has(start(entered, at)) || starts.has(start(entered, at + 1)),
  );
  assert.deepEqual(wrong.slice(0, 5), []);
});
