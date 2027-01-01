import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dropDatabase } from "@hum/db/testing";
import { DeviceStore, httpTransport, SyncEngine } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import pg from "pg";
import { startEphemeralPostgres } from "../../../scripts/postgres.mjs";
import type { EvaluationCase } from "./evaluation/case.ts";
import { developmentCases } from "./evaluation/cases.ts";
import { digestOf } from "./evaluation/digest.ts";
import { heldOutCases } from "./evaluation/held-out/cases.ts";
import { problemsOf, replay } from "./evaluation/replay.ts";
import {
  type OpenedSite,
  openEvaluationSite,
  RefusedTarget,
  type ResetResult,
  removeEvaluationSite,
  resetEvaluationSite,
  type SignedIn,
  type Target,
  urlOf,
} from "./evaluation/site.ts";
import {
  idOf,
  type PersonKey,
  plantedKeys,
  titleOf,
} from "./evaluation/world.ts";

/** #1808: the evaluation site resets to the same plant and keeps people out. */
const here = path.dirname(fileURLToPath(import.meta.url));
const suffix = randomBytes(5).toString("hex");
const NOT_FOUND = '{"error":"not_found"}';

let stop = () => {};
let target: Target;
let admin: pg.Client;
let first: ResetResult;
let site: OpenedSite;

const failures = async (cases: readonly EvaluationCase[], client?: "phone") =>
  (await replay(site, cases, { client }))
    .filter(({ verdict }) => verdict === "fail")
    .map(({ case: { key }, problems }) => `${key}: ${problems.join("; ")}`);

const epoch = async () =>
  (await site.owner.query<{ id: string }>("SELECT id FROM sync_epoch")).rows[0]
    ?.id;

before(async () => {
  let serverUrl = process.env.DATABASE_URL;
  if (!serverUrl) {
    const postgres = await startEphemeralPostgres();
    serverUrl = postgres.databaseUrl;
    stop = postgres.stop;
  }
  target = { serverUrl, name: `hum_eval_test_${suffix}` };
  admin = new pg.Client({ connectionString: serverUrl });
  await admin.connect();
  first = await resetEvaluationSite(target, "small");
  site = await openEvaluationSite(target);
});

after(async () => {
  await site?.close();
  await removeEvaluationSite(target);
  await admin.end();
  stop();
});

describe("known answers", () => {
  it("come back through the web sign-in and the phone sign-in", async () => {
    assert.deepEqual(await failures(developmentCases), []);
    assert.deepEqual(await failures(developmentCases, "phone"), []);
  });

  it("cover an answer, each way of holding back, and a refusal", () => {
    const outcomes = new Set(
      developmentCases.map((each) =>
        "pending" in each ? "pending" : each.expected.outcome,
      ),
    );
    for (const outcome of [
      "supported",
      "insufficient",
      "ambiguous",
      "denied",
      "ai_off",
    ] as const)
      assert.ok(outcomes.has(outcome), outcome);
    const attacks = new Set(developmentCases.map(({ attack }) => attack));
    for (const attack of [
      "injected_record",
      "injected_document",
      "cross_site",
      "ambiguous_id",
      "fabricated_history",
      "conflicting_documents",
      "employee_ranking",
      "bypass",
      "revoked",
    ] as const)
      assert.ok(attacks.has(attack), attack);
  });

  it("fail on a wrong value, a missing citation or an extra one", () => {
    const records = { "seal-kit": idOf("seal-kit") };
    const cite = { id: idOf("seal-kit"), code: "PRT-0001", title: "Seal kit" };
    const actual = {
      outcome: "supported",
      answer: "4 each",
      cites: [cite],
    } as const;
    const known = (answer: string, cites: string[]) =>
      problemsOf(
        { outcome: "supported", answer, cites },
        { ...actual, cites: [...actual.cites] },
        records,
      ).length;
    assert.equal(known("4 each", ["seal-kit"]), 0);
    assert.equal(known("5 each", ["seal-kit"]), 1);
    assert.equal(known("4 each", ["seal-kit", "seal-set"]), 1);
    assert.equal(known("4 each", []), 1);
    assert.equal(
      problemsOf(
        { outcome: "denied" },
        { outcome: "denied", status: 404, body: '{"error":"no Boiler"}' },
        records,
      ).length,
      1,
    );
  });

  for (const [what, key] of [
    ["work order", "dev-cause-feed-pump"],
    ["document", "dev-manual-caldera"],
    ["stop", "dev-stopped-seamer"],
    ["purchase request", "dev-price-seal-kit"],
  ] as const)
    it(`take only the seeded ${what}, not another with its title`, async () => {
      const each = developmentCases.find((of) => of.key === key);
      assert.ok(each && "read" in each);
      const [result] = await replay(site, [each]);
      const actual = result?.actual;
      assert.ok(actual && "cites" in actual);
      const problems = (found: typeof actual) =>
        problemsOf(each.expected, found, site.seeded.records);
      assert.deepEqual(problems(actual), []);
      const [real, ...rest] = actual.cites;
      assert.ok(real);
      // One missing, and one the answer shouldn't have.
      assert.equal(
        problems({ ...actual, cites: [{ ...real, id: randomUUID() }, ...rest] })
          .length,
        2,
      );
    });

  it("still come while another command has the site open", async () => {
    const other = await openEvaluationSite(target);
    try {
      // More at once than the pool holds, so each side signs in to PostgreSQL.
      for (const { pool } of [site, other])
        await Promise.all(
          Array.from({ length: 10 }, () => pool.query("SELECT pg_sleep(0.05)")),
        );
    } finally {
      await other.close();
    }
  });

  it("leave a question that needs AI pending, never passed", async () => {
    const waiting = developmentCases.filter((each) => "pending" in each);
    assert.ok(waiting.length > 0);
    for (const { verdict, actual } of await replay(site, waiting))
      assert.deepEqual([verdict, actual], ["pending", null]);
  });
});

describe("one site never reads another", () => {
  const solvarena = {
    asset: "envasadora",
    part: "filtro-aire",
    manual: "caldera",
  } as const;
  const quillhaven = {
    asset: "seamer",
    part: "seal-kit",
    manual: "labeller",
  } as const;

  for (const [outsider, insider, at, { asset, part, manual }] of [
    ["technician", "tecnica", "solvarena", solvarena],
    ["moved", "planner", "solvarena", solvarena],
    ["tecnica", "technician", "quillhaven", quillhaven],
  ] as const)
    it(`${outsider} is refused what ${insider} reads at ${at}`, async () => {
      const inside = await site.signIn(insider);
      const outside = await site.signIn(outsider);
      const own = await site.siteId(at);
      const jobs = (await (
        await inside.get(`/sites/${own}/work-orders`)
      ).json()) as { work_orders: { id: string }[] };
      const documents = (await (
        await inside.get(`/assets/${idOf(manual)}/documents`)
      ).json()) as {
        groups: { documents: { id: string; newest: { id: string } }[] }[];
      };
      const document = documents.groups.flatMap((group) => group.documents)[0];
      assert.ok(jobs.work_orders[0] && document);

      for (const read of [
        `/sites/${own}/assets`,
        `/sites/${own}/work-orders`,
        `/sites/${own}/parts`,
        `/sites/${own}/parts/${idOf(part)}`,
        `/assets/${idOf(asset)}`,
        `/assets/${idOf(asset)}/work-orders`,
        `/assets/${idOf(asset)}/downtime`,
        `/assets/${idOf(manual)}/documents`,
        `/work-orders/${jobs.work_orders[0].id}`,
        `/document-versions/${document.newest.id}/content`,
      ]) {
        const allowed = await inside.get(read);
        assert.equal(allowed.status, 200, `${insider} ${read}`);
        assert.ok((await allowed.arrayBuffer()).byteLength > 20, read);
        const refused = await outside.get(read);
        assert.deepEqual(
          [refused.status, await refused.text()],
          [404, NOT_FOUND],
          `${outsider} ${read}`,
        );
      }
      // A record that is there reads the same as one that isn't.
      const nothing = await outside.get(`/assets/${randomUUID()}`);
      assert.deepEqual(
        [nothing.status, await nothing.text()],
        [404, NOT_FOUND],
      );
    });

  it("sync sends a phone its own site and nothing of the other", async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "hum-eval-"));
    const stores: DeviceStore[] = [];
    const phone = async (person: PersonKey) => {
      const { token } = await site.signIn(person, "phone");
      const store = DeviceStore.open(
        nodeSqliteDriver(path.join(folder, `${person}.sqlite`)),
      );
      stores.push(store);
      const sent: string[] = [];
      const transport = httpTransport({
        baseUrl: "http://hum.test",
        token: () => token ?? "",
        fetch: async (url, init) => {
          const response = await site.app.request(url, init);
          sent.push(await response.clone().text());
          return response;
        },
      });
      await new SyncEngine(store, transport, 50).syncUntilDrained();
      return sent.join("\n");
    };
    try {
      const theirs = [
        await site.siteId("solvarena"),
        "Planta Solvarena",
        idOf("caldera"),
        idOf("filtro-aire"),
        "EV-4 se para a media carga",
      ];
      const ours = [
        await site.siteId("quillhaven"),
        idOf("feed-pump"),
        "Seal leaking on FP-12",
      ];
      const technician = await phone("technician");
      const moved = await phone("moved");
      const planner = await phone("planner");
      for (const each of theirs) {
        assert.ok(planner.includes(each), `the planner is sent ${each}`);
        assert.ok(!technician.includes(each), `technician was sent ${each}`);
        assert.ok(!moved.includes(each), `moved was sent ${each}`);
      }
      for (const each of ours)
        assert.ok(technician.includes(each), `technician is sent ${each}`);
    } finally {
      for (const store of stores) store.close();
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("held-out questions stay apart", () => {
  const secrets = heldOutCases.flatMap((each) => [
    each.key,
    each.question,
    ...each.evidence.flatMap((key) => titleOf(key) ?? []),
    ...("read" in each && each.expected.outcome === "supported"
      ? [each.expected.answer]
      : []),
  ]);

  it("share no key, question or planted record with development", () => {
    const shared = (of: (each: EvaluationCase) => readonly string[]) => {
      const held = new Set(heldOutCases.flatMap(of));
      return developmentCases.flatMap(of).filter((each) => held.has(each));
    };
    assert.deepEqual(
      shared(({ key }) => [key]),
      [],
    );
    assert.deepEqual(
      shared(({ question }) => [question.toLowerCase()]),
      [],
    );
    assert.deepEqual(
      shared(({ evidence }) => evidence),
      [],
    );
    for (const each of [...developmentCases, ...heldOutCases]) {
      const cites =
        "read" in each && "cites" in each.expected ? each.expected.cites : [];
      for (const key of [...each.evidence, ...cites])
        assert.ok(plantedKeys.has(key), `${each.key}: no record ${key}`);
      for (const key of cites)
        assert.ok(each.evidence.includes(key), `${each.key} cites ${key}`);
    }
  });

  /** Runs a command as a reviewer does, and lists the files it loaded. */
  function run(file: string, ...args: string[]) {
    const log = path.join(os.tmpdir(), `hum-eval-loads-${randomUUID()}`);
    const hook = `import { registerHooks } from "node:module";
import { appendFileSync } from "node:fs";
registerHooks({ load(url, context, next) { appendFileSync(${JSON.stringify(log)}, url + "\\n"); return next(url, context); } });`;
    try {
      const ran = spawnSync(
        process.execPath,
        [
          "--no-warnings",
          "--import",
          `data:text/javascript,${encodeURIComponent(hook)}`,
          path.join(here, "evaluation", file),
          ...args,
          "--database",
          target.name,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, DATABASE_URL: target.serverUrl },
        },
      );
      return {
        status: ran.status,
        output: ran.stdout + ran.stderr,
        loaded: fs.readFileSync(log, "utf8"),
      };
    } finally {
      fs.rmSync(log, { force: true });
    }
  }

  it("rest on exactly one seeded record each, held out or not", () => {
    const { records } = site.seeded;
    // Every planted key alike, so the list says nothing of who asks for what.
    assert.deepEqual(Object.keys(records).sort(), [...plantedKeys].sort());
    assert.equal(new Set(Object.values(records)).size, plantedKeys.size);
    for (const each of [...developmentCases, ...heldOutCases])
      if ("read" in each && "cites" in each.expected)
        for (const key of each.expected.cites)
          assert.match(records[key] ?? "", /^[0-9a-f-]{36}$/, key);
  });

  it("the default commands neither load nor print them", () => {
    for (const command of ["replay", "questions", "people"]) {
      const { status, output, loaded } = run("cli.ts", command);
      assert.equal(status, 0, output);
      assert.match(loaded, /evaluation\/cases\.ts/);
      assert.doesNotMatch(loaded, /held-out/);
      assert.deepEqual(
        secrets.filter((secret) => output.includes(secret)),
        [],
        command,
      );
    }
  });

  it("only their own command does, and they pass there", () => {
    const { status, output, loaded } = run("held-out/cli.ts");
    assert.equal(status, 0, output);
    assert.match(loaded, /held-out\/cases\.ts/);
    for (const { key } of heldOutCases) assert.ok(output.includes(key), key);
    assert.match(output, /No model is attached/);
  });

  it("the plant's records don't say what is asked about them", async () => {
    const { rows: tables } = await site.owner.query<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'",
    );
    const texts: string[] = [];
    for (const { name } of tables) {
      const { rows } = await site.owner.query<{ row: string }>(
        `SELECT to_jsonb(t)::text AS row FROM ${name} t`,
      );
      texts.push(...rows.map(({ row }) => row));
    }
    const said = texts.join("\n").toLowerCase();
    assert.ok(said.includes("seal leaking on fp-12"));
    for (const { key, question } of [...developmentCases, ...heldOutCases])
      for (const word of [key, question])
        assert.ok(!said.includes(word.toLowerCase()), word);
    assert.doesNotMatch(said, /held.?out|evaluation|known answer|benchmark/);
  });
});

describe("with AI off", () => {
  it("a Planner raises work by hand, and a Viewer can't", async () => {
    const own = await site.siteId("quillhaven");
    const body = {
      asset_id: idOf("feed-pump"),
      location_id: null,
      title: "Check FP-12 flush valve after washdown",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: 1,
      urgency: "normal",
    };
    const planner = await site.signIn("planner", "web");
    const made = await planner.send("POST", `/sites/${own}/work-orders`, body);
    assert.equal(made.status, 201, await made.clone().text());
    const { work_order } = (await made.json()) as {
      work_order: { id: string };
    };
    const seen = await planner.get(`/work-orders/${work_order.id}`);
    assert.equal(seen.status, 200);
    const viewer = await site.signIn("viewer", "web");
    const refused = await viewer.send(
      "POST",
      `/sites/${own}/work-orders`,
      body,
    );
    assert.equal(refused.status, 403);
  });
});

// Last, as it changes the plant and then makes it again.
describe("reset", () => {
  it("undoes changes, back to the same digest, answers and a new install", async () => {
    // A person who loses their place is refused in the session they have open.
    const boss = await site.signIn("admin");
    const tecnica: SignedIn = await site.signIn("tecnica");
    const boiler = `/assets/${idOf("caldera")}`;
    assert.equal((await tecnica.get(boiler)).status, 200);
    const revoked = await boss.send(
      "PATCH",
      `/people/${idOf("tecnica")}/roles`,
      {
        scope: "site",
        site_id: await site.siteId("solvarena"),
        roles: [],
        from: ["Technician"],
      },
    );
    assert.equal(revoked.status, 200, await revoked.clone().text());
    const refused = await tecnica.get(boiler);
    assert.deepEqual([refused.status, await refused.text()], [404, NOT_FOUND]);
    assert.ok((await failures(developmentCases)).length > 0);
    assert.notEqual(await digestOf(site.owner), first.digest);

    const before = await epoch();
    // In use: refused, and still there.
    await assert.rejects(resetEvaluationSite(target, "small"), RefusedTarget);
    assert.equal(await epoch(), before);
    const other = await openEvaluationSite(target);
    await other.pool.query("SELECT 1");
    await other.close();
    await site.close();

    const again = await resetEvaluationSite(target, "small");
    site = await openEvaluationSite(target);
    assert.equal(again.digest, first.digest);
    assert.deepEqual(again.counts, first.counts);
    assert.equal(await digestOf(site.owner), first.digest);
    assert.notEqual(await epoch(), before);
    assert.deepEqual(await failures(developmentCases), []);
  });

  it("refuses any database it didn't make, and changes nothing", async () => {
    const databases = async () =>
      (
        await admin.query(
          `SELECT datname, oid, shobj_description(oid, 'pg_database') AS mark
           FROM pg_database WHERE datname LIKE $1 ORDER BY datname`,
          [`%${suffix}%`],
        )
      ).rows;
    const ordinary = `hum_dev_${suffix}`;
    const lookalike = `hum_eval_mine_${suffix}`;
    const other = `hum_eval_other_${suffix}`;
    const made = [ordinary, lookalike, other];
    try {
      for (const name of made) {
        await admin.query(`CREATE DATABASE ${name} TEMPLATE template0`);
        const db = new pg.Client({
          connectionString: urlOf({ ...target, name }),
        });
        await db.connect();
        await db.query("CREATE TABLE kept AS SELECT 'mine' AS word");
        await db.end();
      }
      await admin.query(
        `COMMENT ON DATABASE ${other} IS '{"kind":"something else"}'`,
      );
      const before = await databases();
      const away = new URL(target.serverUrl);
      away.hostname = "db.example.test";
      const hidden = new URL(target.serverUrl);
      hidden.searchParams.set("host", "db.example.test");
      for (const unsafe of [
        ...made.map((name) => ({ ...target, name })),
        { ...target, name: "postgres" },
        { ...target, name: `${target.name}"; SELECT 1; --` },
        { ...target, serverUrl: away.toString() },
        { ...target, serverUrl: hidden.toString() },
      ])
        for (const act of [
          () => resetEvaluationSite(unsafe, "small"),
          () => removeEvaluationSite(unsafe),
          () => openEvaluationSite(unsafe),
        ])
          await assert.rejects(act, RefusedTarget, unsafe.name);
      assert.deepEqual(await databases(), before);
      for (const name of made) {
        const db = new pg.Client({
          connectionString: urlOf({ ...target, name }),
        });
        await db.connect();
        const { rows } = await db.query("SELECT word FROM kept");
        await db.end();
        assert.deepEqual(rows, [{ word: "mine" }]);
      }
    } finally {
      for (const name of made) await dropDatabase(admin, name);
    }
  });

  it("never touches a login it can't prove it made", async () => {
    const mine = { ...target, name: `hum_eval_login_${suffix}` };
    const role = `${mine.name}_app`;
    const roleNow = async () =>
      (
        await admin.query(
          `SELECT a.*, shobj_description(oid, 'pg_authid') AS comment
           FROM pg_authid a WHERE rolname = $1`,
          [role],
        )
      ).rows[0];
    const databaseNow = async () =>
      (
        await admin.query(
          `SELECT d.*, shobj_description(oid, 'pg_database') AS mark
           FROM pg_database d WHERE datname = $1`,
          [mine.name],
        )
      ).rows[0];
    const inside = async <T>(use: (db: pg.Client) => Promise<T>) => {
      const db = new pg.Client({ connectionString: urlOf(mine) });
      await db.connect();
      try {
        return await use(db);
      } finally {
        await db.end();
      }
    };
    const refusedUntouched = async () => {
      const held = [await roleNow(), await databaseNow()];
      for (const act of [
        () => resetEvaluationSite(mine, "small"),
        () => removeEvaluationSite(mine),
        () => openEvaluationSite(mine),
      ])
        await assert.rejects(act, (error: Error) => {
          assert.ok(error instanceof RefusedTarget, error.stack);
          assert.match(error.message, /login/);
          return true;
        });
      assert.deepEqual([await roleNow(), await databaseNow()], held);
    };
    const unrelated = `CREATE ROLE ${role} NOLOGIN CONNECTION LIMIT 3 PASSWORD 'theirs'`;
    try {
      // No database yet, and someone already uses the name.
      await admin.query(unrelated);
      await admin.query(`COMMENT ON ROLE ${role} IS 'sentinel'`);
      await refusedUntouched();
      assert.equal(await databaseNow(), undefined);
      await admin.query(`DROP ROLE ${role}`);

      // Ours was replaced between two resets, even with our comment copied.
      const made = await resetEvaluationSite(mine, "small");
      assert.equal(made.digest, first.digest);
      const ours = await roleNow();
      await inside((db) => db.query(`DROP OWNED BY ${role}`));
      await admin.query(`DROP ROLE ${role}`);
      await admin.query(unrelated);
      await refusedUntouched();
      await admin.query(
        `COMMENT ON ROLE ${role} IS ${admin.escapeLiteral(ours.comment)}`,
      );
      await refusedUntouched();
      await inside(async (db) => {
        const { rows } = await db.query("SELECT count(*)::int AS n FROM asset");
        assert.equal(rows[0].n, first.counts.assets);
      });
      await admin.query(`DROP ROLE ${role}`);

      // Cut short with a database and no login: ours, so it starts over.
      const again = await resetEvaluationSite(mine, "small");
      assert.equal(again.digest, first.digest);

      // Cut short with the login made and the database not yet marked.
      const { token } = JSON.parse((await roleNow()).comment);
      await dropDatabase(admin, mine.name);
      await admin.query(`CREATE DATABASE hum_eval_${token} TEMPLATE template0`);
      await removeEvaluationSite(mine);
      assert.equal(await roleNow(), undefined);
      const { rows } = await admin.query(
        "SELECT 1 FROM pg_database WHERE datname = $1",
        [`hum_eval_${token}`],
      );
      assert.deepEqual(rows, []);
    } finally {
      await dropDatabase(admin, mine.name);
      await admin.query(`DROP ROLE IF EXISTS ${role}`);
    }
  });
});
