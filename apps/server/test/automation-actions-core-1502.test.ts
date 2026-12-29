import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  AUDIT_SOURCES_HEADER,
  type AuditPage,
  addDays,
  auditSources,
  isPlanningAction,
  parseAgentWithKey,
  type RuleAction,
  type RuleEventKind,
  siteToday,
  weekStartOf,
} from "@hum/session";
import { emitEvent } from "../src/events.ts";
import { createMetersService } from "../src/meters.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** What rules do from every event they can start from, and what a key is told of it (#1494, #1501, #1502). Every name is invented. */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const RAISE: RuleAction = {
  kind: "raise_work_order",
  title: "Check the seal",
  work_type: "corrective",
  urgency: "normal",
};

async function plant(name: string) {
  const at = await automationPlant(h, name);
  const {
    rows: [{ organisation_id }],
  } = await h.pool.query("SELECT organisation_id FROM site WHERE id = $1", [
    at.site,
  ]);
  const part = await at.make("part", {
    organisation_id,
    site_id: at.site,
    name: "Shaft seal",
    stock_unit: "each",
  });
  const purchase = { kind: "suggest_purchase", part, quantity: 2 } as const;
  /** Everything a rule may leave, which a preview must not. */
  const left = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT count(*)::int FROM audit_entry WHERE site_id = $1) AS audit,
                (SELECT count(*)::int FROM hum_event WHERE site_id = $1) AS events,
                (SELECT count(*)::int FROM automation_rule_run WHERE site_id = $1) AS runs,
                (SELECT count(*)::int FROM work_order WHERE site_id = $1) AS orders,
                (SELECT count(*)::int FROM purchase_request WHERE site_id = $1) AS requests`,
        [at.site],
      )
    ).rows[0];
  const didOf = async (rule: string) =>
    (
      await h.pool.query<{ did: { kind: string; did?: string }[] }>(
        "SELECT did FROM automation_rule_run WHERE rule_id = $1 ORDER BY created_at",
        [rule],
      )
    ).rows.map(({ did }) => did.map((one) => one.did ?? one.kind));
  /** Raises `kind` about the work order, as its writer does, and runs its rules. */
  const event = async (kind: RuleEventKind, order: string) => {
    await at.as(at.planner, (tx) =>
      emitEvent(tx, {
        kind: kind as "work_assigned",
        siteId: at.site,
        recordId: order,
      }),
    );
    await at.run([order], kind);
  };
  return { ...at, purchase, left, didOf, event };
}

const WORK_EVENTS = [
  "work_assigned",
  "work_rescheduled",
  "work_due",
  "work_parts_moved",
  "work_parts_short",
  "work_parts_issued",
  "work_parts_returned",
  "work_parts_picked",
  "work_parts_kit_ready",
] as const satisfies readonly RuleEventKind[];

test("each work event takes every action once, as its preview says without writing", async () => {
  for (const kind of WORK_EVENTS) {
    const at = await plant(`Example ${kind}`);
    const crew = await at.make("site_crew", { site_id: at.site, name: "A" });
    const actions: RuleAction[] = [
      { kind: "fill_crew", value: crew },
      RAISE,
      at.purchase,
      ...at.rule().actions,
    ];
    const rule = at.rule({ event: kind, actions });
    const order = await at.raise();
    const id = await at.addOn(at.planner, at.site, rule);
    await at.event(kind, order);
    assert.deepEqual(
      await at.didOf(id),
      [["fill_crew", "raised", "suggest_purchase", "notify"]],
      kind,
    );
    // The same event again does nothing more.
    const once = await at.left();
    await at.run([order], kind);
    assert.deepEqual(await at.left(), once, kind);

    // Unsaved, so judged without what the saved rule raised.
    const preview = await at.call(
      at.planner,
      "POST",
      `/api/sites/${at.site}/automation-rules/preview`,
      rule,
    );
    assert.equal(preview.status, 200, preview.text);
    const { matches, raises, unknown } = preview.json();
    assert.deepEqual(
      [matches.length, matches[0]?.record_id, unknown, raises],
      [1, order, 0, { at_least: 1 }],
      kind,
    );
    assert.deepEqual(await at.left(), once, kind);
  }
});

test("a confirmed reading past its limit raises, suggests and tells once; its preview writes nothing", async () => {
  const at = await plant("Example readings");
  const meter = await at.make("meter", {
    site_id: at.site,
    asset_id: at.pump,
    name: "Bearing temperature",
    kind: "counter",
    unit: "°C",
  });
  const rule = at.rule({
    event: "meter_reading_confirmed",
    conditions: [
      {
        kind: "reading",
        value: { meter_id: meter, is: "over", limit: 100, unit: "°C" },
      },
    ],
    actions: [RAISE, at.purchase, ...at.rule().actions],
  });
  const id = await at.addOn(at.planner, at.site, rule);
  const read = async (value: number, minutes: number) => {
    const reading = crypto.randomUUID();
    const answer = await createMetersService(h.appPool).record(
      at.planner,
      at.site,
      meter,
      {
        id: reading,
        value,
        source: "typed",
        recorded_at: new Date(Date.now() - minutes * 60_000).toISOString(),
      },
    );
    assert.ok(!("error" in answer), JSON.stringify(answer));
    await at.run([reading], "meter_reading_confirmed");
  };
  await read(100, 60);
  assert.deepEqual(await at.didOf(id), []);
  await read(100.5, 30);
  assert.deepEqual(await at.didOf(id), [
    ["raised", "suggest_purchase", "notify"],
  ]);
  const was = await at.left();
  const preview = await at.call(
    at.planner,
    "POST",
    `/api/sites/${at.site}/automation-rules/preview`,
    rule,
  );
  assert.equal(preview.status, 200, preview.text);
  const { matches, raises } = preview.json();
  assert.deepEqual(
    [matches.map((m: { reading: object }) => m.reading), raises],
    [[{ value: 100.5, unit: "°C" }], { at_least: 1 }],
  );
  assert.deepEqual(await at.left(), was);
});

test("no rule an approval started is named to a key by what it changed; a plain one's and a person's view are", async () => {
  const at = await plant("Example trail");
  const { person: manager } = await at.member("Max Sample", "Manager");
  const made = await at.call(h.admin, "POST", "/api/agents", {
    kind: "agent",
    name: "Sample trail reader",
    acts_for_id: null,
    sites: [{ site_id: at.site, roles: ["Manager"] }],
    company_role: null,
  });
  const key = {
    ...h.bearer(parseAgentWithKey(made.json()).key.key),
    [AUDIT_SOURCES_HEADER]: auditSources.join(","),
  };
  const crew = await at.make("site_crew", { site_id: at.site, name: "Crew B" });
  const template = await at.make("checklist_template", {
    site_id: at.site,
    name: "Seal check",
    steps: JSON.stringify([
      {
        section: "",
        kind: "pass_fail",
        title: "Seal is dry",
        required: true,
        reading_min: null,
        reading_max: null,
        reading_unit: null,
      },
    ]),
  });
  const shift = await at.make("site_shift", {
    site_id: at.site,
    name: "Every day",
    start_time: "06:00",
    end_time: "14:00",
    rotation_kind: "weekly",
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    effective_on: "2000-01-01",
  });
  const {
    rows: [{ time_zone }],
  } = await h.pool.query("SELECT time_zone FROM site WHERE id = $1", [at.site]);
  const week = weekStartOf(siteToday(new Date(), time_zone));
  const locked = await at.call(
    at.planner,
    "POST",
    `/api/sites/${at.site}/weeks/${week}/lock`,
    {},
  );
  assert.equal(locked.status, 200, locked.text);

  const actions: RuleAction[] = [
    { kind: "fill_crew", value: crew },
    { kind: "apply_readiness", checks: ["machine_available"] },
    { kind: "apply_checklist", value: template },
    RAISE,
  ];
  assert.ok(actions.some(isPlanningAction));
  const cases = [
    ["Approval watch", "approval_waiting", false],
    ["Comment watch", "work_commented", true],
  ] as const;
  for (const [name, kind, toKey] of cases) {
    const id = await at.addOn(
      at.planner,
      at.site,
      at.rule({ name, event: kind, actions }),
    );
    const order = await at.raise();
    await at.edit("work_order", order, {
      scheduled_day: addDays(week, 6),
      scheduled_shift_id: shift,
    });
    await at.event(kind, order);
    // What the rule starts from now settles nothing about what it did then.
    await at.change(at.planner, at.site, id, { event: "work_on_hold" });
    const {
      rows: [{ raised }],
    } = await h.pool.query(
      `SELECT one ->> 'work_order_id' AS raised FROM automation_rule_run, jsonb_array_elements(did) one
       WHERE rule_id = $1 AND one ->> 'did' = 'raised'`,
      [id],
    );
    const seen = async (who: string | Record<string, string>) => {
      const named: string[] = [];
      let entries = 0;
      for (const record of [order, raised]) {
        const answer = await at.call(
          who,
          "GET",
          `/api/sites/${at.site}/audit?table=work_order&record=${record}`,
        );
        assert.equal(answer.status, 200, answer.text);
        const page = answer.json() as AuditPage;
        entries += page.entries.length;
        named.push(
          ...page.entries
            .filter((entry) => JSON.stringify(entry).includes(name))
            .map((entry) => entry.action),
        );
      }
      const file = await at.call(
        who,
        "POST",
        `/api/sites/${at.site}/audit/exports`,
        { source: "Automation rule" },
      );
      assert.equal(file.status, 200, file.text);
      const plan = await at.call(
        who,
        "GET",
        `/api/sites/${at.site}/weeks/${week}`,
      );
      assert.equal(plan.status, 200, plan.text);
      const moved = plan
        .json()
        .changes.filter(
          (c: { work_order_id: string; to_crew_id: string | null }) =>
            c.work_order_id === order && c.to_crew_id === crew,
        );
      assert.equal(moved.length, 1);
      return {
        entries,
        named: named.length,
        file: file.text.includes(name),
        week: moved[0].actor_name,
      };
    };
    const [person, program] = [await seen(manager), await seen(key)];
    assert.deepEqual(
      [person.named, person.file, person.week],
      [4, true, name],
      name,
    );
    assert.deepEqual(
      program,
      toKey ? person : { ...person, named: 0, file: false, week: "Hum" },
      name,
    );
  }
});
