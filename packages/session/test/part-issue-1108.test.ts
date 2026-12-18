import assert from "node:assert/strict";
import { test } from "node:test";
import { closeOutMissing } from "../src/close-out.ts";
import {
  chargedAfterReturn,
  issuesFromMovements,
  type PartMovement,
  parsePartIssueList,
  partIssueInput,
  partReturnInput,
  stockDifference,
  stockQuantity,
} from "../src/part-issue.ts";
import type { PartBinView } from "../src/parts.ts";

const placement: PartBinView = {
  id: "placement",
  bin_id: "bin",
  bin_name: "B2",
  storeroom_id: "store",
  storeroom_name: "North store",
  on_hand: 0,
  reserved: 0,
  available: 0,
  on_order: 0,
};

const original: PartMovement = {
  id: "issue",
  site_id: "site",
  part_id: "seal",
  part_bin_id: placement.id,
  quantity: 2,
  work_order_id: "job",
  checkpoint_id: "checkpoint",
  asset_id: "pump",
  location_id: "hall",
  cost_centre: null,
  reason: null,
  unit_cost: "2.1250",
  amount: "4.2500",
  currency: "USD",
  no_cost: false,
  made_at: "2026-12-08T09:00:00.000Z",
  created_at: "2026-12-08T10:00:00.000Z",
  created_by: "technician",
  pending: false,
  issue_id: null,
};

test("issues a fractional stock quantity from zero to the selected checkpoint", () => {
  assert.deepEqual(
    partIssueInput("move", placement, " 1.125 ", {
      work_order_id: "job",
      checkpoint_id: "checkpoint",
    }),
    {
      id: "move",
      part_bin_id: "placement",
      quantity: 1.125,
      work_order_id: "job",
      checkpoint_id: "checkpoint",
      seen_on_hand: 0,
    },
  );
  assert.equal(stockDifference(0, 1.125), -1.125);
  for (const text of ["", "0", "-1", "1.0001", "2e3", "100000000000"])
    assert.equal(stockQuantity(text), null);
  assert.equal(
    partIssueInput("move", placement, "1", { asset_id: "pump", reason: " " }),
    null,
  );
  const centre = partIssueInput("move", placement, "1", {
    cost_centre: " Pumps ",
    reason: " Lube ",
  });
  assert.ok(centre && "reason" in centre);
  assert.equal(centre.reason, "Lube");
});

test("joins returns once to the original issue and limits the next credit", () => {
  const first = {
    ...original,
    id: "return",
    issue_id: "issue",
    quantity: 0.75,
    amount: "1.5938",
  };
  const [issue] = issuesFromMovements(
    [first, original, { ...original, id: "other", work_order_id: "other" }],
    { work_order_id: "job" },
  );
  assert.ok(issue);
  assert.equal(issue.remaining_quantity, 1.25);
  assert.equal(issue.amount, "4.2500");
  assert.equal(partReturnInput("next", issue, "1.251"), null);
  assert.deepEqual(partReturnInput("next", issue, "0.25"), {
    id: "next",
    quantity: 0.25,
    seen_returned: 0.75,
  });
  assert.equal(chargedAfterReturn(issue, 1), 2.125);
  assert.equal(chargedAfterReturn({ ...issue, no_cost: true }, 1), 0);
});

test("reads the reconciled close-out while preserving historical typed data", () => {
  const wire = {
    issues: [
      { ...original, returned_quantity: 0.75, remaining_quantity: 1.25 },
    ],
    closeout_parts: {
      catalogue_parts: [
        {
          part_id: "seal",
          name: "Seal",
          code: "PRT-8",
          asset_id: "pump",
          issued: 2,
          returned: 0.75,
          quantity: 1.25,
        },
      ],
      typed_unmatched: [{ name: "Blue cloth", quantity: 2 }],
    },
  };
  const answer = parsePartIssueList(wire, "site", { work_order_id: "job" });
  assert.equal(answer.closeout?.catalogue[0]?.quantity, 1.25);
  assert.deepEqual(answer.closeout?.typed, [
    { name: "Blue cloth", quantity: 2 },
  ]);
  assert.throws(
    () => parsePartIssueList(wire, "other", { work_order_id: "job" }),
    /part_site/,
  );
  assert.throws(
    () => parsePartIssueList(wire, "site", { work_order_id: "other" }),
    /part_scope/,
  );

  const typed = {
    parts_used: null,
    problem: null,
    cause: null,
    remedy: null,
    note: null,
  };
  const without = closeOutMissing({
    closeOut: typed,
    rule: { required: ["parts"], close_automatically: false },
    workedMs: 0,
  });
  const withIssue = closeOutMissing({
    closeOut: typed,
    rule: { required: ["parts"], close_automatically: false },
    workedMs: 0,
    catalogueParts: true,
  });
  assert.deepEqual(without.complete.missing, ["parts"]);
  assert.deepEqual(withIssue.complete.missing, []);
  assert.equal(typed.parts_used, null);
});
