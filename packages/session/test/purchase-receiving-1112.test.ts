import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type PurchaseHeldAmendment,
  type PurchaseReceiptEntry,
  parsePurchaseReceiving,
  purchaseExceptionCopy,
  purchaseReceiptInput,
  purchaseReceiptsPath,
  receiptFault,
  receiptQuantities,
  receivedTotalText,
  receivingJobs,
} from "../src/purchase-receiving.ts";
import {
  allocatedLineName,
  groupAllocationDraft,
  type PurchaseRequestRecord,
  purchaseQueueDetail,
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

test("whole packs and loose units read as one total that includes damage", () => {
  const total = (
    packs: number,
    looseUnits: number,
    damagedUnits: number,
    direct = false,
  ) => {
    const quantities = receiptQuantities(
      { packs, looseUnits, damagedUnits },
      { packSize: 5, outstanding: 12 },
    );
    assert.ok(quantities);
    return receivedTotalText(quantities, direct);
  };
  assert.equal(
    total(2, 2, 2),
    "Total received · 12 stock units (includes 2 damaged)",
  );
  assert.equal(total(2, 0, 0), "Total received · 10 stock units");
  assert.equal(total(0, 1, 0), "Total received · 1 stock unit");
  assert.equal(
    total(0, 1, 1),
    "Total received · 1 stock unit (includes 1 damaged)",
  );
  assert.equal(total(0, 1, 0, true), "Total received · 1 unit");
  assert.equal(
    total(1, 0, 1, true),
    "Total received · 5 units (includes 1 damaged)",
  );
  assert.equal(total(3, 0, 0), "Total received · 15 stock units");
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
    {
      id: "a",
      part_name: "V-Belt",
      request_id: "request-1",
      request_code: "PR-0001",
    },
    {
      id: "b",
      part_name: "V-Belt",
      request_id: "request-2",
      request_code: "PR-0002",
    },
  ];
  assert.equal(allocatedLineName(lines, "a"), "PR-0001 · V-Belt");
  assert.equal(allocatedLineName(lines, "b"), "PR-0002 · V-Belt");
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
  } as unknown as PurchaseRequestRecord & { allocation_remaining: number };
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
  assert.deepEqual(check(["one", "7", "8"]), at(0, "job"));
  // Typed text, the units it orders and the units it gives the job. Null: refused.
  const typed: [string, number | null, number | null][] = [
    ["", null, 0],
    ["0", null, 0],
    ["00", null, null],
    ["7", 7, 7],
    ["07", 7, 7],
    ["1e0", null, null],
    ["1.0", null, null],
    ["+1", null, null],
    ["-1", null, null],
    [" 1", null, null],
    ["1 ", null, null],
    ["x", null, null],
    ["99999999999999999999", null, null],
  ];
  const order = (units: number, job: number) => ({
    orders: [
      [
        {
          request_id: "request",
          version: 1,
          part_vendor_id: "one",
          units,
          jobs: job ? [{ work_order_id: "job", units: job }] : [],
        },
      ],
    ],
  });
  for (const [text, units, job] of typed) {
    assert.deepEqual(
      check(["one", text]),
      units === null ? at(0, "units") : order(units, 0),
      `Units "${text}"`,
    );
    assert.deepEqual(
      check(["one", "8", text]),
      job === null ? at(0, "job") : order(8, job),
      `Units for job "${text}"`,
    );
  }
  // A job the refreshed request no longer lists: the server decides on it, and
  // a quantity above the row's has no job field to point at.
  const gone = (units: string) =>
    groupAllocationDraft(
      [source],
      { request: [{ offer: "one", units: "1", jobs: { gone: units } }] },
      vendors,
    );
  assert.ok("orders" in gone("1"));
  assert.deepEqual(gone("2"), at(0, "units"));
  assert.deepEqual(check(["one", "4"], ["one", "4"]), at(1, "offer"));
  assert.deepEqual(check(["one", "4"], ["two", "5"]), at(1, "units"));
  assert.deepEqual(check(), at(0, "offer"));
  assert.deepEqual(check(["one", "9"], ["two", "1"]), at(0, "units"));
  assert.deepEqual(check(["one", "8"], ["two", "1"]), at(0, "units"));
  assert.ok("orders" in check(["one", "4", "4"], ["two", "4", "4"]));
  source.allocation_remaining = 1;
  assert.deepEqual(check(["one", "1"], ["two", "1"]), at(1, "offer"));
});

test("the flagged field is the first one no later entry can make right", () => {
  const remaining = 3;
  const limits = [2, 1];
  const source = {
    id: "request",
    version: 1,
    allocation_remaining: remaining,
    allocation_jobs: limits.map((units, job) => ({
      work_order_id: `job-${job}`,
      units,
    })),
  } as unknown as PurchaseRequestRecord;
  const offers = ["one", "two"];
  const vendors = new Map(offers.map((offer) => [offer, `vendor-${offer}`]));
  const fields = ["offer", "units", "job-0", "job-1"];
  const amounts = ["", "1", "2", "3"];
  const rows = ["", ...offers].flatMap((offer) =>
    amounts.flatMap((units) =>
      amounts.flatMap((first) =>
        amounts.map((second) => [offer, units, first, second]),
      ),
    ),
  );
  const drafts = [
    ...rows.map((row) => [row]),
    ...rows.flatMap((one) => rows.map((two) => [one, two])),
  ];
  // The rules, stated apart from the code under test.
  const sum = (amounts: (string | undefined)[]) =>
    amounts.reduce((total, amount) => total + Number(amount), 0);
  const allowed = (draft: string[][]) =>
    draft.every(
      ([offer, units, ...jobs]) =>
        offer && Number(units) > 0 && sum(jobs) <= Number(units),
    ) &&
    new Set(draft.map(([offer]) => offer)).size === draft.length &&
    sum(draft.map(([, units]) => units)) <= remaining &&
    limits.every(
      (limit, job) => sum(draft.map((row) => row[2 + job])) <= limit,
    );
  const start = (draft: string[][], end: number) =>
    JSON.stringify([draft.length, draft.flat().slice(0, end)]);
  const starts = new Set(
    drafts
      .filter(allowed)
      .flatMap((draft) =>
        [...draft.flat(), ""].map((_, end) => start(draft, end)),
      ),
  );
  const wrong = drafts.filter((draft) => {
    const result = groupAllocationDraft(
      [source],
      {
        // Typed last job first: the form order decides, not the typing order.
        request: draft.map(
          ([offer = "", units = "", first = "", second = ""]) => ({
            offer,
            units,
            jobs: { "job-1": second, "job-0": first },
          }),
        ),
      },
      vendors,
    );
    if ("orders" in result) return !allowed(draft);
    const at = result.row * fields.length + fields.indexOf(result.field);
    return (
      allowed(draft) ||
      !starts.has(start(draft, at)) ||
      starts.has(start(draft, at + 1))
    );
  });
  assert.deepEqual(wrong.slice(0, 5), []);
});

test("purchase queue detail formats single-line units and multi-line summaries", () => {
  assert.equal(
    purchaseQueueDetail({ partName: "6205 Bearing", quantity: 10, unit: "ea" }),
    "6205 Bearing · 10 ea",
  );
  assert.equal(
    purchaseQueueDetail({
      partName: "6205 Bearing",
      quantity: 10,
      unit: "ea",
      lineCount: 3,
    }),
    "6205 Bearing + 2 more",
  );
  assert.equal(
    purchaseQueueDetail({ partName: "6205 Bearing", quantity: 10 }),
    "6205 Bearing · 10",
  );
});

test("an amendment names the units it changed, not what later ones did", () => {
  const amendment = (
    id: string,
    units: number,
    status: PurchaseHeldAmendment["status"],
    decided_at: string | null,
  ): PurchaseHeldAmendment => ({
    id,
    operation_id: `propose-${id}`,
    acceptance_operation_id: null,
    version: 1,
    status,
    units,
    created_at: "2026-12-10T12:00:00.000Z",
    created_by: "person-1",
    decided_at,
    decided_by: null,
    accepted_by: null,
    order_total_minor: "12000",
    request_total_minor: "12000",
  });
  const accepted = (
    amendment_id: string,
    units: number,
    received_at: string,
  ) => ({
    id: `receipt-${amendment_id}`,
    operation_id: `accept-${amendment_id}`,
    received_at,
    accepted: units,
    damaged: 0,
    held: 0,
    due: 0,
    held_acceptance: { amendment_id, actor: "Sam" },
  });
  const summary = (
    units: number,
    row: PurchaseHeldAmendment,
    history: PurchaseReceiptEntry[],
  ) =>
    purchaseExceptionCopy.amendmentSummary(
      { part_unit: "ea", terms: { stock_units: units } },
      row,
      history,
    );
  const day = (at: string) => new Date(at).toLocaleDateString();

  const pending = amendment("am-0", 2, "pending", null);
  assert.equal(
    summary(10, pending, []),
    `10 → 12 ea · ${purchaseExceptionCopy.amendmentStatus("pending")} · ${day(pending.created_at)}`,
  );

  // 10 ordered; 2 more accepted, then 4 refused, then 3 more accepted.
  const history = [
    accepted("am-3", 3, "2026-12-18T12:00:00.000Z"),
    accepted("am-1", 2, "2026-12-12T12:00:00.000Z"),
  ];
  const status = purchaseExceptionCopy.amendmentStatus;
  assert.equal(
    summary(
      15,
      amendment("am-1", 2, "accepted", "2026-12-11T12:00:00.000Z"),
      history,
    ),
    `10 → 12 ea · ${status("accepted")} · ${day("2026-12-12T12:00:00.000Z")}`,
  );
  assert.equal(
    summary(
      15,
      amendment("am-2", 4, "rejected", "2026-12-14T12:00:00.000Z"),
      history,
    ),
    `12 → 16 ea · ${status("rejected")} · ${day("2026-12-14T12:00:00.000Z")}`,
  );
  assert.equal(
    summary(
      15,
      amendment("am-3", 3, "accepted", "2026-12-17T12:00:00.000Z"),
      history,
    ),
    `12 → 15 ea · ${status("accepted")} · ${day("2026-12-18T12:00:00.000Z")}`,
  );
});
