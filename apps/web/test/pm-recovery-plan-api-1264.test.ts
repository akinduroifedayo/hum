import assert from "node:assert/strict";
import { it } from "node:test";
import { createPmRecoveryPlanApi } from "../src/pm-recovery-plan-api.ts";

const request = {
  work_order_ids: ["a"],
  change: { kind: "edit", crew_id: null },
} as const;
const asking = { ...request, work_order_ids: [...request.work_order_ids] };
const confirm = {
  orders: [{ work_order_id: "a", version: 1 }],
  change: request.change,
  reason: null,
};
const answers = (status: number, body: unknown) =>
  createPmRecoveryPlanApi("s1", async () => Response.json(body, { status }));

it("keeps a refused save's fresh review, and calls no answer unreachable (#1264)", async () => {
  const review = { rows: [], loads: [] };
  const refusal = { error: "recovery_changed", stale: ["a"], review };
  assert.deepEqual(await answers(409, refusal).confirm(confirm), {
    kind: "refused",
    refusal,
  });
  const lost = answers(403, { error: "role_refused" });
  assert.deepEqual(await lost.review(asking), {
    kind: "refused",
    refusal: { error: "role_refused", stale: [], review: null },
  });
  assert.deepEqual(await answers(200, { saved: 1 }).confirm(confirm), {
    kind: "ok",
    value: { saved: 1 },
  });
  const down = createPmRecoveryPlanApi("s1", async () => {
    throw new TypeError("no connection");
  });
  assert.deepEqual(await down.confirm(confirm), { kind: "unreachable" });
});
