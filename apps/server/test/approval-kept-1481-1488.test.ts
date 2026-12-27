import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import type { Change } from "@hum/sync";
import {
  activity,
  approve,
  good,
  item,
  latest,
  pushed,
  reassign,
} from "./approval-calls.ts";
import {
  byApi,
  byMcp,
  confirm,
  GRANT,
  program,
  proposed,
  START,
} from "./approval-doors.ts";
import {
  approvalOf,
  cost,
  edit,
  h,
  history,
  id,
  make,
  NAMES,
  pastUndo,
  rule,
  schedule,
  statusOf,
} from "./approval-harness.ts";
import {
  approvalEvents,
  dispatch,
  kindsOn,
  later,
  phoneOf,
  pushes,
  sendMails,
  settle,
  setUpMail,
} from "./approval-post.ts";

// Where what asks again (#1491) and what an agent moves (#1481) meet the
// notices (#1488): one notice for each new ask, and none for one that is
// kept. Nothing is sent; the names are invented.

const WAITS = "approval_waiting";
const FIRST =
  "Started before approval. It’s emergency work, so it didn’t wait for you.";

/** Waits with the Technician, whom an Admin handed it to, asked again once. */
async function handedOver() {
  await rule("Safety work", { work_type: "safety" });
  await rule("Costly jobs", {
    cost_over: 2500,
    backup_person_id: id("Supervisor"),
  });
  const order = await make();
  await cost(order, 3000);
  await good(approve("Manager", order));
  await cost(order, 2400);
  await cost(order, 4850);
  await good(reassign("Admin", order, id("Technician")));
  return order;
}
const rowsOn = async (order: string) =>
  (
    await h.pool.query(
      `SELECT to_jsonb(a) AS row FROM work_order_approval a
       WHERE work_order_id = $1 ORDER BY asked_order`,
      [order],
    )
  ).rows;
const noticesOn = async (order: string) =>
  (
    await h.pool.query(
      `SELECT to_jsonb(n) - 'updated_at' AS row, (SELECT count(*) FROM notification_item i
          WHERE i.notification_id = n.id) AS items
       FROM notification n WHERE record_id = $1 AND kind LIKE 'approval%' ORDER BY id`,
      [order],
    )
  ).rows;

const phoneEdit = (over: Partial<Change>) =>
  pushed("Planner", { op: "update", base: {}, ...over });
const versions = async (order: string, fields: string[]) => {
  const { rows } = await h.pool.query<{ kept: Record<string, number> }>(
    "SELECT field_versions AS kept FROM work_order WHERE id = $1",
    [order],
  );
  return Object.fromEntries(fields.map((f) => [f, rows[0]?.kept[f] ?? 1]));
};
/** Edits that cross no rule: small ones, and a cost still over the same limit. */
const MINOR: Record<string, (order: string) => Promise<unknown>> = {
  "in the web app": async (order) => {
    await edit(order, { title: "Refit press seal" });
    await edit(order, { description: "Drain it first", estimated_hours: 3 });
    await cost(order, 5200);
    await cost(order, 2600);
  },
  "from a phone": async (order) => {
    const edits: Record<string, string | number>[] = [
      { title: "Refit press seal" },
      { description: "Drain it first" },
      { estimated_cost: 5200 },
    ];
    for (const fields of edits) {
      const [outcome] = await phoneEdit({
        record_id: order,
        fields,
        base: await versions(order, Object.keys(fields)),
      });
      assert.equal(outcome, "applied");
    }
  },
};
for (const [how, change] of Object.entries(MINOR))
  it(`keeps a reassigned approval whole through edits ${how} that cross no rule, and tells nobody`, async () => {
    await setUpMail();
    await phoneOf("Technician", "Technician");
    await phoneOf("Supervisor", "Supervisor");
    const order = await handedOver();
    await dispatch();
    await settle();
    const facts = async () => {
      const { waits_for, matched } = await item(order, "Technician");
      return { waits_for, matched };
    };
    const was = {
      rows: await rowsOn(order),
      facts: await facts(),
      events: await kindsOn(order),
      notices: await noticesOn(order),
    };
    const sent = JSON.stringify(was.facts);
    assert.ok(sent.includes(NAMES.Technician), sent);
    const { rows: kept } = await h.pool.query(
      `SELECT approver_person_id, backup_person_id FROM work_order_approval
       WHERE work_order_id = $1 AND state = 'waiting'`,
      [order],
    );
    assert.deepEqual(kept, [
      {
        approver_person_id: id("Technician"),
        backup_person_id: id("Supervisor"),
      },
    ]);
    assert.ok(JSON.stringify(was.rows).includes('"asked_again"'));

    await change(order);
    assert.deepEqual(await pushes(), []);
    assert.deepEqual(await sendMails(), []);
    assert.deepEqual(
      {
        rows: await rowsOn(order),
        facts: await facts(),
        events: await kindsOn(order),
        notices: await noticesOn(order),
      },
      was,
    );

    // One that crosses a rule still asks again, says why, and tells once.
    await later();
    await edit(order, { work_type: "safety" });
    assert.deepEqual(await kindsOn(order), [...was.events, WAITS]);
    assert.equal((await history(order)).at(-1), "Safety work waiting");
    const now = JSON.stringify(await item(order, "Manager"));
    assert.ok(now.includes('"asked_again"'), now);
    assert.ok(
      (await activity(order)).some((entry) =>
        JSON.stringify(entry).includes("Asked again because"),
      ),
    );
  });

it("asks once for a phone's edit sent twice, and never for a status an agent moves", async () => {
  await rule("Safety work", { work_type: "safety" });
  const order = await make();
  const change = {
    change_id: randomUUID(),
    record_id: order,
    op: "update",
    fields: { work_type: "safety" },
    base: { work_type: 1 },
  } as const;
  assert.deepEqual(
    [await pushed("Planner", change), await pushed("Planner", change)].map(
      (receipt) => receipt[0],
    ),
    ["applied", "applied"],
  );
  assert.deepEqual(await kindsOn(order), [WAITS]);

  const by = await program(["Planner", "Supervisor"], GRANT);
  const { id: approval } = await latest(order);
  const steps = { kind: "plan", from: "to_plan" };
  assert.equal((await byApi(by, order, steps)).status, 200);
  assert.equal(await statusOf(order), "planned");
  assert.deepEqual(await kindsOn(order), [WAITS]);
  assert.equal((await latest(order)).id, approval);
});

it("tells the approver once that a program started emergency work, and never says it asked", async () => {
  await phoneOf("Manager", "Manager");
  await phoneOf("Supervisor", "Supervisor");
  await rule("Big jobs");
  for (const door of ["key", "tool", "confirmed"] as const) {
    const order = await make({ urgency: "emergency" });
    await schedule(order);
    await settle();
    const by = await program(
      ["Planner", "Supervisor"],
      ...(door === "confirmed" ? [] : [GRANT]),
    );
    const sent =
      door === "tool" ? byMcp(by, order, START) : byApi(by, order, START);
    if (door === "confirmed") {
      const { status, body } = await confirm(
        await proposed(sent),
        "Technician",
      );
      assert.equal(status, 200, JSON.stringify(body));
      await pastUndo();
    } else assert.equal((await sent).status, 200);
    assert.equal(await statusOf(order), "in_progress", door);
    assert.equal((await approvalOf(order))?.started_before, true, door);
    assert.deepEqual(await kindsOn(order), [WAITS, "approval_started_first"]);
    const [, started] = await approvalEvents(order);
    assert.equal(
      started?.actor_person_id,
      door === "confirmed" ? id("Technician") : by.id,
    );
    const texts = await pushes();
    // The approver and the backup, as when a person starts it.
    assert.deepEqual(
      texts,
      [`Manager: ${FIRST}`, `Supervisor: ${FIRST}`],
      door,
    );
    assert.deepEqual(await pushes(), []);
  }
});
