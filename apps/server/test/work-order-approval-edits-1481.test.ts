import assert from "node:assert/strict";
import { it } from "node:test";
import { setAuditContext } from "@hum/db";
import { parseAgentProposalDetail } from "@hum/session";
import {
  type ApprovalEditCase,
  approvalEditCases,
  ruleName,
} from "../../../packages/session/test/approval-edit-cases.ts";
import { applyWorkOrderUpdate, insertWorkOrder } from "../src/work-orders.ts";
import {
  agent,
  at,
  byKey,
  call,
  cost,
  detailOf,
  edit,
  guestOn,
  h,
  history,
  id,
  line,
  listAt,
  make,
  move,
  ok,
  pastUndo,
  press,
  push,
  rowOf,
  rule,
  ruleOf,
  rules,
  schedule,
  send,
  site,
  start,
  statusOf,
  textAt,
  writeAs,
} from "./approval-harness.ts";

// Which edits ask (Approval rules 1, 3, 4 and 9; #1481): any change to what
// the rules read of work nobody decided on, and only a crossing for imported
// work or work that waits already. Invented data.

const imports = <T>(fn: Parameters<typeof writeAs<T>>[1]) =>
  writeAs<T>(id("Planner"), async (tx) => {
    await setAuditContext(tx, { source: "import" });
    return fn(tx);
  });

/** An open work order an import brings, with the cost its file had. */
const bring = (work_type: "corrective" | "safety", estimated_cost?: number) =>
  imports(async (tx) => {
    const { id: order } = await insertWorkOrder(tx, id("Planner"), site, {
      asset_id: press,
      location_id: line,
      title: "Imported job",
      work_type,
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
    if (estimated_cost !== undefined)
      await applyWorkOrderUpdate(tx, id("Planner"), order, { estimated_cost });
    return order;
  });

const read = (order: string) =>
  ok(call("Planner", "GET", `/api/work-orders/${order}`));

/** How a Planner's edit reaches Hum: from the web, or from a phone. */
const WAYS = {
  web: async (order: string, changes: ApprovalEditCase["edit"]) => {
    await edit(order, changes);
  },
  phone: async (order: string, changes: ApprovalEditCase["edit"]) => {
    const { rows } = await h.pool.query<{ seen: Record<string, number> }>(
      "SELECT field_versions AS seen FROM work_order WHERE id = $1",
      [order],
    );
    const base = Object.fromEntries(
      Object.keys(changes).map((field) => [field, rows[0]?.seen[field] ?? 0]),
    );
    const receipt = await push(
      { op: "update", record_id: order, fields: changes, base },
      "Planner",
    );
    assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  },
};

for (const [way, save] of Object.entries(WAYS))
  for (const { name, ...row } of approvalEditCases)
    it(`${row.asks === null ? "asks nobody" : "asks"} from the ${way}: ${name}`, async () => {
      const setUp = async () => {
        for (const [index, one] of row.rules.entries()) {
          const made = await rule(ruleName(one), one);
          if (row.off?.includes(index))
            await rules("PATCH", `/${made}`, { enabled: false });
        }
      };
      const { work_type, estimated_cost } = row.before;
      const raise = async () => {
        assert.ok(work_type === "corrective" || work_type === "safety");
        if (row.origin === "imported")
          return bring(work_type, estimated_cost ?? undefined);
        const order = await make({ work_type });
        await cost(order, estimated_cost);
        return order;
      };
      if (row.waits) await setUp();
      const order = await raise();
      if (!row.waits) await setUp();
      const was = row.waits ? [`${row.waits} waiting`] : [];
      assert.deepEqual(await history(order), was, "before the edit");
      assert.equal(at(await read(order), "approval_asks_on"), row.asks_on);

      await save(order, row.edit);
      assert.deepEqual(
        await history(order),
        row.asks === null
          ? was
          : [
              ...(row.waits ? [`${row.waits} ended replaced`] : []),
              `${row.asks} waiting`,
            ],
      );
      assert.equal(
        at(await read(order), "approval_asks_on"),
        row.asks === null ? row.asks_on : "crossing",
      );
    });

it("asks nobody when a rule is saved, switched on or moved", async () => {
  const order = await make({ work_type: "safety" });
  await cost(order, 3000);
  const big = await rule("Big jobs", { cost_over: 2500 });
  const safety = await rule("Safety work", { work_type: "safety" });
  await rules("PATCH", `/${big}`, { enabled: false });
  await rules("PATCH", `/${big}`, { enabled: true });
  const { rules: saved } = await rules("GET");
  await rules("PUT", `/${big}`, {
    name: "Big jobs",
    work_type: null,
    cost_over: 2000,
    location_id: null,
    asset_id: null,
    approver_person_id: id("Manager"),
    approver_role: null,
    backup_person_id: id("Supervisor"),
    forbid_own_request: false,
    version: saved.find((one) => one.id === big)?.version,
  });
  await rules("PUT", "/order", { from: [big, safety], to: [safety, big] });
  await rules("PATCH", "", { on: false });
  await rules("PATCH", "", { on: true });
  assert.deepEqual(await history(order), []);
  // Only the next edit asks, and it asks the rule that is first by then.
  await cost(order, 3100);
  assert.deepEqual(await history(order), ["Safety work waiting"]);
});

it("asks again after a rule or the site was off, at the next change to what rules read", async () => {
  const ends: Record<string, (big: string) => Promise<unknown>> = {
    rule_off: async (big) => {
      await rules("PATCH", `/${big}`, { enabled: false });
      await rules("PATCH", `/${big}`, { enabled: true });
    },
    site_off: async () => {
      await rules("PATCH", "", { on: false });
      await rules("PATCH", "", { on: true });
    },
    rule_removed: async (big) => {
      await rules("DELETE", `/${big}`);
      await rule("Big jobs", { cost_over: 2500 });
    },
  };
  for (const [cause, offAndOn] of Object.entries(ends)) {
    const big = await rule("Big jobs", { cost_over: 2500 });
    const order = await make();
    await cost(order, 7200);
    await offAndOn(big);
    await edit(order, { title: "Replace the seal, both sides" });
    const ended = `Big jobs ended ${cause}`;
    assert.deepEqual(await history(order), [ended]);
    await cost(order, 7300);
    assert.deepEqual(await history(order), [ended, "Big jobs waiting"]);
    for (const { id: old } of (await rules("GET")).rules)
      await rules("DELETE", `/${old}`);
  }
});

it("asks about imported work only when an edit really crosses, down and back too", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const order = await bring("corrective", 3000);
  await cost(order, 4000);
  await cost(order, 100);
  assert.deepEqual(await history(order), []);
  await imports((tx) =>
    applyWorkOrderUpdate(tx, id("Planner"), order, { estimated_cost: 5000 }),
  );
  assert.deepEqual(await history(order), [], "a refresh asks nobody");
  await cost(order, 200);
  await cost(order, 2600);
  assert.deepEqual(await history(order), ["Big jobs waiting"]);
});

it("reads work Hum made as ordinary, though an import changed it since", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const order = await make();
  await imports((tx) =>
    applyWorkOrderUpdate(tx, id("Planner"), order, { estimated_cost: 3000 }),
  );
  assert.deepEqual(await history(order), [], "the refresh asks nobody");
  assert.equal(at(await read(order), "approval_asks_on"), "change");
  await cost(order, 4000);
  assert.deepEqual(await history(order), ["Big jobs waiting"]);
});

it("records an ask on started work as Started before approval, and never stops it", async () => {
  const status = ["in_progress", "on_hold", "complete"] as const;
  for (const now of status) {
    const order = await make();
    await cost(order, 3000);
    await schedule(order);
    await ok(start(order));
    let hold_id = "";
    if (now === "on_hold")
      hold_id =
        detailOf(
          await ok(
            move("Technician", order, "hold", {
              from: "in_progress",
              reason_key: "parts",
            }),
          ),
        ).holds.at(-1)?.id ?? "";
    if (now === "complete")
      await ok(move("Technician", order, "complete", { from: "in_progress" }));
    const big = await rule("Big jobs", { cost_over: 2500 });
    await cost(order, 4000);
    assert.deepEqual(await history(order), ["Big jobs waiting started"], now);
    assert.equal(await statusOf(order), now);
    if (now === "on_hold")
      await ok(move("Technician", order, "resume", { hold_id }));
    if (now === "complete")
      await ok(
        move("Supervisor", order, "back", {
          from: "complete",
          reason: "The seal still weeps",
        }),
      );
    assert.equal(await statusOf(order), "in_progress", now);
    await rules("DELETE", `/${big}`);
  }
});

it("asks for an agent's edit under a grant, and one a person confirms, by the same rule", async () => {
  const order = await make();
  await cost(order, 3000);
  await rule("Everything");
  await ok(
    send(byKey(), "PATCH", `/api/work-orders/${order}`, {
      work_type: "improvement",
      reason: "It adds a guard",
    }),
  );
  assert.deepEqual(await history(order), ["Everything waiting"]);

  const other = await make({ work_type: "inspection" });
  assert.equal(await ruleOf(other), "Everything");
  await rules("PATCH", "", { on: false });
  await rules("PATCH", "", { on: true });
  const grant = (on: boolean) =>
    ok(
      call("Admin", "PUT", `/api/agents/${agent}/grants`, {
        site_id: site,
        action: "editWorkOrders",
        on,
      }),
    );
  await grant(false);
  const { status, body } = await send(
    byKey(),
    "PATCH",
    `/api/work-orders/${other}`,
    { work_type: "corrective", reason: "The seal has to go" },
  );
  await grant(true);
  assert.equal(status, 202, JSON.stringify(body));
  const proposal = textAt(body, "proposal", "id");
  const { seen } = parseAgentProposalDetail(
    await ok(call("Planner", "GET", `/api/agent-proposals/${proposal}`)),
  ).proposal;
  await ok(
    call("Planner", "POST", `/api/agent-proposals/${proposal}/confirm`, {
      seen,
    }),
  );
  await pastUndo();
  assert.deepEqual(await history(other), [
    "Everything ended site_off",
    "Everything waiting",
  ]);
});

it("tells only staff, on the work order itself, which edits ask", async () => {
  const order = await make();
  const field = "approval_asks_on";
  assert.equal(at(await read(order), field), "change");
  assert.equal(at(await edit(order, { title: "Renamed" }), field), "change");
  const list = await ok(
    call("Planner", "GET", `/api/sites/${site}/work-orders`),
  );
  assert.ok(!(field in rowOf(listAt(list, "work_orders"), order)));
  const pulled = await ok(
    call("Planner", "POST", "/api/sync/pull", { cursors: {} }),
  );
  assert.ok(!JSON.stringify(pulled).includes(field));

  const path = `/api/work-orders/${order}`;
  const keyRead = await send(byKey(), "GET", path);
  const keyEdit = await send(byKey(), "PATCH", path, {
    work_type: "inspection",
    reason: "Nothing to mend yet",
  });
  const guest = await guestOn(order);
  const guestRead = await guest.call("GET", path);
  for (const { status, body } of [keyRead, keyEdit, guestRead]) {
    assert.equal(status, 200, JSON.stringify(body));
    assert.ok(!JSON.stringify(body).includes(field), JSON.stringify(body));
  }
});
