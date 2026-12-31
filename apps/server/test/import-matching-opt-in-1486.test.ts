import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it, test } from "node:test";
import {
  createRecord,
  migrate,
  migrationsDir,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import {
  type AiFeature,
  aiFeatures,
  parseAgentWithKey,
  roles,
} from "@hum/session";
import type { Pool } from "pg";
import {
  type AiConfig,
  createAiGateway,
  createAiService,
  parseAiConfig,
} from "../src/ai.ts";
import { lockPerson } from "../src/people.ts";
import { asked, csv, startImportAi } from "./import-ai-harness.ts";
import { count, PASSWORD } from "./sync-harness.ts";

const MATCHING = "import_matching";
const others = aiFeatures.filter((feature) => feature !== MATCHING);
const matchingInput = { columns: [], kinds: [], fields: [], systems: [] };

const destination = (id: string) => ({
  id,
  label: `Sample ${id}`,
  base_url: `https://${id}.example.test`,
  check_path: "/check",
  request_path: "/run",
  no_training: true as const,
});

test("import matching is off after an upgrade, a copy and a restore, whatever older versions stored (#1486)", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-opt-in-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // Every request reads who may record a stop, which 0258 adds (#1734).
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0230_" || name === "0258_stop_without_work_order.sql")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const db = await freshDatabase(dir);
  t.after(db.close);

  const all = (on: boolean) =>
    Object.fromEntries(others.map((feature) => [feature, on]));
  const stored: Record<string, Record<string, unknown> | null> = {
    "no settings row": null,
    "an empty map": {},
    "only other features": { ask_hum: true, week_drafts: false },
    "every feature of then on": all(true),
    "every feature of then off": all(false),
    "import matching null": { import_matching: null },
    "import matching as text": { import_matching: "true" },
    "import matching as a number": { import_matching: 1 },
  };
  const sites = new Map<string, string>();
  const actor = "system:test-setup";
  const person = await withActor(db.pool, actor, async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    const { id } = await createRecord(tx, "person", {
      organisation_id: org.id,
      name: "Sam Sample",
      company_role: "Admin",
    });
    for (const [name, features] of Object.entries(stored)) {
      const site = await createRecord(tx, "site", {
        organisation_id: org.id,
        name,
        code: `Q${sites.size + 1}`,
        time_zone: "UTC",
        currency: "EUR",
      });
      sites.set(name, site.id);
      if (features)
        await createRecord(tx, "site_ai_setting", {
          site_id: site.id,
          mode: "on",
          features,
        });
    }
    return id;
  });

  const config: AiConfig = parseAiConfig(
    { install: "cloud", managed: destination("managed") },
    { HUM_AI_MANAGED_KEY: "managed-sample-key" },
  );
  let sends: string[] = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    if (String(url).endsWith("/run")) sends.push(String(init?.body));
    return Response.json({});
  };
  const rows = async (pool: Pool) =>
    (
      await pool.query(
        "SELECT site_id, features::text, version FROM site_ai_setting ORDER BY site_id",
      )
    ).rows;

  /** Every site as its Admin sees it, and what a send of each feature does. */
  async function check(pool: Pool, when: string) {
    const ai = createAiService({ pool, config, fetch: fetchImpl });
    const gateway = createAiGateway({ pool, config, fetch: fetchImpl });
    for (const [name, features] of Object.entries(stored)) {
      const where = `${name}, ${when}`;
      const site = sites.get(name) ?? "";
      const view = await ai.view(person, site);
      assert.ok(!("error" in view), where);
      assert.equal(view.status.kind, "ready", where);
      assert.deepEqual(
        view.features,
        {
          // What each of these meant before import matching existed.
          ...Object.fromEntries(
            others.map((feature) => [feature, features?.[feature] !== false]),
          ),
          import_matching: false,
        },
        where,
      );
      sends = [];
      const send = (feature: AiFeature, input: Record<string, unknown>) =>
        gateway.send(site, feature, input, undefined, person);
      assert.deepEqual(
        await send(MATCHING, matchingInput),
        { sent: false, reason: "feature_off" },
        where,
      );
      assert.equal(await gateway.ready(site, MATCHING), false, where);
      assert.equal(sends.length, 0, where);
      await send("ask_hum", { question: "Why?" });
      assert.equal(sends.length, features?.ask_hum === false ? 0 : 1, where);
    }
  }

  const before = await rows(db.pool);
  await check(db.appPool, "before the upgrade");
  assert.ok((await migrate(db.pool)).includes("0230_import_proposals.sql"));
  assert.deepEqual(await rows(db.pool), before, "the upgrade writes no row");
  await check(db.appPool, "after the upgrade");

  // A copy, and a restore into another cluster, get a new identity (AGENTS.md).
  await db.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  await db.pool.query(
    "ALTER TABLE site_ai_setting DISABLE TRIGGER USER; UPDATE site_ai_setting SET sync_txid = (sync_txid::text::bigint + 1000000000000)::text::xid8; ALTER TABLE site_ai_setting ENABLE TRIGGER USER",
  );
  assert.deepEqual(await rows(db.pool), before);
  await check(db.appPool, "after a restore");

  const copy = await freshDatabase();
  t.after(copy.close);
  // The rows as a restore carries them, into a database made by today's Hum.
  const client = await copy.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    for (const table of ["organisation", "person", "site", "site_ai_setting"]) {
      const from = await db.pool.query(
        `SELECT coalesce(json_agg(t), '[]')::text AS rows FROM "${table}" t`,
      );
      await client.query(
        `INSERT INTO "${table}" SELECT * FROM json_populate_recordset(NULL::"${table}", $1::json)`,
        [from.rows[0].rows],
      );
    }
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  assert.deepEqual(await rows(copy.pool), before);
  await check(copy.appPool, "in a restored database");
});

describe("import matching goes out only while its switch and the person's right hold (#1486)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;
  const pumps = csv("Vexa pumps.csv", "ID,Name\n1,Coil pump");
  const pumpReply = {
    proposals: [
      { target: "f1s1", values: ["asset"], reason: "Its headings fit." },
    ],
  };

  const asAdmin = (change: Parameters<typeof withActor<unknown>>[2]) =>
    withActor<unknown>(t.h.pool, t.h.admin, change);
  const kept = () =>
    count(
      t.h.pool,
      `SELECT (SELECT count(*) FROM import_proposal_set WHERE site_id = $1)
            + (SELECT count(*) FROM import_proposal_claim) AS n`,
      [site],
    );
  /** Waits until this many of Hum's own statements wait for a lock. */
  async function blocked(n: number) {
    for (let look = 0; look < 250; look++) {
      const waiting = await count(
        t.h.pool,
        `SELECT count(*) AS n FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (waiting >= n) return;
      await new Promise((done) => setTimeout(done, 20));
    }
    assert.fail(`${n} statements never waited`);
  }

  const settingsTo = (mode: "off") => async () => {
    const view = await t.ai.view(t.sam, site);
    assert.ok(!("error" in view));
    return t.ai.setProvider(t.sam, site, true, { version: view.version, mode });
  };
  type Change = [
    name: string,
    change: () => Promise<unknown>,
    status: number,
    said: string,
  ];
  const settingChanges: Change[] = [
    [
      "import matching off",
      () => t.ai.setFeature(t.sam, site, MATCHING, false),
      200,
      "ai_off",
    ],
    ["site AI off", settingsTo("off"), 200, "ai_off"],
  ];
  /** The import's own Admin, changed by another through the people routes. */
  const people = async (method: string, what: string, body?: unknown) => {
    const res = await t.call(
      method,
      `/api/people/${sender}/${what}`,
      body,
      ada,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const rolesTo = (to: string[]) => () =>
    people("PATCH", "roles", {
      scope: "site",
      site_id: site,
      roles: to,
      from: ["Admin"],
    });
  const personChanges: Change[] = [
    ["role changed", rolesTo(["Planner"]), 403, "role_refused"],
    ["taken off the site", rolesTo([]), 404, "not_found"],
    ["access ended", () => people("POST", "end-access"), 403, "role_refused"],
  ];
  let ada: Record<string, string>;
  let sender: string;
  let senders: Record<string, string>;
  /** A new site with an Admin of its own to send as. */
  async function start() {
    site = await t.newSite();
    sender = await t.h.person(`Sana ${randomUUID().slice(0, 8)}`);
    await asAdmin((tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: sender,
        roles: ["Admin"],
      }),
    );
    senders = t.h.bearer((await t.h.signIn(sender)).token);
  }
  const askAsSender = async () =>
    t.ask(site, [await asked(pumps)], randomUUID(), senders);

  before(async () => {
    t = await startImportAi();
    ada = t.h.bearer((await t.h.signIn(t.h.admin)).token);
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
    t.reply(pumpReply);
  });

  /** Runs `change` while a request is past its first checks and waits to send. */
  async function justBefore(change: () => Promise<unknown>, queued: boolean) {
    const holder = await t.h.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(
        `SELECT pg_advisory_xact_lock${queued ? "_shared" : ""}(hashtextextended('ai_setting:' || $1, 0))`,
        [site],
      );
      const first = queued ? change() : null;
      if (first) await blocked(1);
      const answer = askAsSender();
      await blocked(queued ? 2 : 1);
      if (!queued) await change();
      assert.equal(t.requests.length, 0);
      await holder.query("COMMIT");
      await first;
      return await answer;
    } finally {
      holder.release();
    }
  }

  it("calls nobody when a setting or the person's right goes just before the send", async () => {
    const removed: Change = [
      "provider removed",
      async () => {
        const { rows } = await t.h.pool.query(
          "SELECT id FROM site_ai_setting WHERE site_id = $1",
          [site],
        );
        await asAdmin((tx) => removeRecord(tx, "site_ai_setting", rows[0].id));
      },
      200,
      "ai_off",
    ];
    for (const [name, change, status, said] of [
      ...settingChanges,
      removed,
      ...personChanges,
    ]) {
      await start();
      const queued = settingChanges.some(([other]) => other === name);
      const { status: got, body } = await justBefore(change, queued);
      assert.deepEqual([got, body.error ?? body.why], [status, said], name);
      assert.doesNotMatch(JSON.stringify(body), /needs_a_look/, name);
      assert.equal(t.requests.length, 0, name);
      assert.equal(await kept(), 0, name);
    }
  });

  it("waits for a removal that is being saved, and then calls nobody", async () => {
    for (const ending of [false, true]) {
      await start();
      let answer: ReturnType<typeof askAsSender> | undefined;
      await asAdmin(async (tx) => {
        await lockPerson(tx, sender);
        if (ending)
          await updateRecord(tx, "person", sender, {
            access_ended_at: new Date(),
            access_ended_by: t.h.admin,
          });
        else {
          const { rows } = await tx.client.query(
            "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
            [site, sender],
          );
          await updateRecord(tx, "site_member", rows[0].id, {
            roles: ["Planner"],
          });
        }
        answer = askAsSender();
        await blocked(1);
        assert.equal(t.requests.length, 0);
      });
      const got = await answer;
      assert.deepEqual([got?.status, got?.body.error], [403, "role_refused"]);
      assert.equal(t.requests.length, 0);
      assert.equal(await kept(), 0);
    }
  });

  it("gives and keeps nothing when it goes after the send, which never holds up a removal", async () => {
    for (const [name, change, status, said] of [
      ...settingChanges,
      ...personChanges,
    ]) {
      await start();
      const setting = settingChanges.some(([other]) => other === name);
      // Before the headers: a removal waiting for the provider would never end.
      if (!setting) t.reply(pumpReply, 200, change);
      else
        t.hold(async (res) => {
          res.writeHead(200).flushHeaders();
          await change();
          res.end(JSON.stringify(pumpReply));
        });
      const { status: got, body } = await askAsSender();
      assert.deepEqual([got, body.error ?? body.why], [status, said], name);
      assert.doesNotMatch(JSON.stringify(body), /needs_a_look/, name);
      assert.equal(t.requests.length, 1, name);
      assert.equal(await kept(), 0, name);
    }
  });

  it("is refused by the gateway itself, whoever calls it", async () => {
    const send = async (at: string, person?: string, told?: string) =>
      t.gateway.send(
        at,
        MATCHING,
        matchingInput,
        undefined,
        person,
        told ?? (await t.told(at)),
      );
    const planner = await t.h.person(`Pia ${randomUUID().slice(0, 8)}`);
    await asAdmin((tx) =>
      tx.client.query(
        "INSERT INTO site_member (site_id, person_id, roles) VALUES ($1, $2, '{Planner}')",
        [site, planner],
      ),
    );
    const notAllowed = { sent: false, reason: "not_allowed" };
    for (const person of [undefined, planner, randomUUID()])
      assert.deepEqual(await send(site, person), notAllowed);
    const off = await t.newSite({ matching: false });
    assert.deepEqual(await send(off, t.sam), {
      sent: false,
      reason: "feature_off",
    });
    // Another site's Admin right doesn't carry over.
    const elsewhere = (await t.h.createSite("Vexa plant", [])).id;
    assert.deepEqual(await send(elsewhere, t.sam), {
      sent: false,
      reason: "site_off",
    });
    // Nor does what was shown for another site, or nothing at all.
    const other = await t.told(await t.newSite());
    const changed = { sent: false, reason: "changed" };
    assert.deepEqual(await send(site, t.sam, other), changed);
    assert.deepEqual(
      await t.gateway.send(site, MATCHING, matchingInput, undefined, t.sam),
      changed,
    );
    assert.equal(t.requests.length, 0);
    assert.equal((await send(site, t.sam)).sent, true);
    assert.equal(t.requests.length, 1);
  });

  it("stays off through every other AI change, and one Admin's switch turns on one site", async () => {
    const other = await t.newSite({ matching: false });
    site = await t.newSite({ matching: false });
    const files = [await asked(pumps)];
    const matching = async (at: string) => {
      const view = await t.call("GET", `/api/sites/${at}/ai`);
      assert.equal(view.status, 200);
      return view.body.features[MATCHING];
    };
    const offNow = async (after: string) => {
      assert.equal(await matching(site), false, after);
      const { body } = await t.ask(site, files);
      assert.deepEqual([body.outcome, body.why], ["by_hand", "ai_off"], after);
    };
    await offNow("a provider added");
    for (const on of [false, true]) {
      for (const feature of others)
        await t.ai.setFeature(t.sam, site, feature, on);
      await offNow(`every other feature ${on ? "on" : "off"}`);
    }
    await settingsTo("off")();
    await offNow("site AI off");
    const view = await t.ai.view(t.sam, site);
    assert.ok(!("error" in view));
    await t.ai.setProvider(t.sam, site, true, {
      version: view.version,
      mode: "local",
      profile_id: "plant-model",
    });
    await offNow("site AI on again");
    assert.equal(t.requests.length, 0);

    const switched = await t.call("PATCH", `/api/sites/${site}/ai/features`, {
      feature: MATCHING,
      on: true,
    });
    assert.equal(switched.status, 200, JSON.stringify(switched.body));
    const { body } = await t.ask(site, files);
    assert.equal(body.outcome, "proposals");
    assert.equal(t.requests.length, 1);
    const { feature, data } = JSON.parse(t.requests[0] ?? "");
    assert.equal(feature, MATCHING);
    assert.deepEqual(data.columns, [
      '{"sheet":"f1s1","id":"f1s1c1","header":"id","samples":["#"]}',
      '{"sheet":"f1s1","id":"f1s1c2","header":"name"}',
    ]);
    assert.deepEqual(Object.keys(data).sort(), [
      "answers",
      "columns",
      "fields",
      "kinds",
      "systems",
      "types",
      "words",
    ]);
    assert.equal(await matching(other), false);
    assert.equal((await t.ask(other, files)).body.why, "ai_off");
    assert.equal(t.requests.length, 1);

    const trail = await t.call("GET", `/api/sites/${site}/audit?kind=Settings`);
    const entries = trail.body.entries.filter(
      ({ fields }: { fields: { name: string }[] }) =>
        fields.some(({ name }) => name === "Import matching"),
    );
    assert.equal(entries.length, 1);
    assert.match(JSON.stringify(entries[0]), /Sam Sample/);
    assert.deepEqual(
      entries[0].fields.map(
        (f: { before: string; after: string }) => `${f.before} to ${f.after}`,
      ),
      ["Off to On"],
    );
  });

  it("is switched on by nobody without the right to change site AI: web, phone or key", async () => {
    site = await t.newSite({ matching: false });
    const turnOn = (who: Record<string, string>) =>
      t.call(
        "PATCH",
        `/api/sites/${site}/ai/features`,
        { feature: MATCHING, on: true },
        who,
      );
    assert.equal((await turnOn({})).status, 401);
    for (const role of roles.filter((role) => role !== "Admin")) {
      const name = `Mona ${randomUUID().slice(0, 8)}`;
      const person = await t.h.person(name);
      await asAdmin((tx) =>
        tx.client.query(
          "INSERT INTO site_member (site_id, person_id, roles) VALUES ($1, $2, $3)",
          [site, person, [role]],
        ),
      );
      const web = await t.h.auth.signIn({
        email: `${name.toLowerCase().replace(" ", ".")}@example.test`,
        password: PASSWORD,
        client: "web",
        device_id: randomUUID(),
      });
      assert.ok(web.ok);
      const phone = await t.h.signIn(person);
      for (const who of [
        { cookie: `hum_session=${web.token}` },
        t.h.bearer(phone.token),
      ])
        assert.ok([403, 404].includes((await turnOn(who)).status), role);
    }
    for (const kind of ["agent", "integration"]) {
      const added = await t.call(
        "POST",
        "/api/agents",
        {
          kind,
          name: `Vexa ${kind} ${randomUUID().slice(0, 6)}`,
          acts_for_id: null,
          sites: [{ site_id: site, roles: ["Admin"] }],
          company_role: null,
        },
        ada,
      );
      assert.equal(added.status, 201, JSON.stringify(added.body));
      const { key } = parseAgentWithKey(added.body).key;
      const refused = await turnOn({ authorization: `Bearer ${key}` });
      assert.deepEqual(
        [refused.status, refused.body.error],
        [403, "not_yet_for_agents"],
        kind,
      );
    }
    const { rows } = await t.h.pool.query(
      "SELECT features FROM site_ai_setting WHERE site_id = $1",
      [site],
    );
    assert.ok(!(MATCHING in rows[0].features));
    assert.equal(t.requests.length, 0);
  });
});
