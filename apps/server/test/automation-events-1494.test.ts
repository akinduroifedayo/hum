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
  NOTIFICATION_EVENTS,
  parseAutomationRuleRuns,
  parseAutomationRules,
  parseRulePreview,
  type RuleCondition,
  type RuleEventKind,
  ruleEventConditions,
} from "@hum/session";
import { runAutomationRules } from "../src/automation-engine.ts";
import { emitEvent } from "../src/events.ts";
import { parseMeterReading, recordMeterReading } from "../src/meters.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { approve, ask, good, reassign, reject } from "./approval-calls.ts";
import {
  rule as approvalRule,
  byKey,
  h,
  id,
  input,
  line,
  make,
  press,
  shelf,
  site,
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
    "work_assigned",
    "work_rescheduled",
    "work_due",
    "safety_procedure_waiting",
    "purchase_plan_changed",
    "mentioned",
  ],
  "no approved words for the rule's sentence": [
    "work_parts_reserved",
    "work_parts_moved",
    "work_parts_short",
    "work_parts_issued",
    "work_parts_returned",
    "work_parts_picked",
    "work_parts_kit_ready",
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
