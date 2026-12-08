import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Comments in the database (#415, Comments rules 1 to 11). A comment and
// every version of it are only ever added; only its author adds versions,
// an edit within 15 minutes of the comment reaching Hum and a withdrawal at
// any time; only a person comments; Closed and Cancelled work and Retired
// assets take comments; a comment's photo attaches to Cancelled work and
// never holds Close. Sample: Dallas Plant 02, Dana Reyes (Technician) and
// Sam Kim (Supervisor) on Line 3's drive motor M-304.

const SETUP = "system:test-setup";
const DANA = "00000000-0000-4000-8000-0000000000da";
const SAM = "00000000-0000-4000-8000-0000000000a5";
const WORK_TYPES = [
  "breakdown",
  "corrective",
  "preventive",
  "inspection",
  "safety",
  "improvement",
];

interface CommentRow {
  id: string;
  author_name: string;
  author_role: string | null;
  made_at: Date;
  created_at: Date;
  created_by: string;
}

interface VersionRow {
  id: string;
  number: number;
  kind: string;
  body: string | null;
  author_name: string;
  created_by: string;
}

async function refused(fn: () => Promise<unknown>, code: string) {
  await assert.rejects(fn, (err: Error) => err.message === code);
}

describe("comments in the database (#415)", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  let siteId = "";
  let lineId = "";
  let shiftId = "";
  let motorId = "";

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    await withActor(pool, SETUP, async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      });
      for (const [id, name] of [
        [DANA, "Dana Reyes"],
        [SAM, "Sam Kim"],
      ] as const)
        await createRecord(tx, "person", {
          id,
          organisation_id: org.id,
          name,
        });
      const site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Dallas Plant 02",
        code: "DAL",
        time_zone: "America/Chicago",
        currency: "USD",
      });
      siteId = site.id;
      lineId = (
        await createRecord<RecordFields>(tx, "location", {
          site_id: site.id,
          name: "Line 3",
        })
      ).id;
      motorId = (
        await createRecord<RecordFields>(tx, "asset", {
          site_id: site.id,
          location_id: lineId,
          name: "Drive Motor M-304",
        })
      ).id;
      shiftId = (
        await createRecord<RecordFields>(tx, "site_shift", {
          site_id: site.id,
          name: "Day shift",
          start_time: "06:00",
          end_time: "14:00",
          rotation_kind: "weekly",
          days_of_week: [1, 2, 3, 4, 5],
          effective_on: "2026-11-30",
        })
      ).id;
      // Nothing but files holds Close back here.
      await createRecord(tx, "site_closeout_setting", {
        site_id: site.id,
        rules: JSON.stringify(
          Object.fromEntries(
            WORK_TYPES.map((t) => [
              t,
              { required: [], close_automatically: false },
            ]),
          ),
        ),
        lists: JSON.stringify(
          Object.fromEntries(
            WORK_TYPES.map((t) => [t, { problem: [], cause: [], remedy: [] }]),
          ),
        ),
      });
    });
  });
  after(() => close());

  async function workOrder(): Promise<string> {
    return withActor(pool, SETUP, async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      const made = await createRecord<RecordFields>(tx, "work_order", {
        site_id: siteId,
        asset_id: motorId,
        location_id: lineId,
        title: "Inspect Line 3 drive motor",
        work_type: "inspection",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      return made.id;
    });
  }

  const move = (id: string, status: string, reason = "") =>
    withActor(pool, SETUP, async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      if (reason)
        await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
          reason,
        ]);
      return updateRecord<RecordFields & { status: string }>(
        tx,
        "work_order",
        id,
        {
          status,
          ...(status === "scheduled"
            ? { scheduled_day: "2026-12-07", scheduled_shift_id: shiftId }
            : {}),
        },
      );
    });

  async function toComplete(order: string) {
    for (const status of ["planned", "scheduled", "in_progress", "complete"])
      await move(order, status);
  }

  type Record3 =
    | { work_order_id: string }
    | { asset_id: string }
    | { request_id: string };

  const insertComment = (tx: ActorTx, id: string, on: Record3) =>
    tx.client.query<CommentRow>(
      `INSERT INTO comment (id, site_id, work_order_id, request_id, asset_id,
         author_name, author_role, made_at, created_at, created_by)
       VALUES ($1, $2, $3, $4, $5, 'Forged Name', 'Admin', $6, $7, 'someone else')
       RETURNING *`,
      [
        id,
        siteId,
        "work_order_id" in on ? on.work_order_id : null,
        "request_id" in on ? on.request_id : null,
        "asset_id" in on ? on.asset_id : null,
        // A device clock ahead of Hum's, and a forged reach time.
        new Date(Date.now() + 3_600_000).toISOString(),
        new Date(Date.now() + 86_400_000).toISOString(),
      ],
    );

  const insertVersion = (
    tx: ActorTx,
    comment: string,
    kind: string,
    body: string | null,
    id: string = randomUUID(),
  ) =>
    tx.client.query<VersionRow>(
      `INSERT INTO comment_version (id, site_id, comment_id, number, kind, body,
         author_name, made_at)
       VALUES ($1, $2, $3, 99, $4, $5, 'Forged Name', now()) RETURNING *`,
      [id, siteId, comment, kind, body],
    );

  /** Posts a comment (the comment and its version 1) as `actor`, the way the server does. */
  async function post(
    on: Record3,
    actor = DANA,
    role: "Technician" | "Supervisor" = "Technician",
    body = "Coupling guard is cracked; ordered a spare.",
  ): Promise<{ comment: CommentRow; version: VersionRow }> {
    return withActor(appPool, actor, async (tx) => {
      await setAuditContext(tx, { role: { role, company: false } });
      const id = randomUUID();
      const comment = (await insertComment(tx, id, on)).rows[0];
      const version = (await insertVersion(tx, id, "post", body, id)).rows[0];
      assert.ok(comment && version);
      return { comment, version };
    });
  }

  const addVersion = (
    comment: string,
    kind: "post" | "edit" | "withdraw",
    body: string | null,
    actor = DANA,
  ) =>
    withActor(appPool, actor, async (tx) => {
      const row = (await insertVersion(tx, comment, kind, body)).rows[0];
      assert.ok(row);
      return row;
    });

  /** Moves a comment's reach time back, past the triggers (a test-only write). */
  async function reachedAgo(comment: string, minutes: number) {
    const client = await pool.connect();
    try {
      await client.query("SET session_replication_role = replica");
      await client.query(
        `UPDATE comment SET created_at = clock_timestamp() - make_interval(mins => $2)
         WHERE id = $1`,
        [comment, minutes],
      );
    } finally {
      await client.query("RESET session_replication_role");
      client.release();
    }
  }

  it("stamps who, their role, when it reached Hum and a device time no later than that", async () => {
    const order = await workOrder();
    const before = Date.now();
    const { comment, version } = await post({ work_order_id: order });
    assert.equal(comment.created_by, DANA);
    assert.equal(comment.author_name, "Dana Reyes");
    assert.equal(comment.author_role, "Technician");
    assert.ok(comment.created_at.getTime() >= before - 1000);
    assert.ok(comment.created_at.getTime() <= Date.now() + 1000);
    assert.ok(comment.made_at.getTime() <= comment.created_at.getTime());
    assert.equal(version.number, 1);
    assert.equal(version.author_name, "Dana Reyes");
    assert.equal(version.created_by, DANA);
    const audit = await pool.query<{ table_name: string; created_by: string }>(
      `SELECT table_name, created_by FROM audit_entry
       WHERE record_id = $1 AND action = 'create' ORDER BY table_name`,
      [comment.id],
    );
    assert.deepEqual(
      audit.rows.map((r) => [r.table_name, r.created_by]),
      [
        ["comment", DANA],
        ["comment_version", DANA],
      ],
    );
  });

  it("refuses changing or deleting a comment or a version", async () => {
    const order = await workOrder();
    const { comment, version } = await post({ work_order_id: order });
    for (const sql of [
      "UPDATE comment SET made_offline = true WHERE id = $1",
      "DELETE FROM comment WHERE id = $1",
      "UPDATE comment_version SET body = 'Changed' WHERE id = $1",
      "DELETE FROM comment_version WHERE id = $1",
    ])
      await assert.rejects(
        pool.query(sql, [sql.includes("version") ? version.id : comment.id]),
      );
    await assert.rejects(pool.query("TRUNCATE comment_version"));
  });

  it("refuses a comment with no post when the transaction ends", async () => {
    const order = await workOrder();
    await refused(
      () =>
        withActor(appPool, DANA, (tx) =>
          insertComment(tx, randomUUID(), { work_order_id: order }),
        ),
      "comment_post_missing",
    );
    const id = randomUUID();
    await refused(
      () =>
        withActor(appPool, DANA, async (tx) => {
          await insertComment(tx, id, { work_order_id: order });
          await insertVersion(tx, id, "edit", "Not a post");
        }),
      "comment_post_missing",
    );
  });

  it("numbers versions in order and takes a post only as number 1", async () => {
    const order = await workOrder();
    const { comment } = await post({ work_order_id: order });
    const edit = await addVersion(comment.id, "edit", "Guard is cracked.");
    assert.equal(edit.number, 2);
    assert.equal(edit.kind, "edit");
    await refused(
      () => addVersion(comment.id, "post", "Again"),
      "comment_post_twice",
    );
    assert.equal(
      (await addVersion(comment.id, "edit", "Guard cracked at the bolt."))
        .number,
      3,
    );
  });

  it("takes versions only from the comment's author", async () => {
    const order = await workOrder();
    const { comment } = await post({ work_order_id: order });
    await refused(
      () => addVersion(comment.id, "edit", "Sam's words", SAM),
      "comment_not_author",
    );
    await refused(
      () => addVersion(comment.id, "withdraw", null, SAM),
      "comment_not_author",
    );
  });

  it("refuses an edit more than 15 minutes after the comment reached Hum, and still takes a withdrawal", async () => {
    const order = await workOrder();
    const { comment } = await post({ work_order_id: order });
    await reachedAgo(comment.id, 14);
    assert.equal(
      (await addVersion(comment.id, "edit", "Within the window")).number,
      2,
    );
    await reachedAgo(comment.id, 16);
    await refused(
      () => addVersion(comment.id, "edit", "Too late"),
      "comment_edit_window",
    );
    const withdrawn = await addVersion(comment.id, "withdraw", null);
    assert.equal(withdrawn.number, 3);
    assert.equal(withdrawn.body, null);
  });

  it("takes nothing after a withdrawal", async () => {
    const order = await workOrder();
    const { comment } = await post({ work_order_id: order });
    await addVersion(comment.id, "withdraw", null);
    await refused(
      () => addVersion(comment.id, "edit", "Back again"),
      "comment_withdrawn",
    );
    await refused(
      () => addVersion(comment.id, "withdraw", null),
      "comment_withdrawn",
    );
  });

  it("keeps a body trimmed and present exactly when not withdrawn", async () => {
    const order = await workOrder();
    const { comment } = await post({ work_order_id: order });
    await assert.rejects(addVersion(comment.id, "edit", "  padded  "));
    await assert.rejects(addVersion(comment.id, "edit", null));
    await assert.rejects(addVersion(comment.id, "edit", "x".repeat(4001)));
    await assert.rejects(addVersion(comment.id, "withdraw", "Words"));
    assert.equal(
      (await addVersion(comment.id, "edit", "x".repeat(4000))).number,
      2,
    );
  });

  it("takes comments only from a person, never Hum's AI, a requester or an import", async () => {
    const order = await workOrder();
    for (const actor of ["system:ai", `request:${randomUUID()}`])
      await refused(
        () => post({ work_order_id: order }, actor),
        "comment_needs_person",
      );
    await refused(
      () =>
        withActor(appPool, DANA, async (tx) => {
          await setAuditContext(tx, { source: "import" });
          const id = randomUUID();
          await insertComment(tx, id, { work_order_id: order });
        }),
      "comment_needs_person",
    );
    const { comment } = await post({ work_order_id: order });
    await refused(
      () => addVersion(comment.id, "withdraw", null, "system:ai"),
      "comment_needs_person",
    );
  });

  it("refuses a comment on a record that isn't at the site", async () => {
    await refused(
      () => post({ work_order_id: randomUUID() }),
      "comment_record_missing",
    );
    await refused(
      () =>
        withActor(appPool, DANA, (tx) =>
          tx.client.query(
            `INSERT INTO comment (id, site_id, made_at) VALUES ($1, $2, now())`,
            [randomUUID(), siteId],
          ),
        ),
      "comment_record_missing",
    );
    // One record only, never two.
    const order = await workOrder();
    await assert.rejects(
      withActor(appPool, DANA, (tx) =>
        tx.client.query(
          `INSERT INTO comment (id, site_id, work_order_id, asset_id, made_at)
           VALUES ($1, $2, $3, $4, now())`,
          [randomUUID(), siteId, order, motorId],
        ),
      ),
      /comment_one_record/,
    );
  });

  it("takes comments on Closed and Cancelled work and on a Retired asset, changing nothing else", async () => {
    const closed = await workOrder();
    await toComplete(closed);
    await move(closed, "closed");
    const cancelled = await workOrder();
    await move(cancelled, "cancelled", "Raised twice");
    for (const order of [closed, cancelled]) {
      const before = await pool.query(
        "SELECT status, version FROM work_order WHERE id = $1",
        [order],
      );
      const { comment } = await post({ work_order_id: order });
      await addVersion(comment.id, "edit", "Seen on the night round too.");
      const now = await pool.query(
        "SELECT status, version FROM work_order WHERE id = $1",
        [order],
      );
      assert.deepEqual(now.rows, before.rows);
    }

    const retired = await withActor(pool, SETUP, (tx) =>
      createRecord<RecordFields>(tx, "asset", {
        site_id: siteId,
        location_id: lineId,
        name: "Old Gearbox G-7",
      }),
    );
    await withActor(pool, SETUP, (tx) =>
      updateRecord(tx, "asset", retired.id, { state: "retired" }),
    );
    const { comment } = await post({ asset_id: retired.id });
    assert.equal(comment.created_by, DANA);
    const state = await pool.query("SELECT state FROM asset WHERE id = $1", [
      retired.id,
    ]);
    assert.equal(state.rows[0]?.state, "retired");
  });

  /** A photo on the work order, optionally a comment's, by `actor`. */
  async function photo(
    order: string,
    options: { comment?: string; actor?: string; verified?: boolean } = {},
  ): Promise<string> {
    const bytes = Buffer.from(`photo ${randomUUID()}`);
    const part = createHash("sha256").update(bytes).digest();
    const id = randomUUID();
    await withActor(appPool, options.actor ?? DANA, async (tx) => {
      await createRecord(tx, "media", {
        id,
        site_id: siteId,
        work_order_id: order,
        comment_id: options.comment ?? null,
        kind: "photo",
        mime_type: "image/jpeg",
        byte_size: bytes.length,
        part_size: 64 * 1024,
        part_count: 1,
        digest: createHash("sha256").update(part).digest("hex"),
      });
      if (!options.verified) return;
      await tx.client.query(
        `INSERT INTO media_part (site_id, media_id, part_index, byte_size, sha256, data)
         VALUES ($1, $2, 0, $3, $4, $5)`,
        [siteId, id, bytes.length, part.toString("hex"), bytes],
      );
      await updateRecord(tx, "media", id, { verified_at: new Date() });
    });
    return id;
  }

  it("attaches a comment's photo to Cancelled work, only from the comment's author", async () => {
    const order = await workOrder();
    await move(order, "cancelled", "Raised twice");
    const { comment } = await post({ work_order_id: order });
    const made = await photo(order, { comment: comment.id, verified: true });
    const row = await pool.query(
      "SELECT comment_id, verified_at FROM media WHERE id = $1",
      [made],
    );
    assert.equal(row.rows[0]?.comment_id, comment.id);
    assert.ok(row.rows[0]?.verified_at);
    // An ordinary photo on Cancelled work is still refused.
    await refused(() => photo(order), "work_order_locked");
    // Someone else's photo on Dana's comment.
    await refused(
      () => photo(order, { comment: comment.id, actor: SAM }),
      "media_comment_missing",
    );
    // A comment on another work order.
    const other = await workOrder();
    await refused(
      () => photo(other, { comment: comment.id }),
      "media_comment_missing",
    );
  });

  it("keeps a comment's file a photo on the comment's work order", async () => {
    const order = await workOrder();
    const { comment } = await post({ asset_id: motorId });
    await refused(
      () => photo(order, { comment: comment.id }),
      "media_comment_missing",
    );
    const onOrder = await post({ work_order_id: order });
    await assert.rejects(
      withActor(appPool, DANA, (tx) =>
        createRecord(tx, "media", {
          id: randomUUID(),
          site_id: siteId,
          work_order_id: order,
          comment_id: onOrder.comment.id,
          kind: "recording",
          mime_type: "audio/mp4",
          byte_size: 10,
          part_size: 64 * 1024,
          part_count: 1,
          duration_ms: 1000,
          digest: "0".repeat(64),
        }),
      ),
      /media_comment_photo/,
    );
  });

  it("closes past a comment's unverified photo, and still waits for the work order's own", async () => {
    const order = await workOrder();
    const { comment } = await post({ work_order_id: order });
    await photo(order, { comment: comment.id });
    await toComplete(order);
    assert.equal((await move(order, "closed")).status, "closed");

    const held = await workOrder();
    await photo(held);
    await toComplete(held);
    await refused(() => move(held, "closed"), "work_order_media_uploading");
  });
});
