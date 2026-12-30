import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord } from "@hum/db";
import {
  type AutomationRuleInput,
  parseRulePreview,
  type RaiseWorkOrderAction,
  type RuleAction,
} from "@hum/session";
import {
  activity,
  approve,
  ask,
  fromRequestBy,
  good,
  item,
  queue,
  reassign,
  said,
} from "./approval-calls.ts";
import {
  answer,
  approvalOf,
  call,
  h,
  history,
  id,
  input,
  line,
  make,
  NAMES,
  objectAt,
  press,
  rule,
  ruleOf,
  schedule,
  setRoles,
  site,
  start,
  WAITING,
  writeAs,
} from "./approval-harness.ts";
import { automationSteps } from "./automation-steps.ts";

/** Work an automation rule raises or plans (#1501, #1502) where approval rules apply (#1481, #1488, #1491). */

const raises = (over: Partial<RaiseWorkOrderAction> = {}): RuleAction => ({
  kind: "raise_work_order",
  title: "Check the press seal",
  work_type: "corrective",
  urgency: "normal",
  ...over,
});
const steps = () => automationSteps(h.appPool, h.pool);
let made = 0;
const ruleOn = (
  over: Partial<AutomationRuleInput>,
  who: "Planner" | "Manager" = "Planner",
) =>
  steps().addOn(id(who), site, {
    name: `Press watch ${++made}`,
    event: "asset_changed",
    conditions: [],
    actions: [raises()],
    ...over,
  });
const eventOf = async (record: string, kind: string) =>
  (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM hum_event WHERE record_id = $1 AND kind = $2 ORDER BY created_at DESC LIMIT 1",
      [record, kind],
    )
  ).rows[0]?.id ?? assert.fail(`no ${kind}`);
const changed = async () => {
  await writeAs(id("Planner"), (tx) =>
    updateRecord(tx, "asset", press, { name: `Press ${++made}` }),
  );
  return eventOf(press, "asset_changed");
};
const raisedBy = async (automation: string) =>
  (
    await h.pool.query<{ order: string }>(
      `SELECT done ->> 'work_order_id' AS order FROM automation_rule_run,
              jsonb_array_elements(did) done
       WHERE rule_id = $1 AND done ->> 'did' = 'raised'`,
      [automation],
    )
  ).rows.map((row) => row.order);
async function raised(over: Partial<RaiseWorkOrderAction> = {}) {
  const automation = await ruleOn({ actions: [raises(over)] });
  await steps().deliver([await changed()]);
  const [order] = await raisedBy(automation);
  await steps().pause(id("Planner"), site, automation);
  return { order: order ?? assert.fail("nothing raised"), automation };
}

test("work a rule raises asks for approval as a person's does, once, and waits", async () => {
  await rule("Corrective work", { work_type: "corrective" });
  const byHand = await make();
  const { order } = await raised();
  assert.equal(await ruleOf(byHand), "Corrective work");
  assert.equal(await ruleOf(order), "Corrective work");
  assert.deepEqual(await history(order), ["Corrective work waiting"]);
  await schedule(order);
  assert.deepEqual(await answer(start(order)), WAITING);
});

test("work no approval rule matches asks nobody", async () => {
  await rule("Safety only", { work_type: "safety" });
  const { order } = await raised();
  assert.equal(await approvalOf(order), null);
});

test("Emergency work a rule raises still asks", async () => {
  await rule("Corrective work", { work_type: "corrective" });
  const { order } = await raised({ urgency: "emergency" });
  assert.deepEqual(await history(order), ["Corrective work waiting"]);
});

// Approval rule 6 lets Emergency work start while the approver is still asked.
test("Emergency work a rule raised can start before anyone approves it, and is recorded so", async () => {
  await rule("Corrective work", { work_type: "corrective" });
  const { order } = await raised({ urgency: "emergency" });
  await schedule(order);
  assert.deepEqual(await answer(start(order)), [200, "in_progress"]);
  assert.deepEqual(await history(order), ["Corrective work waiting started"]);
});

test("a match on work that is already open asks no second time", async () => {
  await rule("Corrective work", { work_type: "corrective" });
  const automation = await ruleOn({});
  await steps().deliver([await changed()]);
  await steps().deliver([await changed()]);
  const orders = await raisedBy(automation);
  assert.equal(orders.length, 1);
  assert.deepEqual(await history(orders[0] ?? ""), ["Corrective work waiting"]);
  await steps().pause(id("Planner"), site, automation);
});

test("a raise that gives way to a busy record asks once, when it lands", async (t) => {
  t.mock.method(console, "error", () => {});
  await rule("Corrective work", { work_type: "corrective" });
  const automation = await ruleOn({});
  const event = await changed();
  await writeAs(h.admin, async (tx) => {
    await tx.client.query("SELECT 1 FROM location WHERE id = $1 FOR UPDATE", [
      line,
    ]);
    await steps().deliver([event]);
  });
  assert.deepEqual(await raisedBy(automation), []);
  await steps().deliver([event]);
  const [order] = await raisedBy(automation);
  assert.deepEqual(await history(order ?? ""), ["Corrective work waiting"]);
  await steps().pause(id("Planner"), site, automation);
});

test("filling in a crew leaves work that waits, or needs no approval, as it was", async () => {
  await rule("Corrective work", { work_type: "corrective" });
  const crew = await writeAs(
    h.admin,
    async (tx) =>
      (await createRecord(tx, "site_crew", { site_id: site, name: "Crew A" }))
        .id,
  );
  const automation = await ruleOn({
    event: "work_order_created",
    actions: [{ kind: "fill_crew", value: crew }],
  });
  const asks = await make();
  const free = await make({ work_type: "inspection" });
  await steps().deliver([
    await eventOf(asks, "work_order_created"),
    await eventOf(free, "work_order_created"),
  ]);
  assert.deepEqual(await history(asks), ["Corrective work waiting"]);
  assert.deepEqual(await history(free), []);
  const { rows } = await h.pool.query(
    "SELECT 1 FROM work_order WHERE id = ANY ($1::uuid[]) AND crew_id = $2",
    [[asks, free], crew],
  );
  assert.equal(rows.length, 2);
  await steps().pause(id("Planner"), site, automation);
});

async function decideAsAuthor(
  order: string,
  as: "approver" | "backup" = "approver",
) {
  const mine = (await queue("Planner")).items.find(
    (i) => i.work_order.id === order,
  );
  assert.equal(mine?.waits_for_me, true);
  assert.deepEqual((await item(order, "Planner")).you, {
    may_decide: true,
    as,
    own_request: false,
    barred_own_request: false,
  });
  const { body } = await good(approve("Planner", order));
  const result = objectAt(body, "decided");
  assert.equal(result.own_request, false);
  assert.equal(result.decided_as, as);
  assert.equal(
    (await activity(order))[0]?.action,
    `${NAMES.Planner} approved this`,
  );
}

async function backupDecides(order: string, who: "Manager" | "Planner") {
  assert.deepEqual(await said(approve(who, order)), [
    403,
    "approval_own_request",
  ]);
  const { body } = await good(approve("Supervisor", order));
  assert.equal(objectAt(body, "decided").decided_as, "backup");
}

// Approval rule 11 counts the person who asked for work, not the author of a rule that raised it.
test("a rule against approving one's own request bars who raised the work by hand, and not the author of the rule that raised it", async () => {
  await rule("Corrective work", {
    work_type: "corrective",
    approver_person_id: id("Planner"),
    forbid_own_request: true,
  });
  const byHand = await make();
  const { order } = await raised();
  const asked = async (of: string) => (await approvalOf(of))?.waits_for;
  assert.equal(objectAt(await asked(byHand)).id, id("Supervisor"));
  assert.equal(objectAt(await asked(order)).id, id("Planner"));
  await decideAsAuthor(order);
  await backupDecides(byHand, "Planner");
});

for (const route of ["role", "backup", "reassigned", "edited"] as const)
  test(`the author can approve the rule's work: ${route}`, async () => {
    await rule("Strict", {
      forbid_own_request: true,
      ...(route === "role"
        ? { approver_person_id: null, approver_role: "Planner" }
        : route === "backup"
          ? { backup_person_id: id("Planner") }
          : route === "edited"
            ? { approver_person_id: id("Planner") }
            : {}),
    });
    const { order, automation } = await raised();
    if (route === "reassigned")
      await good(reassign("Admin", order, id("Planner")));
    if (route === "edited")
      await steps().edit(id("Planner"), site, automation, {
        actions: [raises({ title: "New title" })],
      });
    await decideAsAuthor(order, route === "backup" ? "backup" : "approver");
  });

test("an author who was not asked has no special right to decide", async () => {
  await rule("Strict", { forbid_own_request: true });
  const { order, automation } = await raised();
  for (const who of ["Planner", "Technician"] as const)
    assert.deepEqual(await said(approve(who, order)), [
      403,
      "approval_not_asked",
    ]);
  assert.ok(
    !(await queue("Planner")).items.some((i) => i.work_order.id === order),
  );
  await good(approve("Manager", order));
  const { rows } = await h.pool.query(
    `SELECT table_name,created_by,source_id,source_name,source_by_id,source_by_name
     FROM audit_entry WHERE action='create' AND
     ((table_name='work_order' AND record_id=$1) OR
      (table_name='work_order_approval_decision' AND after_value->>'work_order_id'=$1::text)) ORDER BY id`,
    [order],
  );
  assert.equal(rows.length, 2);
  const [raisedEntry, decision] = rows;
  assert.equal(raisedEntry.table_name, "work_order");
  assert.equal(raisedEntry.created_by, "system:automation");
  assert.equal(raisedEntry.source_id, automation);
  assert.match(raisedEntry.source_name, /^Press watch /);
  assert.equal(raisedEntry.source_by_id, id("Planner"));
  assert.equal(raisedEntry.source_by_name, NAMES.Planner);
  assert.equal(decision.table_name, "work_order_approval_decision");
  assert.equal(decision.created_by, id("Manager"));
  assert.equal(decision.source_id, null);
});

test("a named author who becomes a Viewer cannot decide", async () => {
  await rule("Strict", {
    forbid_own_request: true,
    approver_person_id: id("Planner"),
  });
  const { order } = await raised();
  await setRoles(id("Planner"), "Viewer");
  try {
    assert.deepEqual(await said(approve("Planner", order)), [
      403,
      "role_refused",
    ]);
    await good(approve("Supervisor", order));
  } finally {
    await setRoles(id("Planner"), "Planner");
  }
});

for (const fills of [false, true])
  test(`the sender of an accepted request is barred, crew filled by automation: ${fills}`, async () => {
    await rule("Strict", { forbid_own_request: true });
    const crew = fills
      ? await writeAs(
          h.admin,
          async (tx) =>
            (
              await createRecord(tx, "site_crew", {
                site_id: site,
                name: "Review crew",
              })
            ).id,
        )
      : null;
    const automation = crew
      ? await ruleOn({
          event: "work_order_created",
          actions: [{ kind: "fill_crew", value: crew }],
        })
      : null;
    const order = await fromRequestBy(id("Manager"));
    if (automation) {
      await steps().deliver([await eventOf(order, "work_order_created")]);
      await steps().pause(id("Planner"), site, automation);
      assert.equal(
        (
          await h.pool.query("SELECT crew_id FROM work_order WHERE id=$1", [
            order,
          ])
        ).rows[0].crew_id,
        crew,
      );
    }
    await backupDecides(order, "Manager");
  });

test("allowing approval of a hand-raised order keeps the own-request audit line", async () => {
  await rule("Open", {
    approver_person_id: id("Planner"),
    forbid_own_request: false,
  });
  const order = await make();
  const { body } = await good(approve("Planner", order));
  assert.equal(objectAt(body, "decided").own_request, true);
  assert.equal(
    (await activity(order))[0]?.action,
    `${NAMES.Planner} approved this, their own request`,
  );
});

test("a Manager can't make or plan work by hand, and a rule a Manager built does both until the Manager loses the role", async () => {
  const { status } = await call(
    "Manager",
    "POST",
    `/api/sites/${site}/work-orders`,
    input(),
  );
  assert.equal(status, 403);
  const automation = await ruleOn({}, "Manager");
  await steps().deliver([await changed()]);
  assert.equal((await raisedBy(automation)).length, 1);

  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, id("Manager")],
  );
  const role = (roles: string[]) =>
    writeAs(h.admin, (tx) =>
      updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
    );
  await role(["Technician"]);
  await writeAs(id("Planner"), (tx) =>
    updateRecord(tx, "asset", press, {
      name: `Press ${++made}`,
    }),
  );
  await steps().deliver([await eventOf(press, "asset_changed")]);
  const { rowCount } = await h.pool.query(
    "SELECT 1 FROM automation_rule_run WHERE rule_id = $1",
    [automation],
  );
  assert.equal(rowCount, 1);
  await role(["Manager"]);
});

const previewed = async (rule: RuleTriggerAndActions) =>
  parseRulePreview(
    (
      await good(
        ask(
          "Planner",
          "POST",
          `/api/sites/${site}/automation-rules/preview`,
          rule,
        ),
      )
    ).body,
  );
type RuleTriggerAndActions = Pick<
  AutomationRuleInput,
  "event" | "conditions" | "actions"
>;

// The change these events lead with is on another record than the work order.
for (const event of ["approval_approved", "work_commented"] as const)
  test(`a rule on ${event} fills a gap, and its preview says so on the order as it was then`, async () => {
    await rule("Corrective work", { work_type: "corrective" });
    const [first, second] = await writeAs(h.admin, async (tx) => {
      const crew = async (name: string) =>
        (
          await createRecord(tx, "site_crew", {
            site_id: site,
            name: `${name} ${event}`,
          })
        ).id;
      return [await crew("Crew A"), await crew("Crew B")] as const;
    });
    const order = await make({ title: `Look at ${event}` });
    const happen = async () => {
      if (event === "approval_approved")
        await good(approve("Supervisor", order));
      else
        await good(
          ask("Technician", "POST", "/api/comments", {
            id: randomUUID(),
            table: "work_order",
            record: order,
            body: "Needs a new nipple",
          }),
        );
      return eventOf(order, event);
    };
    const trigger: RuleTriggerAndActions = {
      event,
      conditions: [{ kind: "title_words", value: `Look at ${event}` }],
      actions: [{ kind: "fill_crew", value: first }],
    };
    // With no rule on yet, this only leaves something to preview.
    if (event === "work_commented") await happen();
    const automation = await ruleOn(trigger);
    const happened = await happen();
    // Judged as it was then, so a crew it has since doesn't count.
    const crewOf = async () =>
      (
        await h.pool.query<{ crew_id: string | null }>(
          "SELECT crew_id FROM work_order WHERE id = $1",
          [order],
        )
      ).rows[0]?.crew_id;
    assert.equal(await crewOf(), null);
    await steps().deliver([happened]);
    assert.equal(await crewOf(), first);
    await steps().pause(id("Planner"), site, automation);

    const { matches } = await previewed({
      ...trigger,
      actions: [{ kind: "fill_crew", value: second }],
    });
    assert.deepEqual(
      matches.map((m) => [m.record_id, m.planning]),
      matches.map(() => [order, [{ kind: "fill_crew", value: second }]]),
    );
    assert.equal(matches.length, event === "work_commented" ? 2 : 1);
    // It only looked.
    assert.equal(await crewOf(), first);
  });
