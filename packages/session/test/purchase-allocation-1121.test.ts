import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allocationApprovalText,
  allocationBalanceText,
  allocationRowText,
  type PartVendorSummary,
  parseAllocationPreview,
} from "../src/index.ts";

test("Remaining is the saved balance less the units in the draft", () => {
  const text = (saved: number | undefined, ...units: string[]) =>
    allocationBalanceText(
      saved === undefined ? {} : { allocation_remaining: saved },
      units.map((units) => ({ offer: "", units, jobs: {} })),
    );
  assert.equal(text(8, ""), "Assigned 0 · Remaining 8");
  assert.equal(text(8, "4"), "Assigned 4 · Remaining 4");
  assert.equal(text(8, "4", "4"), "Assigned 8 · Remaining 0");
  // A partly ordered request starts from what is left, not from the request.
  assert.equal(text(6, "4"), "Assigned 4 · Remaining 2");
  assert.equal(text(8, "12"), "Assigned 12 · Remaining 0");
  // Only whole units can be ordered, so nothing else moves the balance.
  for (const units of ["-3", "2.5", "1e1", "four"])
    assert.equal(text(8, units), "Assigned 0 · Remaining 8");
  assert.equal(text(undefined, ""), "Assigned 0 · Remaining 0");
});

const offer = (
  id: string,
  more: Partial<PartVendorSummary> = {},
): PartVendorSummary => ({
  id,
  site_id: "site-1",
  part_id: "part-1",
  vendor_id: `vendor-${id}`,
  vendor_name: id,
  vendor_scope: "local",
  vendor_site_id: "site-1",
  vendor_part_number: null,
  is_preferred: false,
  pack_size: 5,
  pack_unit: null,
  whole_pack_only: true,
  currency: "USD",
  last_price: "12.00",
  unit_price: "2.40",
  unit_price_exact: true,
  lead_time_days: 3,
  expected_arrival_date: "2026-12-23",
  ...more,
});
const row = (offer: string, units: string) => ({ offer, units, jobs: {} });

test("each vendor row shows its packs, stock units, expected date and cost", () => {
  const offers = [
    offer("packed"),
    offer("loose", {
      whole_pack_only: false,
      pack_size: 1,
      expected_arrival_date: null,
    }),
  ];
  const packed = row("packed", "8");
  const loose = row("loose", "1");
  const text = (shown: typeof packed, direct = false) =>
    allocationRowText(shown, [packed, loose], offers, direct);
  assert.deepEqual(text(packed), [
    "Packs 2 · Stock units 10",
    "Expected arrival 2026-12-23 · Total 24.00 USD",
  ]);
  assert.deepEqual(text(loose, true), [
    "Packs Unavailable · Units 1",
    "Expected arrival – · Total 12.00 USD",
  ]);
  for (const units of ["", "0", "2.5", "four"])
    assert.deepEqual(text(row("packed", units)), [
      "Expected arrival 2026-12-23",
    ]);
  assert.deepEqual(text(row("", "8")), []);
});

test("one vendor across several requests also shows the whole order's cost", () => {
  const offers = [
    offer("belt"),
    offer("seal", { vendor_id: "vendor-belt", part_id: "part-2" }),
    offer("other"),
  ];
  const draft = [row("belt", "5"), row("seal", "10"), row("other", "5")];
  const cost = (at: number) =>
    allocationRowText(draft[at] ?? row("", ""), draft, offers, false)[1];
  assert.equal(
    cost(0),
    "Expected arrival 2026-12-23 · Total 12.00 USD · Order total 36.00 USD",
  );
  assert.equal(
    cost(1),
    "Expected arrival 2026-12-23 · Total 24.00 USD · Order total 36.00 USD",
  );
  assert.equal(cost(2), "Expected arrival 2026-12-23 · Total 12.00 USD");
});

test("an order that needs a fresh approval says why beside its status", () => {
  assert.equal(
    allocationApprovalText({
      status: "pending",
      approval_reasons: ["cost", "vendor"],
    }),
    "Pending · Fresh approval required · Vendor added or changed · Higher cost",
  );
  assert.equal(
    allocationApprovalText({ status: "approved", approval_reasons: [] }),
    "Approved",
  );
  const answer = (approval_reasons?: unknown) =>
    parseAllocationPreview({
      token: "token",
      preview: [
        {
          vendor_id: "vendor",
          status: "pending",
          total_minor: "5200",
          currency: "USD",
          lines: [],
          ...(approval_reasons !== undefined && { approval_reasons }),
        },
      ],
    }).preview.map(allocationApprovalText);
  assert.deepEqual(answer(), ["Pending"]);
  assert.deepEqual(answer(["later"]), ["Pending"]);
  assert.deepEqual(answer(["limit"]), [
    "Pending · Fresh approval required · Above the earlier approver’s limit",
  ]);
  assert.throws(() => answer("limit"), /invalid_allocation_preview/);
});
