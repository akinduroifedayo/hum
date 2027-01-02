import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { createRecord, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// What people say about temporary fixes (0265, #1726): what the table refuses
// from any writer, and an install that had work before it.

const FIXES = "0265_temporary_fixes.sql";
const FEED_GAPS = "0263_machine_feed_gaps.sql";
const HEARTBEATS = "0270_machine_heartbeat_memory.sql";
const WORK_TIME = "0267_work_under_way_lock.sql";
const HIDDEN_DRAFT = "0268_hidden_draft_lets_go.sql";
const FIXED_READING = "0269_fixed_reading_approval.sql";
// These installs predate all three recheck migrations (#1703).
const RECHECKS = [
  "0264_checklist_recheck.sql",
  "0266_checklist_recheck_chronology.sql",
  "0276_checklist_recheck_later_repair.sql",
  "0280_checklist_repeat_repair.sql",
];
const SETUP = "system:test-setup";

async function plant(pool: pg.Pool) {
  const setup = <T>(work: Parameters<typeof withActor<T>>[2]) =>
    withActor(pool, SETUP, work);
  const [site, other] = await setup(async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    const made = [];
    for (const name of ["Yard", "Mill"]) {
      const site = await createRecord(tx, "site", {
        organisation_id: org.id,
        name,
        code: name.slice(0, 2).toUpperCase(),
        time_zone: "UTC",
        currency: "EUR",
      });
      const hall = await createRecord(tx, "location", {
        site_id: site.id,
        name: "Hall",
      });
      made.push({ site_id: site.id, location_id: hall.id });
    }
    return made as [
      { site_id: string; location_id: string },
      { site_id: string; location_id: string },
    ];
  });
  const order = (at = site) =>
    setup(
      async (tx) =>
        (
          await createRecord(tx, "work_order", {
            ...at,
            title: "Clamp leaking pipe",
            work_type: "corrective",
            status: "approved",
            urgency: "normal",
            priority: 3,
            target_from: new Date(),
            finish_by: new Date(),
          })
        ).id,
    );
  return { site, other, order };
}
type Row = Record<string, unknown>;

async function say(pool: pg.Pool, row: Row): Promise<string> {
  const all = { id: randomUUID(), round: 0, decided_at: new Date(), ...row };
  const names = Object.keys(all);
  await withActor(pool, SETUP, (tx) =>
    tx.client.query(
      `INSERT INTO temporary_fix_record (${names.join(", ")})
       VALUES (${names.map((_, n) => `$${n + 1}`).join(", ")})`,
      Object.values(all),
    ),
  );
  return all.id as string;
}

describe("the table of temporary fixes (#1726)", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  let p: Awaited<ReturnType<typeof plant>>;
  before(async () => {
    db = await freshDatabase();
    p = await plant(db.pool);
  });
  after(() => db?.close());

  /** A marked fix with a linked repair, as the columns that name them. */
  async function linked() {
    const at = { site_id: p.site.site_id, work_order_id: await p.order() };
    const repair_id = await p.order();
    await say(db.appPool, { ...at, kind: "mark" });
    await say(db.appPool, { ...at, kind: "link", repair_id });
    return { at, repair_id };
  }

  it("keeps one mark for a fix and one link for a fix and repair, and any number of answers", async () => {
    const { at, repair_id } = await linked();
    const twice = (constraint: string) => ({ code: "23505", constraint });
    await assert.rejects(
      say(db.appPool, { ...at, kind: "mark" }),
      twice("temporary_fix_record_one_mark"),
    );
    await assert.rejects(
      say(db.appPool, { ...at, kind: "link", repair_id }),
      twice("temporary_fix_record_one_link"),
    );
    await say(db.appPool, { ...at, kind: "mark", round: 1 });
    await say(db.appPool, { ...at, kind: "link", round: 1, repair_id });
    await say(db.appPool, { ...at, kind: "link", repair_id: await p.order() });
    const yes = { ...at, kind: "answer", repair_id, repair_round: 0 };
    const no = await say(db.appPool, { ...yes, answer: "no" });
    await say(db.appPool, { ...yes, answer: "yes", replaces: [no] });
  });

  it("refuses a row that says too little or too much", async () => {
    const { at, repair_id } = await linked();
    const answered = { repair_id, repair_round: 0, answer: "yes" };
    for (const row of [
      { kind: "mark", repair_id },
      { kind: "mark", round: -1 },
      { kind: "mark", round: 2, reason: "Why" },
      { kind: "mark", round: 2, replaces: [randomUUID()] },
      { kind: "link" },
      { kind: "link", repair_id, answer: "yes" },
      { kind: "link", repair_id: at.work_order_id },
      { kind: "answer", ...answered, repair_round: null },
      { kind: "answer", ...answered, answer: null },
      { kind: "answer", ...answered, answer: "maybe" },
      { kind: "answer", ...answered, reason: "Why" },
      { kind: "resolve" },
      { kind: "resolve", reason: "  " },
      { kind: "resolve", reason: " Replaced" },
      { kind: "resolve", reason: "x".repeat(501) },
      { kind: "resolve", reason: "Replaced", repair_id },
      { kind: "guess" },
    ])
      await assert.rejects(
        say(db.appPool, { ...at, ...row }),
        { code: "23514" },
        JSON.stringify(row),
      );
  });

  it("refuses what is said before its mark or link, and work at another site, removed or undone", async () => {
    const { at, repair_id } = await linked();
    const bare = { ...at, work_order_id: await p.order() };
    for (const row of [
      { kind: "link", repair_id },
      { kind: "resolve", reason: "Replaced" },
      { kind: "answer", repair_id, repair_round: 0, answer: "yes" },
    ])
      await assert.rejects(say(db.appPool, { ...bare, ...row }), {
        message: "temporary_fix_missing",
      });
    await assert.rejects(
      say(db.appPool, {
        ...at,
        kind: "answer",
        repair_id: await p.order(),
        repair_round: 0,
        answer: "yes",
      }),
      { message: "temporary_fix_not_linked" },
    );
    const missing = { message: "temporary_fix_work_missing" };
    const far = await p.order(p.other);
    await assert.rejects(
      say(db.appPool, { ...at, kind: "link", repair_id: far }),
      missing,
    );
    await assert.rejects(
      say(db.appPool, { ...at, kind: "mark", work_order_id: far }),
      missing,
    );
    for (const [column, message] of [
      ["deleted_at", "temporary_fix_work_missing"],
      ["undone_at", "work_order_kept"],
    ]) {
      const gone = await p.order();
      const client = await db.pool.connect();
      try {
        await client.query(
          "BEGIN; ALTER TABLE work_order DISABLE TRIGGER USER",
        );
        await client.query(
          `UPDATE work_order SET ${column} = now() WHERE id = $1`,
          [gone],
        );
        await client.query(
          "SET CONSTRAINTS ALL IMMEDIATE; ALTER TABLE work_order ENABLE TRIGGER USER; COMMIT",
        );
      } finally {
        client.release();
      }
      await assert.rejects(
        say(db.appPool, { ...at, kind: "link", repair_id: gone }),
        { message },
        column,
      );
    }
  });

  it("is only added to, stamps who and when itself, and keeps no time to come", async () => {
    const { at } = await linked();
    const id = await say(db.appPool, {
      ...at,
      kind: "resolve",
      reason: "Replaced",
      decided_at: new Date(Date.now() + 86_400_000),
      decided_by_name: "Somebody else",
      created_by: "somebody-else",
    });
    const row = async () =>
      (
        await db.pool.query(
          "SELECT *, decided_at <= clock_timestamp() AS past FROM temporary_fix_record WHERE id = $1",
          [id],
        )
      ).rows[0];
    const was = await row();
    assert.equal(was.created_by, SETUP);
    assert.notEqual(was.decided_by_name, "Somebody else");
    assert.equal(was.past, true);
    for (const pool of [db.pool, db.appPool])
      for (const sql of [
        "UPDATE temporary_fix_record SET reason = 'Other'",
        "DELETE FROM temporary_fix_record",
        "TRUNCATE temporary_fix_record",
      ])
        await assert.rejects(pool.query(sql), sql);
    assert.deepEqual(await row(), was);
  });
});

// Main had 0267 before 0265, and 0269 before 0263, 0270 and 0268.
for (const [name, latest, missing] of [
  [
    "from before 0263 and 0265",
    "0261_pm_coverage_exceptions.sql",
    [FEED_GAPS, FIXES, WORK_TIME, HIDDEN_DRAFT, FIXED_READING, HEARTBEATS],
  ],
  [
    "with 0267 and not 0263 or 0265",
    WORK_TIME,
    [FEED_GAPS, FIXES, HIDDEN_DRAFT, FIXED_READING, HEARTBEATS],
  ],
  [
    "from before 0265",
    FEED_GAPS,
    [FIXES, WORK_TIME, HIDDEN_DRAFT, FIXED_READING, HEARTBEATS],
  ],
  [
    "with 0267 and not 0265",
    WORK_TIME,
    [FIXES, HIDDEN_DRAFT, FIXED_READING, HEARTBEATS],
  ],
  [
    "with 0269 and not 0268",
    FIXED_READING,
    [FEED_GAPS, HIDDEN_DRAFT, HEARTBEATS],
  ],
  ["with 0270 and not 0268", HEARTBEATS, [HIDDEN_DRAFT]],
] satisfies [string, string, string[]][])
  it(`an install ${name} keeps its work and its history, and can say it of old work`, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-fixes-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const pending = [
      ...missing,
      ...RECHECKS,
      "0274_review_outside_comment_withdrawals.sql",
      "0275_withdrawal_confirmation_clock.sql",
    ].sort();
    for (const file of fs.readdirSync(migrationsDir))
      if (file.endsWith(".sql") && file <= latest && !pending.includes(file))
        fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
    const { pool, close } = await freshDatabase(dir);
    t.after(close);
    const { rows: last } = await pool.query(
      "SELECT max(name) AS name FROM schema_migration",
    );
    assert.equal(last[0].name, latest);
    const p = await plant(pool);
    const [order, repair] = [await p.order(), await p.order()];
    const held = async () =>
      Object.fromEntries(
        await Promise.all(
          ["work_order", "work_order_event", "audit_entry", "sync_epoch"].map(
            async (table) => [
              table,
              (
                await pool.query(
                  `SELECT to_jsonb(r) AS row FROM ${table} r ORDER BY id::text`,
                )
              ).rows,
            ],
          ),
        ),
      );
    const before = await held();

    assert.deepEqual(await migrate(pool), pending);
    assert.deepEqual(await migrate(pool), []);
    assert.deepEqual(await held(), before);
    assert.equal(
      (await pool.query("SELECT 1 FROM temporary_fix_record")).rowCount,
      0,
      "nothing is guessed of old work",
    );
    const at = { site_id: p.site.site_id, work_order_id: order };
    await say(pool, { ...at, kind: "mark" });
    await say(pool, { ...at, kind: "link", repair_id: repair });
  });
