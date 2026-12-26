import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  type AutomationRule,
  addDays,
  parseAutomationRuleRuns,
  parseAutomationRules,
  siteToday,
  siteWeekBounds,
  weekStartOf,
} from "@hum/session";
import { runAutomationRules } from "../src/automation-engine.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** Taking a rule off the list, how often it ran, what it did, and the date of a restore (#1494). */

let h: SyncHarness;

before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

type Plant = Awaited<ReturnType<typeof automationPlant>>;
const base = (at: Plant) => `/api/sites/${at.site}/automation-rules`;
const listed = async (at: Plant, who = at.planner) =>
  parseAutomationRules(await at.read(who, base(at))).rules;
const ruleOf = async (at: Plant, id: string) =>
  (await listed(at)).find((r) => r.id === id) ?? assert.fail();
const remove = (
  at: Plant,
  who: Parameters<Plant["call"]>[0],
  id: string,
  version: number | string,
) => at.call(who, "DELETE", `${base(at)}/${id}?version=${version}`);
const runs = async (at: Plant, id: string, query = "", who = at.planner) =>
  parseAutomationRuleRuns(await at.read(who, `${base(at)}/${id}/runs${query}`));
const names = (rules: readonly AutomationRule[]) => rules.map((r) => r.name);
const rowsOf = async (site: string) =>
  (
    await h.pool.query<{ name: string; position: number; removed: boolean }>(
      `SELECT name, position, deleted_at IS NOT NULL AS removed
       FROM automation_rule WHERE site_id = $1 ORDER BY removed, position`,
      [site],
    )
  ).rows.map((r) => [r.name, r.position, r.removed]);
const entriesOf = async (site: string) =>
  (
    await h.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_entry WHERE site_id = $1 AND table_name = 'automation_rule'",
      [site],
    )
  ).rows[0]?.n;

test("a removed rule leaves the list, the rest close up, and the same call again changes nothing", async () => {
  const at = await automationPlant(h);
  const ids: string[] = [];
  for (const name of ["One", "Two", "Three"])
    ids.push(await at.add(at.planner, at.site, at.rule({ name })));
  const [, two = ""] = ids;
  const { version } = await ruleOf(at, two);
  const gone = await remove(at, at.planner, two, version);
  assert.equal(gone.status, 200, gone.text);
  assert.deepEqual(names(parseAutomationRules(gone.json()).rules), [
    "One",
    "Three",
  ]);
  const left = [
    ["One", 1, false],
    ["Three", 2, false],
    ["Two", 2, true],
  ];
  assert.deepEqual(await rowsOf(at.site), left);

  const entries = await entriesOf(at.site);
  const again = await remove(at, at.planner, two, version);
  assert.deepEqual([again.status, again.text], [200, gone.text]);
  assert.equal(await entriesOf(at.site), entries);
  assert.deepEqual(await rowsOf(at.site), left);
});

test("anyone who may build rules here removes one in any state, and nobody else does", async () => {
  const at = await automationPlant(h);
  const manager = (await at.member("Mona Manager", "Manager")).person;
  const add = (name: string) =>
    at.addOn(at.planner, at.site, at.rule({ name }));
  const on = await add("On");
  const refusals = [
    [(await at.member("Vera Viewer", "Viewer")).person, 403],
    [(await at.member("Sam Supervisor", "Supervisor")).person, 403],
    [await h.person("From Elsewhere"), 404],
  ] as const;
  const { version } = await ruleOf(at, on);
  for (const [who, status] of refusals)
    assert.equal((await remove(at, who, on, version)).status, status);
  assert.deepEqual(names(await listed(at)), ["On"]);

  const states = {
    New: { state: "new" },
    Paused: { state: "paused" },
    "By Hum": {
      state: "paused_by_hum",
      state_by: null,
      hum_reason: "too_many_runs",
    },
    Restored: { state_seq: 0 },
  };
  for (const [name, values] of Object.entries(states)) {
    const id =
      name === "New"
        ? await at.add(at.planner, at.site, at.rule({ name }))
        : await add(name);
    if (name !== "New")
      await at.edit("automation_rule", id, values, "system:sample");
  }
  for (const rule of await listed(at)) {
    const gone = await remove(at, manager, rule.id, rule.version);
    assert.equal(gone.status, 200, `${rule.name} ${gone.text}`);
  }
  assert.deepEqual(await listed(at), []);
});

test("a rule somebody changed since isn't removed; one only moved, paused or switched on is", async () => {
  const at = await automationPlant(h);
  const manager = (await at.member("Mona Manager", "Manager")).person;
  for (const change of [
    { name: "Another name" },
    { event: "work_order_status_moved" },
    { conditions: [] },
    {
      actions: [{ kind: "notify", people: [], roles: ["Planner"], crews: [] }],
    },
  ] as const) {
    const id = await at.add(at.planner, at.site, at.rule());
    const { version } = await ruleOf(at, id);
    await at.change(manager, at.site, id, change as object);
    const refused = await remove(at, at.planner, id, version);
    assert.equal(refused.status, 409);
    assert.equal(refused.json().error, "automation_rule_changed");
    assert.equal(refused.json().by, "Mona Manager");
    const seen = await ruleOf(at, id);
    assert.equal((await remove(at, at.planner, id, seen.version)).status, 200);
  }
  const first = await at.add(at.planner, at.site, at.rule({ name: "First" }));
  const id = await at.add(at.planner, at.site, at.rule({ name: "Moved" }));
  const { version } = await ruleOf(at, id);
  await at.switchOn(manager, at.site, id);
  await at.pause(manager, at.site, id);
  await at.reorder(manager, at.site, [id, first]);
  assert.equal((await remove(at, at.planner, id, version)).status, 200);
  assert.deepEqual(names(await listed(at)), ["First"]);
});

test("a removal Hum can't read is refused, and a rule the site never had isn't found", async () => {
  const at = await automationPlant(h);
  const other = await automationPlant(h, "Example Quarry");
  const id = await at.add(at.planner, at.site, at.rule());
  const theirs = await other.add(other.planner, other.site, other.rule());
  for (const version of ["", "1.5", "x"])
    assert.equal((await remove(at, at.planner, id, version)).status, 400);
  assert.equal(
    (await at.call(at.planner, "DELETE", `${base(at)}/${id}`)).status,
    400,
  );
  for (const missing of [randomUUID(), theirs, "not-an-id"])
    assert.equal((await remove(at, at.planner, missing, 1)).status, 404);
  assert.equal((await listed(at)).length, 1);
  assert.equal((await listed(other, other.planner)).length, 1);
});

test("once a rule is removed no event runs it, those already waiting included, and a run under way finishes first", async () => {
  const at = await automationPlant(h);
  const id = await at.addOn(at.planner, at.site, at.rule());
  const { version } = await ruleOf(at, id);
  const [first, waiting] = [await at.raise("First"), await at.raise("Waits")];
  const eventOf = async (record: string) =>
    (
      await h.pool.query<{ id: string }>(
        "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'work_order_created'",
        [record],
      )
    ).rows[0]?.id ?? assert.fail();
  let removing: ReturnType<typeof remove> | undefined;
  let answered = false;
  await at.deliver([await eventOf(first)], async () => {
    removing = remove(at, at.planner, id, version);
    removing.then(() => {
      answered = true;
    });
    for (const end = Date.now() + 5_000; Date.now() < end; ) {
      const { rows } = await h.pool.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (rows.length > 0) break;
    }
    assert.equal(answered, false, "the removal landed in the middle of a run");
    return { kind: "notify" };
  });
  assert.equal((await removing)?.status, 200);
  await at.deliver([await eventOf(waiting)]);
  await at.run([await at.raise("Later")]);
  await runAutomationRules(h.appPool);
  const { rows } = await h.pool.query(
    "SELECT record_id FROM automation_rule_run WHERE rule_id = $1",
    [id],
  );
  assert.deepEqual(rows, [{ record_id: first }]);
});

test("a rule's runs are counted in its site's week, those with nothing to do included", async () => {
  const at = await automationPlant(h);
  // Its Monday starts ten hours into the UTC Sunday.
  const zone = "Pacific/Kiritimati";
  await at.edit("site", at.site, { time_zone: zone });
  const id = await at.addOn(at.planner, at.site, at.rule());
  assert.deepEqual((await ruleOf(at, id)).runs, { week: 0, last: null });

  const { start } = siteWeekBounds(
    weekStartOf(siteToday(new Date(), zone)),
    zone,
  );
  const ran = async (when: number, did: unknown[]) => {
    const run = await at.make("automation_rule_run", {
      site_id: at.site,
      rule_id: id,
      rule_version: 1,
      event_id: randomUUID(),
      event: "asset_changed",
      record_table: "asset",
      record_id: at.pump,
      did: JSON.stringify(did),
    });
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(
        "UPDATE automation_rule_run SET created_at = $2 WHERE id = $1",
        [run, new Date(when)],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
  };
  const monday = new Date(start).getTime();
  await ran(monday - 60_000, [{ kind: "notify" }]);
  const before = new Date(monday - 60_000).toISOString();
  assert.deepEqual((await ruleOf(at, id)).runs, { week: 0, last: before });
  await ran(monday + 60_000, []);
  const last = new Date(monday + 60_000).toISOString();
  assert.deepEqual((await ruleOf(at, id)).runs, { week: 1, last });
});

test("what a rule did is listed newest first, a page at a time, without what did nothing", async () => {
  const at = await automationPlant(h);
  const id = await at.addOn(at.planner, at.site, at.rule());
  assert.deepEqual(await runs(at, id), { runs: [], next: null });
  const orders: string[] = [];
  for (let i = 0; i < 4; i++) orders.push(await at.raise(`Leak ${i}`));
  await at.run(orders);
  const idle = await at.raise("Nothing to do");
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1",
    [idle],
  );
  await at.deliver(
    rows.map((r) => r.id),
    async () => null,
  );
  const all = await runs(at, id);
  assert.deepEqual(
    all.runs.map((r) => [r.record_table, r.record_id, r.name, r.did]),
    [3, 2, 1, 0].map((i) => [
      "work_order",
      orders[i],
      `Leak ${i}`,
      "Notice raised",
    ]),
  );
  assert.ok(all.runs.every((r) => /^WO-\d+$/.test(r.code ?? "")));
  assert.equal(all.next, null);
  const service = createAutomationRulesService({ pool: h.appPool });
  const page = async (before: string | null) => {
    const read = await service.runs(at.planner, at.site, id, before, 3);
    return "error" in read ? assert.fail(read.error) : read;
  };
  const first = await page(null);
  assert.deepEqual(first, {
    runs: all.runs.slice(0, 3),
    next: all.runs[2]?.id,
  });
  assert.deepEqual(await page(first.next), {
    runs: all.runs.slice(3),
    next: null,
  });
  assert.deepEqual(
    await runs(at, id, `?before=${first.next}`),
    { runs: all.runs.slice(3), next: null },
    "and the same over the API",
  );
  assert.equal((await ruleOf(at, id)).runs.week, 5);
  const bad = await at.call(
    at.planner,
    "GET",
    `${base(at)}/${id}/runs?before=x`,
  );
  assert.equal(bad.status, 400);

  const made = await at.addOn(
    at.planner,
    at.site,
    at.rule({ event: "asset_created", conditions: [] }),
  );
  const fans: string[] = [];
  for (const name of ["Spare fan", "Main fan"])
    fans.push(
      await at.make("asset", {
        site_id: at.site,
        name,
        location_id: at.line,
      }),
    );
  await at.run(fans, "asset_created");
  const shown = async () => (await runs(at, made)).runs.map((r) => r.name);
  assert.deepEqual(await shown(), ["Main fan", "Spare fan"]);
  await at.remove("asset", fans[1] ?? "");
  assert.deepEqual(await shown(), ["Spare fan"]);
});

test("what a rule did is read by those who may build rules here, for a rule on the list", async () => {
  const at = await automationPlant(h);
  const id = await at.addOn(at.planner, at.site, at.rule());
  await at.run([await at.raise()]);
  const get = async (who: string, rule: string) =>
    (await at.call(who, "GET", `${base(at)}/${rule}/runs`)).status;
  assert.equal(await get(at.planner, id), 200);
  assert.equal(await get(at.tech, id), 403);
  assert.equal(
    await get((await at.member("Vera Viewer", "Viewer")).person, id),
    403,
  );
  assert.equal(await get(at.planner, randomUUID()), 404);
  const { version } = await ruleOf(at, id);
  await remove(at, at.planner, id, version);
  assert.equal(await get(at.planner, id), 404);
  await at.edit("site_member", at.plannerRole, { roles: ["Viewer"] });
  assert.equal(await get(at.planner, id), 403);
});

test("a paused rule needs its preview again once what it matches or does has changed", async () => {
  const at = await automationPlant(h);
  const people = [
    at.tech,
    (await at.member("Olu Sample", "Supervisor")).person,
  ];
  const crews: string[] = [];
  for (const name of ["Crew A", "Crew B"])
    crews.push(
      await at.make("site_crew", {
        site_id: at.site,
        name,
        member_ids: JSON.stringify(people),
      }),
    );
  const tell = (over: object = {}) => ({
    kind: "notify" as const,
    people: [...people].sort(),
    roles: ["Planner" as const, "Supervisor" as const],
    crews: [...crews].sort(),
    ...over,
  });
  const rule = at.rule({
    conditions: [
      { kind: "work_type", value: "breakdown" },
      { kind: "urgency", value: "normal" },
    ],
    actions: [tell()],
  });
  const id = await at.add(at.planner, at.site, rule);
  const resume = async () => {
    const { version } = await ruleOf(at, id);
    return at.call(at.planner, "POST", `${base(at)}/${id}/switch-on`, {
      version,
    });
  };
  const cases = [
    [{ name: "Another name" }, false],
    [{ conditions: [...rule.conditions].reverse() }, false],
    [
      {
        actions: [
          tell({
            people: [...people].sort().reverse(),
            roles: ["Supervisor", "Planner"],
            crews: [...crews].sort().reverse(),
          }),
        ],
      },
      false,
    ],
    [{ conditions: rule.conditions.slice(1) }, true],
    [{ event: "work_order_status_moved" }, true],
    [{ actions: [tell({ people: [at.tech] })] }, true],
    [{ actions: [tell({ roles: ["Planner"] })] }, true],
    [{ actions: [tell({ crews: [] })] }, true],
  ] as const;
  for (const [change, needed] of cases)
    for (const from of ["paused", "on"] as const) {
      const label = `${JSON.stringify(change)} while ${from}`;
      const now = await ruleOf(at, id);
      await at.change(at.planner, at.site, id, rule);
      if (now.state.kind !== "on") await at.switchOn(at.planner, at.site, id);
      else {
        await at.pause(at.planner, at.site, id);
        await at.switchOn(at.planner, at.site, id);
      }
      if (from === "paused") await at.pause(at.planner, at.site, id);
      await at.change(at.planner, at.site, id, change as object);
      if (from === "on") {
        assert.equal((await ruleOf(at, id)).state.kind, "on", label);
        await at.pause(at.planner, at.site, id);
      }
      assert.equal((await ruleOf(at, id)).needs_preview, needed, label);
      const answer = await resume();
      assert.equal(answer.status, needed ? 409 : 200, label);
      if (needed) assert.equal(answer.json().error, "preview_needed");
      // Changed back, it is what was previewed.
      if (needed) {
        await at.change(at.planner, at.site, id, rule);
        assert.equal((await ruleOf(at, id)).needs_preview, false, label);
      }
    }
});

test("a notice keeps the rule's name from when it was raised, and an older one has today's", async () => {
  const at = await automationPlant(h);
  const id = await at.addOn(at.planner, at.site, at.rule({ name: "Then" }));
  const orders = [await at.raise("New notice"), await at.raise("Old notice")];
  await at.run(orders);
  // As one from before a notice held the name.
  await h.pool.query(
    `UPDATE hum_event SET payload = payload - 'rule_name'
     WHERE kind = 'automation_rule_notice' AND record_id = $1`,
    [orders[1]],
  );
  await at.change(at.planner, at.site, id, { name: "Now" });
  await dispatchEvents(h.appPool);
  const { version } = await ruleOf(at, id);
  await remove(at, at.planner, id, version);
  const inbox = await createNotificationsService({ pool: h.appPool }).list(
    at.tech,
    "all",
    null,
    at.site,
  );
  assert.ok(!("error" in inbox));
  const shown = inbox.notifications.map((n) => [
    n.record_id,
    n.what.params.rule,
  ]);
  assert.deepEqual(
    new Map(shown as [string, string][]),
    new Map([
      [orders[0], "Then"],
      [orders[1], "Now"],
    ]),
  );
});

const recordRestore = (at: Plant, on: Date) =>
  at.as("system:restore", (tx) =>
    tx.client.query(
      `INSERT INTO audit_entry (organisation_id, table_name, record_id, action,
         after_value, sync_seq, created_at, created_by)
       SELECT id, 'restore_completion', gen_random_uuid(), 'restore',
         '{"version": "0.0.0"}', nextval('hum_sync_seq'), $1, 'system:restore'
       FROM organisation`,
      [on],
    ),
  );

/** Puts back the install's identity as a restore does, after the entry it keeps `on` its day. */
async function restore(at: Plant, on?: Date): Promise<void> {
  if (on) await recordRestore(at, on);
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
}

test("a rule off since a restore has that restore's day at its site, and no other's", async () => {
  const at = await automationPlant(h);
  const id = await at.addOn(at.planner, at.site, at.rule());
  const state = async () => (await ruleOf(at, id)).state;
  await restore(at);
  assert.deepEqual(await state(), { kind: "restored", at: null });

  // 23:30 in UTC on the 23rd is the 24th in Berlin.
  const today = siteToday(new Date(), "Europe/Berlin");
  await restore(at, new Date(`${addDays(today, -3)}T23:30:00Z`));
  assert.deepEqual(await state(), {
    kind: "restored",
    at: addDays(today, -2),
  });
  // What happens after it changes nothing.
  await at.raise();
  assert.deepEqual(await state(), { kind: "restored", at: addDays(today, -2) });

  await restore(at);
  assert.deepEqual(
    await state(),
    { kind: "restored", at: null },
    "a restore that kept no entry isn't dated by the one before",
  );
  await restore(at, new Date(`${today}T10:00:00Z`));
  assert.deepEqual(await state(), { kind: "restored", at: today });
  await recordRestore(at, new Date(`${addDays(today, 5)}T10:00:00Z`));
  assert.deepEqual(
    await state(),
    { kind: "restored", at: today },
    "an entry from after the restore doesn't date it",
  );

  const admin = await at.member("Ana Admin", "Admin");
  await at.switchOn(admin.person, at.site, id);
  assert.equal((await state()).kind, "on");
});

test("a mixed list exposes only row details and removal respects site access and retries", async () => {
  const at = await automationPlant(h);
  const { planner, site, tech } = at;
  const first = await at.add(planner, site, at.rule({ name: "First" }));
  const bad = await at.add(planner, site, at.rule({ name: "Middle" }));
  const last = await at.add(planner, site, at.rule({ name: "Last" }));
  await at.edit(
    "automation_rule",
    bad,
    {
      conditions: JSON.stringify([{ kind: "unknown", value: "Sample secret" }]),
    },
    planner,
  );
  const raw = await at.read(planner, base(at));
  assert.ok(!JSON.stringify(raw).includes("Sample secret"));
  const view = parseAutomationRules(raw);
  assert.deepEqual(
    view.rules.map((r) => r.id),
    [first, last],
  );
  const version = view.unavailable?.[0]?.version ?? assert.fail();
  assert.deepEqual(view.unavailable, [
    { id: bad, name: "Middle", position: 2, version },
  ]);
  for (const [actor, status] of [
    [tech, 403],
    [await h.person("Other Site"), 404],
  ] as const) {
    assert.equal((await at.call(actor, "GET", base(at))).status, status);
    assert.equal((await remove(at, actor, bad, version)).status, status);
  }
  const manager = (await at.member("Sample Manager", "Manager")).person;
  const gone = await remove(at, manager, bad, version);
  assert.equal(gone.status, 200, gone.text);
  assert.deepEqual(names(parseAutomationRules(gone.json()).rules), [
    "First",
    "Last",
  ]);
  const count = await entriesOf(site);
  assert.equal((await remove(at, manager, bad, version)).text, gone.text);
  assert.equal(await entriesOf(site), count);
  await at.switchOn(planner, site, last);
  assert.equal((await ruleOf(at, last)).state.kind, "on");
});

test("an unreadable rule retains only the current restore date through mixed and last removal", async () => {
  const at = await automationPlant(h);
  const { site, planner } = at;
  const read = async () =>
    parseAutomationRules(await at.read(planner, base(at)));
  const id = await at.add(planner, site, at.rule({ name: "Only rule" }));
  await at.edit(
    "automation_rule",
    id,
    { actions: '[{"kind":"future"}]' },
    planner,
  );
  assert.deepEqual((await read()).rules, []);
  assert.equal((await read()).unavailable?.[0]?.restored_on, undefined);
  const today = siteToday(new Date(), "Europe/Berlin");
  await restore(at, new Date(`${today}T10:00:00Z`));
  assert.equal((await read()).unavailable?.[0]?.restored_on, today);
  // A write separates the two restore boundaries in the sync sequence.
  await at.raise();
  await restore(at);
  assert.equal((await read()).unavailable?.[0]?.restored_on, null);
  const healthy = await at.add(planner, site, at.rule({ name: "New rule" }));
  const mixed = await read();
  assert.equal(mixed.rules[0]?.state.kind, "new");
  assert.equal(mixed.unavailable?.[0]?.restored_on, null);
  const only = parseAutomationRules(
    (
      await remove(
        at,
        planner,
        healthy,
        mixed.rules[0]?.version ?? assert.fail(),
      )
    ).json(),
  );
  assert.deepEqual(only.rules, []);
  const last = only.unavailable?.[0] ?? assert.fail();
  assert.equal(last.restored_on, null);
  const empty = parseAutomationRules(
    (await remove(at, planner, id, last.version)).json(),
  );
  assert.deepEqual(empty.rules, []);
  assert.equal(empty.unavailable, undefined);
});
