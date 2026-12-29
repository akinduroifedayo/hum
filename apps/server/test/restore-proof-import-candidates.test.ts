import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { migrationFiles } from "@hum/db";
import pg from "pg";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, readArchive, server } from "./restore-fixture.ts";
import { comparePlant, readersOf } from "./restore-proof/compare.ts";
import {
  disconnect,
  fill,
  inCopy,
  problemsAfter,
} from "./restore-proof/faults.ts";
import {
  type Guided,
  guided,
  HAS_OLD_WORK,
  HAS_UPKEEP,
} from "./restore-proof/guided.ts";
import { seedOldWork, WALK_UNDO } from "./restore-proof/old-work.ts";
import {
  DECISIONS,
  ISSUED_TEXT,
  PRIVATE_WORDS,
  REPLACEMENT,
  SHED_UNDO,
  seedUpkeep,
  UNDONE_TEXT,
  WAITING_TEXT,
} from "./restore-proof/upkeep.ts";
import {
  type HarnessAi,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// What the import candidates of M6 store, exported, restored and compared
// (#1507): imported meters and PMs (#1484) with the AI's proposals and what
// people decided (#1486, #1495), and imported work orders (#1489). A Hum
// without one of them has nothing to prove for it, so that half says so and
// stops. The whole plant in restore-proof.test.ts holds both of them too.

const PASSWORD = "Glintmill red pin 2026!";

type Fault = [name: string, sql: string, problems: string[]];

/** One seed's plant, exported and restored, with what the seed says of it. */
function restored<T extends { site: string }>(
  seed: (h: SyncHarness) => Promise<T>,
) {
  const made = {} as {
    dir: string;
    h: SyncHarness;
    target: Awaited<ReturnType<typeof restoreDatabase>>;
    readers: Awaited<ReturnType<typeof readersOf>>;
    seeded: T;
  };
  before(async () => {
    made.dir = await mkdtemp(join(tmpdir(), "hum-proof-candidates-"));
    [made.h, made.target] = await Promise.all([
      startSyncHarness(),
      restoreDatabase(),
    ]);
    const { dir, h, target } = made;
    made.readers = await readersOf(target.app);
    made.seeded = await seed(h);
    server.migrations = migrationFiles();
    const check = await exported(h.pool, h.admin, join(dir, "plant.zip"));
    const client = await target.owner.connect();
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: { personId: h.admin, passwordHash: await hashPassword(PASSWORD) },
    });
    client.release(true);
    await disconnect(target.admin);
    assert.ok(result.ok, JSON.stringify(result));
  });
  after(async () => {
    await made.target?.close();
    await made.h?.close();
    if (made.dir) await rm(made.dir, { recursive: true, force: true });
  });
  return made;
}
type Restored = ReturnType<typeof restored>;

/** The comparison before and after every fault, each of which it must name. */
function compared(made: Restored, faults: Fault[]) {
  const matches = async () => {
    const { h, target, readers } = made;
    try {
      await comparePlant(h.pool, target.app, readers);
    } finally {
      await disconnect(target.app);
    }
  };
  it("matches record by record and byte by byte", matches);
  for (const [name, sql, expected] of faults)
    it(`finds ${name}`, async () => {
      const { h, target, readers } = made;
      const { ids, problems } = await problemsAfter(
        target,
        h.pool,
        readers,
        sql,
      );
      assert.deepEqual(problems, fill(expected, ids));
    });
  it("still matches after the faults", matches);
}

/** Holds the plant, then the restored install, to the same expected records. */
async function both(made: Restored, look: (pool: pg.Pool) => Promise<void>) {
  await look(made.h.pool);
  try {
    await look(made.target.app);
  } finally {
    await disconnect(made.target.app);
  }
}
const read = async (pool: pg.Pool, text: string, ...values: unknown[]) =>
  (await pool.query({ text, values, rowMode: "array" })).rows;

/** The site's routes on a copy of the restored install, as its Admin signed in there. */
const onCopy = (
  { h, target, seeded }: Restored,
  use: (on: Guided, copy: pg.Pool) => Promise<void>,
  ai?: HarnessAi,
) =>
  inCopy(target, async (_owner, connectionString) => {
    const copy = new pg.Pool({ connectionString });
    try {
      const { rows } = await copy.query<{ email: string }>(
        "SELECT email FROM login WHERE person_id = $1",
        [h.admin],
      );
      const signedIn = await services(copy).auth.signIn({
        email: rows[0]?.email ?? "",
        password: PASSWORD,
        client: "phone",
        device_id: randomUUID(),
      });
      assert.ok(signedIn.ok);
      await use(guided(copy, signedIn.token, seeded.site, ai), copy);
    } finally {
      await copy.end();
    }
  });

/** Before the export the newest import can be undone; afterwards none can (rule 31). */
async function noUndo(made: Restored, before: string[]) {
  const { h, target, seeded } = made;
  const plans = async (pool: pg.Pool) => {
    const { imports } = services(pool);
    const { rows } = await pool.query<{ id: string }>(
      "SELECT id FROM import_batch WHERE site_id = $1 ORDER BY number",
      [seeded.site],
    );
    const found = [];
    for (const { id } of rows)
      found.push(await imports.undoPlan(seeded.site, id));
    return found;
  };
  const was = await plans(h.appPool);
  assert.deepEqual(
    was.map((plan) => plan?.state),
    before,
  );
  const now = await plans(target.app);
  await disconnect(target.app);
  assert.deepEqual(
    now.map((plan) => [
      plan?.state,
      plan?.state === "unavailable" && plan.before_restore,
    ]),
    before.map((state) =>
      state === "undone" ? [state, false] : ["unavailable", true],
    ),
  );
  return was.at(-1);
}

const digestOf = (bytes: Buffer | string) =>
  createHash("sha256")
    .update(createHash("sha256").update(bytes).digest())
    .digest("hex");

/** Flips one bit of a document's part, and the part's checksum with it. */
const FLIPPED = `UPDATE document_part
  SET data = set_byte(data, 0, get_byte(data, 0) # 1),
    sha256 = encode(sha256(set_byte(data, 0, get_byte(data, 0) # 1)), 'hex')`;
const PM = (title: string) => `(SELECT id FROM pm WHERE title = '${title}')`;
const ISSUED_COPY = `(SELECT d.issued_version_id FROM document d
  JOIN work_order w ON w.id = d.work_order_id WHERE w.pm_id = ${PM("UP Grease motor")})`;

const UPKEEP_FAULTS: Fault[] = [
  [
    "an imported PM that came back switched on",
    `UPDATE pm SET switched_off = false, switched_off_reason = NULL,
       schedule = jsonb_set(coalesce(schedule, '{}'), '{switched_off}', 'false')
     WHERE id = ${PM("UP Check seal")} RETURNING id`,
    ["pm id=$id: schedule, switched_off, switched_off_reason"],
  ],
  [
    "a PM on another meter",
    `UPDATE pm SET meter_id = (SELECT id FROM meter WHERE name = 'UP Beam turns')
     WHERE id = ${PM("UP Change coolant")} RETURNING id`,
    ["pm id=$id: meter_id"],
  ],
  [
    "one byte of an imported safety text",
    `${FLIPPED} WHERE version_id = (SELECT v.id FROM document_version v
       JOIN document d ON d.id = v.document_id WHERE d.pm_id = ${PM("UP Check seal")})
     RETURNING id, version_id AS owner`,
    [
      "document_version id=$owner: its file does not match its checksum",
      "document_part id=$id: data, sha256",
    ],
  ],
  [
    "an issued order whose text follows the PM's new one",
    `UPDATE document_version SET copied_from_id = (SELECT id FROM document_version
       WHERE file_name = 'up-lockout.pdf')
     WHERE id = ${ISSUED_COPY} RETURNING id`,
    [
      "document_version id=$id: its file does not match its checksum",
      "document_version id=$id: copied_from_id",
    ],
  ],
  [
    "a decision that moved to the other copy of a file",
    `UPDATE import_proposal_decision SET target = 'f1s1c3v1'
     WHERE target = 'f2s1c3v1' RETURNING id`,
    ["import_proposal_decision id=$id: target"],
  ],
  [
    "an answer that forgot the kind a person had confirmed",
    `UPDATE import_proposal_set SET files = files #- '{2,sheets,0,confirmed}'
     RETURNING id`,
    ["import_proposal_set id=$id: files"],
  ],
  [
    "a refreshed record that lost its earlier name",
    `UPDATE import_batch_refresh SET before = before || '{"name": "Harrowgate feed pump"}'
     WHERE before ->> 'name' = 'Harrowgate coolant pump'
     RETURNING batch_id AS batch, record_id AS record`,
    ["import_batch_refresh batch_id=$batch record_id=$record: before"],
  ],
  [
    "a request for proposals that came along",
    `INSERT INTO import_proposal_claim (id, request_digest, holder)
     VALUES (gen_random_uuid(), repeat('c', 64), gen_random_uuid()) RETURNING id`,
    ["import_proposal_claim: a restored install starts with none"],
  ],
];

describe("imported meters, PMs and AI decisions, exported and restored", {
  skip: !HAS_UPKEEP && "this Hum has no import proposals (#1486)",
}, () => {
  const made = restored(seedUpkeep);
  compared(made, UPKEEP_FAULTS);

  it("keeps each PM off, on its own asset and meter, with its text as it was", async () => {
    const texts = async (pool: pg.Pool) =>
      read(
        pool,
        `SELECT p.title, v.number, v.approved_at IS NOT NULL, d.archived_at IS NOT NULL, v.digest,
             convert_from(string_agg(x.data, ''::bytea ORDER BY x.part_index), 'UTF8')
           FROM document_version v JOIN document d ON d.id = v.document_id
           JOIN pm p ON p.id = d.pm_id JOIN document_part x ON x.version_id = v.id
           WHERE p.site_id = $1 GROUP BY p.id, v.id, d.id ORDER BY 1, 2`,
        made.seeded.site,
      );
    await both(made, async (pool) => {
      assert.deepEqual(
        await read(
          pool,
          `SELECT p.title, p.switched_off, p.switched_off_reason, p.deleted_at IS NOT NULL,
               a.name, m.name, r.source_id,
               (SELECT array_agg(state) FROM hum_pm_import_procedures(p.id))
             FROM pm p JOIN asset a ON a.id = p.asset_id LEFT JOIN meter m ON m.id = p.meter_id
             JOIN import_batch_row r ON r.record_id = p.id AND r.kind = 'pm'
             WHERE p.site_id = $1 ORDER BY r.source_id`,
          made.seeded.site,
        ),
        [
          // biome-ignore format: one line a PM
          ["UP Check seal", true, "import", false, "Harrowgate feed pump", null, "PL-1", ["unapproved"]],
          [
            "UP Grease motor",
            true,
            "A replacement for an imported safety procedure was approved",
            false,
            "Harrowgate motor by hand",
            null,
            "PL-2",
            ["approved"],
          ],
          // biome-ignore format: one line a PM
          ["UP Change coolant", true, "import", false, "Harrowgate feed pump", "UP Coolant hours", "PL-3", null],
          // biome-ignore format: one line a PM
          ["UP Dust the rafters", true, "import", false, "Harrowgate beam", null, "PL-5", null],
          // biome-ignore format: one line a PM
          ["UP Turn the beam", true, "import", true, "Harrowgate beam", null, "PL-9", ["missing"]],
        ],
      );
      const pdf = REPLACEMENT.toString();
      assert.deepEqual(
        await texts(pool),
        (
          [
            ["UP Check seal", 1, false, false, WAITING_TEXT],
            ["UP Grease motor", 1, true, false, ISSUED_TEXT],
            ["UP Grease motor", 2, true, false, pdf],
            ["UP Turn the beam", 1, false, true, UNDONE_TEXT],
          ] as const
        ).map(([title, number, approved, archived, text]) => [
          title,
          number,
          approved,
          archived,
          digestOf(text),
          text,
        ]),
      );
    });
  });

  it("leaves the issued work order the text it was issued with, not the PM's new one", () =>
    both(made, async (pool) => {
      const rows = await read(
        pool,
        `SELECT w.pm_id, o.number, c.digest, (SELECT count(*)::int FROM document_part own WHERE own.version_id = c.id),
             convert_from(string_agg(x.data, ''::bytea ORDER BY x.part_index), 'UTF8')
           FROM work_order w JOIN document d ON d.work_order_id = w.id
           JOIN document_version c ON c.id = d.issued_version_id
           JOIN document_version o ON o.id = c.copied_from_id
           JOIN document_part x ON x.version_id = o.id
           WHERE w.site_id = $1 GROUP BY w.id, c.id, o.id`,
        made.seeded.site,
      );
      assert.deepEqual(rows, [
        [made.seeded.issued, 1, digestOf(ISSUED_TEXT), 0, ISSUED_TEXT],
      ]);
    }));

  it("opens the issued text's own bytes on the restored install", () =>
    onCopy(made, async (on, copy) => {
      const [[version] = []] = await read(copy, `SELECT ${ISSUED_COPY}`);
      const bytes = await on.open(`/api/document-versions/${version}/content`);
      assert.deepEqual(bytes, Buffer.from(ISSUED_TEXT));
    }));

  it("keeps each decision on its own copy of a file, in the audit trail too", () =>
    both(made, async (pool) => {
      const inOrder = (rows: unknown[][]) =>
        rows.sort((a, b) => (`${a[0]} ${a[1]}` < `${b[0]} ${b[1]}` ? -1 : 1));
      for (const held of [
        `SELECT to_jsonb(d) AS made FROM import_proposal_decision d
         WHERE site_id = $1`,
        `SELECT after_value AS made FROM audit_entry
         WHERE table_name = 'import_proposal_decision' AND action = 'create'
           AND site_id = $1`,
      ])
        assert.deepEqual(
          inOrder(
            await read(
              pool,
              `SELECT made ->> 'target', made ->> 'about', made ->> 'decision', made -> 'used'
               FROM (${held}) x`,
              made.seeded.site,
            ),
          ),
          inOrder([...DECISIONS]),
        );
      // Two files of the same bytes, and a register of a kind already confirmed.
      const [[same, confirmed, asked] = []] = await read(
        pool,
        `SELECT files -> 0 ->> 'sha256' = files -> 1 ->> 'sha256',
             files #> '{2,sheets,0,confirmed}', files #> '{2,sheets,0,kinds}'
           FROM import_proposal_set WHERE site_id = $1`,
        made.seeded.site,
      );
      assert.deepEqual([same, confirmed, asked], [true, ["asset"], null]);
    }));

  it("never sent or kept the files' own words, and asks no AI after the restore", async () => {
    const { h, seeded, dir } = made;
    const { site, sent, question, answer, ai } = seeded;
    assert.equal(sent.length, 1);
    assert.match(sent[0] ?? "", /asset name/);
    assert.doesNotMatch(sent.join("\n"), PRIVATE_WORDS);
    const stored = [...(await readArchive(join(dir, "plant.zip")))].filter(
      ([path]) => /import_proposal/.test(path),
    );
    assert.ok(stored.some(([path]) => path.includes("import_proposal_set")));
    for (const [path, bytes] of stored) {
      assert.doesNotMatch(path, /claim/);
      assert.doesNotMatch(Buffer.from(bytes).toString(), PRIVATE_WORDS, path);
    }
    await onCopy(
      made,
      async (on, copy) => {
        const again = await on.call(
          "POST",
          `/api/sites/${site}/imports/proposals`,
          question,
        );
        assert.deepEqual(again.value, answer);
        assert.deepEqual(
          await read(copy, "SELECT id FROM import_proposal_set"),
          await read(h.pool, "SELECT id FROM import_proposal_set"),
        );
      },
      ai,
    );
    assert.equal(sent.length, 1);
  });

  it("still asks for the text's approval before the PM can be switched on", () =>
    onCopy(made, async (on, copy) => {
      const { site, waiting } = made.seeded;
      const path = `/api/sites/${site}/pms/${waiting}/switch-on`;
      assert.deepEqual(await on.ask("POST", path, {}), {
        status: 409,
        body: { error: "pm_procedures_unapproved" },
      });
      const [[id, digest] = []] = await read(
        copy,
        `SELECT v.id, v.digest FROM document_version v
           JOIN document d ON d.id = v.document_id WHERE d.pm_id = $1`,
        waiting,
      );
      await on.call("POST", `/api/document-versions/${id}/approve`, {
        digest,
      });
      await on.call("POST", path, {});
    }));

  it("offers no Undo, though the refreshed record nobody touched could have gone back", async () => {
    const newest = await noUndo(made, SHED_UNDO);
    assert.ok(newest?.state === "ready");
    assert.equal(newest.refreshes?.restored, 1);
    assert.deepEqual(
      newest.refreshes?.edited.map(({ name }) => name),
      ["Harrowgate motor by hand"],
    );
    await both(made, async (pool) =>
      assert.deepEqual(
        await read(
          pool,
          `SELECT a.name, r.before ->> 'name', r.batch_id, r.undone_at IS NULL
             FROM import_batch_refresh r JOIN asset a ON a.id = r.record_id
             WHERE r.site_id = $1 ORDER BY 1`,
          made.seeded.site,
        ),
        [
          ["Harrowgate feed pump", "Harrowgate coolant pump"],
          ["Harrowgate motor by hand", "Harrowgate drive motor"],
        ].map((names) => [...names, made.seeded.refreshed, true]),
      ),
    );
  });
});

const ORDER = (
  number: string,
) => `(SELECT i.work_order_id FROM work_order_import i
  JOIN import_batch b ON b.id = i.batch_id
  WHERE i.source_id = '${number}' ORDER BY b.number DESC LIMIT 1)`;

const OLD_WORK_FAULTS: Fault[] = [
  [
    "an imported order that lost its old number",
    `UPDATE work_order_import SET source_id = NULL
     WHERE work_order_id = ${ORDER("W-1")} RETURNING id`,
    ["work_order_import id=$id: source_id"],
  ],
  [
    "a word of its old history tidied",
    `UPDATE work_order_import SET history = replace(history::text, 'about 1', 'about 2')::jsonb
     WHERE work_order_id = ${ORDER("W-3")} RETURNING id`,
    ["work_order_import id=$id: history"],
  ],
  [
    "a closing day given to an order whose file had none",
    `UPDATE work_order_import SET closed_on = '2024-02-09'
     WHERE work_order_id = ${ORDER("W-4")} RETURNING id`,
    ["work_order_import id=$id: closed_on"],
  ],
  [
    "an old number's history cut loose from its order",
    `UPDATE work_order_import SET work_order_id = gen_random_uuid()
     WHERE work_order_id = ${ORDER("K-2")} RETURNING id`,
    ["work_order_import id=$id: work_order_id"],
  ],
  [
    "a cancelled order an undo hid and the restore shows again",
    `UPDATE work_order SET undone_at = NULL WHERE id = ${ORDER("K-1")} RETURNING id`,
    ["work_order id=$id: undone_at"],
  ],
  [
    "an undo that forgot which orders it kept",
    `UPDATE work_order_import_undo SET kept = '[]' WHERE batch_id =
       (SELECT batch_id FROM work_order_import WHERE work_order_id = ${ORDER("K-1")}) RETURNING id`,
    ["work_order_import_undo id=$id: kept"],
  ],
  [
    "an order brought back that was hidden on another day",
    `UPDATE import_batch_refresh SET undone_at = undone_at - interval '1 day' WHERE kind = 'work_order'
     RETURNING batch_id AS batch, record_id AS record`,
    ["import_batch_refresh batch_id=$batch record_id=$record: undone_at"],
  ],
];

describe("imported work orders, exported and restored", {
  skip: !HAS_OLD_WORK && "this Hum imports no work orders (#1489)",
}, () => {
  const made = restored(seedOldWork);
  compared(made, OLD_WORK_FAULTS);

  it("keeps each order's old number, days, people, history and place", async () => {
    const line = (
      [cause, remedy, time_taken]: [string, string, string],
      row: number,
      more = {},
    ) => ({
      problem: "Top slips",
      cause,
      remedy,
      time_taken,
      ...more,
      origins: [{ source: "walk-work.csv", row }],
    });
    await both(made, async (pool) => {
      const orders = await read(
        pool,
        `SELECT b.number, i.source_id, w.title, w.status, i.status, a.name, l.name,
             i.created_on::text, i.due::text, i.started_on::text, i.completed_on::text, i.closed_on::text,
             w.undone_at IS NOT NULL, w.deleted_at IS NOT NULL
           FROM work_order_import i JOIN work_order w ON w.id = i.work_order_id
           JOIN import_batch b ON b.id = i.batch_id JOIN asset a ON a.id = w.asset_id
           JOIN location l ON l.id = w.location_id
           WHERE i.site_id = $1 AND (w.deleted_at IS NULL OR b.number = 1) ORDER BY 1, 2`,
        made.seeded.site,
      );
      const walk = ["OW Laying top", "OW walk floor"];
      const shed = ["OW Tar kettle", "OW shed floor"];
      const undated = [null, null, null, null, null];
      // biome-ignore format: one line an order
      assert.deepEqual(orders, [
          [1, "K-1", "OW Skim the kettle", "cancelled", "approved", ...shed, ...undated, true, false],
          [1, "K-2", "OW Patch the lid", "approved", "approved", ...shed, ...undated, true, true],
          [2, "W-5", "OW Repaint the posts", "cancelled", "approved", ...walk, ...undated, false, false],
          [3, "W-1", "OW True the spindle", "approved", "approved", ...walk, "2026-08-03", "2026-09-10", null, null, null, false, false],
          [3, "W-2", "OW Walk the rails", "planned", "planned", ...walk, ...undated, false, false],
          [3, "W-3", "OW Key the top", "closed", "closed", ...walk, "2024-02-01", "2024-02-20", "2024-02-05", "2024-02-06", "2024-02-09", false, false],
          [3, "W-4", "OW Oil the traveller", "closed", "closed", ...walk, ...undated, false, false],
          [4, "Y-1", "OW Rake the yard", "approved", "approved", ...walk, ...undated, false, false],
        ]);
      // Who each row names, as the person Hum made for them.
      assert.deepEqual(
        await read(
          pool,
          `SELECT i.source_id, x.field, x.name, p.name, x.origin
             FROM work_order_import i CROSS JOIN LATERAL jsonb_to_recordset(i.people)
               AS x (field text, name text, person_id uuid, origin jsonb)
             LEFT JOIN person p ON p.id = x.person_id
             WHERE i.batch_id = $1 ORDER BY 1, 3, x.origin ->> 'row'`,
          made.seeded.again,
        ),
        [
          ["W-1", "assigned_to", "OW Ines Twine", 2],
          ["W-1", "assigned_to", "OW Moss Ferrier", 2],
          ["W-3", "completed_by", "OW Moss Ferrier", 4],
          ["W-3", "completed_by", "OW Moss Ferrier", 5],
        ].map(([number, field, name, row]) => [
          number,
          field,
          name,
          name,
          { source: "walk-work.csv", row },
        ]),
      );
      assert.deepEqual(
        await read(
          pool,
          `SELECT history FROM work_order_import WHERE work_order_id = ${ORDER("W-3")}`,
        ),
        [
          [
            [
              line(["Worn key", "Cut a new key", "3 h 20"], 4, {
                parts_used: "Key steel x 1",
              }),
              line(["Loose collar", "Pinned Ω", "about 1"], 5),
            ],
          ],
        ],
      );
    });
  });

  it("keeps the cancelled order an undo hid, and the one a later import brought back, as the same orders", async () => {
    const { hidden, cancelled, planner, again } = made.seeded;
    await both(made, async (pool) => {
      assert.deepEqual(
        await read(
          pool,
          `SELECT u.kept -> 0 ->> 'reason', u.kept -> 0 ->> 'source_id', (u.kept -> 0 ->> 'id')::uuid,
               w.id, e.reason, e.created_by, r.batch_id, r.before, r.undone_at = u.created_at
             FROM work_order_import_undo u JOIN work_order_import i ON i.batch_id = u.batch_id
             JOIN work_order w ON w.id = i.work_order_id AND w.status = 'cancelled'
             JOIN work_order_event e ON e.work_order_id = w.id AND e.to_status = 'cancelled'
             LEFT JOIN import_batch_refresh r ON r.record_id = w.id
             WHERE u.site_id = $1 ORDER BY 2`,
          made.seeded.site,
        ),
        [
          ["K-1", hidden, null, null, null],
          ["W-5", cancelled, again, {}, true],
        ].map(([number, id, ...back]) => [
          "cancelled",
          number,
          id,
          id,
          "OW Asked for twice",
          planner,
          ...back,
        ]),
      );
    });
    await onCopy(made, async (on) => {
      const listed = await on.call(
        "GET",
        `/api/sites/${made.seeded.site}/work-orders`,
      );
      const ids = listed
        .get("work_orders")
        .list()
        .map((order) => order.get("id").text());
      assert.ok(!ids.includes(hidden));
      const old = await on.call("GET", `/api/work-orders/${cancelled}`);
      assert.equal(old.get("work_order").get("status").value, "cancelled");
    });
  });

  it("offers no Undo of any of them", async () => {
    assert.equal((await noUndo(made, WALK_UNDO))?.state, "ready");
  });
});
