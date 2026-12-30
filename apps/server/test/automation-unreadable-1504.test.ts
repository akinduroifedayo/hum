import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, type TestContext, test } from "node:test";
import type { NotifyAction } from "@hum/session";
import pg from "pg";
import {
  AUTOMATION_READER,
  runAutomationRules,
} from "../src/automation-engine.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * A rule whose definition this Hum can't read, as one a newer Hum saved
 * (#1504): it is skipped for the events it was on for, and the rules beside it
 * run. Through the normal reader and the notifications sender.
 */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const SECRET = "Sample secret";
const NAME = "Sample middle rule";
const TITLE = "Sample seal leaks";
/** Actions no Hum here knows. */
const unknown = { actions: [{ kind: "raise_work_order", title: SECRET }] };
const tell = (person: string): { actions: NotifyAction[] } => ({
  actions: [{ kind: "notify", people: [person], roles: [], crews: [] }],
});

/** What the server's log says from here on. */
function listen(t: TestContext) {
  const { mock } = t.mock.method(console, "error", () => {});
  return () => mock.calls.map((call) => call.arguments.join(" "));
}

let plants = 0;
/** A plant whose first and last rules tell Ana and Cy about breakdowns, and one between that tells Bo until it is stored anew. */
async function plant({ on = true }: { on?: boolean } = {}) {
  const at = await automationPlant(h, `Example Mill ${++plants}`);
  const { planner, site } = at;
  const ana = (await at.member("Ana Sample", "Technician")).person;
  const bo = (await at.member("Bo Sample", "Technician")).person;
  const cy = (await at.member("Cy Sample", "Technician")).person;
  const first = await at.addOn(planner, site, at.rule(tell(ana)));
  const bad = await at.add(planner, site, at.rule({ name: NAME, ...tell(bo) }));
  if (on) await at.switchOn(planner, site, bad);
  const last = await at.addOn(planner, site, at.rule(tell(cy)));

  // The plant's own events, from before the rules.
  await readAll();

  const store = (values: Record<string, unknown>) =>
    at.edit(
      "automation_rule",
      bad,
      Object.fromEntries(
        Object.entries(values).map(([key, value]) => [
          key,
          Array.isArray(value) ? JSON.stringify(value) : value,
        ]),
      ),
      planner,
    );
  const switched = async () => ({
    state: "on",
    hum_reason: null,
    state_at: new Date(),
    state_by: planner,
    switch_id: randomUUID(),
    state_seq: (await h.pool.query("SELECT nextval('hum_sync_seq') AS seq"))
      .rows[0].seq,
    previewed: "sample",
  });
  return {
    ...at,
    bo,
    first,
    bad,
    last,
    /** Straight to the row: the rules service refuses what it can't read. */
    store,
    /** As an edit of a rule that is on stores it. */
    redefine: (values: Record<string, unknown>) =>
      store({ ...values, switch_id: randomUUID() }),
    pauseBad: () =>
      store({ state: "paused", state_at: new Date(), state_by: planner }),
    switchOnBad: async () => store(await switched()),
    stored: async () => {
      const { rows } = await h.pool.query<{ version: number; state: string }>(
        "SELECT version, state FROM automation_rule WHERE id = $1",
        [bad],
      );
      return rows[0] ?? assert.fail("no rule");
    },
    /** Raises a breakdown and answers its event, which waits for the reader. */
    async event(title = TITLE) {
      const { rows } = await h.pool.query<{ id: string }>(
        `SELECT id FROM hum_event
         WHERE record_id = $1 AND kind = 'work_order_created'`,
        [await at.raise(title)],
      );
      return rows[0]?.id ?? assert.fail("no event");
    },
    /** Every run here, in the order they ran. */
    async runs() {
      const { rows } = await h.pool.query<{
        rule_id: string;
        event_id: string;
        rule_version: number;
      }>(
        `SELECT rule_id, event_id, rule_version FROM automation_rule_run
         WHERE site_id = $1 ORDER BY created_at`,
        [site],
      );
      return rows;
    },
    /** Who heard here, once the notices are sent. */
    async told() {
      while ((await dispatchEvents(h.appPool)).length > 0);
      const { rows } = await h.pool.query<{ name: string }>(
        `SELECT p.name FROM notification n JOIN person p ON p.id = n.person_id
         WHERE n.site_id = $1 AND n.kind = 'automation_rule_notice'
         ORDER BY p.name, n.id`,
        [site],
      );
      return rows.map((r) => r.name.split(" ")[0]);
    },
  };
}
type Plant = Awaited<ReturnType<typeof plant>>;

const readAll = async () => {
  let read = 0;
  for (let n = 1; n > 0; read += n) n = await runAutomationRules(h.appPool);
  return read;
};
const waits = async (event: string) => {
  const { rowCount } = await h.pool.query(
    `SELECT 1 FROM hum_event_read
     WHERE event_id = $1 AND reader = $2 AND read_at IS NULL`,
    [event, AUTOMATION_READER],
  );
  return rowCount === 1;
};
/** Puts an event back for the engine, as one whose mark was lost or whose wait is over. */
const reopen = (event: string) =>
  h.pool.query(
    `UPDATE hum_event_read SET read_at = NULL, ready_at = now()
     WHERE event_id = $1 AND reader = $2`,
    [event, AUTOMATION_READER],
  );
const skipped = (at: Plant, event: string, field = "actions") =>
  `automation_rules skipped rule ${at.bad} for event ${event}: ${field} does not read`;
/** The event is read, and it ran the first and last rules, in that order, and nothing between. */
async function ranTheOthers(at: Plant, event: string) {
  assert.deepEqual(
    [await waits(event), (await at.runs()).map((r) => [r.rule_id, r.event_id])],
    [
      false,
      [
        [at.first, event],
        [at.last, event],
      ],
    ],
  );
  assert.deepEqual(await at.told(), ["Ana", "Cy"]);
}

const notOn: [
  when: string,
  on: boolean,
  make: (at: Plant) => Promise<string>,
][] = [
  [
    "is paused",
    true,
    async (at) => {
      await at.pauseBad();
      await at.store(unknown);
      return at.event();
    },
  ],
  [
    "was never switched on",
    false,
    async (at) => {
      await at.store(unknown);
      return at.event();
    },
  ],
  [
    "is for another event",
    true,
    async (at) => {
      await at.redefine({
        ...unknown,
        event: "asset_created",
        conditions: [],
      });
      return at.event();
    },
  ],
  [
    "was switched on afterwards",
    false,
    async (at) => {
      await at.store(unknown);
      const event = await at.event();
      await at.switchOnBad();
      return event;
    },
  ],
];
for (const [when, on, make] of notOn)
  test(`A: an unreadable rule that ${when} isn't looked at, and the others run`, async (t) => {
    const at = await plant({ on });
    const event = await make(at);
    const logged = listen(t);
    await readAll();
    assert.deepEqual(logged(), []);
    await ranTheOthers(at, event);
  });

for (const [field, values] of [
  ["actions", unknown],
  ["conditions", { conditions: [{ kind: "sample_kind", value: SECRET }] }],
  ["name", { name: `${SECRET}\u0007` }],
] as const)
  test(`B: a rule on for the event whose ${field} don't read is skipped once, and the others run`, async (t) => {
    const at = await plant();
    await at.redefine(values);
    const event = await at.event();
    const logged = listen(t);
    await readAll();
    assert.deepEqual(logged(), [skipped(at, event, field)]);
    for (const said of [SECRET, NAME, TITLE])
      assert.ok(!logged().join().includes(said), said);
    await ranTheOthers(at, event);
    assert.equal((await at.stored()).state, "on");

    assert.equal(await readAll(), 0);
    assert.equal(logged().length, 1);
    await reopen(event);
    assert.equal(await readAll(), 1);
    await ranTheOthers(at, event);
  });

test("C: a rule made readable since is skipped for the event it couldn't be read for, and runs for the next", async (t) => {
  const at = await plant();
  await at.redefine(unknown);
  const event = await at.event();
  await at.redefine(tell(at.bo));
  const logged = listen(t);
  await readAll();
  assert.deepEqual(logged(), [skipped(at, event)]);
  await ranTheOthers(at, event);

  const next = await at.event("Next");
  await readAll();
  assert.equal(logged().length, 1);
  assert.deepEqual(
    (await at.runs()).slice(2).map((r) => [r.rule_id, r.event_id]),
    [at.first, at.bad, at.last].map((id) => [id, next]),
  );
  assert.deepEqual(await at.told(), ["Ana", "Ana", "Bo", "Cy", "Cy"]);
});

test("D: a rule made unreadable since runs as it was for the event, under its name now, and is skipped for the next", async (t) => {
  const at = await plant();
  const { version } = await at.stored();
  const event = await at.event();
  await at.redefine({ ...unknown, name: "Renamed" });
  const logged = listen(t);
  await readAll();
  assert.deepEqual(logged(), []);
  assert.deepEqual(
    (await at.runs()).map((r) => r.rule_id),
    [at.first, at.bad, at.last],
  );
  assert.equal((await at.runs())[1]?.rule_version, version);
  const { rows } = await h.pool.query(
    `SELECT payload ->> 'rule_name' AS name, (payload ->> 'rule_version')::int AS version
     FROM hum_event WHERE kind = 'automation_rule_notice' AND payload ->> 'rule_id' = $1`,
    [at.bad],
  );
  assert.deepEqual(rows, [{ name: "Renamed", version }]);
  assert.deepEqual(await at.told(), ["Ana", "Bo", "Cy"]);
  assert.equal(await waits(event), false);

  const next = await at.event("Next");
  await readAll();
  assert.deepEqual(logged(), [skipped(at, next)]);
  assert.equal((await at.runs()).length, 5);
});

test("an unreadable rule with 100 runs in the hour gains no run and isn't paused", async (t) => {
  const at = await plant();
  await at.as("system:automation", async (tx) => {
    for (let i = 0; i < 100; i++)
      await tx.client.query(
        `INSERT INTO automation_rule_run
           (site_id, rule_id, rule_version, event_id, event, record_table, record_id)
         VALUES ($1, $2, 1, $3, 'work_order_created', 'asset', $4)`,
        [at.site, at.bad, randomUUID(), at.pump],
      );
  });
  await at.redefine(unknown);
  const event = await at.event();
  const logged = listen(t);
  await readAll();
  assert.deepEqual(logged(), [skipped(at, event)]);
  const runs = await at.runs();
  assert.equal(runs.filter((r) => r.rule_id === at.bad).length, 100);
  assert.deepEqual(
    runs.filter((r) => r.event_id === event).map((r) => r.rule_id),
    [at.first, at.last],
  );
  assert.equal((await at.stored()).state, "on");
  const { rowCount } = await h.pool.query(
    "SELECT 1 FROM hum_event WHERE kind = 'automation_rule_paused' AND record_id = $1",
    [at.bad],
  );
  assert.equal(rowCount, 0);
});

for (const readableNow of [false, true])
  test(`a rule the event couldn't be read for, paused and resumed since, is left alone (readable now: ${readableNow})`, async (t) => {
    const at = await plant();
    await at.redefine(unknown);
    const event = await at.event();
    await at.pauseBad();
    if (readableNow) await at.store(tell(at.bo));
    await at.switchOnBad();
    const logged = listen(t);
    await readAll();
    assert.deepEqual(logged(), []);
    await ranTheOthers(at, event);
  });

test("after a restore an unreadable rule is left alone, switched on again or not", async (t) => {
  const at = await plant();
  await at.redefine(unknown);
  const event = await at.event();
  const { rows } = await h.pool.query("SELECT id FROM sync_epoch");
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  const logged = listen(t);
  try {
    await readAll();
    assert.equal(await waits(event), false);
    await at.switchOnBad();
    await reopen(event);
    assert.equal(await readAll(), 1);
    assert.deepEqual(logged(), []);
    assert.deepEqual(await at.runs(), []);
    assert.deepEqual(await at.told(), []);

    const next = await at.event("Next");
    await readAll();
    assert.deepEqual(logged(), [skipped(at, next)]);
  } finally {
    await h.pool.query("UPDATE sync_epoch SET id = $1", [rows[0].id]);
  }
});

test("a mixed list still accepts healthy edits and moves, and a repaired rule survives stale removal", async () => {
  const at = await plant();
  await at.redefine(unknown);
  const rules = createAutomationRulesService({ pool: h.appPool });
  const { planner, site, first, bad, last } = at;
  const { version } = await at.stored();
  const saved = await rules.edit(planner, site, first, {
    version: 1,
    ...at.rule({ name: "Updated", ...tell(at.bo) }),
  });
  assert.ok("rules" in saved);
  assert.equal(saved.rules[0]?.name, "Updated");
  const moved = await rules.reorder(planner, site, {
    from: [first, bad, last],
    to: [last, first, bad],
  });
  assert.ok("rules" in moved);
  assert.deepEqual(
    moved.rules.map((r) => r.id),
    [last, first],
  );
  assert.equal(moved.unavailable?.[0]?.position, 3);
  await at.redefine(tell(at.bo));
  const stale = await rules.remove(planner, site, bad, { version });
  assert.ok("error" in stale && stale.error === "automation_rule_changed");
  const current = await rules.list(planner, site);
  assert.ok("rules" in current);
  assert.equal(current.rules[2]?.id, bad);
});

/** What each lock stops: `site_member` the site's rules, `audit_entry` the rules as they were. */
for (const [stopped, lock] of [
  ["the site's rules", "site_member IN ACCESS EXCLUSIVE MODE"],
  ["the rules as they were", "audit_entry IN ACCESS EXCLUSIVE MODE"],
  ["a run", "automation_rule_run IN SHARE MODE"],
  ["an action", "hum_event IN SHARE MODE"],
] as const)
  test(`a lock timeout on ${stopped} leaves the event waiting and nothing written, and it runs once afterwards`, async (t) => {
    const at = await plant();
    await at.redefine(unknown);
    const event = await at.event();
    await at.redefine(tell(at.bo));
    const logged = listen(t);
    const impatient = new pg.Pool({ ...h.appPool.options, lock_timeout: 200 });
    const holder = await h.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(`LOCK TABLE ${lock}`);
      await runAutomationRules(impatient);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
      await impatient.end();
    }
    const failures = logged().filter((line) => !line.includes("skipped rule"));
    assert.equal(failures.length, 1);
    assert.match(
      failures[0] ?? "",
      new RegExp(
        `^automation_rules could not read event ${event}: error 55P03`,
      ),
    );
    assert.equal(await waits(event), true);
    assert.deepEqual(await at.runs(), []);
    assert.deepEqual(await at.told(), []);

    await reopen(event);
    await readAll();
    assert.equal(logged().at(-1), skipped(at, event));
    await ranTheOthers(at, event);
  });
