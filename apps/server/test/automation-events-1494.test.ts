import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { beforeEach, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  updateRecord,
} from "@hum/db";
import {
  type AuditPage,
  type AutomationRuleInput,
  type AutomationRulesView,
  addDays,
  NOTIFICATION_EVENTS,
  parseAutomationRuleRuns,
  parseAutomationRules,
  parseRulePreview,
  type RuleCondition,
  type RuleEventKind,
  ruleEventConditions,
  ruleEventLabel,
  siteToday,
} from "@hum/session";
import { runAutomationRules } from "../src/automation-engine.ts";
import { sweepDueWork, wallInstant } from "../src/due-work.ts";
import { emitEvent } from "../src/events.ts";
import { parseMeterReading, recordMeterReading } from "../src/meters.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { approve, ask, good, reassign, reject } from "./approval-calls.ts";
import {
  rule as approvalRule,
  byKey,
  edit,
  h,
  id,
  input,
  line,
  make,
  member,
  press,
  shelf,
  site,
  store,
  type Who,
  writeAs,
} from "./approval-harness.ts";

/**
 * Every event a rule can start from (#1494, Event rules 1 and 2), through the
 * calls the editor makes and the changes that really raise them.
 */

type Context = Parameters<typeof setAuditContext>[1];
type Asker = Parameters<typeof ask>[0];

const APPROVALS = [
  "approval_waiting",
  "approval_approved",
  "approval_rejected",
  "approval_reassigned",
] as const;
const REPORTED = [...APPROVALS, "meter_reading_confirmed"] as const;
const root = () => `/api/sites/${site}/automation-rules`;

const ruleFor = (
  event: RuleEventKind,
  over: Partial<AutomationRuleInput> = {},
): AutomationRuleInput => ({
  name: `Tell Dana: ${event}`,
  event,
  conditions: [],
  actions: [
    { kind: "notify", people: [id("Technician")], roles: [], crews: [] },
  ],
  ...over,
});

const view = async (answer: ReturnType<typeof ask>) =>
  parseAutomationRules((await good(answer)).body);
const preview = async (
  event: RuleEventKind,
  conditions: RuleCondition[] = [],
  who: Who = "Planner",
) =>
  parseRulePreview(
    (
      await good(
        ask(who, "POST", `${root()}/preview`, {
          event,
          conditions,
          actions: ruleFor(event).actions,
        }),
      )
    ).body,
  );
const last = ({ rules }: AutomationRulesView) =>
  rules.at(-1) ?? assert.fail("no rule");

/** Saves a rule, previews it and switches it on, by the editor's own calls. */
async function switchedOn(
  event: RuleEventKind,
  conditions: RuleCondition[] = [],
  who: Who = "Planner",
) {
  const added = last(
    await view(
      ask(who, "POST", root(), {
        id: randomUUID(),
        ...ruleFor(event, { conditions }),
      }),
    ),
  );
  assert.equal(added.event, event);
  const { key } = await preview(event, conditions, who);
  const on = await view(
    ask(who, "POST", `${root()}/${added.id}/switch-on`, {
      version: added.version,
      preview_key: key,
    }),
  );
  assert.equal(on.rules.find((r) => r.id === added.id)?.state.kind, "on");
  return added.id;
}

/** Runs what waits, tells whom it names, and answers what the rule has done so far. */
async function done(rule: string) {
  while ((await runAutomationRules(h.appPool)) > 0);
  while ((await dispatchEvents(h.appPool)).length > 0);
  const { rows } = await h.pool.query<{ on: string; told: number }>(
    `SELECT run.record_table || ' ' || run.record_id AS on,
            (SELECT count(*)::int FROM hum_event e
             JOIN notification_item i ON i.event_id = e.id
             JOIN notification n ON n.id = i.notification_id
             WHERE e.kind = 'automation_rule_notice' AND e.caused_by_rule = run.rule_id
               AND e.record_id = run.record_id AND n.person_id = $2) AS told
     FROM automation_rule_run run WHERE run.rule_id = $1 ORDER BY run.created_at`,
    [rule, id("Technician")],
  );
  return rows;
}
const once = (table: string, record: string) => [
  { on: `${table} ${record}`, told: 1 },
];
async function noticeFor(record: string): Promise<string[]> {
  const { body } = await good(ask("Technician", "GET", "/api/notifications"));
  const text = JSON.stringify(body);
  assert.match(text, new RegExp(record));
  return [...text.matchAll(/"started_by":"([a-z_]+)"/g)].map((m) => m[1] ?? "");
}

let meter = "";
const take = async (value: number, at = new Date(), on = meter) => {
  const reading = randomUUID();
  await good(
    ask("Supervisor", "POST", `/api/sites/${site}/meters/${on}/readings`, {
      id: reading,
      value,
      recorded_at: at.toISOString(),
      source: "typed",
    }),
  );
  return reading;
};
const decideReading = (body: object) =>
  good(
    ask(
      "Supervisor",
      "POST",
      `/api/sites/${site}/meters/${meter}/decisions`,
      body,
    ),
  );
const eventsOn = async (record: string) =>
  (
    await h.pool.query<{ kind: string }>(
      "SELECT kind FROM hum_event WHERE record_id = $1 ORDER BY created_at, kind",
      [record],
    )
  ).rows.map((r) => r.kind);

beforeEach(async () => {
  meter ||= await writeAs(
    h.admin,
    async (tx) =>
      (
        await createRecord(tx, "meter", {
          site_id: site,
          asset_id: press,
          name: "Run hours",
          kind: "hours",
          unit: "hr",
        })
      ).id,
  );
});

for (const event of REPORTED)
  test(`${event} can be previewed and saved by each person who builds rules, and by nobody else`, async () => {
    for (const who of ["Planner", "Manager", "Admin"] as const) {
      assert.deepEqual((await preview(event, [], who)).unknown, 0);
      const saved = last(
        await view(
          ask(who, "POST", root(), { id: randomUUID(), ...ruleFor(event) }),
        ),
      );
      assert.equal(saved.event, event);
    }
    for (const who of ["Technician", "Supervisor"] as const)
      for (const [path, body] of [
        ["/preview", { event, conditions: [] }],
        ["", { id: randomUUID(), ...ruleFor(event) }],
      ] as const)
        assert.equal((await ask(who, "POST", root() + path, body)).status, 403);
  });

test("each approval event runs its rule once, with the work order's own details, and tells its people once", async () => {
  await approvalRule("Big jobs");
  const conditions: RuleCondition[] = [
    { kind: "work_type", value: "corrective" },
    { kind: "location", value: line },
    { kind: "asset", value: press },
    { kind: "title_words", value: "press seal" },
    { kind: "raised_by", value: id("Planner") },
  ];
  const rules = new Map<string, string>();
  for (const event of APPROVALS)
    rules.set(event, await switchedOn(event, conditions));
  const other = await switchedOn("approval_waiting", [
    { kind: "asset", value: shelf },
  ]);

  const order = await make();
  await good(reassign("Admin", order, id("Admin")));
  await good(approve("Admin", order));
  const refused = await make({ title: "Second press seal" });
  await good(reject("Manager", refused));

  const ran = async (event: string) =>
    (await done(rules.get(event) ?? "")).map((r) => [r.on, r.told]);
  const [one, two] = [`work_order ${order}`, `work_order ${refused}`];
  const expected = {
    approval_waiting: [
      [one, 1],
      [two, 1],
    ],
    approval_approved: [[one, 1]],
    approval_rejected: [[two, 1]],
    approval_reassigned: [[one, 1]],
  };
  const all = async () => {
    const found: Record<string, unknown> = {};
    for (const event of APPROVALS) found[event] = await ran(event);
    return found;
  };
  const first = await all();
  for (const event of APPROVALS)
    assert.deepEqual(
      (first[event] as string[][]).map(([on]) => on).sort(),
      expected[event].map(([on]) => on).sort(),
      event,
    );
  assert.deepEqual(await done(other), []);

  const { rows } = await h.pool.query(
    `SELECT e.payload ->> 'started_by' AS kind, count(DISTINCT e.id)::int AS events, count(*)::int AS told
     FROM hum_event e JOIN notification_item i ON i.event_id = e.id
     JOIN notification n ON n.id = i.notification_id
     WHERE e.kind = 'automation_rule_notice' AND n.person_id = $1 AND e.record_id = ANY($2)
     GROUP BY 1 ORDER BY 1`,
    [id("Technician"), [order, refused]],
  );
  const told = [
    { kind: "approval_approved", events: 1, told: 1 },
    { kind: "approval_reassigned", events: 1, told: 1 },
    { kind: "approval_rejected", events: 1, told: 1 },
    { kind: "approval_waiting", events: 2, told: 2 },
  ];
  assert.deepEqual(rows, told);
  assert.ok((await noticeFor(order)).includes("approval_approved"));

  // The preview finds the same events the rules ran for.
  for (const event of APPROVALS) {
    const { matches, unknown } = await preview(event, conditions);
    assert.deepEqual(
      matches.map((m) => `${m.record_table} ${m.record_id}`).sort(),
      expected[event].map(([on]) => on).sort(),
    );
    assert.equal(unknown, 0);
  }

  // Delivered again after its mark was lost, an event still ran each rule once.
  await h.pool.query(
    "UPDATE hum_event_read SET read_at = NULL, ready_at = now() WHERE reader = 'automation_rules'",
  );
  assert.deepEqual(await all(), first);
});

test("a confirmed reading runs its rule once about its asset; a flagged or void one doesn't", async () => {
  const rule = await switchedOn("meter_reading_confirmed", [
    { kind: "asset", value: press },
    { kind: "location", value: line },
    { kind: "raised_by", value: id("Supervisor") },
  ]);
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);
  const plain = await take(100, at(60));
  assert.deepEqual(await eventsOn(plain), [
    "meter_reading_confirmed",
    "meter_reading_recorded",
  ]);
  assert.deepEqual(await done(rule), once("asset", press));

  const flagged = await take(40, at(30));
  const wrong = await take(41, at(20));
  assert.equal((await done(rule)).length, 1);
  await decideReading({ kind: "confirm", reading_id: flagged });
  await decideReading({ kind: "void", reading_id: wrong, reason: "Misread" });
  assert.equal((await done(rule)).length, 2);
  assert.deepEqual(
    (await eventsOn(flagged)).filter((k) => k === "meter_reading_confirmed"),
    ["meter_reading_confirmed"],
  );
  assert.ok(!(await eventsOn(wrong)).includes("meter_reading_confirmed"));

  const seen = await preview("meter_reading_confirmed", [
    { kind: "asset", value: press },
  ]);
  assert.deepEqual(
    seen.matches.map((m) => [
      m.record_table,
      m.record_id,
      m.title,
      m.reading?.value,
    ]),
    [
      ["asset", press, "Run hours", 40],
      ["asset", press, "Run hours", 100],
    ],
  );
  const { body } = await good(ask("Planner", "GET", `${root()}/${rule}/runs`));
  assert.equal(JSON.stringify(body).split(press).length - 1, 2);
  assert.ok((await noticeFor(press)).includes("meter_reading_confirmed"));
});

test("a reading condition names a meter and its limit, and a reading takes no work order condition", async () => {
  for (const conditions of [
    [{ kind: "reading", value: 90 }],
    [{ kind: "work_type", value: "breakdown" }],
  ]) {
    const { status, body } = await ask("Planner", "POST", `${root()}/preview`, {
      event: "meter_reading_confirmed",
      conditions,
    });
    assert.deepEqual(
      [status, JSON.stringify(body)],
      [400, JSON.stringify({ error: "invalid", field: "conditions" })],
    );
  }
});

test("an import, a quiet change such as a restore, and a rule's own change start no rule from any of these events", async () => {
  await approvalRule("Big jobs");
  /** Takes a new meter's first reading, which is confirmed as it is saved. */
  const readNew = async (tx: ActorTx) => {
    const { id: on } = await createRecord(tx, "meter", {
      site_id: site,
      asset_id: press,
      name: `Sample meter ${randomUUID()}`,
      kind: "hours",
      unit: "hr",
    });
    const reading = randomUUID();
    const input = parseMeterReading(
      reading,
      {
        meter_id: on,
        value: 5,
        source: "typed",
        recorded_at: new Date().toISOString(),
      },
      null,
    );
    assert.ok(input);
    const saved = await recordMeterReading(tx, site, input);
    assert.ok(!("error" in saved), JSON.stringify(saved));
    return reading;
  };
  const rules = [
    await switchedOn("approval_waiting"),
    await switchedOn("meter_reading_confirmed"),
  ];
  /** Raises work that needs an approval, and confirms a reading, as `context`. */
  const both = (context: Context) =>
    writeAs(id("Planner"), async (tx) => {
      await setAuditContext(tx, context);
      const { id: order } = await insertWorkOrder(
        tx,
        id("Planner"),
        site,
        input() as Parameters<typeof insertWorkOrder>[3],
      );
      return { order, reading: await readNew(tx) };
    });
  const named = (kind: "import" | "automation_rule") => ({
    kind,
    id: rules[0] ?? "",
    name: "Sample source",
    by: { personId: id("Planner"), role: null },
  });
  const raised = async ({
    order,
    reading,
  }: {
    order: string;
    reading: string;
  }) =>
    (
      await h.pool.query<{ kind: string }>(
        `SELECT kind FROM hum_event WHERE record_id = $1 AND kind = 'approval_waiting'
           OR record_id = $2 AND kind = 'meter_reading_confirmed'
         ORDER BY kind`,
        [order, reading],
      )
    ).rows.map((r) => r.kind);
  const ran = async () => {
    const runs = [];
    for (const rule of rules) runs.push((await done(rule)).length);
    return runs;
  };
  const none: Context[] = [
    { source: "import" },
    { source: named("import") },
    { quiet: true },
  ];
  // An import writes work without asking for approval, so these say it outright.
  const first = await both({});
  assert.deepEqual(await ran(), [1, 1]);
  const said = await raised(first);
  assert.deepEqual(said, ["approval_waiting", "meter_reading_confirmed"]);
  for (const context of none) {
    const reading = await writeAs(id("Planner"), async (tx) => {
      await setAuditContext(tx, context);
      await emitEvent(tx, {
        kind: "approval_waiting",
        siteId: site,
        recordId: first.order,
      });
      return readNew(tx);
    });
    assert.deepEqual(await raised(first), said);
    assert.deepEqual(await raised({ order: reading, reading }), []);
    assert.deepEqual(await ran(), [1, 1], JSON.stringify(context));
  }
  const byRule = await both({ source: named("automation_rule") });
  assert.deepEqual(await raised(byRule), [
    "approval_waiting",
    "meter_reading_confirmed",
  ]);
  assert.deepEqual(await ran(), [1, 1]);
});

test("a reading of an asset Hum took back runs nothing and isn't previewed", async () => {
  const add = (table: string, values: object) =>
    writeAs(
      h.admin,
      async (tx) =>
        (await createRecord(tx, table, { site_id: site, ...values })).id,
    );
  const asset = await add("asset", { name: "Spare press", location_id: line });
  const rule = await switchedOn("meter_reading_confirmed", [
    { kind: "asset", value: asset },
  ]);
  const record = await add("meter", {
    asset_id: asset,
    name: "Run hours",
    kind: "hours",
    unit: "hr",
  });
  await take(5, new Date(), record);
  const matches = async () =>
    (
      await preview("meter_reading_confirmed", [
        { kind: "asset", value: asset },
      ])
    ).matches.length;
  assert.equal(await matches(), 1);
  await writeAs(h.admin, (tx) =>
    updateRecord(tx, "asset", asset, { undone_at: new Date() }),
  );
  assert.deepEqual(await done(rule), []);
  assert.equal(await matches(), 0);
});

test("the other events of a work order and a PM keep the details their rules read", async () => {
  const kinds = [
    "work_on_hold",
    "work_moved_back",
    "work_cancelled",
    "work_reopened",
    "breakdown_on_the_spot",
    "safety_on_the_spot",
    "priority_one_created",
    "work_commented",
    "pm_work_order_created",
  ] as const;
  const order = await make({ title: "Grease the press" });
  const conditions: RuleCondition[] = [
    { kind: "title_words", value: "grease" },
    { kind: "location", value: line },
  ];
  const rules = [];
  for (const kind of kinds) rules.push(await switchedOn(kind, conditions));
  await writeAs(id("Planner"), async (tx) => {
    for (const kind of kinds)
      await emitEvent(tx, { kind, siteId: site, recordId: order });
  });
  for (const [i, rule] of rules.entries())
    assert.deepEqual(
      (await done(rule)).map((r) => r.on),
      [`work_order ${order}`],
      kinds[i],
    );

  // One of them by its real way in: a comment on the work order.
  const commented = await make({ title: "Grease the press again" });
  await good(
    ask("Technician", "POST", "/api/comments", {
      id: randomUUID(),
      table: "work_order",
      record: commented,
      body: "Needs a new nipple",
    }),
  );
  const { matches } = await preview("work_commented", conditions);
  assert.deepEqual(
    matches.map((m) => m.record_id),
    [commented, order],
  );
});

const PARTS = [
  "work_parts_moved",
  "work_parts_short",
  "work_parts_issued",
  "work_parts_returned",
  "work_parts_picked",
  "work_parts_kit_ready",
] as const;
const WORK_EVENTS = [
  "work_assigned",
  "work_rescheduled",
  "work_due",
  ...PARTS,
] as const;

/** How often each rule ran for each work order, by its name in `orders`. */
async function ranOn(
  rules: Map<string, string>,
  orders: Record<string, string>,
) {
  const names = new Map(
    Object.entries(orders).map(([name, order]) => [
      `work_order ${order}`,
      name,
    ]),
  );
  const found: Record<string, string[]> = {};
  for (const [event, rule] of rules)
    found[event] = (await done(rule))
      .map(({ on }) => names.get(on) ?? on)
      .sort();
  return found;
}
const deliverAgain = () =>
  h.pool.query(
    "UPDATE hum_event_read SET read_at = NULL, ready_at = now() WHERE reader = 'automation_rules'",
  );
/** Every rule notice about the work order, by the event that started it. */
const noticesOn = async (order: string) =>
  (
    await h.pool.query<{ kind: string }>(
      `SELECT payload ->> 'started_by' AS kind FROM hum_event
       WHERE kind = 'automation_rule_notice' AND record_id = $1 ORDER BY 1`,
      [order],
    )
  ).rows.map((r) => r.kind);

test("a work order's assignment, plan, due and parts events are for people who build rules here, and for no one else", async () => {
  const other = await h.createSite("Example Far Mill", []);
  for (const event of WORK_EVENTS) {
    for (const who of ["Planner", "Manager", "Admin"] as const)
      assert.equal((await preview(event, [], who)).unknown, 0);
    for (const who of ["Technician", "Supervisor", byKey()] as const)
      assert.equal(
        (await ask(who, "POST", `${root()}/preview`, { event, conditions: [] }))
          .status,
        403,
      );
    assert.equal(
      (
        await ask(
          "Planner",
          "POST",
          `/api/sites/${other.id}/automation-rules/preview`,
          { event, conditions: [] },
        )
      ).status,
      404,
    );
  }
  for (const event of ["purchase_plan_changed", "work_parts_reserved"])
    for (const path of ["", "/preview"]) {
      const { status, body } = await ask("Planner", "POST", root() + path, {
        id: randomUUID(),
        ...ruleFor("work_due"),
        event,
      });
      assert.equal(status, 400);
      assert.deepEqual(body, { error: "invalid", field: "event" });
    }
});

test("assigning and rescheduling work each run their rule once, in words for anyone", async () => {
  const conditions: RuleCondition[] = [
    { kind: "title_words", value: "coupling" },
    { kind: "location", value: line },
  ];
  const rules = new Map<string, string>();
  for (const event of ["work_assigned", "work_rescheduled"] as const)
    rules.set(event, await switchedOn(event, conditions));
  const lee = await member("Lee Sample", "Technician");
  const shift = await writeAs(
    h.admin,
    async (tx) =>
      (
        await createRecord(tx, "site_shift", {
          site_id: site,
          name: "Long shift",
          start_time: "06:00",
          end_time: "18:00",
          rotation_kind: "weekly",
          days_of_week: [1, 2, 3, 4, 5, 6, 7],
          effective_on: "2026-01-01",
        })
      ).id,
  );
  const order = await make({ title: "Align the coupling" });
  const elsewhere = await make({ title: "Align the guard" });
  assert.deepEqual(await ranOn(rules, { order }), {
    work_assigned: [],
    work_rescheduled: [],
  });
  const day = addDays(siteToday(new Date(), "UTC"), 5);
  for (const id of [order, elsewhere]) await edit(id, { lead_id: lee });
  assert.deepEqual(await ranOn(rules, { order }), {
    work_assigned: ["order"],
    work_rescheduled: [],
  });
  await edit(order, { scheduled_day: day, scheduled_shift_id: shift });
  // Saved again unchanged, and a change to something else, say nothing.
  await edit(order, { scheduled_day: day, lead_id: lee });
  await edit(order, { title: "Align the coupling again" });
  // Taking someone off is no assignment.
  await edit(order, { lead_id: null });
  const once = { work_assigned: ["order"], work_rescheduled: ["order"] };
  assert.deepEqual(await ranOn(rules, { order }), once);
  await deliverAgain();
  assert.deepEqual(await ranOn(rules, { order }), once);
  assert.deepEqual(await noticesOn(order), [
    "work_assigned",
    "work_rescheduled",
  ]);

  for (const event of ["work_assigned", "work_rescheduled"] as const) {
    const { matches, unknown } = await preview(event, conditions);
    assert.deepEqual(
      [matches.map((m) => m.record_id), unknown],
      [[order], 0],
      event,
    );
    assert.equal(
      (await preview(event, [{ kind: "location", value: store }])).matches
        .length,
      0,
    );
  }
  // Dana isn't on it: what she reads says nothing of "you".
  const { body } = await good(ask("Technician", "GET", "/api/notifications"));
  assert.ok(JSON.stringify(body).includes(order));
  assert.equal(
    ruleEventLabel("work_assigned"),
    "Assigned to someone or to a crew",
  );
});

test("due work runs its rule once at each of its lead's shifts and once when it turns overdue in one, however often Hum looks", async () => {
  const { rows } = await h.pool.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [site],
  );
  const zone = rows[0]?.time_zone ?? "";
  const first = addDays(siteToday(new Date(), zone), -4);
  const at = (days: number, clock: string) =>
    wallInstant(`${addDays(first, days)} ${clock}`, zone);
  const lead = await member("Omar Sample", "Technician");
  const night = await writeAs(h.admin, async (tx) => {
    const shift = await createRecord(tx, "site_shift", {
      site_id: site,
      name: "Night shift",
      start_time: "22:00",
      end_time: "06:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    await createRecord(tx, "site_crew", {
      site_id: site,
      name: "Night crew",
      shift_id: shift.id,
      member_ids: JSON.stringify([lead]),
    });
    return shift.id;
  });
  const due = async (title: string) => {
    const order = await make({ title });
    await writeAs(h.admin, (tx) =>
      updateRecord(tx, "work_order", order, {
        lead_id: lead,
        scheduled_day: first,
        scheduled_shift_id: night,
      }),
    );
    return order;
  };
  const order = await due("Check the gearbox oil");
  const other = await due("Check the lamp");
  const rule = await switchedOn("work_due", [
    { kind: "title_words", value: "gearbox" },
    { kind: "shift", value: night },
  ]);
  const runsAfter = async (days: number, clock: string) => {
    // Hum looks every minute, and on more than one server.
    for (let look = 0; look < 2; look++)
      await Promise.all([
        sweepDueWork(h.appPool, at(days, clock)),
        sweepDueWork(h.appPool, at(days, clock)),
      ]);
    return (await done(rule)).map((r) => r.on);
  };
  const said = (times: number) =>
    Array.from({ length: times }, () => `work_order ${order}`);
  assert.deepEqual(await runsAfter(0, "21:00"), []);
  assert.deepEqual(await runsAfter(0, "22:01"), said(1), "due today");
  assert.deepEqual(await runsAfter(0, "23:30"), said(1));
  assert.deepEqual(await runsAfter(1, "00:01"), said(2), "turned overdue");
  assert.deepEqual(await runsAfter(1, "05:00"), said(2));
  assert.deepEqual(await runsAfter(1, "22:01"), said(3), "the next shift");
  await deliverAgain();
  assert.deepEqual(await runsAfter(1, "23:00"), said(3));
  assert.deepEqual(await noticesOn(order), Array(3).fill("work_due"));
  assert.deepEqual(await noticesOn(other), []);
  // The lead's own reminder is as it was: one row for each shift.
  const { rows: told } = await h.pool.query(
    "SELECT 1 FROM notification WHERE person_id = $1 AND record_id = $2 AND kind = 'work_due'",
    [lead, order],
  );
  assert.equal(told.length, 2);

  await writeAs(h.admin, async (tx) => {
    await tx.client.query(
      "SELECT set_config('hum.reason', 'Not needed', true)",
    );
    for (const id of [order, other])
      await updateRecord(tx, "work_order", id, { status: "cancelled" });
  });
  assert.deepEqual(await runsAfter(2, "22:01"), said(3), "finished work");
});

test("due work runs its rule when Hum finds it: at the shift's start, in the middle of it, or after it ended", async () => {
  const { rows } = await h.pool.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [site],
  );
  const zone = rows[0]?.time_zone ?? "";
  const day = addDays(siteToday(new Date(), zone), -1);
  const at = (clock: string) => wallInstant(`${day} ${clock}`, zone);
  const lead = await member("Ines Sample", "Technician");
  const early = await writeAs(h.admin, async (tx) => {
    const shift = await createRecord(tx, "site_shift", {
      site_id: site,
      name: "Early shift",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    await createRecord(tx, "site_crew", {
      site_id: site,
      name: "Early crew",
      shift_id: shift.id,
      member_ids: JSON.stringify([lead]),
    });
    return shift.id;
  });
  const rule = await switchedOn("work_due", [
    { kind: "title_words", value: "strainer" },
  ]);
  const orders: string[] = [];
  const ran: string[] = [];
  for (const [look, dated] of [
    ["06:01", "06:00"],
    ["10:01", "10:01"],
    ["15:01", "15:01"],
  ] as const) {
    const order = await make({ title: `Clean the strainer ${look}` });
    orders.push(order);
    await writeAs(h.admin, (tx) =>
      updateRecord(tx, "work_order", order, {
        lead_id: lead,
        scheduled_day: day,
        scheduled_shift_id: early,
      }),
    );
    await sweepDueWork(h.appPool, at(look));
    await sweepDueWork(h.appPool, at(look));
    ran.push(`work_order ${order}`);
    assert.deepEqual(
      (await done(rule)).map((r) => r.on).sort(),
      [...ran].sort(),
      look,
    );
    const { rows: events } = await h.pool.query<{
      created_at: Date;
      shift_end: string;
    }>(
      `SELECT created_at, payload->>'shift_end' AS shift_end FROM hum_event
       WHERE kind = 'work_due' AND record_id = $1`,
      [order],
    );
    assert.deepEqual(
      events.map((e) => [e.created_at, new Date(e.shift_end)]),
      [[at(dated), at("14:00")]],
      look,
    );
  }
  await writeAs(h.admin, async (tx) => {
    await tx.client.query(
      "SELECT set_config('hum.reason', 'Not needed', true)",
    );
    for (const id of orders)
      await updateRecord(tx, "work_order", id, { status: "cancelled" });
  });
});

let keeper: Asker = "Admin";
/** A part with `quantity` on hand, booked in as an Admin does. */
async function stocked(name: string, quantity: number) {
  if (keeper === "Admin")
    keeper = h.bearer(
      (await h.signIn(await member("Luis Sample", "Storekeeper"))).token,
    );
  const { part, bin } = await writeAs(h.admin, async (tx) => {
    const room = await createRecord(tx, "storeroom", {
      site_id: site,
      name: `Store of ${name}`,
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: room.id,
      name: "K01",
    });
    const { rows } = await tx.client.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM site WHERE id = $1",
      [site],
    );
    const part = await createRecord(tx, "part", {
      site_id: site,
      organisation_id: rows[0]?.organisation_id,
      name,
      code: name.toUpperCase().replaceAll(" ", "-"),
      stock_unit: "each",
    });
    return { part: part.id, bin: bin.id };
  });
  await good(
    ask("Admin", "POST", `/api/sites/${site}/parts/opening-balances`, {
      source: "person",
      rows: [
        {
          source_ref: name,
          part_id: part,
          bin_id: bin,
          quantity,
          unit_cost: 4,
        },
      ],
    }),
  );
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM part_bin WHERE part_id = $1",
    [part],
  );
  return rows[0]?.id ?? assert.fail("no stock");
}
const reserve = async (
  order: string,
  part_bin_id: string,
  quantity: number,
) => {
  const reservation_id = randomUUID();
  await good(
    ask("Planner", "POST", `/api/work-orders/${order}/part-reservations`, {
      kind: "reserve_part",
      reservation_id,
      part_bin_id,
      quantity,
    }),
  );
  return reservation_id;
};

test("each parts event runs its rule once on the work order it is about", async () => {
  const conditions: RuleCondition[] = [
    { kind: "title_words", value: "seal kit" },
    { kind: "asset", value: press },
  ];
  const rules = new Map<string, string>();
  for (const event of PARTS)
    rules.set(event, await switchedOn(event, conditions));
  const bin = await stocked("Example seal", 5);
  const orders = {
    a: await make({ title: "Seal kit one" }),
    b: await make({ title: "Seal kit two" }),
    c: await make({ title: "Seal kit three" }),
    x: await make({ title: "Something else" }),
  };
  const held = await reserve(orders.a, bin, 2);
  const given = await reserve(orders.b, bin, 2);
  // Three wanted and one left: held in part, and short.
  await reserve(orders.x, bin, 3);
  const move = {
    kind: "move_part_reservation",
    reservation_id: randomUUID(),
    source_id: given,
    destination_work_order_id: orders.c,
    quantity: 2,
  };
  const path = `/api/work-orders/${orders.b}/part-reservations`;
  const { body } = await good(ask("Planner", "POST", `${path}/preview`, move));
  await good(
    ask("Planner", "POST", path, {
      ...move,
      review_token: (body as { review_token: string }).review_token,
    }),
  );
  const kit = `/api/work-orders/${orders.a}/part-kit`;
  await good(
    ask(keeper, "POST", `${kit}/picks`, {
      pick_id: randomUUID(),
      reservation_id: held,
      quantity: 2,
      staging_spot: "Bay 1",
    }),
  );
  await good(ask(keeper, "POST", `${kit}/ready`, {}));
  await good(ask(keeper, "POST", `${kit}/ready`, {}));
  const issue = randomUUID();
  const issues = `/api/sites/${site}/part-issues`;
  await good(
    ask(keeper, "POST", issues, {
      id: issue,
      part_bin_id: bin,
      quantity: 1,
      work_order_id: orders.a,
    }),
  );
  const back = { id: randomUUID(), quantity: 1 };
  await good(ask(keeper, "POST", `${issues}/${issue}/returns`, back));

  const expected = {
    // The one that gave them up and the one that got them.
    work_parts_moved: ["b", "c"],
    // Giving its parts away left b short. x is short too, but isn't a seal kit.
    work_parts_short: ["b"],
    work_parts_issued: ["a"],
    work_parts_returned: ["a"],
    work_parts_picked: ["a"],
    work_parts_kit_ready: ["a"],
  };
  assert.deepEqual(await ranOn(rules, orders), expected);
  await deliverAgain();
  assert.deepEqual(await ranOn(rules, orders), expected);
  assert.deepEqual(await noticesOn(orders.x), []);
  const names = Object.entries(orders);
  for (const event of PARTS) {
    const { matches, unknown } = await preview(event, conditions);
    assert.deepEqual(
      matches
        .map((m) => names.find(([, order]) => order === m.record_id)?.[0])
        .sort(),
      expected[event],
      event,
    );
    assert.equal(unknown, 0);
    assert.deepEqual(
      (await preview(event, [{ kind: "asset", value: shelf }])).matches,
      [],
    );
  }
  // A notice, its rule's runs and the record's history say nothing of the parts.
  const runs = rules.get("work_parts_issued") ?? "";
  const { rows } = await h.pool.query(
    "SELECT payload, changes FROM hum_event WHERE kind = 'automation_rule_notice' AND record_id = $1",
    [orders.a],
  );
  for (const text of [
    JSON.stringify(rows),
    JSON.stringify(await runsFor("Planner", runs)),
  ])
    assert.doesNotMatch(text, /part_bin|quantity|cost|Example seal/);
  assert.equal(await activityFor("Technician", orders.a), 4);
  // A key reads these rules and their runs, as it reads the events.
  assert.equal((await idsFor(byKey(), runs)).length, 1);
  assert.equal((await countFor(byKey(), runs))?.week, 1);
});

test("no import, quiet change or rule starts a rule from a work order's assignment, plan, due or parts events", async () => {
  const order = await make({ title: "Quiet order" });
  const only: RuleCondition[] = [{ kind: "title_words", value: "quiet" }];
  const rules = new Map<string, string>();
  for (const event of WORK_EVENTS)
    rules.set(event, await switchedOn(event, only));
  const say = (context: Context) =>
    writeAs(id("Planner"), async (tx) => {
      await setAuditContext(tx, context);
      for (const kind of WORK_EVENTS)
        await emitEvent(tx, { kind, siteId: site, recordId: order });
    });
  const from = (kind: "import" | "automation_rule") => ({
    kind,
    id: rules.get("work_due") ?? "",
    name: "Sample source",
    by: { personId: id("Planner"), role: null },
  });
  const each = (times: string[]) =>
    Object.fromEntries(WORK_EVENTS.map((event) => [event, times]));
  for (const context of [
    { source: "import" },
    { source: from("import") },
    { quiet: true },
    { source: from("automation_rule") },
  ] as Context[]) {
    await say(context);
    assert.deepEqual(await ranOn(rules, { order }), each([]));
  }
  for (const event of WORK_EVENTS)
    assert.deepEqual((await preview(event, only)).matches, [], event);
  await say({});
  assert.deepEqual(await ranOn(rules, { order }), each(["order"]));
});

test("a program's key isn't shown a rule that starts from an approval, nor its runs", async () => {
  const hidden = await switchedOn("approval_approved");
  const shown = await switchedOn("meter_reading_confirmed");
  const read = await good(ask(byKey(), "GET", root()));
  const text = JSON.stringify(read.body);
  assert.ok(text.includes(shown));
  assert.ok(!text.includes(hidden));
  for (const event of APPROVALS) assert.ok(!text.includes(event), event);
  assert.equal(
    (await ask(byKey(), "GET", `${root()}/${shown}/runs`)).status,
    200,
  );
  assert.equal(
    (await ask(byKey(), "GET", `${root()}/${hidden}/runs`)).status,
    404,
  );

  // The same once Hum can't read either (#1504).
  await writeAs(h.admin, async (tx) => {
    for (const rule of [hidden, shown])
      await tx.client.query(
        `UPDATE automation_rule SET actions = '[{"kind":"future"}]' WHERE id = $1`,
        [rule],
      );
  });
  const listed = async (who: Parameters<typeof ask>[0]) =>
    ((await view(ask(who, "GET", root()))).unavailable ?? []).map((r) => r.id);
  assert.deepEqual(await listed(byKey()), [shown]);
  assert.deepEqual(await listed("Planner"), [hidden, shown]);
});

const NOTHING = { runs: [], next: null };
const UNKNOWN = "future_event";

/** One stored run of `rule`, whose own event is long gone. */
const stored = (rule: string, event: string, order: string) =>
  writeAs(
    h.admin,
    async (tx) =>
      (
        await createRecord(tx, "automation_rule_run", {
          site_id: site,
          rule_id: rule,
          rule_version: 1,
          event_id: randomUUID(),
          event,
          record_table: "work_order",
          record_id: order,
          did: JSON.stringify([{ kind: "notify" }]),
        })
      ).id,
  );
const runsFor = async (who: Asker, rule: string, query = "") =>
  parseAutomationRuleRuns(
    (await good(ask(who, "GET", `${root()}/${rule}/runs${query}`))).body,
  );
const idsFor = async (who: Asker, rule: string) =>
  (await runsFor(who, rule)).runs.map((run) => run.id);
const countFor = async (who: Asker, rule: string) =>
  (await view(ask(who, "GET", root()))).rules.find((r) => r.id === rule)?.runs;
/** How many entries of a rule's runs the record's Activity shows. */
const activityFor = async (who: Asker, order: string) => {
  const { body } = await good(
    ask(
      who,
      "GET",
      `/api/sites/${site}/audit?table=work_order&record=${order}`,
    ),
  );
  return (body as AuditPage).entries.filter((entry) =>
    entry.action.startsWith("Notice raised"),
  ).length;
};
/** Starts the rule from `event`, by the editor's own call. */
async function startFrom(rule: string, event: RuleEventKind) {
  const { rules } = await view(ask("Planner", "GET", root()));
  const now = rules.find((r) => r.id === rule) ?? assert.fail("no rule");
  await good(
    ask("Planner", "PUT", `${root()}/${rule}`, {
      ...ruleFor(event),
      version: now.version,
    }),
  );
}

test("a key reads a rule's runs by the event each one keeps, whatever the rule starts from now", async () => {
  const rule = await switchedOn("work_order_created");
  const order = await make(input());
  const visible: string[] = [];
  const all: string[] = [];
  // Newest last: an approval's run is first, last and between the others.
  for (const event of [
    ...APPROVALS,
    "work_order_created",
    "approval_waiting",
    "meter_reading_confirmed",
    UNKNOWN,
    "work_order_created",
    "approval_rejected",
  ]) {
    const run = await stored(rule, event, order);
    all.unshift(run);
    if (event !== UNKNOWN && !event.startsWith("approval_"))
      visible.unshift(run);
  }
  assert.deepEqual(await idsFor(byKey(), rule), visible);
  assert.deepEqual(await idsFor("Planner", rule), all);

  const { runs } = await runsFor(byKey(), rule);
  assert.deepEqual(await countFor(byKey(), rule), {
    week: visible.length,
    last: runs[0]?.at,
  });
  assert.equal((await countFor("Planner", rule))?.week, all.length);
  assert.equal(await activityFor(byKey(), order), visible.length);
  assert.equal(await activityFor("Planner", order), all.length);

  // Pages are filled after the hidden ones are left out, and end with no next.
  const paged: string[] = [];
  let next: string | null = null;
  do {
    const page = await runsFor(
      byKey(),
      rule,
      `?limit=1${next ? `&before=${next}` : ""}`,
    );
    assert.equal(page.runs.length, 1);
    paged.push(...page.runs.map((run) => run.id));
    next = page.next;
  } while (next);
  assert.deepEqual(paged, visible);
  // A run it can't read is no place to page from, as one that isn't there.
  for (const run of [...all.filter((r) => !visible.includes(r)), randomUUID()])
    assert.deepEqual(await runsFor(byKey(), rule, `?before=${run}`), NOTHING);
  assert.deepEqual(
    (await runsFor("Planner", rule, `?before=${all[0]}`)).runs.map((r) => r.id),
    all.slice(1),
  );
});

test("starting a rule from another event shows a key no run an approval started, and hides no other for good", async () => {
  const rule = await switchedOn("approval_approved");
  const order = await make(input());
  const approved = await stored(rule, "approval_approved", order);
  await startFrom(rule, "work_order_created");
  assert.deepEqual(await runsFor(byKey(), rule), NOTHING);
  assert.deepEqual(await countFor(byKey(), rule), { week: 0, last: null });
  assert.deepEqual(await idsFor("Planner", rule), [approved]);

  const created = await stored(rule, "work_order_created", order);
  assert.deepEqual(await idsFor(byKey(), rule), [created]);
  await startFrom(rule, "approval_waiting");
  assert.equal(
    (await ask(byKey(), "GET", `${root()}/${rule}/runs`)).status,
    404,
  );
  assert.deepEqual(await idsFor("Planner", rule), [created, approved]);
  await startFrom(rule, "work_commented");
  assert.deepEqual(await idsFor(byKey(), rule), [created]);

  // Once the rule is gone, what it did stays in Activity, for each as before.
  const { rules } = await view(ask("Planner", "GET", root()));
  const version = rules.find((r) => r.id === rule)?.version;
  await good(ask("Planner", "DELETE", `${root()}/${rule}?version=${version}`));
  for (const who of [byKey(), "Planner"] as const)
    assert.equal((await ask(who, "GET", `${root()}/${rule}/runs`)).status, 404);
  assert.equal(await activityFor(byKey(), order), 1);
  assert.equal(await activityFor("Planner", order), 2);
});

/**
 * The events a rule can't start from yet, each with why. A new event joins
 * `ruleEventConditions` or this list.
 */
const NOT_YET: Record<string, readonly string[]> = {
  "caused by a rule, or Hum's own summary": [
    "automation_rule_notice",
    "automation_rule_paused",
    "approval_upgrade_summary",
    "pm_work_orders_summary",
  ],
  "worded only for the person it is about": [
    "safety_procedure_waiting",
    "mentioned",
  ],
  // Raised to notify a lead: never for work without one, nor for a bigger order.
  "a notice to the lead, not every change to what is bought": [
    "purchase_plan_changed",
  ],
  // "Parts reserved for work" would be untrue: it is raised too when none could be held.
  "raised also when it didn't happen": ["work_parts_reserved"],
  "no approved words for the rule's sentence": [
    "serial_spare_inspection_failed",
    "pm_part_linked",
    "part_fit_linked",
    "part_fit_removed",
  ],
  "a reading that isn't confirmed": [
    "meter_reading_recorded",
    "meter_reading_flagged",
    "meter_reading_voided",
  ],
};
test("every event on the list either starts a rule or is known not to yet", () => {
  const known = Object.values(NOT_YET).flat();
  // Their records have no rule conditions, or fewer people may read them.
  const otherRecords = Object.entries(NOTIFICATION_EVENTS)
    .filter(
      ([, { record }]) =>
        !["work_order", "asset", "location", "pm", "meter_reading"].some((r) =>
          [record].flat().includes(r as never),
        ),
    )
    .map(([kind]) => kind);
  const accounted = new Set([
    ...Object.keys(ruleEventConditions),
    ...known,
    ...otherRecords,
  ]);
  assert.deepEqual(
    Object.keys(NOTIFICATION_EVENTS).filter((kind) => !accounted.has(kind)),
    [],
  );
  for (const kind of known)
    assert.ok(!Object.hasOwn(ruleEventConditions, kind));
});
