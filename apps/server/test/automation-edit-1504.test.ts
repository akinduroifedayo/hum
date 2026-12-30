import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { AutomationRuleInput, NotifyAction, WorkType } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  AUTOMATION_READER,
  runAutomationRules,
  type TakeAction,
} from "../src/automation-engine.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * A rule edited while events wait for it (#1504, Automation rules 1, 6 and 8):
 * each event runs the rule as it was when the event was written. Through the
 * rules service, the normal reader and the notifications sender.
 */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const tell = (over: Partial<NotifyAction>): NotifyAction[] => [
  { kind: "notify", people: [], roles: [], crews: [], ...over },
];
const ofType = (value: WorkType): AutomationRuleInput["conditions"] => [
  { kind: "work_type", value },
];

/** Reads every waiting event as the server's own loop does. */
async function readAll() {
  while ((await runAutomationRules(h.appPool)) > 0);
}
/** Sends every waiting notice as the server's own loop does. */
async function sendAll() {
  for (;;) {
    await dispatchEvents(h.appPool);
    const { rowCount } = await h.pool.query(
      "SELECT 1 FROM hum_event WHERE dispatched_at IS NULL AND dispatch_after <= now()",
    );
    if (!rowCount) return;
  }
}

/** Waits until `count` of this database's connections are held up by a lock. */
async function held(count: number) {
  for (const end = Date.now() + 10_000; Date.now() < end; ) {
    const { rows } = await h.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((rows[0]?.n ?? 0) >= count) return;
  }
  assert.fail(`${count} calls should be waiting on a lock`);
}

let plants = 0;
/** A plant with a rule that is on and tells Ana about breakdowns, and Bo and Cy for an edit to tell. */
async function plant(over: Partial<AutomationRuleInput> = {}) {
  const at = await automationPlant(h, `Example Mill ${++plants}`);
  const ana = await at.member("Ana Sample", "Technician");
  const bo = await at.member("Bo Sample", "Technician");
  const cy = await at.member("Cy Sample", "Technician");
  const { planner, site } = at;
  const id = await at.addOn(
    planner,
    site,
    at.rule({ actions: tell({ people: [ana.person] }), ...over }),
  );
  const raiseIn = async (
    tx: Parameters<typeof insertWorkOrder>[0],
    title: string,
    work_type: WorkType,
  ) =>
    (
      await insertWorkOrder(tx, planner, site, {
        asset_id: at.pump,
        location_id: at.line,
        title,
        work_type,
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      })
    ).id;
  const stored = async () => {
    const { rows } = await h.pool.query<{
      version: number;
      switch_id: string;
      state_seq: string;
      state_at: Date;
      state_by: string;
      author_id: string;
      previewed: string;
    }>(
      `SELECT version, switch_id, state_seq, state_at, state_by, author_id, previewed
       FROM automation_rule WHERE id = $1`,
      [id],
    );
    return rows[0] ?? assert.fail("no rule");
  };
  return {
    ...at,
    id,
    ana,
    bo,
    cy,
    raiseIn,
    stored,
    /** A new work order named by its title, whose event waits for the reader. */
    order: (title: string, work_type: WorkType = "breakdown") =>
      at.as(planner, (tx) => raiseIn(tx, title, work_type)),
    editRule: (change: Partial<AutomationRuleInput>) =>
      at.change(planner, site, id, change),
    toSafetyForBo: () =>
      at.change(planner, site, id, {
        conditions: ofType("safety"),
        actions: tell({ people: [bo.person] }),
      }),
    pauseRule: () => at.pause(planner, site, id),
    resumeRule: () => at.switchOn(planner, site, id),
    state: async () =>
      (await at.rules(planner, site)).find((r) => r.id === id)?.state.kind,
    async readAndSend() {
      await readAll();
      await sendAll();
    },
    /** What Ana, Bo and Cy were told of here, and how often, in the order it happened. */
    async told() {
      const { rows } = await h.pool.query<{ person: string; told: string }>(
        `SELECT p.name AS person, coalesce(w.title, a.name)
                || CASE n.update_count WHEN 1 THEN '' ELSE ' x' || n.update_count END AS told
         FROM notification n JOIN person p ON p.id = n.person_id
         LEFT JOIN work_order w ON w.id = n.record_id
         LEFT JOIN asset a ON a.id = n.record_id
         WHERE n.site_id = $1 AND n.kind = 'automation_rule_notice'
         ORDER BY n.first_event_at, p.name`,
        [site],
      );
      const by = (name: string) =>
        rows.filter((r) => r.person === name).map((r) => r.told);
      return {
        ana: by("Ana Sample"),
        bo: by("Bo Sample"),
        cy: by("Cy Sample"),
      };
    },
    /** Each run's record and the version of the rule that ran. */
    async runs() {
      const { rows } = await h.pool.query<{ of: string; version: number }>(
        `SELECT coalesce(w.title, a.name) AS of, run.rule_version AS version
         FROM automation_rule_run run
         LEFT JOIN work_order w ON w.id = run.record_id
         LEFT JOIN asset a ON a.id = run.record_id
         WHERE run.rule_id = $1 ORDER BY run.created_at`,
        [id],
      );
      return rows.map((r) => [r.of, r.version]);
    },
  };
}
type Plant = Awaited<ReturnType<typeof plant>>;

const nobody = { ana: [], bo: [], cy: [] };

test("work type and recipients changed while the reader is behind: the event before the edit tells the person it was for, the next one the new person", async () => {
  const at = await plant();
  await at.order("Breakdown before");
  await at.order("Safety before", "safety");
  const was = await at.stored();
  await at.toSafetyForBo();
  await at.order("Safety after", "safety");
  await at.order("Breakdown after");
  await at.readAndSend();
  assert.deepEqual(await at.told(), {
    ana: ["Breakdown before"],
    bo: ["Safety after"],
    cy: [],
  });
  assert.deepEqual(await at.runs(), [
    ["Breakdown before", was.version],
    ["Safety after", (await at.stored()).version],
  ]);
});

const shapes: [
  name: string,
  edit: (at: Plant) => Partial<AutomationRuleInput>,
  next: (at: Plant) => Promise<unknown>,
  told: { ana: string[]; bo: string[] },
][] = [
  [
    "only its work type",
    () => ({ conditions: ofType("safety") }),
    (at) => at.order("Next", "safety"),
    { ana: ["Before", "Next"], bo: [] },
  ],
  [
    "only a condition added, on the priority",
    () => ({
      conditions: [...ofType("breakdown"), { kind: "priority", value: 1 }],
    }),
    (at) => at.order("Next"),
    { ana: ["Before"], bo: [] },
  ],
  [
    "only its recipients",
    (at) => ({ actions: tell({ people: [at.bo.person] }) }),
    (at) => at.order("Next"),
    { ana: ["Before"], bo: ["Next"] },
  ],
  [
    "only its action, from a person to a role",
    () => ({ actions: tell({ roles: ["Supervisor"] }) }),
    (at) => at.order("Next"),
    { ana: ["Before"], bo: [] },
  ],
  [
    "its event kind",
    (at) => ({
      event: "asset_created",
      conditions: [],
      actions: tell({ people: [at.bo.person] }),
    }),
    (at) =>
      at.make("asset", {
        site_id: at.site,
        name: "Next",
        location_id: at.line,
      }),
    { ana: ["Before"], bo: ["Next"] },
  ],
];
for (const [name, edit, next, { ana, bo }] of shapes)
  test(`an edit of ${name} leaves the event before it alone`, async () => {
    const at = await plant();
    await at.order("Before");
    await at.editRule(edit(at));
    await next(at);
    await at.readAndSend();
    assert.deepEqual(await at.told(), { ana, bo, cy: [] });
  });

test("two edits, then back to the first rule: every event runs the rule of its own time", async () => {
  const at = await plant();
  const versions: number[] = [];
  const all = async (when: string) => {
    versions.push((await at.stored()).version);
    await at.order(`${when} breakdown`);
    await at.order(`${when} safety`, "safety");
    await at.order(`${when} inspection`, "inspection");
  };
  await all("First");
  await at.toSafetyForBo();
  await all("Second");
  await at.editRule({
    conditions: ofType("inspection"),
    actions: tell({ people: [at.cy.person] }),
  });
  await all("Third");
  await at.editRule({
    conditions: ofType("breakdown"),
    actions: tell({ people: [at.ana.person] }),
  });
  await all("Fourth");
  await at.readAndSend();
  assert.deepEqual(await at.told(), {
    ana: ["First breakdown", "Fourth breakdown"],
    bo: ["Second safety"],
    cy: ["Third inspection"],
  });
  assert.deepEqual(await at.runs(), [
    ["First breakdown", versions[0]],
    ["Second safety", versions[1]],
    ["Third inspection", versions[2]],
    ["Fourth breakdown", versions[3]],
  ]);
});

test("a rename, a save with no change and a new order leave the switch-on as it was, and an edit changes nothing else about it", async () => {
  const at = await plant();
  const other = await at.addOn(at.planner, at.site, at.rule({ name: "Other" }));
  const was = await at.stored();
  await at.order("Before");
  await at.editRule({ name: "Renamed" });
  await at.editRule({});
  await at.reorder(at.planner, at.site, [other, at.id]);
  assert.equal((await at.stored()).switch_id, was.switch_id);
  await at.readAndSend();
  assert.deepEqual((await at.told()).ana, ["Before"]);

  // The old rule runs under its new name, at its new place.
  await at.order("Before the edit");
  await at.toSafetyForBo();
  await at.editRule({ name: "Renamed again" });
  await at.reorder(at.planner, at.site, [at.id, other]);
  await at.readAndSend();
  const { rows } = await h.pool.query<{ rule: string; name: string }>(
    `SELECT payload ->> 'rule_id' AS rule, payload ->> 'rule_name' AS name
     FROM hum_event e JOIN work_order w ON w.id = e.record_id
     WHERE e.kind = 'automation_rule_notice' AND e.site_id = $1 AND w.title = 'Before the edit'
     ORDER BY (SELECT position FROM automation_rule r WHERE r.id = (payload ->> 'rule_id')::uuid)`,
    [at.site],
  );
  assert.deepEqual(rows, [
    { rule: at.id, name: "Renamed again" },
    { rule: other, name: "Other" },
  ]);
  const { rows: order } = await h.pool.query<{ rule_id: string }>(
    `SELECT run.rule_id FROM automation_rule_run run JOIN work_order w ON w.id = run.record_id
     WHERE run.site_id = $1 AND w.title = 'Before the edit' ORDER BY run.created_at`,
    [at.site],
  );
  assert.deepEqual(
    order.map((r) => r.rule_id),
    [at.id, other],
  );

  const now = await at.stored();
  assert.notEqual(now.switch_id, was.switch_id);
  const { state_seq, state_at, state_by, author_id, previewed } = now;
  assert.deepEqual(
    { state_seq, state_at, state_by, author_id, previewed },
    {
      state_seq: was.state_seq,
      state_at: was.state_at,
      state_by: was.state_by,
      author_id: was.author_id,
      previewed: was.previewed,
    },
  );
});

test("a pause after an edit stops the events before and after it, and a resume brings none back", async () => {
  const at = await plant();
  await at.order("Before the edit");
  await at.toSafetyForBo();
  await at.order("After the edit", "safety");
  await at.pauseRule();
  await at.order("While paused", "safety");
  await at.resumeRule();
  await at.readAndSend();
  assert.deepEqual(await at.told(), nobody);
  assert.deepEqual(await at.runs(), []);
  await at.order("After the resume", "safety");
  await at.readAndSend();
  assert.deepEqual(await at.told(), { ...nobody, bo: ["After the resume"] });

  // Read while still paused, and then edited after the resume.
  await at.order("Before a pause", "safety");
  await at.pauseRule();
  await at.readAndSend();
  await at.resumeRule();
  await at.editRule({ actions: tell({ people: [at.cy.person] }) });
  await at.readAndSend();
  assert.deepEqual(await at.told(), { ...nobody, bo: ["After the resume"] });
});

test("a rule edited while paused runs only what comes after its resume", async () => {
  const at = await plant();
  await at.order("Before");
  await at.pauseRule();
  const { switch_id } = await at.stored();
  await at.toSafetyForBo();
  assert.equal((await at.stored()).switch_id, switch_id);
  await at.order("While paused", "safety");
  await at.resumeRule();
  await at.order("After", "safety");
  await at.readAndSend();
  assert.deepEqual(await at.told(), { ...nobody, bo: ["After"] });
});

test("a run of the old rule that is one too many pauses the edited one, and a removed rule runs nothing", async () => {
  const at = await plant();
  await at.as("system:automation", async (tx) => {
    for (let i = 0; i < 100; i++)
      await tx.client.query(
        `INSERT INTO automation_rule_run
           (site_id, rule_id, rule_version, event_id, event, record_table, record_id)
         VALUES ($1, $2, 1, $3, 'work_order_created', 'asset', $4)`,
        [at.site, at.id, randomUUID(), at.pump],
      );
  });
  await at.order("One too many");
  await at.toSafetyForBo();
  await at.order("After the edit", "safety");
  await at.readAndSend();
  assert.equal(await at.state(), "paused_by_hum");
  assert.equal((await at.runs()).length, 101);
  await at.resumeRule();
  await at.readAndSend();
  assert.deepEqual(await at.told(), nobody);
  await at.order("After the resume", "safety");
  await at.readAndSend();
  assert.deepEqual(await at.told(), { ...nobody, bo: ["After the resume"] });

  const gone = await plant();
  await gone.order("Before");
  await gone.toSafetyForBo();
  await gone.order("After", "safety");
  await gone.remove("automation_rule", gone.id);
  await gone.readAndSend();
  assert.deepEqual(await gone.told(), nobody);
});

/** Puts an event back for the engine, as one whose mark was lost or whose wait is over. */
const reopen = (record: string) =>
  h.pool.query(
    `UPDATE hum_event_read r SET read_at = NULL, ready_at = now()
     FROM hum_event e WHERE e.id = r.event_id AND e.record_id = $1
       AND e.kind = 'work_order_created' AND r.reader = $2`,
    [record, AUTOMATION_READER],
  );

test("a failed attempt tried again after an edit runs the rule of the event's time, once however often it is read", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  const order = await at.order("Before");
  const { version } = await at.stored();
  const fails: TakeAction = () => assert.fail("stopped partway");
  await runAutomationRules(h.appPool, { take: fails });
  assert.deepEqual(await at.runs(), []);
  await at.toSafetyForBo();
  for (let i = 0; i < 3; i++) {
    await reopen(order);
    await at.readAndSend();
  }
  assert.deepEqual(await at.told(), { ...nobody, ana: ["Before"] });
  assert.deepEqual(await at.runs(), [["Before", version]]);
});

for (const [when, early] of [
  ["read", true],
  ["sent", false],
] as const)
  test(`whoever lost the site, the role or the crew before the notice is ${when} isn't told by the old rule`, async () => {
    const at = await plant();
    const lost = [
      await at.member("Gil Sample", "Technician"),
      await at.member("Sol Sample", "Supervisor"),
      await at.member("Kit Sample", "Technician"),
    ] as const;
    const [site, role, crewed] = lost;
    const crew = await at.make("site_crew", {
      site_id: at.site,
      name: "Crew A",
      member_ids: JSON.stringify([crewed.person, at.cy.person]),
    });
    await at.editRule({
      actions: tell({
        people: [site.person, at.ana.person],
        roles: ["Supervisor"],
        crews: [crew],
      }),
    });
    await at.order("Before");
    await at.toSafetyForBo();
    if (!early) await readAll();
    await at.remove("site_member", site.membership);
    await at.edit("site_member", role.membership, { roles: ["Technician"] });
    await at.edit("site_crew", crew, {
      member_ids: JSON.stringify([at.cy.person]),
    });
    await at.readAndSend();
    assert.deepEqual(await at.told(), {
      ana: ["Before"],
      bo: [],
      cy: ["Before"],
    });
    const { rowCount } = await h.pool.query(
      "SELECT 1 FROM notification WHERE site_id = $1 AND person_id = ANY ($2::uuid[])",
      [at.site, lost.map((p) => p.person)],
    );
    assert.equal(rowCount, 0);
  });

test("the old rule runs nothing once its author may not build rules", async () => {
  const at = await plant();
  await at.order("Before");
  await at.toSafetyForBo();
  await at.order("After", "safety");
  await at.edit("site_member", at.plannerRole, { roles: ["Technician"] });
  await at.readAndSend();
  assert.deepEqual(await at.told(), nobody);
  assert.deepEqual(await at.runs(), []);
});

/** The rules service with one change written and stopped just before it commits. */
function stoppedAtCommit() {
  let reached = () => {};
  let release = () => {};
  const written = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const go = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pool = {
    connect: async () => {
      const client = await h.appPool.connect();
      return new Proxy(client, {
        get(target, key) {
          const value = Reflect.get(target, key);
          if (typeof value !== "function") return value;
          if (key !== "query") return value.bind(target);
          return async (...args: Parameters<PoolClient["query"]>) => {
            if ((args[0] as unknown) === "COMMIT") {
              reached();
              await go;
            }
            return target.query(...args);
          };
        },
      });
    },
  } as unknown as Pool;
  return {
    rules: createAutomationRulesService({ pool }),
    written,
    release: () => release(),
  };
}
/** The edit to safety for Bo, as the page sends it. */
async function safetyForBo(at: Plant) {
  const { version } = await at.stored();
  return {
    version,
    ...at.rule({
      conditions: ofType("safety"),
      actions: tell({ people: [at.bo.person] }),
    }),
  };
}

test("an event that commits while an edit is written but not committed runs the rule before it", async () => {
  const at = await plant();
  const { version } = await at.stored();
  const edit = stoppedAtCommit();
  const saved = edit.rules.edit(
    at.planner,
    at.site,
    at.id,
    await safetyForBo(at),
  );
  await edit.written;
  await at.order("During the edit").finally(edit.release);
  assert.ok(!("error" in (await saved)));
  await at.readAndSend();
  assert.deepEqual(await at.told(), { ...nobody, ana: ["During the edit"] });
  assert.deepEqual(await at.runs(), [["During the edit", version]]);
});

test("a change begun before an edit and committed after it runs the edited rule", async () => {
  const at = await plant();
  await at.as(at.planner, async (tx) => {
    await at.raiseIn(tx, "Safety across the edit", "safety");
    await at.raiseIn(tx, "Breakdown across the edit", "breakdown");
    await at.toSafetyForBo();
  });
  await at.readAndSend();
  assert.deepEqual(await at.told(), {
    ...nobody,
    bo: ["Safety across the edit"],
  });
});

test("an edit that waits for a running reader lands after it", async () => {
  const at = await plant();
  await at.order("Before");
  const blocker = await h.pool.connect();
  let read: Promise<unknown>;
  let saved: ReturnType<ReturnType<typeof stoppedAtCommit>["rules"]["edit"]>;
  const rules = createAutomationRulesService({ pool: h.appPool });
  try {
    // The reader has the site and waits here, for a rule's author.
    await blocker.query("BEGIN");
    await blocker.query("SELECT 1 FROM person WHERE id = $1 FOR UPDATE", [
      at.planner,
    ]);
    read = readAll();
    await held(1);
    saved = rules.edit(at.planner, at.site, at.id, await safetyForBo(at));
    await held(2);
  } finally {
    await blocker.query("COMMIT");
    blocker.release();
  }
  await read;
  assert.ok(!("error" in (await saved)));
  await at.order("After", "safety");
  await at.readAndSend();
  assert.deepEqual(await at.told(), {
    ana: ["Before"],
    bo: ["After"],
    cy: [],
  });
});

test("two readers that wait for an edit run each event once, as the rule was for it", async () => {
  const at = await plant();
  await readAll();
  await at.order("Before");
  const edit = stoppedAtCommit();
  const saved = edit.rules.edit(
    at.planner,
    at.site,
    at.id,
    await safetyForBo(at),
  );
  await edit.written;
  await at.order("During the edit");
  const readers = [
    runAutomationRules(h.appPool, { limit: 1 }),
    runAutomationRules(h.appPool, { limit: 1 }),
  ];
  await held(2).finally(edit.release);
  assert.ok(!("error" in (await saved)));
  assert.deepEqual(await Promise.all(readers), [1, 1]);
  await at.order("After", "safety");
  await Promise.all([readAll(), readAll()]);
  await sendAll();
  const { ana, bo } = await at.told();
  assert.deepEqual(
    [ana.sort(), bo],
    [["Before", "During the edit"], ["After"]],
  );
});

test("the audit trail says what each change to a rule was, and a pause over someone's edit still works", async () => {
  const at = await plant();
  const rules = createAutomationRulesService({ pool: h.appPool });
  const seen = await at.stored();
  await at.toSafetyForBo();
  const paused = await rules.pause(at.planner, at.site, at.id, {
    version: seen.version,
  });
  assert.ok(!("error" in paused), "a pause sent from before the edit");
  await at.resumeRule();
  const resumed = await at.stored();
  const late = await rules.pause(at.planner, at.site, at.id, {
    version: seen.version,
  });
  assert.ok("error" in late && late.error === "automation_rule_changed");

  // A restore: the rule still says `on` and is off until an Admin says so.
  const { rows } = await h.pool.query("SELECT id FROM sync_epoch");
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  try {
    await at.order("While off", "safety");
    await at.editRule({ actions: tell({ people: [at.cy.person] }) });
    assert.equal(await at.state(), "restored");
    await at.switchOn(h.admin, at.site, at.id);
    const stale = await rules.pause(at.planner, at.site, at.id, {
      version: resumed.version,
    });
    assert.ok("error" in stale && stale.error === "automation_rule_changed");
    await at.editRule({ name: "Renamed" });
    await at.readAndSend();
    assert.deepEqual(await at.told(), nobody);

    const { entries } = await at.read(
      h.admin,
      `/api/sites/${at.site}/audit?record=${at.id}`,
    );
    const rule = "Automation rule “Line 3 breakdowns”";
    assert.deepEqual(
      entries.map((e: { action: string }) => e.action).reverse(),
      [
        `${rule} added`,
        `${rule} switched on`,
        `${rule} changed`,
        `${rule} paused`,
        `${rule} resumed`,
        `${rule} changed`,
        `${rule} switched on`,
        "Automation rule “Renamed” changed",
      ],
    );
  } finally {
    await h.pool.query("UPDATE sync_epoch SET id = $1", [rows[0].id]);
  }
});
