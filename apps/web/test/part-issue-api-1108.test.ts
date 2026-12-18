import assert from "node:assert/strict";
import { test } from "node:test";
import { createPartIssueApi } from "../src/parts/part-issue-api.ts";

test("posts the same issue intent on retry and sends a return against its original", async () => {
  const requests: { path: string; init?: RequestInit }[] = [];
  const api = createPartIssueApi(async (path, init) => {
    requests.push({ path: String(path), init });
    return Response.json({ error: "part_balance_changed" }, { status: 409 });
  });
  const input = {
    id: "stable-id",
    work_order_id: "job",
    checkpoint_id: "stop",
    part_bin_id: "placement",
    quantity: 1,
    seen_on_hand: 0,
  };
  assert.deepEqual(await api.issue("site", input), {
    ok: false,
    error: { error: "part_balance_changed" },
  });
  await api.issue("site", input);
  await api.return("site", "original", {
    id: "credit",
    quantity: 0.75,
    seen_returned: 0,
  });
  assert.deepEqual(
    requests.map(({ path }) => path),
    [
      "/api/sites/site/part-issues",
      "/api/sites/site/part-issues",
      "/api/sites/site/part-issues/original/returns",
    ],
  );
  assert.equal(requests[0]?.init?.body, JSON.stringify(input));
  assert.equal(requests[1]?.init?.body, requests[0]?.init?.body);
  assert.equal(
    requests[2]?.init?.body,
    JSON.stringify({ id: "credit", quantity: 0.75, seen_returned: 0 }),
  );
});

test("reads only the parts total for the selected asset tree", async () => {
  const api = createPartIssueApi(async (path) => {
    assert.equal(path, "/api/sites/site/part-costs?asset_id=pump");
    return Response.json({
      currency: "USD",
      parts_cost: "4.2500",
      labour_cost: "100.0000",
    });
  });
  assert.deepEqual(await api.cost("site", { asset_id: "pump" }), {
    ok: true,
    value: { currency: "USD", parts_cost: "4.2500" },
  });
});

test("reads a no-cost return's original credit and separate variance", async () => {
  const original = {
    id: "issue",
    site_id: "site",
    part_id: "part",
    part_bin_id: "bin",
    quantity: 1,
    work_order_id: "job",
    checkpoint_id: null,
    asset_id: null,
    location_id: "hall",
    cost_centre: null,
    reason: null,
    pending: false,
    created_by: "tech",
    made_at: "2026-12-04T09:00:00Z",
    created_at: "2026-12-04T09:00:00Z",
    currency: "USD",
    no_cost: true,
    amount: "0.0000",
    unit_cost: "0.0000",
    issue_id: null,
    remaining_quantity: 0,
    returned_quantity: 1,
  };
  const api = createPartIssueApi(async (path) => {
    assert.equal(path, "/api/sites/site/part-issues/issue");
    return Response.json({
      issue: original,
      returns: [
        {
          ...original,
          id: "returned",
          issue_id: "issue",
          amount: "0.0000",
          variance: "-2.5000",
          receipt_unit_cost: "2.5000",
        },
      ],
    });
  });
  const answer = await api.detail("site", original.id);
  assert.ok(answer.ok);
  assert.equal(answer.value.returns[0]?.amount, "0.0000");
  assert.equal(answer.value.returns[0]?.variance, "-2.5000");
  assert.equal(answer.value.returns[0]?.receipt_unit_cost, "2.5000");
});
