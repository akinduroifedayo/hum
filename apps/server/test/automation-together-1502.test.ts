import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  type AutomationRuleInput,
  isPlanningAction,
  parseAgentWithKey,
} from "@hum/session";
import {
  runAutomationRules,
  type TakeAction,
} from "../src/automation-engine.ts";
import { takePlanningAction } from "../src/automation-planning-take.ts";
import { suggestPurchase } from "../src/automation-purchase.ts";
import { raiseWorkOrder } from "../src/automation-raise.ts";
import { emitEvent } from "../src/events.ts";
import { createMetersService } from "../src/meters.ts";
import { signedInPurchasing } from "../src/purchasing.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** Rules that plan, raise work and suggest a purchase together, on the one engine (#1501, #1502). Every name is invented. */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness({ purchasing: { policy: signedInPurchasing } });
});
after(() => h?.close());

let plants = 0;
async function plant() {
  const at = await automationPlant(h, `Example Works ${++plants}`);
  const { site, make } = at;
  const {
    rows: [{ organisation_id }],
  } = await h.pool.query("SELECT organisation_id FROM site WHERE id = $1", [
    site,
  ]);
  const store = (await at.member("Stella Sample", "Storekeeper")).person;
  const part = await make("part", {
    organisation_id,
    site_id: site,
    name: "Shaft seal",
    stock_unit: "each",
  });
  const storeroom_id = await make("storeroom", { site_id: site, name: "Main" });
  const part_bin_id = await make("part_bin", {
    site_id: site,
    storeroom_id,
    bin_id: await make("storeroom_bin", {
      site_id: site,
      storeroom_id,
      name: "A1",
    }),
    part_id: part,
    on_hand: 3,
  });
  const part_vendor_id = await make("part_vendor", {
    site_id: site,
    part_id: part,
    vendor_id: await make("vendor", {
      site_id: site,
      organisation_id,
      name: "Example Seal Trade",
    }),
    pack_size: 1,
    whole_pack_only: true,
    last_price: "12.00",
    lead_time_days: 2,
  });
  const everything = (
    over: Partial<AutomationRuleInput> = {},
  ): AutomationRuleInput =>
    at.rule({
      name: "Seal watch",
      actions: [
        { kind: "fill_lead", value: at.tech },
        {
          kind: "raise_work_order",
          title: "Check the seal",
          work_type: "corrective",
          urgency: "high",
        },
        { kind: "suggest_purchase", part, quantity: 2 },
        ...at.rule().actions,
      ],
      ...over,
    });
  const count = async (sql: string) =>
    (await h.pool.query(`SELECT count(*)::int AS n FROM ${sql}`, [site]))
      .rows[0].n as number;
  /** All the rules left at this site. */
  const left = async () => ({
    runs: await count("automation_rule_run WHERE site_id = $1"),
    raised: await count(
      "work_order WHERE site_id = $1 AND created_by = 'system:automation'",
    ),
    suggested: await count(
      "hum_event WHERE site_id = $1 AND kind = 'purchase_suggested'",
    ),
    told: await count(
      "hum_event WHERE site_id = $1 AND kind = 'automation_rule_notice'",
    ),
    requests: await count("purchase_request WHERE site_id = $1"),
    orders: await count("purchase_order WHERE site_id = $1"),
  });
  const runs = async () =>
    (
      await h.pool.query<{
        id: string;
        event: string;
        did: { kind: string; did?: string }[];
      }>(
        "SELECT id, event, did FROM automation_rule_run WHERE site_id = $1 ORDER BY created_at",
        [site],
      )
    ).rows;
  const leadOf = async (order: string) =>
    (
      await h.pool.query("SELECT lead_id FROM work_order WHERE id = $1", [
        order,
      ])
    ).rows[0].lead_id;
  const submit = (who: string, run: string) =>
    at.call(who, "POST", `/api/sites/${site}/purchase-requests`, {
      operation_id: run,
      part_bin_id,
      part_vendor_id,
      units: 2,
      jobs: [],
    });
  return { ...at, store, part, everything, left, runs, leadOf, submit };
}
const NOTHING = {
  runs: 0,
  raised: 0,
  suggested: 0,
  told: 0,
  requests: 0,
  orders: 0,
};
const ONCE = { ...NOTHING, runs: 1, raised: 1, suggested: 1, told: 1 };
const kinds = (run: { did: { kind: string; did?: string }[] } | undefined) =>
  run?.did.map(({ kind, did }) => did ?? kind);

test("one rule fills a gap, raises work, suggests a purchase and tells people, once for an event", async () => {
  const at = await plant();
  const early = await at.raise("Seal leaks early");
  const rule = at.everything();
  const id = await at.add(at.planner, at.site, rule);

  // Previewed, it does nothing, and says what planning and raising would have done.
  const preview = await at.call(
    at.planner,
    "POST",
    `/api/sites/${at.site}/automation-rules/preview`,
    rule,
  );
  assert.equal(preview.status, 200, preview.text);
  const [match] = preview.json().matches;
  assert.deepEqual(match.planning, [{ kind: "fill_lead", value: at.tech }]);
  assert.deepEqual(match.raise, { did: "raised" });
  assert.deepEqual(await at.left(), NOTHING);

  // The preview's key is of the part and the quantity too.
  const other = await at.call(
    at.planner,
    "POST",
    `/api/sites/${at.site}/automation-rules/preview`,
    at.everything({
      actions: rule.actions.map((a) =>
        a.kind === "suggest_purchase" ? { ...a, quantity: 3 } : a,
      ),
    }),
  );
  assert.notEqual(other.json().key, preview.json().key);
  assert.deepEqual(
    await at.service.switchOn(at.planner, at.site, id, {
      version: 1,
      preview_key: other.json().key,
    }),
    { error: "preview_needed" },
  );
  await at.switchOn(at.planner, at.site, id);

  const order = await at.raise();
  await at.run([order]);
  // Read again, as after a lost answer.
  await at.run([order]);
  const [first] = await at.runs();
  assert.deepEqual(kinds(first), [
    "fill_lead",
    "raised",
    "suggest_purchase",
    "notify",
  ]);
  assert.deepEqual(await at.left(), ONCE);
  assert.equal(await at.leadOf(order), at.tech);
  assert.equal(await at.leadOf(early), null);

  // The next match joins the open work, and is a suggestion of its own.
  await at.run([await at.raise("Seal leaks again")]);
  const [, second] = await at.runs();
  assert.deepEqual(kinds(second), [
    "fill_lead",
    "matched_again",
    "suggest_purchase",
    "notify",
  ]);

  // One request for each run, whatever else the run did, and a late hand edit stays.
  await at.edit("work_order", order, { lead_id: at.planner }, at.planner);
  assert.ok(first && second);
  const sent = await at.submit(at.store, first.id);
  assert.equal(sent.status, 201, sent.text);
  assert.equal(sent.json().request.suggested_by.rule, "Seal watch");
  assert.equal(
    (await at.submit(at.store, first.id)).json().request.id,
    sent.json().request.id,
  );
  assert.equal((await at.submit(at.planner, second.id)).status, 403);
  await at.run([order]);
  assert.equal(await at.leadOf(order), at.planner);
  assert.deepEqual(await at.left(), {
    ...NOTHING,
    runs: 2,
    raised: 1,
    suggested: 2,
    told: 2,
    requests: 1,
  });

  const trail = JSON.stringify(
    await at.read(h.admin, `/api/sites/${at.site}/audit`),
  );
  assert.match(trail, /Suggest a purchase request for 2 × [^"]*Shaft seal/);
  assert.match(trail, /Fill in the lead: Terry Sample/);
});

test("a failure after the suggestion takes back the fill, the work and the suggestion, and the next try does all once", async () => {
  const at = await plant();
  await at.addOn(at.planner, at.site, at.everything());
  const order = await at.raise();
  const {
    rows: [event],
  } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'work_order_created'",
    [order],
  );
  assert.ok(event);
  const reached: string[] = [];
  const failing: TakeAction = async (tx, run, action) => {
    reached.push(action.kind);
    if (isPlanningAction(action)) return takePlanningAction(tx, run, action);
    if (action.kind === "raise_work_order")
      return raiseWorkOrder(tx, run, action);
    if (action.kind === "suggest_purchase")
      return suggestPurchase(tx, run, action);
    throw new Error("the connection was lost");
  };
  await at.deliver([event.id], failing).catch(() => undefined);
  assert.deepEqual(reached, [
    "fill_lead",
    "raise_work_order",
    "suggest_purchase",
    "notify",
  ]);
  assert.deepEqual(await at.left(), NOTHING);
  assert.equal(await at.leadOf(order), null);

  await at.run([order]);
  assert.deepEqual(await at.left(), ONCE);
  assert.equal(await at.leadOf(order), at.tech);
});

test("two servers with a match each raise one work order and suggest once for each", async () => {
  const at = await plant();
  await at.addOn(at.planner, at.site, at.everything());
  const orders = [await at.raise("One"), await at.raise("Two")];
  await at.deliver([]);
  await h.pool.query(
    `UPDATE hum_event_read SET read_at = NULL, ready_at = now()
     WHERE reader = 'automation_rules' AND event_id IN
       (SELECT id FROM hum_event WHERE record_id = ANY ($1::uuid[]) AND kind = 'work_order_created')`,
    [orders],
  );
  const read = await Promise.all([
    runAutomationRules(h.appPool, { limit: 1 }),
    runAutomationRules(h.appPool, { limit: 1 }),
  ]);
  assert.deepEqual(read, [1, 1]);
  assert.deepEqual(await at.left(), {
    ...NOTHING,
    runs: 2,
    raised: 1,
    suggested: 2,
    told: 2,
  });
  assert.deepEqual((await at.runs()).map((run) => kinds(run)?.[1]).sort(), [
    "matched_again",
    "raised",
  ]);
});

test("a confirmed reading raises work and suggests, apart from another rule's work order event and another site", async () => {
  const at = await plant();
  const other = await plant();
  const meter = await at.make("meter", {
    site_id: at.site,
    asset_id: at.pump,
    name: "Bearing temperature",
    kind: "counter",
    unit: "°C",
  });
  const [, raise, suggest] = at.everything().actions;
  assert.ok(raise && suggest);
  await at.addOn(
    at.planner,
    at.site,
    at.rule({
      name: "Hot bearing",
      event: "meter_reading_confirmed",
      conditions: [
        {
          kind: "reading",
          value: { meter_id: meter, is: "over", limit: 90, unit: "°C" },
        },
      ],
      actions: [raise, suggest],
    }),
  );
  await at.addOn(
    at.planner,
    at.site,
    at.rule({ name: "Seal kits", actions: [suggest] }),
  );
  await other.addOn(other.planner, other.site, other.everything());

  const reading = "7d3f5a10-0000-4000-8000-000000000001";
  const answer = await createMetersService(h.appPool).record(
    at.planner,
    at.site,
    meter,
    {
      id: reading,
      value: 97,
      source: "typed",
      recorded_at: new Date(Date.now() - 60_000).toISOString(),
    },
  );
  assert.ok(!("error" in answer), JSON.stringify(answer));
  await at.run([reading], "meter_reading_confirmed");
  await at.run([await at.raise()]);
  const runs = await at.runs();
  assert.deepEqual(
    runs.map((run) => [run.event, kinds(run)]),
    [
      ["meter_reading_confirmed", ["raised", "suggest_purchase"]],
      ["work_order_created", ["suggest_purchase"]],
    ],
  );
  assert.deepEqual(await other.left(), NOTHING);
  for (const [run, rule] of [
    [runs[0], "Hot bearing"],
    [runs[1], "Seal kits"],
  ] as const) {
    assert.ok(run);
    const to = `purchase-suggestions/${run.id}`;
    const opened = await at.read(at.store, `/api/sites/${at.site}/${to}`);
    assert.equal(opened.suggestion.suggested_by.rule, rule);
    // The same Storekeeper works at both sites; the suggestion stays at its own.
    assert.equal(
      (await at.call(at.store, "GET", `/api/sites/${other.site}/${to}`)).status,
      404,
    );
  }
});

test("a key reads a suggestion that plain work started, and none that an approval did", async () => {
  const at = await plant();
  const made = await at.call(h.admin, "POST", "/api/agents", {
    kind: "agent",
    name: "Sample reader",
    acts_for_id: null,
    sites: [{ site_id: at.site, roles: ["Storekeeper"] }],
    company_role: null,
  });
  const key = h.bearer(parseAgentWithKey(made.json()).key.key);
  const actions = [
    { kind: "suggest_purchase" as const, part: at.part, quantity: 2 },
  ];
  const read = (who: string | Record<string, string>, run: string) =>
    at.call(who, "GET", `/api/sites/${at.site}/purchase-suggestions/${run}`);
  const requestOf = async (
    who: string | Record<string, string>,
    request: string,
  ) => {
    const answer = await at.call(
      who,
      "GET",
      `/api/sites/${at.site}/purchase-requests/${request}`,
    );
    assert.equal(answer.status, 200, answer.text);
    return answer.json().request.suggested_by?.rule;
  };

  await at.addOn(
    at.planner,
    at.site,
    at.rule({ name: "Approval watch", event: "approval_waiting", actions }),
  );
  const waiting = await at.raise("Guard is loose");
  await at.as(at.planner, (tx) =>
    emitEvent(tx, {
      kind: "approval_waiting",
      siteId: at.site,
      recordId: waiting,
    }),
  );
  await at.run([waiting], "approval_waiting");
  await at.addOn(
    at.planner,
    at.site,
    at.rule({ name: "Breakdown watch", actions }),
  );
  await at.run([await at.raise("Belt slips")]);

  const [hidden, plain] = await at.runs();
  assert.ok(hidden && plain);
  assert.deepEqual(
    [hidden.event, plain.event],
    ["approval_waiting", "work_order_created"],
  );
  for (const [run, rule, forKey] of [
    [hidden.id, "Approval watch", 404],
    [plain.id, "Breakdown watch", 200],
  ] as const) {
    assert.equal((await read(at.store, run)).status, 200);
    assert.equal((await read(key, run)).status, forKey);
    const sent = await at.submit(at.store, run);
    assert.equal(sent.status, 201, sent.text);
    const { id } = sent.json().request;
    assert.equal(await requestOf(at.store, id), rule);
    assert.equal(await requestOf(key, id), forKey === 200 ? rule : undefined);
  }
});
