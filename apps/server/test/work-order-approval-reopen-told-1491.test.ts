import assert from "node:assert/strict";
import { it } from "node:test";
import { askForApproval, ruledWorkOf } from "../src/work-order-approvals.ts";
import {
  approvalsOn,
  approve,
  begin,
  FINE,
  good,
  item,
  orderAs,
  queue,
  said,
} from "./approval-calls.ts";
import {
  cost,
  edit,
  id,
  line,
  make,
  press,
  rule,
  schedule,
  shelf,
  store,
  writeAs,
} from "./approval-harness.ts";
import { pushes, settle } from "./approval-post.ts";

// What a reopened approval sends, and an asset or location a rule covers
// (#1491; Approval rules 5, 9 and 13). Invented people and places.

const SAFETY = { work_type: "safety" };
const HELD = [409, "work_order_waiting_approval"] as const;
const WAITS = "Waiting for your approval. Asked by Priya Sample.";

for (const soon of [true, false])
  it(`asks the approver and the backup again ${soon ? "in the Inbox alone within 2 minutes of the first push" : "with one push each"}`, async () => {
    await rule("Safety work", SAFETY);
    await rule("Big jobs", { cost_over: 2500 });
    const order = await make();
    await cost(order, 3000);
    const both = [`Manager: ${WAITS}`, `Supervisor: ${WAITS}`];
    assert.deepEqual(await pushes(), both);
    if (!soon) await settle();
    const counts = async () => [
      (await queue("Manager")).count,
      (await queue("Supervisor")).count,
    ];
    await good(approve("Manager", order));
    assert.deepEqual(await pushes(), []);
    assert.deepEqual(await counts(), [0, 0]);

    await cost(order, 3100);
    assert.deepEqual(await pushes(), [], "no rule was crossed");
    assert.deepEqual(await counts(), [0, 0]);
    await edit(order, SAFETY);
    await edit(order, SAFETY);
    // Notifications rule 6: more on one record within 2 minutes joins the first.
    assert.deepEqual(await pushes(), soon ? [] : both);
    assert.deepEqual(await counts(), [1, 1]);
    await cost(order, 3200);
    assert.deepEqual(await pushes(), [], "it waits already");
    assert.deepEqual(await counts(), [1, 1]);
  });

/**
 * The database fixes a work order's place (`work_order_place_fixed`), so no
 * edit moves one yet. This asks as an edit that brought it here from `before`.
 */
const cameFrom = (order: string, before: object) =>
  writeAs(id("Planner"), async (tx) => {
    const { rows } = await tx.client.query(
      "SELECT * FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
      [order],
    );
    await askForApproval(tx, order, ruledWorkOf({ ...rows[0], ...before }));
  });

const PLACES = {
  asset: () => ({ rule: { asset_id: press }, before: { asset_id: shelf } }),
  location: () => ({
    rule: { location_id: line },
    before: { location_id: store },
  }),
};
for (const [fact, places] of Object.entries(PLACES))
  for (const started of [false, true])
    it(`reopens ${started ? "started" : "unstarted"} work whose ${fact} changes to one a rule covers`, async () => {
      const { rule: covers, before } = places();
      await rule("Big jobs", { cost_over: 2500 });
      const order = await make();
      await cost(order, 3000);
      await schedule(order);
      await good(approve("Manager", order));
      if (started) await good(begin("Technician", order));
      await cameFrom(order, before);
      assert.deepEqual(await approvalsOn(order), ["approved"], "no rule on it");

      await rule("Press line work", covers);
      await cameFrom(order, {});
      assert.deepEqual(await approvalsOn(order), ["approved"], "it was here");
      await cameFrom(order, before);
      assert.deepEqual(await approvalsOn(order), ["approved", "waiting"]);
      const { approval, status } = await orderAs("Planner", order);
      assert.ok(approval?.state === "waiting");
      assert.equal(approval.started_before, started);
      assert.deepEqual(Object.keys(approval.asked_again ?? {}), [fact]);
      const [earlier] = (await item(order)).history;
      assert.deepEqual(
        [earlier?.decision, earlier?.rule.name, earlier?.estimated_cost],
        ["approved", "Big jobs", 3000],
      );
      if (started) assert.equal(status, "in_progress");
      else {
        assert.deepEqual(await said(begin("Technician", order)), HELD);
        await good(approve("Supervisor", order));
        assert.deepEqual(await said(begin("Technician", order)), FINE);
      }
    });
