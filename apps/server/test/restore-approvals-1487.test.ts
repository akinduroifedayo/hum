import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import type { Pool, PoolClient } from "pg";
import { rolesAt } from "../src/access.ts";
import { sumUpUpgrade } from "../src/approval-summary.ts";
import { holdWorkFromBefore } from "../src/approval-upgrade.ts";
import { hashToken } from "../src/auth.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { hashPassword } from "../src/passwords.ts";
import { validateLoaded } from "../src/restore-finish.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import {
  approvalAtStart,
  askAgain,
  askForApproval,
} from "../src/work-order-approvals.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  before0226,
  before0258,
  beforeWebhooks,
  editArchive,
  exported,
  fixture,
  limits,
  omitEmpty,
  readArchive,
  server,
} from "./restore-fixture.ts";

// Approvals, imported people and a program's requests came to Hum after the
// restore was first built (#1481, #1483, #1475). A restore keeps them, and a
// package from before approvals gets the upgrade's holds with it (#1487).

/** The migrations that brought them. Include both sets of import migrations through their refresh receipts, and 0256, 0257, 0258, 0260, 0262, 0277, 0278 and 0279, which read what they add. */
const SINCE =
  /^0(177|182|186|191|197|210|213|214|225|226|227|228|231|238|239|256|257|258|260|262|277|278|279)_/;
const ORDER = {
  work_type: "corrective",
  urgency: "normal",
  priority: 3,
} as const;
let dir: string;
let admin: string;
let site: string;
let backup: string;
let room: string;
const ids = {
  costly: "",
  cheap: "",
  started: "",
  asked: "",
  rejected: "",
  approvedLater: "",
  noLongerNeeded: "",
};
let older: string;
let newer: string;
const program = randomUUID();
const programKey = randomUUID();
const proposal = randomUUID();
const invited = randomUUID();

const order = async (tx: ActorTx, title: string, estimated_cost: number) => {
  const { id } = await createRecord<RecordFields>(tx, "work_order", {
    site_id: site,
    location_id: room,
    title,
    estimated_cost,
    target_from: new Date(),
    finish_by: new Date(),
    ...ORDER,
  });
  return id;
};

/** Writes rows as they would stand, with no live rule to run for them. */
async function planted(pool: Pool, sql: string, params: unknown[]) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN; SET LOCAL session_replication_role=replica");
    await db.query(sql, params);
    await db.query("COMMIT");
  } finally {
    db.release(true);
  }
}

async function rule(pool: Pool) {
  await withActor(pool, admin, async (tx) => {
    await updateRecord(tx, "site", site, { approval_rules_on: true });
    await createRecord<RecordFields>(tx, "approval_rule", {
      site_id: site,
      position: 1,
      name: "Costly work",
      enabled: true,
      cost_over: 2500,
      approver_person_id: admin,
      backup_person_id: backup,
      forbid_own_request: false,
    });
  });
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "hum-restore-approvals-"));
  const packed = join(dir, "packed.zip");
  await fixture(packed, async (pool, person, at, _local, h) => {
    [admin, site] = [person, at];
    backup = await h.person("Bea Backup", "Manager");
    room = (await pool.query("SELECT id FROM location")).rows[0].id;
    await rule(pool);
    await withActor(pool, admin, async (tx) => {
      ids.costly = await order(tx, "Rebuild the gearbox", 9000);
      ids.cheap = await order(tx, "Grease the pins", 20);
      ids.started = await order(tx, "Line the chute", 8000);
    });
    await planted(
      pool,
      `INSERT INTO work_order_event(site_id,work_order_id,kind,from_status,to_status,actor_name,made_at,created_by)
       VALUES($1,$2,'moved','scheduled','in_progress','Ada Admin',now(),$3)`,
      [site, ids.started, admin],
    );
  });
  older = await editArchive(await readArchive(packed), dir, (m, files) => {
    for (const table of [
      "import_person",
      "work_order_approval",
      "work_order_approval_decision",
      "work_order_approval_told",
    ])
      omitEmpty(m, files, table);
    before0226(m, files);
    before0258(m, files);
    beforeWebhooks(m, files);
    m.hum.migrations = m.hum.migrations.filter((n) => !SINCE.test(n));
  });
});
after(() => rm(dir, { recursive: true, force: true }));

async function load(
  t: { after(fn: () => unknown): void },
  from: string,
  /** Changes the loaded rows just before they are checked. */
  beforeCheck?: (client: PoolClient) => Promise<unknown>,
) {
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  t.after(async () => {
    client.release();
    await h.close();
  });
  const check = await checkRestore(from, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const result = await loadRestore({
    client,
    check,
    restoreId: randomUUID(),
    admin: {
      personId: admin,
      passwordHash: await hashPassword("Glintmill red pin 2026!"),
    },
    async onProgress(step) {
      if (step === "validate") await beforeCheck?.(client);
    },
  });
  return { ...h, client, check, result };
}

async function restored(t: { after(fn: () => unknown): void }, from: string) {
  const { result, ...h } = await load(t, from);
  assert.ok(result.ok, JSON.stringify(result));
  return h;
}

/** Decides on a work order's latest approval, which it returns. */
async function decide(
  tx: ActorTx,
  work: string,
  decision: "approved" | "rejected",
) {
  const { rows } = await tx.client.query<{ id: string }>(
    `SELECT id FROM work_order_approval WHERE work_order_id=$1
     ORDER BY asked_order DESC LIMIT 1`,
    [work],
  );
  const approval_id = rows[0]?.id;
  assert.ok(approval_id);
  await createRecord<RecordFields>(tx, "work_order_approval_decision", {
    approval_id,
    decision,
    reason: decision === "rejected" ? "Not this year" : null,
    decided_as: "approver",
    own_request: true,
  });
  return approval_id;
}

/** Rejects a work order, changes its cost and submits it again. */
async function rejectAndResubmit(
  tx: ActorTx,
  work: string,
  estimated_cost: number,
) {
  const rejected = await decide(tx, work, "rejected");
  await updateRecord(tx, "work_order", work, { estimated_cost });
  return askAgain(tx, site, work, rejected);
}

const approvals = async (pool: Pool) =>
  (
    await pool.query<{ work: string; state: string; by: string }>(
      `SELECT work_order_id AS work, state, created_by AS by
       FROM work_order_approval ORDER BY asked_order`,
    )
  ).rows;

async function assertNobodyTold(pool: Pool) {
  assert.equal(await sumUpUpgrade(pool), 0);
  assert.deepEqual(await dispatchEvents(pool), []);
  assert.equal(
    (
      await pool.query(
        "SELECT FROM hum_event WHERE kind LIKE 'approval%' AND dispatched_at IS NULL",
      )
    ).rowCount,
    0,
  );
}

test("work from before approvals waits as soon as the restore is in, and nobody is told", async (t) => {
  const said = t.mock.method(console, "log", () => {});
  const { app, check } = await restored(t, older);
  assert.ok(check.older);
  // The server was already up, so no start of it holds this work.
  const held = [
    { work: ids.costly, state: "waiting", by: "system:approval-upgrade" },
  ];
  assert.deepEqual(await approvals(app), held);
  assert.match(
    String(said.mock.calls.map((c) => c.arguments[0])),
    /1 work order\(s\).*now wait for approval; 1 already started/,
  );
  await withActor(app, admin, async (tx) => {
    const roles = await rolesAt(tx.client, admin, site);
    const stop = (id: string) => approvalAtStart(tx, site, id, roles);
    assert.ok(await stop(ids.costly));
    assert.equal(await stop(ids.cheap), null);
  });
  assert.equal(
    (
      await app.query(
        `SELECT FROM audit_entry e JOIN work_order_approval a ON a.id=e.record_id
         WHERE e.action='create' AND e.source='hum' AND e.created_by=$1`,
        ["system:approval-upgrade"],
      )
    ).rowCount,
    1,
  );
  await assertNobodyTold(app);
  // The next start finds nothing left to do, and still tells nobody.
  assert.deepEqual(await holdWorkFromBefore(app), {
    held: 0,
    started: 1,
    unknown: [],
  });
  await assertNobodyTold(app);

  // Work made afterwards asks and tells as usual.
  const next = await withActor(app, admin, async (tx) => {
    const id = await order(tx, "Replace the drive", 7000);
    await askForApproval(tx, id, null);
    return id;
  });
  assert.deepEqual(await approvals(app), [
    ...held,
    { work: next, state: "waiting", by: admin },
  ]);
  assert.equal(
    (
      await app.query(
        "SELECT FROM hum_event WHERE kind='approval_waiting' AND record_id=$1",
        [next],
      )
    ).rowCount,
    1,
  );
});

test("approvals, imported people and a program's request come back as they were", async (t) => {
  // An upgrade held work in the source, and its summary was still to come.
  const first = await restoreSource(t);
  newer = join(dir, "newer.zip");
  await exported(first, admin, newer);
  const { app, admin: root } = await restored(t, newer);

  for (const table of [
    "work_order_approval",
    "work_order_approval_decision",
    "work_order_approval_told",
    "import_person",
  ]) {
    const all = `SELECT to_jsonb(r) AS row FROM ${table} r ORDER BY to_jsonb(r)::text`;
    const { rows } = await first.query(all);
    assert.ok(rows.length, table);
    assert.deepEqual((await root.query(all)).rows, rows, table);
  }
  await assertNobodyTold(app);

  const { rows: requests } = await app.query(
    `SELECT r.created_by, p.decided_by, p.kind, w.name, g.action,
            a.read_only_at IS NOT NULL AS off, k.revoked_at IS NOT NULL AS revoked
     FROM request r JOIN agent_proposal p ON p.request_id=r.id AND p.id=r.id
     JOIN agent a ON a.id=p.agent_id JOIN person w ON w.id=a.id
     JOIN agent_key k ON k.agent_id=a.id JOIN agent_grant g ON g.agent_id=a.id`,
  );
  assert.deepEqual(requests, [
    {
      created_by: program,
      decided_by: admin,
      kind: "request_create",
      name: "Line gateway",
      action: "sendAppRequest",
      off: true,
      revoked: true,
    },
  ]);

  // The next approval is asked after every one that came back.
  const next = await withActor(app, admin, async (tx) => {
    const id = await order(tx, "Replace the drive", 7000);
    await askForApproval(tx, id, null);
    return id;
  });
  assert.equal((await approvals(app)).at(-1)?.work, next);
});

test("a package whose approvals contradict each other is refused", async (t) => {
  assert.ok(newer);
  for (const spoil of [
    (row: Record<string, unknown>) => {
      if (row.state === "rejected") row.state = "approved";
    },
    (row: Record<string, unknown>) => {
      if (row.state === "waiting") row.state = "approved";
    },
  ]) {
    const bad = await editArchive(await readArchive(newer), dir, (m, files) => {
      const path = m.records.work_order_approval?.path;
      const file = path && files.get(path);
      const about = m.files.find((f) => f.path === path);
      assert.ok(path && file && about);
      const text = Buffer.from(file)
        .toString()
        .trim()
        .split("\n")
        .map((line) => {
          const row = JSON.parse(line);
          spoil(row);
          return `${JSON.stringify(row)}\n`;
        })
        .join("");
      const data = Buffer.from(text);
      files.set(path, data);
      about.bytes = data.length;
      about.sha256 = hashToken(text);
    });
    const h = await restoreDatabase();
    const client = await h.owner.connect();
    t.after(async () => {
      client.release();
      await h.close();
    });
    const check = await checkRestore(bad, server, limits);
    assert.ok(check.ok, JSON.stringify(check));
    assert.deepEqual(
      await loadRestore({
        client,
        check,
        restoreId: randomUUID(),
        admin: {
          personId: admin,
          passwordHash: await hashPassword("Glintmill red pin 2026!"),
        },
      }),
      { ok: false, failure: { kind: "invalid_data" } },
    );
    assert.equal((await h.owner.query("SELECT FROM site")).rowCount, 0);
  }
});

test("a restore keeps work submitted again more than once, and refuses a broken line of approvals", async (t) => {
  assert.ok(newer);
  const { admin: root } = await restored(t, newer);
  const org = (await root.query("SELECT id FROM organisation")).rows[0].id;
  const line = async (work: string) =>
    (
      await root.query<{ id: string; state: string; from: string | null }>(
        `SELECT id, state, resubmitted_from AS "from" FROM work_order_approval
         WHERE work_order_id=$1 ORDER BY asked_order`,
        [work],
      )
    ).rows;
  const approved = await line(ids.approvedLater);
  assert.deepEqual(
    approved.map((a) => a.state),
    ["rejected", "rejected", "approved"],
  );
  const ended = await line(ids.noLongerNeeded);
  assert.deepEqual(
    ended.map((a) => a.state),
    ["rejected", "ended"],
  );
  for (const rows of [approved, ended])
    assert.deepEqual(
      rows.map((a) => a.from),
      [null, ...rows.slice(0, -1).map((a) => a.id)],
    );

  /** Checks the restored rows with one change, then takes it back. */
  const checked = async (sql: string, params: unknown[]) => {
    const db = await root.connect();
    try {
      await db.query("BEGIN; SET LOCAL session_replication_role=replica");
      assert.equal((await db.query(sql, params)).rowCount, 1);
      await validateLoaded(db, org, admin);
    } finally {
      await db.query("ROLLBACK");
      db.release();
    }
  };
  const [first, second] = ended;
  assert.ok(first && second);
  const follow =
    "UPDATE work_order_approval SET resubmitted_from=$2 WHERE id=$1";
  for (const [what, sql, params] of [
    ["itself", follow, [second.id, second.id]],
    ["the one that follows it", follow, [first.id, second.id]],
    [
      "one asked at the same place in the order",
      `UPDATE work_order_approval SET asked_order=
         (SELECT asked_order FROM work_order_approval WHERE id=$2) WHERE id=$1`,
      [first.id, second.id],
    ],
    [
      "one that was approved",
      `WITH d AS (UPDATE work_order_approval_decision
         SET decision='approved', reason=NULL WHERE approval_id=$1)
       UPDATE work_order_approval SET state='approved' WHERE id=$1`,
      [first.id],
    ],
    [
      "one nobody decided on",
      `WITH d AS (DELETE FROM work_order_approval_decision WHERE approval_id=$1)
       UPDATE work_order_approval SET state='ended', end_cause='replaced' WHERE id=$1`,
      [first.id],
    ],
  ] as const)
    await assert.rejects(
      checked(sql, [...params]),
      { failure: { kind: "invalid_data" } },
      what,
    );
  // The schema lets a rejected approval end after it was submitted again.
  await checked(
    "UPDATE work_order_approval SET state='ended', end_cause='cancelled' WHERE id=$1",
    [first.id],
  );
});

test("a restore refused for its line of approvals leaves nothing behind", async (t) => {
  assert.ok(newer);
  const { client, result } = await load(t, newer, (c) =>
    c.query(
      `ALTER TABLE work_order_approval DISABLE TRIGGER USER;
       UPDATE work_order_approval SET resubmitted_from=id WHERE work_order_id='${ids.rejected}';
       ALTER TABLE work_order_approval ENABLE TRIGGER USER`,
    ),
  );
  assert.deepEqual(result, { ok: false, failure: { kind: "invalid_data" } });
  for (const table of ["site", "work_order", "work_order_approval"])
    assert.equal((await client.query(`SELECT FROM ${table}`)).rowCount, 0);
});

/** The older package restored, then used: decided on, told, imported into and called by a program. */
async function restoreSource(t: { after(fn: () => unknown): void }) {
  const { app, admin: root } = await restored(t, older);
  await withActor(app, admin, async (tx) => {
    ids.asked = await order(tx, "Rewire the panel", 6000);
    await askForApproval(tx, ids.asked, null);
    ids.rejected = await order(tx, "Repaint the hopper", 5000);
    await askForApproval(tx, ids.rejected, null);
    const approval_id = await decide(tx, ids.rejected, "rejected");
    await tx.client.query(
      "INSERT INTO work_order_approval_told(approval_id,person_id) VALUES($1,$2)",
      [approval_id, backup],
    );
    ids.approvedLater = await order(tx, "Retile the sump", 6500);
    await askForApproval(tx, ids.approvedLater, null);
    for (const cost of [6400, 6300])
      assert.equal(
        await rejectAndResubmit(tx, ids.approvedLater, cost),
        "asked",
      );
    await decide(tx, ids.approvedLater, "approved");
    ids.noLongerNeeded = await order(tx, "Recoat the tank", 7500);
    await askForApproval(tx, ids.noLongerNeeded, null);
    assert.equal(
      await rejectAndResubmit(tx, ids.noLongerNeeded, 7400),
      "asked",
    );
    assert.equal(
      await rejectAndResubmit(tx, ids.noLongerNeeded, 90),
      "no_longer_needed",
    );
  });
  // As the upgrade left one just before the export: held, with no summary yet.
  const late = await withActor(app, admin, (tx) =>
    order(tx, "Reline the mill", 9900),
  );
  assert.equal((await holdWorkFromBefore(app)).held, 1);
  assert.ok((await approvals(app)).some(({ work }) => work === late));

  const org = (await app.query("SELECT id FROM organisation")).rows[0].id;
  const batch = randomUUID();
  await planted(
    root,
    `WITH b AS (INSERT INTO import_batch(id,site_id,number,kind,file_name,headers,columns,identify,digest)
       VALUES($1,$2,1,'person','people.csv','["Name"]','["name"]',0,repeat('a',64))),
     p AS (INSERT INTO person(id,organisation_id,name) VALUES($3,$4,'Nia Newly'))
     INSERT INTO import_person(id,organisation_id,site_id,batch_id,email,rate)
     VALUES($3,$4,$2,$1,'nia.newly@example.test',31.50)`,
    [batch, site, invited, org],
  );
  await planted(
    root,
    `WITH p AS (INSERT INTO person(id,organisation_id,name) VALUES($1,$2,'Line gateway')),
     a AS (INSERT INTO agent(id,organisation_id,acts_for_id) VALUES($1,$2,$5)),
     g AS (INSERT INTO agent_grant(agent_id,site_id,action) VALUES($1,$4,'sendAppRequest')),
     k AS (INSERT INTO agent_key(id,organisation_id,agent_id,key_hash,last_four) VALUES($3,$2,$1,repeat('d',64),'A2BC')),
     r AS (INSERT INTO request(id,site_id,location_id,description,state,token_hash,device_hash,ip_hash,created_by)
       SELECT $6,$4,id,'Bearing hot at the outfeed','sent',repeat('a',64),repeat('b',64),repeat('c',64),$1::text FROM location LIMIT 1)
     INSERT INTO agent_proposal(id,site_id,agent_id,agent_key_id,acting_role,acting_company,kind,proposed,reason,sources,status,decided_by,decided_at,decision,request_id)
     VALUES($6,$4,$1,$3,'Technician',false,'request_create','{}','It runs hot','[]','confirmed',$5,now(),'{}',$6)`,
    [program, org, programKey, site, admin, proposal],
  );
  return app;
}
