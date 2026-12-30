import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, test } from "node:test";
import {
  type ActorTx,
  type AuditEntry,
  createRecord,
  readAuditTrail,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AutomationRuleInput,
  notificationWhat,
  type Role,
  type RoleChange,
} from "@hum/session";
import type { PoolClient } from "pg";
import {
  runAutomationRules,
  type TakeAction,
} from "../src/automation-engine.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationSteps } from "./automation-steps.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/** Hum pausing a rule by itself: the safety valve, and an author who may no longer build rules (#1504, Automation rules 5 and 9). */

let h: SyncHarness;
let steps: ReturnType<typeof automationSteps>;
let planner: string;
let siteAdmin: string;
let tech: string;
let bearer: Record<string, string>;

before(async () => {
  h = await startSyncHarness();
  steps = automationSteps(h.appPool, h.pool);
  planner = await h.person("Sample Planner");
  siteAdmin = await h.person("Sample Site Admin");
  tech = await h.person("Sample Technician");
  const session = await h.signIn(h.admin);
  bearer = h.bearer(session.token);
  // A call a minute after the last one marks its session seen. Whole-table
  // comparisons below would count that on a slow run, so it isn't due for a day.
  await as(h.admin, (tx) =>
    tx.client.query(
      "UPDATE auth_session SET last_seen_at = clock_timestamp() + interval '1 day' WHERE device_id = $1",
      [session.device_id],
    ),
  );
});
after(() => h?.close());

const unfinished = new Set<PoolClient>();
afterEach(() => {
  for (const client of unfinished) client.release(true);
  unfinished.clear();
});
/** A transaction left open until `end`. */
async function open(actor: string) {
  const client = await h.appPool.connect();
  unfinished.add(client);
  await client.query("BEGIN");
  await client.query("SELECT set_config('hum.actor', $1, true)", [actor]);
  return {
    client,
    async end(how: "COMMIT" | "ROLLBACK") {
      await client.query(how);
      unfinished.delete(client);
      client.release();
    },
  };
}

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);
const member = (site: string, person: string, ...roles: Role[]) =>
  as(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: person,
      roles,
    }),
  );

const halls = new Map<string, string>();
let plants = 200;
async function plant() {
  const { id: site } = await h.createSite(
    `Example Plant ${++plants}`,
    [planner],
    ["Planner"],
  );
  await member(site, siteAdmin, "Admin");
  await member(site, tech, "Technician");
  const hall = await as(h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Hall" }),
  );
  halls.set(site, hall.id);
  return site;
}
let people = 0;
/** Someone who may build rules at `site`, and signs in. */
async function author(site: string, ...roles: Role[]) {
  const person = await h.person(`Sample Author ${++people}`);
  await member(site, person, ...roles);
  return person;
}

const ruleNamed = (name: string): AutomationRuleInput => ({
  name,
  event: "work_order_created",
  conditions: [{ kind: "work_type", value: "breakdown" }],
  actions: [{ kind: "notify", people: [tech], roles: [], crews: [] }],
});

/** Raises `count` breakdowns and answers their events, oldest first. */
async function raise(site: string, count = 1): Promise<string[]> {
  const orders: string[] = [];
  for (let i = 0; i < count; i++)
    orders.push(
      await as(planner, async (tx) => {
        const order = await insertWorkOrder(tx, planner, site, {
          asset_id: null,
          location_id: halls.get(site) ?? assert.fail("no hall"),
          title: "Seal leaks",
          work_type: "breakdown",
          sub_type_id: null,
          description: null,
          estimated_hours: null,
          urgency: "normal",
        });
        return order.id;
      }),
    );
  const { rows } = await h.pool.query<{ id: string }>(
    `SELECT id FROM hum_event WHERE kind = 'work_order_created' AND record_id = ANY($1::uuid[])
     ORDER BY array_position($1::uuid[], record_id)`,
    [orders],
  );
  assert.equal(rows.length, count);
  return rows.map((r) => r.id);
}
const happen = async (site: string, count = 1) => {
  const events = await raise(site, count);
  await steps.deliver(events);
  return events;
};

const runsOf = async (rule: string) =>
  (
    await h.pool.query<{ id: string; event_id: string; did: unknown[] }>(
      "SELECT id, event_id, did FROM automation_rule_run WHERE rule_id = $1 ORDER BY created_at",
      [rule],
    )
  ).rows;
/** Set at each switch-on, so a pause leaves it as it was (0193). */
const stateSeq = async (rule: string) =>
  (
    await h.pool.query<{ state_seq: string }>(
      "SELECT state_seq FROM automation_rule WHERE id = $1",
      [rule],
    )
  ).rows[0]?.state_seq;
const pausesOf = async (rule: string) =>
  (
    await h.pool.query<{ payload: object }>(
      `SELECT payload, actor, actor_person_id, source, caused_by_rule, site_id
       FROM hum_event WHERE kind = 'automation_rule_paused' AND record_id = $1
       ORDER BY created_at`,
      [rule],
    )
  ).rows;
const ruleAt = async (site: string, id: string) =>
  (await steps.rules(siteAdmin, site)).find((r) => r.id === id) ??
  assert.fail("no such rule");
/** `on`, `paused`, or why Hum paused it, which it must have recorded. */
const stateOf = async (site: string, id: string) => {
  const { state } = await ruleAt(site, id);
  if (state.kind !== "paused_by_hum") return state.kind;
  assert.ok(state.at, "Hum recorded no pause");
  return state.reason;
};

/** Moves one run back in time, as no write through Hum can. */
async function age(run: string, sql: string) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      `UPDATE automation_rule_run SET created_at = ${sql} WHERE id = $1`,
      [run],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

/** Whom Hum told of a pause at the site, with the words, once every waiting event is sent. */
async function toldOf(site: string, ...asked: string[]) {
  for (;;) {
    await dispatchEvents(h.appPool);
    const { rowCount } = await h.pool.query(
      "SELECT 1 FROM hum_event WHERE dispatched_at IS NULL AND dispatch_after <= now()",
    );
    if (!rowCount) break;
  }
  const told: [string, string | null, string][] = [];
  for (const person of asked) {
    const page = await createNotificationsService({ pool: h.appPool }).list(
      person,
      "all",
      null,
      site,
    );
    if ("error" in page) continue;
    for (const row of page.notifications)
      if (row.kind === "automation_rule_paused")
        for (const { what } of row.items.length > 0 ? row.items : [row])
          told.push([
            person,
            row.title,
            notificationWhat(what.kind, what.params),
          ]);
  }
  return told;
}

const signedByHum = (entry: AuditEntry | undefined) => {
  assert.ok(entry);
  assert.deepEqual(
    {
      by: entry.created_by,
      role: entry.actor_role,
      source: entry.source,
      named: entry.source_id,
      cause: entry.caused_by_rule,
      device: entry.device_id,
    },
    {
      by: "system:automation",
      role: null,
      source: "hum",
      named: null,
      cause: null,
      device: null,
    },
  );
};
const lastEntry = async (rule: string) =>
  (await readAuditTrail(h.pool, "automation_rule", rule)).at(-1);

async function call(method: string, path: string, body?: unknown) {
  const res = await h.app.request(`http://hum.test/api/people/${path}`, {
    method,
    headers: callHeaders(bearer),
    body: JSON.stringify(body ?? {}),
  });
  assert.equal(res.status, 200, await res.clone().text());
}
const endAccess = (person: string) => call("POST", `${person}/end-access`);
const restore = (person: string) => call("POST", `${person}/restore`);
const change = (person: string, body: RoleChange) =>
  call("PATCH", `${person}/roles`, body);
const siteRoles = (person: string, site: string, from: Role[], roles: Role[]) =>
  change(person, { scope: "site", site_id: site, from, roles });

/** Waits until `count` of this database's connections are held up by a lock. */
async function held(count: number) {
  for (const end = Date.now() + 5_000; Date.now() < end; ) {
    const { rows } = await h.pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rows[0].n >= count) return;
  }
  assert.fail(`${count} calls should be waiting on a lock`);
}

test("the 101st run in an hour pauses the rule and takes no action, and the rules after it run as themselves", async () => {
  const site = await plant();
  const busy = await steps.addOn(planner, site, ruleNamed("Hot bearing"));
  await happen(site, 100);
  assert.equal(await stateOf(site, busy), "on");
  assert.equal((await runsOf(busy)).length, 100);
  assert.deepEqual(await pausesOf(busy), []);

  const calm = await steps.addOn(siteAdmin, site, ruleNamed("Calm"));
  const seq = await stateSeq(busy);
  const [event] = await happen(site);
  assert.equal(await stateOf(site, busy), "too_many_runs");
  assert.equal(await stateSeq(busy), seq);
  const runs = await runsOf(busy);
  assert.equal(runs.length, 101);
  assert.deepEqual(runs.at(-1)?.did, []);
  assert.ok(runs.slice(0, 100).every((r) => r.did.length === 1));
  signedByHum(await lastEntry(busy));
  assert.deepEqual(await pausesOf(busy), [
    {
      payload: {
        reason: "too_many_runs",
        rule_name: "Hot bearing",
        author_id: planner,
        person_ids: [planner],
        roles: ["Admin"],
      },
      actor: "system:automation",
      actor_person_id: null,
      source: "hum",
      caused_by_rule: null,
      site_id: site,
    },
  ]);

  const [after] = await runsOf(calm);
  assert.deepEqual(
    [after?.event_id, after?.did],
    [event, [{ kind: "notify" }]],
  );
  for (const entry of await readAuditTrail(
    h.pool,
    "automation_rule_run",
    after?.id ?? "",
  ))
    assert.deepEqual(
      [
        entry.created_by,
        entry.source,
        entry.source_id,
        entry.source_by_id,
        entry.caused_by_rule,
      ],
      ["system:automation", "automation_rule", calm, siteAdmin, calm],
    );

  await happen(site);
  assert.equal((await runsOf(busy)).length, 101);
  assert.equal((await runsOf(calm)).length, 2);
  assert.equal((await pausesOf(busy)).length, 1);
});

test("its author and the site's Admins hear of a pause once each, and nobody else", async () => {
  const site = await plant();
  const both = await author(site, "Planner", "Admin");
  for (const [by, name] of [
    [planner, "By a Planner"],
    [both, "By an Admin"],
  ] as const) {
    const rule = await steps.addOn(by, site, ruleNamed(name));
    await happen(site, 101);
    assert.equal(await stateOf(site, rule), "too_many_runs");
  }
  const words = (name: string) =>
    `Hum paused “${name}”. It ran more than 100 times in an hour.`;
  const heard = await toldOf(site, planner, siteAdmin, both, h.admin, tech);
  assert.deepEqual(
    new Set(heard.map((row) => row.join(" | "))),
    new Set(
      [
        [planner, "By a Planner"],
        ...[siteAdmin, both, h.admin].flatMap((admin) => [
          [admin, "By a Planner"],
          [admin, "By an Admin"],
        ]),
      ].map(([person, name = ""]) => [person, name, words(name)].join(" | ")),
    ),
  );
  assert.equal(heard.length, 7);
});

test("a resumed rule runs for new events only and has a fresh hour, then can pause again", async () => {
  const site = await plant();
  const rule = await steps.addOn(planner, site, ruleNamed("Resumed"));
  const events = await happen(site, 101);
  const [missed = ""] = await happen(site);
  const old = [events[100] ?? "", missed];
  for (let i = 0; i < 2; i++) {
    await steps.switchOn(planner, site, rule);
    await steps.deliver([...old, ...old]);
    assert.equal((await runsOf(rule)).length, 101);
    assert.equal(await stateOf(site, rule), "on");
    await steps.pause(planner, site, rule);
  }
  await steps.switchOn(planner, site, rule);
  assert.equal((await ruleAt(site, rule)).author.id, planner);
  await happen(site, 100);
  assert.equal(await stateOf(site, rule), "on");
  assert.equal((await pausesOf(rule)).length, 1);
  await happen(site);
  assert.equal(await stateOf(site, rule), "too_many_runs");
  assert.equal((await pausesOf(rule)).length, 2);
});

test("a person's own pause, and an event delivered again, change nothing about the count", async () => {
  const site = await plant();
  const rule = await steps.addOn(planner, site, ruleNamed("Counted"));
  const events = await happen(site, 100);
  await steps.deliver(events.slice(0, 5));
  await steps.pause(planner, site, rule);
  await steps.switchOn(planner, site, rule);
  assert.equal(await stateOf(site, rule), "on");
  await happen(site);
  assert.equal(await stateOf(site, rule), "too_many_runs");
});

test("the hour rolls: a run an hour old no longer counts, and one a moment younger does", async () => {
  const site = await plant();
  const rule = await steps.addOn(planner, site, ruleNamed("Rolling"));
  await happen(site, 100);
  const [first, second] = await runsOf(rule);
  await age(first?.id ?? "", "now() - interval '1 hour'");
  await happen(site);
  assert.equal(await stateOf(site, rule), "on");
  await age(second?.id ?? "", "now() - interval '59 minutes 50 seconds'");
  await happen(site);
  assert.equal(await stateOf(site, rule), "too_many_runs");
  assert.equal((await runsOf(rule)).length, 102);
});

test("servers working at once pause it at one run, with one notice", async () => {
  const site = await plant();
  const rule = await steps.addOn(planner, site, ruleNamed("Shared"));
  await happen(site, 98);
  await steps.deliver([]);
  const events = await raise(site, 8);
  await h.pool.query(
    `UPDATE hum_event_read SET read_at = NULL, ready_at = now() WHERE event_id = ANY($1::uuid[])`,
    [events],
  );
  await Promise.all(
    Array.from({ length: 4 }, () => runAutomationRules(h.appPool)),
  );
  const runs = await runsOf(rule);
  assert.equal(runs.length, 101);
  assert.equal(runs.filter((r) => r.did.length === 0).length, 1);
  assert.equal((await pausesOf(rule)).length, 1);
  assert.equal(await stateOf(site, rule), "too_many_runs");
});

test("a later rule's failure takes the pause back with the event, and the retry pauses once", async (t) => {
  t.mock.method(console, "error", () => {});
  const site = await plant();
  const rule = await steps.addOn(planner, site, ruleNamed("First"));
  await happen(site, 100);
  await steps.addOn(planner, site, ruleNamed("Second"));
  const events = await raise(site);
  const fails: TakeAction = async () => {
    throw new Error("the action failed");
  };
  await steps.deliver(events, fails);
  assert.equal(await stateOf(site, rule), "on");
  assert.equal((await runsOf(rule)).length, 100);
  assert.deepEqual(await pausesOf(rule), []);
  await steps.deliver(events);
  assert.equal(await stateOf(site, rule), "too_many_runs");
  assert.equal((await pausesOf(rule)).length, 1);
});

test("each way an author stops building rules here pauses their rules at once, with no event needed", async () => {
  const ways: Record<string, (person: string, site: string) => Promise<void>> =
    {
      "access ends": endAccess,
      "demoted at the site": (person, site) =>
        siteRoles(person, site, ["Planner"], ["Technician"]),
      "taken off the site": (person, site) =>
        siteRoles(person, site, ["Planner"], []),
    };
  for (const [way, stop] of Object.entries(ways)) {
    const site = await plant();
    const gone = await author(site, "Planner");
    const theirs = await steps.addOn(gone, site, ruleNamed("Theirs"));
    const next = await steps.addOn(gone, site, ruleNamed("Theirs too"));
    const kept = await steps.addOn(planner, site, ruleNamed("Kept"));
    await stop(gone, site);
    assert.equal(await stateOf(site, theirs), "author_gone", way);
    assert.equal(await stateOf(site, next), "author_gone", way);
    assert.equal(await stateOf(site, kept), "on", way);
    signedByHum(await lastEntry(theirs));
    assert.deepEqual(
      (await pausesOf(theirs)).map((e) => e.payload),
      [
        {
          reason: "author_gone",
          rule_name: "Theirs",
          author_id: gone,
          person_ids: [],
          roles: ["Admin"],
        },
      ],
      way,
    );
    const name = (await ruleAt(site, theirs)).author.name;
    const words = `Hum paused “Theirs”. ${name} can’t build rules here any more.`;
    const heard = await toldOf(site, gone, planner, siteAdmin, h.admin, tech);
    assert.deepEqual(
      heard.filter(([, title]) => title === "Theirs"),
      [siteAdmin, h.admin].map((admin) => [admin, "Theirs", words]),
      way,
    );
    // The change itself stays the Admin's own.
    const { rows } = await h.pool.query(
      `SELECT DISTINCT created_by, source, actor_role FROM audit_entry
       WHERE (table_name = 'person' AND record_id = $1 AND action = 'update')
          OR (table_name = 'site_member' AND action <> 'create'
              AND after_value ->> 'person_id' = $1::text)`,
      [gone],
    );
    assert.deepEqual(rows, [
      { created_by: h.admin, source: "person", actor_role: "Admin" },
    ]);
  }
});

test("only the last role that lets them build pauses a rule, site by site", async () => {
  const [one, two] = [await plant(), await plant()];
  const person = await author(one, "Planner", "Manager");
  await member(two, person, "Planner");
  const [here, there] = [
    await steps.addOn(person, one, ruleNamed("Here")),
    await steps.addOn(person, two, ruleNamed("There")),
  ];
  const states = async () => [
    await stateOf(one, here),
    await stateOf(two, there),
  ];
  await siteRoles(person, one, ["Planner", "Manager"], ["Planner"]);
  assert.deepEqual(await states(), ["on", "on"]);
  await change(person, { scope: "company", from: null, role: "Admin" });
  await siteRoles(person, one, ["Planner"], ["Technician"]);
  await siteRoles(person, two, ["Planner"], []);
  assert.deepEqual(await states(), ["on", "on"]);
  await siteRoles(person, two, [], ["Planner"]);
  await change(person, { scope: "company", from: "Admin", role: "Viewer" });
  assert.deepEqual(await states(), ["author_gone", "on"]);
  await endAccess(person);
  assert.deepEqual(await states(), ["author_gone", "author_gone"]);
  assert.equal((await pausesOf(here)).length, 1);
  assert.equal((await pausesOf(there)).length, 1);
});

test("a company Admin's rules pause at every site when that role goes", async () => {
  const sites = [await plant(), await plant()];
  const person = await h.person("Sample Company Admin", "Admin");
  const rules: string[] = [];
  for (const site of sites)
    rules.push(await steps.addOn(person, site, ruleNamed("Everywhere")));
  await change(person, { scope: "company", from: "Admin", role: null });
  for (const [i, site] of sites.entries())
    assert.equal(await stateOf(site, rules[i] ?? ""), "author_gone");
});

test("access that ends and comes back between two events leaves the rule paused until someone resumes it", async () => {
  const site = await plant();
  const person = await author(site, "Planner");
  const rule = await steps.addOn(person, site, ruleNamed("Back again"));
  const [before = ""] = await raise(site);
  const seq = await stateSeq(rule);
  await endAccess(person);
  assert.equal(await stateSeq(rule), seq);
  await restore(person);
  const [between = ""] = await raise(site);
  await steps.deliver([before, between]);
  assert.equal(await stateOf(site, rule), "author_gone");
  assert.deepEqual(await runsOf(rule), []);

  await steps.switchOn(planner, site, rule);
  assert.equal((await ruleAt(site, rule)).author.id, planner);
  await steps.deliver([before, between]);
  assert.deepEqual(await runsOf(rule), []);
  const [next] = await happen(site);
  assert.deepEqual(
    (await runsOf(rule)).map((r) => r.event_id),
    [next],
  );
  await endAccess(person);
  assert.equal(await stateOf(site, rule), "on");
  assert.equal((await pausesOf(rule)).length, 1);
});

test("a rule that is not on stays as it is when its author goes", async () => {
  const site = await plant();
  const person = await author(site, "Planner");
  const add = (name: string) => steps.addOn(person, site, ruleNamed(name));
  const off = await steps.add(person, site, ruleNamed("New"));
  const paused = await add("Paused");
  await steps.pause(person, site, paused);
  const restored = await add("Restored");
  await as(h.admin, (tx) =>
    updateRecord(tx, "automation_rule", restored, { state_seq: 0 }),
  );
  const tripped = await add("Tripped");
  await happen(site, 101);
  const versions = async () =>
    (await steps.rules(siteAdmin, site)).map((r) => [r.state.kind, r.version]);
  const was = await versions();
  await endAccess(person);
  assert.deepEqual(await versions(), was);
  assert.deepEqual(
    [
      await stateOf(site, off),
      await stateOf(site, paused),
      await stateOf(site, restored),
      await stateOf(site, tripped),
    ],
    ["new", "paused", "restored", "too_many_runs"],
  );
});

test("a run and a pause write only what the engine keeps, and decide or move no approval", async () => {
  const site = await plant();
  const person = await author(site, "Planner");
  const rule = await steps.addOn(person, site, ruleNamed("Hot bearing"));
  await as(siteAdmin, async (tx) => {
    await updateRecord(tx, "site", site, { approval_rules_on: true });
    await createRecord(tx, "approval_rule", {
      site_id: site,
      position: 1,
      name: "All breakdowns",
      work_type: "breakdown",
      approver_role: "Manager",
      backup_person_id: siteAdmin,
    });
  });
  const hash = "a".repeat(64);
  await as("system:sample", (tx) =>
    createRecord(tx, "request", {
      id: randomUUID(),
      site_id: site,
      location_id: halls.get(site),
      description: "Belt slips",
      token_hash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      device_hash: hash,
      ip_hash: hash,
    }),
  );
  const events = await raise(site, 101);
  const { rows: tables } = await h.pool.query<{ name: string }>(
    `SELECT table_name AS name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
  );
  const contents = () =>
    Promise.all(
      tables.map(async ({ name }) => {
        const { rows } = await h.pool.query<{ sum: string }>(
          `SELECT md5(string_agg(t::text, '' ORDER BY t::text)) AS sum FROM "${name}" t`,
        );
        return [name, rows[0]?.sum] as const;
      }),
    );
  /** The tables `act` changed anything in. */
  const written = async (act: () => Promise<unknown>) => {
    const was = new Map(await contents());
    await act();
    return (await contents())
      .filter(([name, sum]) => sum !== was.get(name))
      .map(([name]) => name)
      .sort();
  };

  const kept = [
    "audit_entry",
    "automation_rule",
    "automation_rule_run",
    "hum_event",
    "hum_event_read",
  ];
  assert.deepEqual(await written(() => steps.deliver(events)), kept);
  assert.equal(await stateOf(site, rule), "too_many_runs");
  const second = await steps.addOn(person, site, ruleNamed("Second"));
  assert.deepEqual(
    await written(() => siteRoles(person, site, ["Planner"], ["Technician"])),
    [...kept.filter((name) => name !== "automation_rule_run"), "site_member"],
  );
  assert.equal(await stateOf(site, second), "author_gone");
});

test("ending access waits for a run under way, and nothing of theirs runs after it", async () => {
  const site = await plant();
  const person = await author(site, "Planner");
  const rule = await steps.addOn(person, site, ruleNamed("Under way"));
  const events = await raise(site, 2);
  let ending: Promise<void> = Promise.resolve();
  let ended = false;
  await steps.deliver(events.slice(0, 1), async () => {
    ending = endAccess(person).then(() => {
      ended = true;
    });
    await held(1);
    assert.equal(ended, false, "access ended in the middle of the run");
    return { kind: "sample" };
  });
  await ending;
  await steps.deliver(events.slice(1));
  assert.equal((await runsOf(rule)).length, 1);
  assert.equal(await stateOf(site, rule), "author_gone");
});

test("a resume that meets its author's end of access never leaves the rule on without an author", async () => {
  const site = await plant();
  const person = await author(site, "Planner");
  const rule = await steps.addOn(person, site, ruleNamed("Met"));
  await steps.pause(planner, site, rule);
  const other = await open(h.admin);
  await updateRecord(
    { actor: h.admin, client: other.client },
    "person",
    person,
    {
      access_ended_at: new Date(),
      access_ended_by: h.admin,
    },
  );
  const resuming = steps.switchOn(planner, site, rule);
  await held(1);
  await other.end("COMMIT");
  await resuming;
  assert.equal(await stateOf(site, rule), "on");
  assert.equal((await ruleAt(site, rule)).author.id, planner);
});

test("access that ends while its author's rule is being resumed waits, then pauses it", async () => {
  const site = await plant();
  const person = await author(site, "Planner");
  const rule = await steps.addOn(person, site, ruleNamed("Resuming"));
  await steps.pause(planner, site, rule);
  const other = await open(h.admin);
  await other.client.query(
    "SELECT 1 FROM automation_rule WHERE id = $1 FOR UPDATE",
    [rule],
  );
  const resuming = steps.switchOn(planner, site, rule);
  await held(1);
  const ending = endAccess(person);
  await held(2);
  await other.end("COMMIT");
  await Promise.all([resuming, ending]);
  assert.equal(await stateOf(site, rule), "author_gone");
  assert.equal((await pausesOf(rule)).length, 1);
});

test("a change that holds the site and then wants the person never deadlocks with one about that person", async () => {
  const addAgent = async (person: string, site: string) => {
    const res = await h.app.request("http://hum.test/api/agents", {
      method: "POST",
      headers: callHeaders(bearer),
      body: JSON.stringify({
        kind: "agent",
        name: "Sample agent",
        acts_for_id: person,
        sites: [{ site_id: site, roles: ["Requester"] }],
        company_role: null,
      }),
    });
    assert.equal(res.status, 201, await res.text());
  };
  const calls: Record<string, (person: string, site: string) => Promise<void>> =
    {
      "end access": endAccess,
      "site role": (person, site) =>
        siteRoles(person, site, ["Planner"], ["Technician"]),
      "company role": (person) =>
        change(person, { scope: "company", from: "Manager", role: "Viewer" }),
      "an agent acting for them": addAgent,
    };
  for (const [name, act] of Object.entries(calls)) {
    const site = await plant();
    await as(h.admin, (tx) =>
      updateRecord(tx, "site", site, { request_sign_in_required: true }),
    );
    const person =
      name === "company role"
        ? await h.person("Sample Company Manager", "Manager")
        : await author(site, "Planner");
    await steps.addOn(person, site, ruleNamed("Held"));
    const other = await open(h.admin);
    await other.client.query("SELECT 1 FROM site WHERE id = $1 FOR UPDATE", [
      site,
    ]);
    const acting = act(person, site);
    await held(1);
    await other.client.query(
      "SELECT 1 FROM person WHERE id = $1 FOR NO KEY UPDATE",
      [person],
    );
    await other.end("COMMIT");
    await acting;
  }
});

test("reorders, runs, role changes and an author's own work at the site never deadlock", async () => {
  const site = await plant();
  const authors = [
    await author(site, "Planner"),
    await author(site, "Planner"),
    await author(site, "Planner"),
  ];
  const rules: string[] = [];
  for (const [i, person] of [...authors, ...authors].entries())
    rules.push(await steps.addOn(person, site, ruleNamed(`Rule ${i}`)));
  await steps.deliver([]);
  await raise(site, 6);
  await h.pool.query(
    `UPDATE hum_event_read SET read_at = NULL, ready_at = now()
     WHERE event_id IN (SELECT id FROM hum_event WHERE site_id = $1)`,
    [site],
  );
  const errors: unknown[] = [];
  const quiet = console.error;
  console.error = (...args) => errors.push(args);
  try {
    // An author's push holds them, then asks for the site.
    const push = await open(authors[0] ?? "");
    await push.client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
      authors[0],
    ]);
    const others = Promise.all([
      ...authors.map((person) => endAccess(person)),
      steps.reorder(planner, site, [...rules].reverse()),
      runAutomationRules(h.appPool),
      runAutomationRules(h.appPool),
    ]);
    await held(1);
    await push.client.query("SELECT 1 FROM site WHERE id = $1 FOR SHARE", [
      site,
    ]);
    await push.end("COMMIT");
    await others;
  } finally {
    console.error = quiet;
  }
  assert.deepEqual(errors, []);
  for (const rule of rules) {
    assert.equal(await stateOf(site, rule), "author_gone");
    assert.equal((await pausesOf(rule)).length, 1);
  }
});
