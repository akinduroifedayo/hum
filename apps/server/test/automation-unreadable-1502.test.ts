import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once as emitted } from "node:events";
import { after, before, test } from "node:test";
import type { RuleAction } from "@hum/session";
import pg from "pg";
import type { TakeAction } from "../src/automation-engine.ts";
import { runAutomationRules } from "../src/automation-engine.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { settleLateReading } from "../src/meters.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * A rule stored in a form this Hum can't read, beside rules that plan and
 * raise work for the same event (#1502). The engine skips it: no run, no
 * count, and the others do their work once. What is judged is the form the
 * event was written under (#1504).
 */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const raises = (title: string): RuleAction[] => [
  { kind: "raise_work_order", title, work_type: "corrective", urgency: "high" },
];
/** An action only a later Hum has. */
const LATER = [{ kind: "close_work_order", note: "Kept private" }];

let plants = 0;
async function plant() {
  const at = await automationPlant(h, `Example Later Mill ${++plants}`);
  const { planner, site } = at;
  const crew = await at.make("site_crew", { site_id: site, name: "Crew A" });
  const on = (name: string, actions: RuleAction[]) =>
    at.addOn(planner, site, at.rule({ name, conditions: [], actions }));
  /** An edit by a later Hum, which gives the rule a new `switch_id` as every edit does. */
  const store = (id: string, actions: object[]) =>
    at.edit("automation_rule", id, {
      actions: JSON.stringify(actions),
      switch_id: randomUUID(),
    });
  return {
    ...at,
    on,
    store,
    beside: async () => ({
      plans: await on("Plans", [{ kind: "fill_crew", value: crew }]),
      raises: await on("Raises", raises("Raises")),
    }),
    async created(title = "Seal leaks") {
      const id = await at.raise(title);
      const { rows } = await h.pool.query<{ id: string }>(
        "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'work_order_created'",
        [id],
      );
      return rows[0]?.id ?? assert.fail("no event");
    },
    async stored(id: string) {
      const { rows } = await h.pool.query<{
        version: number;
        state: string;
        hum_reason: string | null;
      }>(
        "SELECT version, state, hum_reason FROM automation_rule WHERE id = $1",
        [id],
      );
      return rows[0] ?? assert.fail("no rule");
    },
    async waits(event: string) {
      const { rowCount } = await h.pool.query(
        `SELECT 1 FROM hum_event_read
         WHERE event_id = $1 AND reader = 'automation_rules' AND read_at IS NULL`,
        [event],
      );
      return rowCount === 1;
    },
    /** The version each of the rule's runs had, and how many things it did. */
    async runs(id: string) {
      const { rows } = await h.pool.query<{ version: number; did: number }>(
        `SELECT rule_version AS version, jsonb_array_length(did) AS did
         FROM automation_rule_run WHERE rule_id = $1 ORDER BY created_at`,
        [id],
      );
      return rows.map(({ version, did }) => [version, did]);
    },
  };
}
type Plant = Awaited<ReturnType<typeof plant>>;

const once = async (at: Plant, id: string) => [
  [(await at.stored(id)).version, 1],
];
/** The rules beside it each did their work once, and the event is finished. */
async function othersActedOnce(
  at: Plant,
  beside: Awaited<ReturnType<Plant["beside"]>>,
  event: string,
) {
  assert.equal(await at.waits(event), false, "the event is finished");
  for (const id of Object.values(beside))
    assert.deepEqual(await at.runs(id), await once(at, id));
}

for (const [was, is] of [
  ["readable", "readable"],
  ["readable", "unreadable"],
  ["unreadable", "readable"],
  ["unreadable", "unreadable"],
] as const)
  test(`${was} for the event, ${is} now: ${was === "readable" ? "it runs as it was" : "it is skipped"}, and the rules beside it plan and raise once`, async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const at = await plant();
    const id = await at.on("As it was", raises("As it was"));
    const beside = await at.beside();
    if (was === "unreadable") await at.store(id, LATER);
    const event = await at.created();
    const { version } = await at.stored(id);
    await at.store(id, is === "readable" ? raises("As it is") : LATER);
    for (let pass = 0; pass < 2; pass++) {
      await at.deliver([event]);
      await othersActedOnce(at, beside, event);
      assert.deepEqual(
        await at.runs(id),
        was === "readable" ? [[version, 1]] : [],
      );
    }
    assert.equal((await at.stored(id)).state, "on");
    const said = JSON.stringify(errors.mock.calls.map((c) => c.arguments));
    assert.doesNotMatch(said, /Kept private|close_work_order|As it was/);
    if (was === "readable") assert.equal(errors.mock.callCount(), 0);
  });

test("an event passed over leaves the count at 100, and the next run is the 101st", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  const id = await at.on("Counts", raises("Counts"));
  const some = async (count: number) => {
    const events: string[] = [];
    for (let i = 0; i < count; i++) events.push(await at.created(`Leak ${i}`));
    await at.deliver(events);
    for (const event of events) assert.equal(await at.waits(event), false);
  };
  await some(100);
  assert.equal((await at.runs(id)).length, 100);
  await at.store(id, LATER);
  await some(3);
  assert.equal((await at.runs(id)).length, 100);
  assert.equal((await at.stored(id)).state, "on");
  await at.store(id, raises("Counts"));
  await some(1);
  assert.equal((await at.runs(id)).length, 101);
  const { state, hum_reason } = await at.stored(id);
  assert.deepEqual([state, hum_reason], ["paused_by_hum", "too_many_runs"]);
});

test("a busy record beside one is tried again, and then the others act once", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  const id = await at.on("Later kind", raises("Later kind"));
  const beside = await at.beside();
  await at.store(id, LATER);
  const event = await at.created();
  await at.as(h.admin, async (tx) => {
    await tx.client.query("SELECT 1 FROM location WHERE id = $1 FOR UPDATE", [
      at.line,
    ]);
    await at.deliver([event]);
  });
  assert.ok(await at.waits(event));
  assert.deepEqual(await at.runs(beside.plans), [], "nothing was kept");
  await at.deliver([event]);
  await othersActedOnce(at, beside, event);
  assert.deepEqual(await at.runs(id), []);
});

const failures: [
  name: string,
  fail: (at: Plant, event: string) => Promise<unknown>,
][] = [
  [
    "an action's own database error",
    (at, event) => {
      const take: TakeAction = async (tx) => {
        await tx.client.query("SELECT 1 / 0");
        return null;
      };
      return at.deliver([event], take);
    },
  ],
  [
    "a query for the rules cut off",
    async (at, event) => {
      const holder = await h.pool.connect();
      try {
        await holder.query("BEGIN; LOCK TABLE audit_entry");
        const running = at.deliver([event]);
        for (let cut = 0; cut === 0; ) {
          const { rows } = await h.pool.query<{ query: string }>(
            `SELECT query, pg_cancel_backend(pid) FROM pg_stat_activity
               WHERE datname = current_database() AND wait_event_type = 'Lock'`,
          );
          cut = rows.length;
          for (const { query } of rows) assert.match(query, /automation_rule/);
        }
        await running;
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    },
  ],
];
for (const [name, fail] of failures)
  test(`${name} isn't taken for one that can't be read: the event is tried again`, async (t) => {
    t.mock.method(console, "error", () => {});
    const at = await plant();
    const id = await at.on("As it was", raises("As it was"));
    const beside = await at.beside();
    const { version } = await at.stored(id);
    const event = await at.created();
    // So the engine looks the rule up in the audit trail.
    await at.store(id, raises("As it is"));
    await fail(at, event);
    assert.ok(await at.waits(event));
    for (const rule of [id, ...Object.values(beside)])
      assert.deepEqual(await at.runs(rule), []);
    await at.deliver([event]);
    await othersActedOnce(at, beside, event);
    assert.deepEqual(await at.runs(id), [[version, 1]]);
  });

for (const position of ["above", "between", "below", "paused", "moved"])
  test(`planning preview and delivery with an unreadable rule: ${position}`, async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const at = await plant();
    const { planner, site } = at;
    const crew = await at.make("site_crew", { site_id: site, name: "Crew B" });
    const actions: RuleAction[] = [{ kind: "fill_crew", value: crew }];
    const first = await at.on("First", actions);
    const bad = await at.on("Later", raises("Later"));
    const second = await at.on("Second", actions);
    if (position === "paused") await at.pause(planner, site, bad);
    if (position === "above")
      await at.reorder(planner, site, [bad, first, second]);
    if (position === "below")
      await at.reorder(planner, site, [first, second, bad]);
    if (position === "moved")
      await at.reorder(planner, site, [second, bad, first]);
    await at.store(bad, LATER);
    const order = await at.raise();
    const snapshot = () =>
      Promise.all(
        [first, bad, second].map(async (id) => [
          await at.stored(id),
          await at.runs(id),
        ]),
      );
    const before = await snapshot();
    const fills = async (id?: string) => {
      const response = await at.call(
        planner,
        "POST",
        `/api/sites/${site}/automation-rules/preview`,
        { id, ...at.rule({ conditions: [], actions }) },
      );
      assert.equal(response.status, 200, response.text);
      const match = response
        .json()
        .matches.find((m: { record_id: string }) => m.record_id === order);
      return match.planning.length;
    };
    assert.equal(await fills(), 0);
    assert.equal(await fills(randomUUID()), 0);
    assert.equal(await fills(bad), position === "above" ? 1 : 0);
    const preview = [await fills(first), await fills(second)];
    assert.deepEqual(preview, position === "moved" ? [0, 1] : [1, 0]);
    assert.deepEqual(await snapshot(), before);
    assert.equal(errors.mock.callCount(), 0);
    await at.run([order]);
    assert.deepEqual(await at.runs(bad), []);
    assert.deepEqual(
      await Promise.all(
        [first, second].map(async (id) => (await at.runs(id))[0]?.[1] ?? 0),
      ),
      preview,
    );
  });

test("a held reading sends nothing until acceptance and then notifies once beside an unreadable rule", async () => {
  const at = await plant();
  const { site, planner, pump, tech } = at;
  const meter = await at.make("meter", {
    site_id: site,
    asset_id: pump,
    name: "Bearing temperature",
    kind: "counter",
    unit: "°C",
  });
  const notify = (name: string) =>
    at.addOn(
      planner,
      site,
      at.rule({
        name,
        event: "meter_reading_confirmed",
        conditions: [
          {
            kind: "reading",
            value: { meter_id: meter, is: "over", limit: 90, unit: "°C" },
          },
        ],
        actions: [{ kind: "notify", people: [tech], roles: [], crews: [] }],
      }),
    );
  const bad = await notify("Later");
  const good = await notify("Hot");
  await at.store(bad, LATER);
  const reading = randomUUID();
  await at.as(planner, (tx) =>
    tx.client.query(
      `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at, held, unannounced)
     VALUES ($1, $2, $3, 95, 'typed', now(), true, true)`,
      [reading, site, meter],
    ),
  );
  const notices = async () => {
    await dispatchEvents(h.appPool);
    return (
      await h.pool.query(
        "SELECT person_id FROM notification WHERE site_id = $1 AND kind = 'automation_rule_notice'",
        [site],
      )
    ).rows;
  };
  assert.equal(
    (
      await h.pool.query("SELECT id FROM hum_event WHERE record_id = $1", [
        reading,
      ])
    ).rowCount,
    0,
  );
  assert.deepEqual(await notices(), []);
  for (const id of [good, bad]) assert.deepEqual(await at.runs(id), []);
  await at.as(planner, (tx) => settleLateReading(tx, site, reading, null));
  await at.run([reading], "meter_reading_confirmed");
  assert.deepEqual(await at.runs(good), await once(at, good));
  assert.deepEqual(await at.runs(bad), []);
  assert.deepEqual(await notices(), [{ person_id: tech }]);
});

async function noTrace(at: Plant, ids: string[]) {
  for (const id of ids) assert.deepEqual(await at.runs(id), []);
  for (const sql of [
    "SELECT 1 FROM audit_entry WHERE source_id = ANY($1::uuid[]) OR caused_by_rule = ANY($1::uuid[])",
    "SELECT 1 FROM hum_event WHERE caused_by_rule = ANY($1::uuid[]) OR payload->>'rule_id' = ANY($1::text[])",
  ])
    assert.equal((await h.pool.query(sql, [ids])).rowCount, 0, sql);
}

for (const unreadable of [false, true])
  test(`one event runs only eligible versions in order, removed and author-lost rules unreadable: ${unreadable}`, async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const at = await plant();
    const { site, planner } = at;
    const other = await at.member("Sample Builder", "Planner");
    const first = await at.on("First", raises("First"));
    const edited = await at.on("Edited", raises("Original"));
    const bad = await at.on("Future", raises("Future"));
    const now = await at.on("Now", raises("Before"));
    const crew = await at.make("site_crew", { site_id: site, name: "Crew C" });
    const both: RuleAction[] = [
      { kind: "fill_crew", value: crew },
      ...raises("Forbidden"),
    ];
    const removed = await at.on("Removed", both);
    const paused = await at.on("Paused", both);
    const lost = await at.addOn(
      other.person,
      site,
      at.rule({ name: "Lost", conditions: [], actions: both }),
    );
    await at.store(bad, LATER);
    if (unreadable) for (const id of [removed, lost]) await at.store(id, LATER);
    const event = await at.created();
    const allowed = [first, edited, now];
    const expected = await Promise.all(
      allowed.map(async (id) => ({
        id,
        version: (await at.stored(id)).version,
      })),
    );
    await at.store(edited, raises("Changed"));
    await at.store(now, LATER);
    await at.remove("automation_rule", removed, planner);
    await at.edit("automation_rule", paused, {
      state: "paused",
      state_by: planner,
      state_at: new Date(),
    });
    await at.edit("site_member", other.membership, { roles: ["Technician"] });
    const before = await at.stored(bad);
    for (let pass = 0; pass < 2; pass++) {
      await at.deliver([event]);
      assert.equal(await at.waits(event), false);
      assert.deepEqual(
        (
          await h.pool.query(
            `SELECT r.rule_id AS id,r.rule_version AS version FROM automation_rule_run r
      JOIN audit_entry a ON a.record_id=r.id AND a.action='create' AND a.table_name='automation_rule_run'
      WHERE r.event_id=$1 ORDER BY a.id`,
            [event],
          )
        ).rows,
        expected,
      );
      assert.deepEqual(
        (
          await h.pool.query(
            "SELECT title,crew_id FROM work_order WHERE site_id=$1 ORDER BY code",
            [site],
          )
        ).rows,
        ["Seal leaks", "First", "Original", "Before"].map((title) => ({
          title,
          crew_id: null,
        })),
      );
      await noTrace(at, [bad, removed, paused, lost]);
      assert.deepEqual(await at.stored(bad), before);
    }
    await dispatchEvents(h.appPool);
    assert.equal(
      (
        await h.pool.query(
          "SELECT 1 FROM notification WHERE site_id=$1 AND kind='automation_rule_notice'",
          [site],
        )
      ).rowCount,
      0,
    );
    assert.deepEqual(
      errors.mock.calls.map((c) => String(c.arguments[0])),
      Array(2).fill(
        `automation_rules skipped rule ${bad} for event ${event}: actions does not read`,
      ),
    );
  });

test("a stored-list database failure reaches the preview caller", async () => {
  const at = await plant();
  const id = await at.on("Later", raises("Later"));
  await at.store(id, LATER);
  const pool = new pg.Pool({ ...h.appPool.options, lock_timeout: 200 });
  const holder = await h.pool.connect();
  try {
    await holder.query("BEGIN");
    await holder.query("LOCK TABLE automation_rule IN ACCESS EXCLUSIVE MODE");
    await assert.rejects(
      createAutomationRulesService({ pool }).preview(
        at.planner,
        at.site,
        at.rule({ actions: [{ kind: "fill_lead", value: at.tech }] }),
      ),
      { code: "55P03" },
    );
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
    await pool.end();
  }
});

for (const failure of ["40001", "40P01", "idle", "during"])
  test(`a connection or transaction failure beside an unreadable rule leaves the event waiting: ${failure}`, async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const at = await plant();
    const bad = await at.on("Future", raises("Future"));
    const beside = await at.beside();
    await at.store(bad, LATER);
    await at.deliver([]);
    const event = await at.created();
    const pool = new pg.Pool({ ...h.appPool.options, max: 1 });
    const drop = async (pid: number) =>
      assert.equal(
        (await h.pool.query("SELECT pg_terminate_backend($1) AS ended", [pid]))
          .rows[0].ended,
        true,
      );
    try {
      if (failure === "idle") {
        const { rows } = await pool.query("SELECT pg_backend_pid() AS pid");
        const error = emitted(pool, "error");
        await drop(rows[0].pid);
        const [lost] = await error;
        assert.equal(lost.code, "57P01");
        assert.equal(errors.mock.callCount(), 0);
      } else {
        pool.on("connect", (client) => client.on("error", () => {}));
        let calls = 0;
        const take: TakeAction = async (tx) => {
          if (++calls === 2) {
            if (failure === "during") {
              const { rows } = await tx.client.query(
                "SELECT pg_backend_pid() AS pid",
              );
              await drop(rows[0].pid);
            } else
              await tx.client.query(
                `DO $$ BEGIN RAISE EXCEPTION USING ERRCODE='${failure}'; END $$`,
              );
          }
          return { kind: "sample" };
        };
        const reading = runAutomationRules(pool, { take });
        if (failure === "during")
          await assert.rejects(
            reading,
            /connection|terminat|ECONNRESET|EPIPE/i,
          );
        else {
          await reading;
          assert.ok(
            errors.mock.calls.some((c) =>
              c.arguments
                .join(" ")
                .includes(`could not read event ${event}: error ${failure}`),
            ),
          );
        }
        assert.equal(calls, 2);
      }
      assert.ok(await at.waits(event));
      await noTrace(at, [bad, ...Object.values(beside)]);
      await at.deliver([event]);
      await othersActedOnce(at, beside, event);
      await noTrace(at, [bad]);
    } finally {
      await pool.end();
    }
  });
