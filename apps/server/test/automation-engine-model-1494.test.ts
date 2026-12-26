import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  type AuditContext,
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import type { RuleCondition, WorkOrderStatus } from "@hum/session";
import type { TakeAction } from "../src/automation-engine.ts";
import { emitPlanChanges, readWorkPlan } from "../src/events.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import {
  cases,
  type Field,
  type Left,
  QUIET,
  type Rule,
  type Step,
} from "./automation-model.ts";
import { automationSteps } from "./automation-steps.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** The model's cases, on the real engine: its rules fill a field through a fill passed in where an action runs. */

let h: SyncHarness;
let steps: Awaited<ReturnType<typeof automationSteps>>;
let planner: string;
let sam: string;

before(async () => {
  h = await startSyncHarness();
  steps = await automationSteps(h.appPool, h.pool);
  planner = await h.person("Sample Planner");
  sam = await h.person("Sam Sample");
});
after(() => h?.close());

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);

let plants = 60;
async function run(rules: Rule[], todo: Step[]): Promise<Left> {
  const { id: site } = await h.createSite(
    `Example Plant ${++plants}`,
    [planner],
    ["Planner"],
  );
  const make = (table: string, values: Record<string, unknown>) =>
    as(h.admin, async (tx) => {
      const made = await createRecord(tx, table, { site_id: site, ...values });
      return made.id;
    });
  const names = new Map<string, string>();
  const ids = new Map<string, string>();
  const known = (name: string, id: string) => {
    names.set(id, name);
    ids.set(name, id);
  };
  const idOf = (name: string) => ids.get(name) ?? assert.fail(name);
  for (const crew of ["B", "C", "D", "X", "Y"])
    known(crew, await make("site_crew", { name: `Crew ${crew}` }));
  known("Sam", sam);
  await make("site_member", { person_id: sam, roles: ["Technician"] });
  const line = await make("location", { name: "Line 3" });
  const order = await as(planner, async (tx) => {
    const made = await insertWorkOrder(tx, planner, site, {
      asset_id: null,
      location_id: line,
      title: "Seal leaks",
      work_type: "breakdown",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
    return made.id;
  });

  const fills = new Map<string, Rule["fill"]>();
  const inHum = (condition: RuleCondition): RuleCondition =>
    condition.kind === "crew"
      ? { kind: "crew", value: idOf(condition.value) }
      : condition;
  const add = async (rule: Rule) => {
    const id = await steps.add(planner, site, {
      name: rule.id,
      event: "work_order_status_moved",
      conditions: rule.conditions.map(inHum),
      actions: [{ kind: "notify", people: [planner], roles: [], crews: [] }],
    });
    known(rule.id, id);
    fills.set(id, rule.fill);
  };
  for (const rule of rules) {
    await add(rule);
    if (rule.on) await steps.switchOn(planner, site, idOf(rule.id));
  }

  /** Fills a blank field that nobody cleared; the audit trail says so. */
  const fill =
    (stopAfter?: number): TakeAction =>
    async (tx, { rule, event }) => {
      if (count++ === stopAfter) throw new Error("stopped partway");
      const [field, value] = fills.get(rule.id) ?? assert.fail(rule.name);
      const { rows } = await tx.client.query<{ fits: boolean }>(
        `SELECT w.${field} IS NULL AND NOT EXISTS (
           SELECT 1 FROM audit_entry a
           WHERE a.table_name = 'work_order' AND a.record_id = w.id
             AND coalesce(a.source, 'person') = 'person' AND a.caused_by_rule IS NULL
             AND a.before_value ->> $2 IS NOT NULL AND a.after_value ->> $2 IS NULL
         ) AS fits FROM work_order w WHERE w.id = $1`,
        [event.record_id, field],
      );
      if (!rows[0]?.fits) return null;
      const plan = await readWorkPlan(tx.client, event.record_id);
      await updateRecord(tx, "work_order", event.record_id, {
        [field]: idOf(value),
      });
      await emitPlanChanges(tx, event.record_id, plan);
      return { kind: "fill", field, value };
    };
  let count = 0;

  const events = async () =>
    (
      await h.pool.query<{ id: string; rule: string | null }>(
        `SELECT id, caused_by_rule AS rule FROM hum_event
         WHERE site_id = $1 AND (kind = 'work_order_status_moved' OR caused_by_rule IS NOT NULL)`,
        [site],
      )
    ).rows;
  const webhook: string[] = [];
  /** Names the events that came since, a rule's in the order the rules ran. */
  const arrived = async (event: string) => {
    const fresh = (await events()).filter((e) => !names.has(e.id));
    const ran = await runs();
    const nameOf = (rule: string | null) =>
      rule ? `${event}/${names.get(rule)}` : event;
    const place = (name: string) => ran.findIndex((r) => r.name === name);
    for (const { name, id } of fresh
      .map((e) => ({ name: nameOf(e.rule), id: e.id }))
      .sort((a, b) => place(a.name) - place(b.name))) {
      known(name, id);
      webhook.push(name);
    }
    return fresh.length;
  };
  const runs = async () =>
    (
      await h.pool.query<{
        event_id: string;
        rule_id: string;
        did: { field: Field; value: string }[];
      }>(
        `SELECT event_id, rule_id, did FROM automation_rule_run
         WHERE site_id = $1 ORDER BY created_at`,
        [site],
      )
    ).rows.map((r) => ({
      name: `${names.get(r.event_id)}/${names.get(r.rule_id)}`,
      did: r.did,
    }));

  let status: WorkOrderStatus = "approved";
  for (const step of todo)
    switch (step.do) {
      case "arrive": {
        const [{ id, cause, madeAt }] = step.with;
        const quiet = QUIET.includes(cause);
        const context: AuditContext = {
          ...(cause === "agent" && { source: "agent" }),
          ...(cause === "import" && { source: "import" }),
          ...(quiet && { quiet: true }),
          ...(madeAt !== undefined && {
            device: {
              id: randomUUID(),
              changeId: randomUUID(),
              madeAt: new Date(Date.now() + madeAt * 60_000),
              madeOffline: true,
            },
          }),
        };
        status = status === "approved" ? "planned" : "approved";
        await as(cause === "hum" ? "system:sample" : planner, async (tx) => {
          await setAuditContext(tx, context);
          await tx.client.query(
            "SELECT set_config('hum.reason', 'Sample reason', true)",
          );
          if (cause === "integration")
            await tx.client.query(
              "SELECT set_config('hum.source', 'integration', true)",
            );
          await updateRecord(tx, "work_order", order, { status });
        });
        assert.equal(await arrived(id), quiet ? 0 : 1);
        // The model's facts leave the urgency out, which makes it unknown.
        await h.pool.query(
          "UPDATE hum_event SET facts = facts #- '{record,urgency}' WHERE record_id = $1",
          [order],
        );
        break;
      }
      case "deliver": {
        const [id, stopAfter] = step.with;
        count = 0;
        const event = ids.get(id);
        const read = await steps.deliver(event ? [event] : [], fill(stopAfter));
        assert.equal(read, event && stopAfter === undefined ? 1 : 0);
        await arrived(id);
        break;
      }
      case "turn": {
        const [id, on] = step.with;
        await (on ? steps.switchOn : steps.pause)(planner, site, idOf(id));
        break;
      }
      case "reorder":
        await steps.reorder(planner, site, step.with[0].map(idOf));
        break;
      case "add":
        await add(step.with[0]);
        break;
      case "edit": {
        const [field, value] = step.with;
        await as(planner, (tx) =>
          updateRecord(tx, "work_order", order, {
            [field]: value && idOf(value),
          }),
        );
        break;
      }
    }

  const ran = await runs();
  const plan = await readWorkPlan(h.pool, order);
  const nameAt = (id?: string | null) => (id ? names.get(id) : "-");
  return [
    ran.map((r) => r.name).join(", "),
    ran
      .flatMap((r) =>
        r.did.map(({ field, value }) => `${r.name} ${field}=${value}`),
      )
      .join(", "),
    webhook.join(", "),
    [nameAt(plan?.crew_id), nameAt(plan?.lead_id)].join(", "),
  ];
}

for (const [name, rules, todo, left] of cases)
  test(name, async (t) => {
    t.mock.method(console, "error", () => {});
    assert.deepEqual(await run(rules, todo), left);
  });
