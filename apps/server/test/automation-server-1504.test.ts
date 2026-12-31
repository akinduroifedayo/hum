import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  createRecord,
  migrate,
  migrationsDir,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AutomationRuleInput,
  notificationWhat,
  parseAutomationRuleRuns,
  parseAutomationRules,
  parseRulePreview,
  type Role,
} from "@hum/session";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import {
  createNotificationsService,
  type NotificationView,
} from "../src/notification-inbox.ts";
import { wakeText } from "../src/push.ts";
import { createSmtpTestSender } from "../src/smtp-test.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationSteps } from "./automation-steps.ts";
import { startServer } from "./server-process.ts";
import { readMessage, smtpStub } from "./smtp-stub.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/** The real server running automation rules by itself (#1504), one process or two. */

/** Held by a test, it stops a run marked `stalls` just after the run is written. */
const STALL = 1504;

interface Plant {
  h: SyncHarness;
  steps: ReturnType<typeof automationSteps>;
  site: string;
  hall: string;
  planner: string;
  siteAdmin: string;
  tech: string;
}

let plants = 0;
async function plantIn(h: SyncHarness): Promise<Plant> {
  plants += 1;
  const [planner, siteAdmin, tech] = [
    await h.person(`Sample Planner ${plants}`),
    await h.person(`Sample Site Admin ${plants}`),
    await h.person(`Sample Technician ${plants}`),
  ];
  const { id: site } = await h.createSite(
    `Example Mill ${plants}`,
    [planner],
    ["Planner"],
  );
  const hall = await withActor(h.appPool, h.admin, async (tx) => {
    for (const [person_id, role] of [
      [siteAdmin, "Admin"],
      [tech, "Technician"],
    ] satisfies [string, Role][])
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id,
        roles: [role],
      });
    return createRecord(tx, "location", { site_id: site, name: "Hall 9" });
  });
  const steps = automationSteps(h.appPool, h.pool);
  return { h, steps, site, hall: hall.id, planner, siteAdmin, tech };
}

const telling = (name: string, tech: string): AutomationRuleInput => ({
  name,
  event: "work_order_created",
  conditions: [{ kind: "work_type", value: "breakdown" }],
  actions: [{ kind: "notify", people: [tech], roles: [], crews: [] }],
});

/** Raises a breakdown; `trouble` marks its run to stall, or its notice to fail or to wait for `send`, in the same commit. */
const raise = (
  { h, planner, site, hall }: Plant,
  { title = "Seal leaks", trouble }: { title?: string; trouble?: string } = {},
): Promise<string> =>
  withActor(h.appPool, planner, async (tx) => {
    const { id } = await insertWorkOrder(tx, planner, site, {
      asset_id: null,
      location_id: hall,
      title,
      work_type: "breakdown",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
    if (trouble)
      await tx.client.query("INSERT INTO test_trouble VALUES ($1, $2)", [
        id,
        trouble,
      ]);
    return id;
  });
const raiseMany = async (at: Plant, count: number) => {
  const orders: string[] = [];
  for (let i = 0; i < count; i++) orders.push(await raise(at));
  return orders;
};

type Server = ReturnType<typeof startServer>;
/** Named, so the database shows whose connection is whose. */
async function serving(
  t: TestContext,
  h: SyncHarness,
  name = "hum-one",
  env: Record<string, string> = {},
) {
  const server = startServer(h.appPool.options.connectionString ?? "", {
    PGAPPNAME: name,
    ...env,
  });
  t.after(async () => {
    server.child.kill("SIGKILL");
    await server.exited;
  });
  await server.listening;
  return server;
}

async function until(
  what: string,
  done: () => Promise<boolean>,
  servers: Server[] = [],
) {
  for (const end = Date.now() + 40_000; ; await delay(50)) {
    if (await done()) return;
    if (Date.now() > end)
      assert.fail(`${what}\n${servers.map((s) => s.output().stderr).join()}`);
  }
}

/** Every event at the site is read by the engine and sent by the notifications sender. */
const settled = ({ h, site }: Plant, ...servers: Server[]) =>
  until(
    "events are still waiting",
    async () => {
      const { rows } = await h.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM hum_event e
         LEFT JOIN hum_event_read r ON r.event_id = e.id AND r.reader = 'automation_rules'
         WHERE e.site_id = $1
           AND (r.event_id IS NOT NULL AND r.read_at IS NULL OR e.dispatched_at IS NULL)`,
        [site],
      );
      return rows[0]?.n === 0;
    },
    servers,
  );

interface Ran {
  rule: string;
  record: string;
  did: unknown[];
  /** Raised by this run, and how often each person was told of one. */
  notices: number;
  told: number;
}
/** What each run at the site did and led to. */
const ranAt = async ({ h, site, tech }: Plant) =>
  (
    await h.pool.query<Ran>(
      `SELECT r.rule_id AS rule, r.record_id AS record, r.did,
              count(DISTINCT e.id)::int AS notices, count(i.event_id)::int AS told
       FROM automation_rule_run r
       LEFT JOIN hum_event e ON e.kind = 'automation_rule_notice'
         AND e.caused_by_rule = r.rule_id AND e.record_id = r.record_id
       LEFT JOIN notification_item i ON i.event_id = e.id AND i.person_id = $2
       WHERE r.site_id = $1 GROUP BY r.id ORDER BY r.created_at`,
      [site, tech],
    )
  ).rows;
/** Each run took its one action and told the one person once. */
const onceEach = (runs: readonly Ran[]) => {
  for (const { did, notices, told } of runs)
    assert.deepEqual(
      { did, notices, told },
      {
        did: [{ kind: "notify" }],
        notices: 1,
        told: 1,
      },
    );
  assert.equal(
    new Set(runs.map((r) => `${r.rule} ${r.record}`)).size,
    runs.length,
  );
};
const deadlocks = async () =>
  Number(
    (
      await h.pool.query(
        "SELECT pg_stat_force_next_flush(), deadlocks FROM pg_stat_database WHERE datname = current_database()",
      )
    ).rows[0].deadlocks,
  );
/** Whom Hum told of each pause at the site. */
const pausesAt = async ({ h, site }: Plant) =>
  (
    await h.pool.query<{ rule: string; reason: string; told: string[] }>(
      `SELECT e.record_id AS rule, e.payload ->> 'reason' AS reason,
              array_agg(i.person_id::text ORDER BY i.person_id) AS told
       FROM hum_event e LEFT JOIN notification_item i ON i.event_id = e.id
       WHERE e.site_id = $1 AND e.kind = 'automation_rule_paused'
       GROUP BY e.id ORDER BY e.created_at`,
      [site],
    )
  ).rows;

/** Stops the engine's transaction inside each run marked `stalls`, until `go`. */
async function stalled({ h }: Plant) {
  const client = await h.pool.connect();
  await client.query("SELECT pg_advisory_lock($1)", [STALL]);
  let holding = true;
  return {
    waiting: (app: string) =>
      until(`${app} never reached the run`, async () => {
        const { rowCount } = await h.pool.query(
          `SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid)
           WHERE l.locktype = 'advisory' AND NOT l.granted
             AND a.datname = current_database() AND a.application_name = $1`,
          [app],
        );
        return rowCount === 1;
      }),
    async go() {
      if (!holding) return;
      holding = false;
      await client.query("SELECT pg_advisory_unlock($1)", [STALL]);
      client.release();
    },
  };
}

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
  await h.pool.query(
    `CREATE TABLE test_trouble (record_id uuid, kind text);
     CREATE TABLE test_ran (server text, run uuid);
     GRANT SELECT, INSERT ON test_trouble, test_ran TO PUBLIC;
     CREATE FUNCTION test_run() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
       INSERT INTO test_ran VALUES (current_setting('application_name'), NEW.id);
       IF EXISTS (SELECT 1 FROM test_trouble WHERE record_id = NEW.record_id AND kind = 'stalls') THEN
         PERFORM pg_advisory_xact_lock(${STALL});
       END IF;
       RETURN NULL;
     END; $$;
     CREATE TRIGGER test_run AFTER INSERT ON automation_rule_run
       FOR EACH ROW EXECUTE FUNCTION test_run();
     CREATE FUNCTION test_notice() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
       IF EXISTS (SELECT 1 FROM test_trouble WHERE record_id = NEW.record_id AND kind = 'fails') THEN
         RAISE EXCEPTION 'refused %', (SELECT title FROM work_order WHERE id = NEW.record_id)
           USING DETAIL = 'about ' || NEW.record_id;
       END IF;
       IF EXISTS (SELECT 1 FROM test_trouble WHERE record_id = NEW.record_id AND kind = 'waits') THEN
         NEW.dispatch_after := 'infinity';
       END IF;
       RETURN NEW;
     END; $$;
     CREATE TRIGGER test_notice BEFORE INSERT ON hum_event
       FOR EACH ROW WHEN (NEW.kind LIKE 'automation_rule_%') EXECUTE FUNCTION test_notice();`,
  );
});
after(() => h?.close());

test("on a server started normally, a rule switched on tells its person once, about the right record, through a restart, a pause and a resume", async (t) => {
  const at = await plantIn(h);
  let server = await serving(t, h);
  const as = async (person: string) => {
    const { token } = await h.signIn(person);
    return async (method: string, url: string, body?: unknown) => {
      const res = await fetch(`${await server.listening}/api/${url}`, {
        method,
        headers: callHeaders(h.bearer(token)),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await res.text();
      assert.ok(res.ok, `${url}: ${res.status} ${text}`);
      return JSON.parse(text);
    };
  };
  const [planner, tech] = [await as(at.planner), await as(at.tech)];
  const base = `sites/${at.site}/automation-rules`;
  const rule = randomUUID();
  const input = telling("Hot bearing", at.tech);
  const listed = async () => {
    const { rules } = parseAutomationRules(await planner("GET", base));
    return rules.find(({ id }) => id === rule) ?? assert.fail();
  };
  const breakdown = async (title: string): Promise<string> =>
    (
      await planner("POST", `sites/${at.site}/work-orders`, {
        location_id: at.hall,
        title,
        work_type: "breakdown",
        urgency: "normal",
      })
    ).work_order.id;
  /** What the rule's page and the Technician's inbox say it did. */
  const seen = async () => ({
    week: (await listed()).runs.week,
    did: parseAutomationRuleRuns(
      await planner("GET", `${base}/${rule}/runs`),
    ).runs.map((run) => run.record_id),
    told: (
      await tech("GET", `notifications?site=${at.site}`)
    ).notifications.map((n: NotificationView) => [
      n.what.kind,
      n.record_table,
      n.record_id,
      n.update_count,
    ]),
  });
  const once = (...orders: string[]) => ({
    week: orders.length,
    did: orders,
    told: orders.map((id) => ["automation_rule_notice", "work_order", id, 1]),
  });

  await planner("POST", base, { ...input, id: rule });
  const early = await breakdown("Before the rule was on");
  const { key } = parseRulePreview(
    await planner("POST", `${base}/preview`, {
      event: input.event,
      conditions: input.conditions,
      actions: input.actions,
    }),
  );
  await planner("POST", `${base}/${rule}/switch-on`, {
    version: (await listed()).version,
    preview_key: key,
  });
  assert.equal((await listed()).state.kind, "on");
  const order = await breakdown("Seal leaks");
  await settled(at, server);
  assert.notEqual(order, early);
  assert.deepEqual(await seen(), once(order));
  onceEach(await ranAt(at));

  server.child.kill("SIGTERM");
  assert.equal(await server.exited, 0);
  assert.equal(server.output().stderr.includes("automation"), false);
  server = await serving(t, h);
  await delay(2_500);
  assert.deepEqual(await seen(), once(order), "after a restart");

  await planner("POST", `${base}/${rule}/pause`, {
    version: (await listed()).version,
  });
  await breakdown("While it was paused");
  await settled(at, server);
  await planner("POST", `${base}/${rule}/switch-on`, {
    version: (await listed()).version,
  });
  await delay(2_500);
  assert.deepEqual(await seen(), once(order), "after a pause and a resume");

  const next = await breakdown("After it was resumed");
  await settled(at, server);
  assert.deepEqual(await seen(), once(next, order));
  onceEach(await ranAt(at));
  assert.equal(server.output().stderr.includes("automation"), false);
});

test("two servers share many events, and each rule runs once for each", async (t) => {
  const at = await plantIn(h);
  const rules: string[] = [];
  for (const name of ["First", "Second", "Third"])
    rules.push(
      await at.steps.addOn(at.planner, at.site, telling(name, at.tech)),
    );
  const early = await raiseMany(at, 40);
  const servers = await Promise.all([
    serving(t, h, "hum-one"),
    serving(t, h, "hum-two"),
  ]);
  const late = await raiseMany(at, 50);
  await settled(at, ...servers);

  const runs = await ranAt(at);
  onceEach(runs);
  assert.deepEqual(
    runs.map((r) => `${r.rule} ${r.record}`).sort(),
    [...early, ...late]
      .flatMap((order) => rules.map((rule) => `${rule} ${order}`))
      .sort(),
  );
  const { rows } = await h.pool.query<{ server: string }>(
    `SELECT DISTINCT server FROM test_ran
     WHERE run IN (SELECT id FROM automation_rule_run WHERE site_id = $1) ORDER BY 1`,
    [at.site],
  );
  assert.deepEqual(
    rows.map((r) => r.server),
    ["hum-one", "hum-two"],
  );
  assert.deepEqual(await pausesAt(at), []);
});

test("the 101st run pauses a rule once, a later failure takes the pause back, and the retry and a resume repeat nothing", async (t) => {
  const at = await plantIn(h);
  const server = await serving(t, h);
  const busy = await at.steps.addOn(
    at.planner,
    at.site,
    telling("Hot bearing", at.tech),
  );
  await raiseMany(at, 100);
  await settled(at, server);
  assert.equal((await ranAt(at)).length, 100);
  assert.deepEqual(await pausesAt(at), []);

  // The event after which `busy` pauses fails in the rule that follows it.
  await at.steps.addOn(at.siteAdmin, at.site, telling("Calm", at.tech));
  const order = await raise(at, {
    title: "Confidential seal",
    trouble: "fails",
  });
  const failed = () =>
    server.output().stderr.includes("automation_rules could not read event");
  await until("the event never failed", async () => failed(), [server]);
  assert.equal((await ranAt(at)).length, 100, "no run is left");
  assert.deepEqual(await pausesAt(at), [], "nor the pause before it");
  assert.deepEqual(
    (await at.steps.rules(at.planner, at.site)).map((r) => r.state.kind),
    ["on", "on"],
  );
  await h.pool.query("DELETE FROM test_trouble");
  await settled(at, server);

  const log = server.output().stderr;
  assert.match(log, /could not read event \S+: error P0001\n +at /);
  // The server says this of webhooks at every start.
  assert.doesNotMatch(
    log.replace(/^Webhooks: private addresses are refused .*$/m, ""),
    /Confidential|refused|about /,
  );
  assert.ok(!log.includes(order));

  const runs = await ranAt(at);
  assert.equal(runs.length, 102);
  onceEach(runs.filter((r) => r.rule !== busy || r.record !== order));
  assert.deepEqual(
    runs.find((r) => r.rule === busy && r.record === order),
    { rule: busy, record: order, did: [], notices: 0, told: 0 },
  );
  const paused = {
    rule: busy,
    reason: "too_many_runs",
    told: [at.planner, at.siteAdmin, h.admin].sort(),
  };
  assert.deepEqual(await pausesAt(at), [paused]);

  const missed = await raise(at);
  await settled(at, server);
  await at.steps.switchOn(at.siteAdmin, at.site, busy);
  await delay(2_500);
  const ranBusy = async () =>
    (await ranAt(at)).filter((r) => r.rule === busy).map((r) => r.record);
  assert.equal((await ranBusy()).length, 101);
  const next = await raise(at);
  await settled(at, server);
  const later = (await ranBusy()).slice(101);
  assert.deepEqual(later, [next]);
  assert.ok(!(await ranBusy()).includes(missed));
  assert.deepEqual(await pausesAt(at), [paused]);
});

test("a notice and a pause keep the rule's name from then in the inbox, push and email, however often it is renamed", async (t) => {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const at = await plantIn(h);
  const secretKey = Buffer.alloc(32, 41);
  const saved = await createMailSetup({
    pool: h.appPool,
    secretKey,
    sendTest: createSmtpTestSender(async () => "127.0.0.1"),
  }).save(h.admin, at.site, {
    // The server that sends looks the host up itself, and the stub is on IPv4 alone.
    host: "127.0.0.1",
    port: smtp.port,
    security: "none",
    from_name: "Example Maintenance",
    from_address: "maintenance@example.test",
    username: "mailer",
    password: "fake-smtp-password",
  });
  assert.ok("status" in saved && saved.status === "on");
  await withActor(h.appPool, at.tech, async (tx) => {
    const { rows } = await tx.client.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM person WHERE id = $1",
      [at.tech],
    );
    await createRecord(tx, "person_notification_setting", {
      organisation_id: rows[0]?.organisation_id,
      person_id: at.tech,
      choices: { automation_rule_notice: { email: true } },
    });
  });
  const server = await serving(t, h, "hum-one", {
    HUM_MAIL_SECRET_KEY: secretKey.toString("base64"),
    HUM_PUBLIC_URL: "https://hum.example.test",
  });
  const rule = await at.steps.addOn(
    at.planner,
    at.site,
    telling("Hot bearing", at.tech),
  );
  const rename = (name: string) =>
    at.steps.edit(at.siteAdmin, at.site, rule, { name });
  const send = async (record: string) => {
    await h.pool.query(
      "UPDATE hum_event SET dispatch_after = now() WHERE record_id = $1 AND dispatch_after = 'infinity'",
      [record],
    );
    await settled(at, server);
  };
  const inbox = createNotificationsService({ pool: h.appPool });
  /** The inbox row's words and the push's, about `record`. */
  const words = async (person: string, record: string) => {
    const page = await inbox.list(person, "all", null, at.site);
    assert.ok("notifications" in page);
    const row = page.notifications.find((n) => n.record_id === record);
    return (
      row && [
        notificationWhat(row.what.kind, row.what.params),
        wakeText(row).body,
      ]
    );
  };

  const order = await raise(at, { trouble: "waits" });
  await until("it never ran", async () => (await ranAt(at)).length === 1, [
    server,
  ]);
  await rename("Renamed");
  await send(order);
  const notice = await words(at.tech, order);
  assert.equal(notice?.length, 2);
  for (const said of notice ?? []) assert.match(said, /rule “Hot bearing”/);
  await rename("Renamed twice");
  assert.deepEqual(await words(at.tech, order), notice);
  await until("no email came", async () => smtp.messages.length === 1, [
    server,
  ]);
  const mail = readMessage(smtp.messages[0]?.raw ?? "");
  assert.match(mail.text, /rule “Hot bearing”/);
  assert.doesNotMatch(mail.text, /Renamed/);

  // The author can't build rules here any more: Hum pauses it, under its name now.
  await h.pool.query("INSERT INTO test_trouble VALUES ($1, 'waits')", [rule]);
  const bearer = h.bearer((await h.signIn(h.admin)).token);
  const res = await h.app.request(
    `http://hum.test/api/people/${at.planner}/roles`,
    {
      method: "PATCH",
      headers: callHeaders(bearer),
      body: JSON.stringify({
        scope: "site",
        site_id: at.site,
        from: ["Planner"],
        roles: ["Technician"],
      }),
    },
  );
  assert.equal(res.status, 200, await res.clone().text());
  await rename("Renamed again");
  await send(rule);
  const paused = await words(at.siteAdmin, rule);
  assert.equal(paused?.length, 2);
  for (const said of paused ?? []) assert.match(said, /“Renamed twice”/);
  await rename("Last name");
  assert.deepEqual(await words(at.siteAdmin, rule), paused);
  assert.equal(await words(at.planner, rule), undefined);

  // One raised before the event kept the name has today's.
  await h.pool.query(
    "UPDATE hum_event SET payload = payload - 'rule_name' WHERE record_id = $1 AND kind = 'automation_rule_paused'",
    [rule],
  );
  for (const said of (await words(at.siteAdmin, rule)) ?? assert.fail())
    assert.match(said, /“Last name”/);

  // Once the rule is removed there is nothing left to open or resume.
  const { version } =
    (await at.steps.rules(at.siteAdmin, at.site)).find((r) => r.id === rule) ??
    assert.fail();
  const removed = await createAutomationRulesService({
    pool: h.appPool,
  }).remove(at.siteAdmin, at.site, rule, { version });
  assert.ok("rules" in removed);
  assert.equal(await words(at.siteAdmin, rule), undefined);
  assert.deepEqual(await words(at.tech, order), notice);
});

test("a rule removed while its events wait runs none of them, and racing removals never deadlock the engine", async (t) => {
  const at = await plantIn(h);
  const service = createAutomationRulesService({ pool: h.appPool });
  const remove = async (rule: string) => {
    const { version } =
      (await at.steps.rules(at.siteAdmin, at.site)).find(
        (r) => r.id === rule,
      ) ?? assert.fail();
    assert.ok(
      "rules" in
        (await service.remove(at.siteAdmin, at.site, rule, { version })),
    );
  };
  const add = (name: string) =>
    at.steps.addOn(at.planner, at.site, telling(name, at.tech));
  const [gone, kept] = [await add("Gone"), await add("Kept")];
  const waiting = await raiseMany(at, 5);
  await remove(gone);
  const before = await deadlocks();
  const servers = await Promise.all([
    serving(t, h, "hum-one"),
    serving(t, h, "hum-two"),
  ]);
  await settled(at, ...servers);
  const ran = await ranAt(at);
  onceEach(ran);
  assert.deepEqual(
    ran.map((r) => `${r.rule} ${r.record}`).sort(),
    waiting.map((order) => `${kept} ${order}`).sort(),
  );

  for (let i = 0; i < 6; i++) {
    const rule = await add(`Short ${i}`);
    await Promise.all([
      raiseMany(at, 6),
      delay(i * 150).then(() => remove(rule)),
    ]);
  }
  await settled(at, ...servers);
  assert.equal(await deadlocks(), before);
  for (const server of servers)
    assert.doesNotMatch(server.output().stderr, /automation/);
  const { rows: late } = await h.pool.query(
    `SELECT 1 FROM automation_rule_run run JOIN automation_rule r ON r.id = run.rule_id
     JOIN audit_entry a ON a.record_id = r.id AND a.action = 'remove'
     WHERE run.site_id = $1 AND run.created_at > a.created_at`,
    [at.site],
  );
  assert.deepEqual(late, []);
  assert.equal((await ranAt(at)).filter((r) => r.rule === kept).length, 5 + 36);
});

test("a server killed partway through a run leaves its event to the other, which runs it once", async (t) => {
  const at = await plantIn(h);
  await at.steps.addOn(at.planner, at.site, telling("Hot bearing", at.tech));
  const one = await serving(t, h, "hum-one");
  const stall = await stalled(at);
  t.after(stall.go);
  const order = await raise(at, { trouble: "stalls" });
  await stall.waiting("hum-one");
  const two = await serving(t, h, "hum-two");
  one.child.kill("SIGKILL");
  await one.exited;
  assert.deepEqual(await ranAt(at), [], "the killed server committed nothing");
  await stall.go();
  await settled(at, two);
  const runs = await ranAt(at);
  assert.deepEqual(
    runs.map((r) => r.record),
    [order],
  );
  onceEach(runs);
  const { rows } = await h.pool.query(
    `SELECT server FROM test_ran JOIN automation_rule_run r ON r.id = run
     WHERE r.site_id = $1`,
    [at.site],
  );
  assert.deepEqual(rows, [{ server: "hum-two" }]);
});

test("a server told to stop finishes the event it is on, then exits", async (t) => {
  const at = await plantIn(h);
  await at.steps.addOn(at.planner, at.site, telling("Hot bearing", at.tech));
  const server = await serving(t, h);
  const stall = await stalled(at);
  t.after(stall.go);
  const order = await raise(at, { trouble: "stalls" });
  await stall.waiting("hum-one");
  server.child.kill("SIGTERM");
  await delay(1_500);
  assert.equal(server.child.exitCode, null, "it waits for the run");
  await stall.go();
  assert.equal(await server.exited, 0);
  const runs = await ranAt(at);
  assert.deepEqual(
    runs.map((r) => [r.record, r.did]),
    [[order, [{ kind: "notify" }]]],
  );
});

test("an event from before migration 0205 runs no rule, though the rule was on for it", async (t) => {
  const older = fs.mkdtempSync(path.join(os.tmpdir(), "hum-before-0205-"));
  // Every read of a work order now looks for one an import's undo kept (#1489),
  // and every request for who may record a stop (#1734).
  const undone = [
    "0226_work_order_import.sql",
    "0227_work_order_import_undo.sql",
    "0258_stop_without_work_order.sql",
  ];
  for (const file of fs.readdirSync(migrationsDir))
    if (file < "0205" || undone.includes(file))
      fs.copyFileSync(path.join(migrationsDir, file), path.join(older, file));
  const install = await startSyncHarness({ migrationDirectory: older });
  t.after(() => install.close());
  const at = await plantIn(install);
  const rule = await at.steps.addOn(
    at.planner,
    at.site,
    telling("Hot bearing", at.tech),
  );
  await raiseMany(at, 3);
  const applied = await migrate(install.pool);
  assert.ok(applied.includes("0205_automation_reader.sql"));

  const server = await serving(t, install);
  const order = await raise(at);
  await settled(at, server);
  assert.deepEqual(
    (await ranAt(at)).map((r) => [r.rule, r.record]),
    [[rule, order]],
  );
});

test("people keep changing access, rules and the site while two servers run rules, with no deadlock", async (t) => {
  const at = await plantIn(h);
  const bearer = h.bearer((await h.signIn(h.admin)).token);
  const call = async (method: string, url: string, body: unknown) => {
    const res = await h.app.request(`http://hum.test/api/${url}`, {
      method,
      headers: callHeaders(bearer),
      body: JSON.stringify(body),
    });
    assert.ok(res.ok, `${url}: ${res.status} ${await res.clone().text()}`);
  };
  const authors: string[] = [];
  for (const name of ["One", "Two", "Three"]) {
    const person = await h.person(`Sample Author ${name}`);
    await withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: at.site,
        person_id: person,
        roles: ["Planner"],
      }),
    );
    await at.steps.addOn(person, at.site, telling(`By ${name}`, at.tech));
    authors.push(person);
  }
  const before = await deadlocks();
  const servers = await Promise.all([
    serving(t, h, "hum-one"),
    serving(t, h, "hum-two"),
  ]);

  const [first = "", second = "", third = ""] = authors;
  await Promise.all([
    raiseMany(at, 40),
    raiseMany(at, 40),
    (async () => {
      for (let i = 0; i < 8; i++) {
        await call("POST", `people/${first}/end-access`, {});
        await call("POST", `people/${first}/restore`, {});
        const roles = (from: Role[], to: Role[]) =>
          call("PATCH", `people/${second}/roles`, {
            scope: "site",
            site_id: at.site,
            from,
            roles: to,
          });
        await roles(["Planner"], ["Technician"]);
        await roles(["Technician"], ["Planner"]);
      }
    })(),
    (async () => {
      for (let i = 0; i < 20; i++) {
        const rules = await at.steps.rules(at.siteAdmin, at.site);
        await at.steps.reorder(
          at.siteAdmin,
          at.site,
          rules.map((r) => r.id).reverse(),
        );
        for (const { id, state } of rules)
          if (state.kind === "paused_by_hum")
            await at.steps.switchOn(third, at.site, id);
      }
    })(),
    (async () => {
      for (let i = 0; i < 20; i++)
        await withActor(h.appPool, h.admin, (tx) =>
          updateRecord(tx, "site", at.site, { name: `Example Mill ${i}` }),
        );
    })(),
  ]);
  await settled(at, ...servers);
  assert.equal(await deadlocks(), before);
  for (const server of servers)
    assert.doesNotMatch(server.output().stderr, /automation/);
  const runs = (await ranAt(at)).filter((r) => r.did.length > 0);
  assert.ok(runs.length >= 80, `${runs.length} runs`);
  onceEach(runs);
});
