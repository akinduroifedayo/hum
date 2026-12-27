import assert from "node:assert/strict";
import { it } from "node:test";
import { AUTOMATIC_READ_HEADER, approvalPaths } from "@hum/session";
import {
  ask,
  good,
  latest,
  peopleTold,
  reject,
  someone,
  startByPhone,
} from "./approval-calls.ts";
import { edit, make, rule, schedule, site } from "./approval-harness.ts";

// A screen left alone reads work orders and approvals again by itself. That
// tells nobody of a rejection, so a start made with no signal still stands;
// the same read by a person does (#1488, Approval rule 7).

const TIMER = { [AUTOMATIC_READ_HEADER]: "1" };
const KNOWN = ["refused", "work_order_approval_rejected"];
const STANDS = ["applied", null];

/** Scheduled work of `person`'s, rejected by the Manager. */
async function rejected() {
  const { person } = await reader();
  await rule("Big jobs", { backup_person_id: person });
  const order = await make();
  await schedule(order);
  await edit(order, { lead_id: person });
  await good(reject("Manager", order));
  return { order, approval: (await latest(order)).id };
}
const READS: Record<
  string,
  (at: Awaited<ReturnType<typeof rejected>>) => string
> = {
  "the work order list": () => `/api/sites/${site}/work-orders`,
  "a work order": ({ order }) => `/api/work-orders/${order}`,
  "an approval": ({ approval }) => approvalPaths.item(approval),
};

let toni: ReturnType<typeof someone> | undefined;
/** One reader for the file: the harness has a site only once a test runs. */
const reader = () =>
  (toni ??= someone("Toni Passive", "Technician", "Supervisor"));

for (const [what, pathOf] of Object.entries(READS))
  it(`tells nobody by a timer's read of ${what}, and tells by a person's`, async () => {
    const { person, by } = await reader();
    for (const mine of [false, true]) {
      const work = await rejected();
      const path = pathOf(work);
      const { body } = await good(ask({ ...by, ...TIMER }, "GET", path));
      assert.ok(
        JSON.stringify(body).includes("Too dear this month"),
        "the timer's answer says it all the same",
      );
      if (mine) await good(ask(by, "GET", path));
      assert.equal((await peopleTold(work.approval)).includes(person), mine);
      assert.deepEqual(
        await startByPhone(by, work.order),
        mine ? KNOWN : STANDS,
      );
    }
  });
