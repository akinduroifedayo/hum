import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { type Role, roles } from "@hum/session";
import { type Change, mediaDigest, type Receipt, sha256 } from "@hum/sync";
import {
  count,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// WO rule 20 (#278): a file that can never arrive is marked Missing by a
// Supervisor, Manager or Admin; Close is then allowed, nothing is deleted,
// and a file that arrives later attaches and clears the mark.

const PART = 64 * 1024;

interface Answer {
  error?: string;
  field?: string;
  problem?: string;
  received?: number[];
  verified_at?: string | null;
  work_order?: { id: string; status: string };
  media?: Array<Record<string, unknown>> | Record<string, unknown>;
  entries?: Array<{
    action: string;
    kind: string;
    fields: Array<{
      name: string;
      before: string | null;
      after: string | null;
    }>;
  }>;
  receipts?: Receipt[];
}

const hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

function fileOf(bytes: Uint8Array) {
  const parts: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += PART)
    parts.push(bytes.subarray(at, at + PART));
  return { bytes, parts, digest: mediaDigest(parts.map((p) => sha256(p))) };
}

let h: SyncHarness;
const people = new Map<Role, string>();
const tokens = new Map<Role, string>();
let speaker = "";
let speakerToken = "";
let adminToken = "";
let changes = 0;

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const raw = body instanceof Uint8Array;
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(token),
      ...(body === undefined
        ? {}
        : {
            "content-type": raw
              ? "application/octet-stream"
              : "application/json",
          }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Answer };
}

const as = (role: Role) => tokens.get(role) ?? "";

async function site(name: string) {
  const made = await h.createSite(name, [], ["Viewer"]);
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(h.pool, made.id);
  const asset = await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: made.id,
        person_id: person,
        roles: [role],
      });
    await createRecord(tx, "site_member", {
      site_id: made.id,
      person_id: speaker,
      roles: ["Technician"],
    });
    const line = await createRecord(tx, "location", {
      site_id: made.id,
      name: "Line 3",
    });
    return createRecord(tx, "asset", {
      site_id: made.id,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
  });
  return { id: made.id, asset: asset.id };
}

async function workOrder(siteId: string, asset: string): Promise<string> {
  const made = await call(
    as("Planner"),
    "POST",
    `/api/sites/${siteId}/work-orders`,
    {
      asset_id: asset,
      location_id: null,
      title: "Air leak at manifold",
      work_type: "breakdown",
      urgency: "normal",
    },
  );
  assert.equal(made.status, 201);
  return made.body.work_order?.id ?? "";
}

async function toComplete(id: string): Promise<void> {
  await readyToSchedule(h.pool, h.admin, id);
  const steps: Array<[Role, string, string]> = [
    ["Planner", "plan", "approved"],
    ["Planner", "schedule", "planned"],
    ["Technician", "start", "scheduled"],
    ["Technician", "complete", "in_progress"],
  ];
  for (const [role, kind, from] of steps)
    assert.equal(
      (await call(as(role), "POST", `/api/work-orders/${id}/${kind}`, { from }))
        .status,
      200,
    );
}

const close = (id: string) =>
  call(as("Supervisor"), "POST", `/api/work-orders/${id}/close`, {
    from: "complete",
  });

async function attach(
  siteId: string,
  workOrderId: string,
  file: ReturnType<typeof fileOf>,
): Promise<{ id: string; receipt: Receipt }> {
  const id = crypto.randomUUID();
  const change: Change = {
    change_id: `missing-${++changes}`,
    table: "media",
    record_id: id,
    site_id: siteId,
    op: "create",
    fields: {
      work_order_id: workOrderId,
      kind: "photo",
      mime_type: "image/jpeg",
      byte_size: file.bytes.length,
      part_size: PART,
      part_count: file.parts.length,
      duration_ms: null,
      digest: file.digest,
    },
    base: {},
    made_at: new Date().toISOString(),
  };
  const res = await call(speakerToken, "POST", "/api/sync/push", {
    changes: [change],
  });
  assert.equal(res.status, 200);
  return { id, receipt: res.body.receipts?.[0] as Receipt };
}

const put = (token: string, id: string, index: number, bytes: Uint8Array) =>
  call(token, "PUT", `/api/media/${id}/parts/${index}`, bytes, {
    "x-hum-part-sha256": hex(bytes),
  });

const mark = (token: string, id: string, reason: unknown) =>
  call(token, "POST", `/api/media/${id}/missing`, { reason });

const statusOf = async (id: string) =>
  (
    await h.pool.query<{ status: string }>(
      "SELECT status FROM work_order WHERE id = $1",
      [id],
    )
  ).rows[0]?.status;

/** The model's MarkAudited: marks and clears in the file's audit entries. */
async function marksAndClears(id: string) {
  const res = await h.pool.query<{ marks: string; clears: string }>(
    `SELECT count(*) FILTER (WHERE after_value ->> 'missing_at' IS NOT NULL
                               AND before_value ->> 'missing_at' IS NULL) AS marks,
            count(*) FILTER (WHERE before_value ->> 'missing_at' IS NOT NULL
                               AND after_value ->> 'missing_at' IS NULL) AS clears
     FROM audit_entry WHERE table_name = 'media' AND record_id = $1`,
    [id],
  );
  const row = res.rows[0];
  return { marks: Number(row?.marks), clears: Number(row?.clears) };
}

async function markedOnRow(id: string): Promise<boolean> {
  const res = await h.pool.query<{ marked: boolean }>(
    "SELECT missing_at IS NOT NULL AS marked FROM media WHERE id = $1",
    [id],
  );
  return res.rows[0]?.marked ?? false;
}

before(async () => {
  h = await startSyncHarness();
  for (const role of roles) people.set(role, await h.person(`${role} Person`));
  speaker = await h.person("Dana Reyes");
  for (const [role, person] of people)
    tokens.set(role, (await h.signIn(person)).token);
  speakerToken = (await h.signIn(speaker)).token;
  adminToken = (await h.signIn(h.admin)).token;
});

after(() => h.close());

describe("who marks a file Missing (WO rule 20)", () => {
  it("lets a Supervisor, Manager or Admin at the site mark, and refuses every other role", async () => {
    const s = await site("Roles Plant");
    const order = await workOrder(s.id, s.asset);
    for (const role of roles) {
      const { id } = await attach(s.id, order, fileOf(randomBytes(1000)));
      const res = await mark(as(role), id, "Phone lost on the line");
      if (["Supervisor", "Manager", "Admin"].includes(role)) {
        assert.equal(res.status, 200, role);
        const media = res.body.media as Record<string, unknown>;
        assert.equal(
          (media.missing as { by: string }).by,
          people.get(role),
          role,
        );
        assert.equal(
          (media.missing as { name: string }).name,
          `${role} Person`,
          role,
        );
      } else {
        // A Requester can't read the site's records at all.
        assert.equal(res.status, role === "Requester" ? 404 : 403, role);
        assert.equal(await markedOnRow(id), false, role);
      }
    }
  });

  it("needs a reason of 1 to 500 characters, and keeps it trimmed", async () => {
    const s = await site("Reason Plant");
    const order = await workOrder(s.id, s.asset);
    const { id } = await attach(s.id, order, fileOf(randomBytes(1000)));
    for (const [reason, problem] of [
      ["", "blank"],
      ["   ", "blank"],
      ["x".repeat(501), "too_long"],
    ] as const) {
      const res = await mark(as("Supervisor"), id, reason);
      assert.equal(res.status, 400);
      assert.deepEqual(res.body, {
        error: "invalid",
        field: "reason",
        problem,
      });
    }
    assert.equal((await mark(as("Supervisor"), id, 42)).status, 400);
    assert.equal(await markedOnRow(id), false);
    const ok = await mark(as("Supervisor"), id, `  ${"x".repeat(500)}  `);
    assert.equal(ok.status, 200);
    const media = ok.body.media as { missing: { reason: string } };
    assert.equal(media.missing.reason, "x".repeat(500));
  });

  it("answers a repeat by the same person with the same reason as it is, and refuses a second mark", async () => {
    const s = await site("Repeat Plant");
    const order = await workOrder(s.id, s.asset);
    const { id } = await attach(s.id, order, fileOf(randomBytes(1000)));
    const first = await mark(as("Supervisor"), id, "Tablet broken");
    const again = await mark(as("Supervisor"), id, "Tablet broken");
    assert.equal(again.status, 200);
    assert.deepEqual(again.body, first.body);
    assert.equal(
      (await mark(as("Supervisor"), id, "Another reason")).body.error,
      "media_already_missing",
    );
    const other = await mark(as("Manager"), id, "Tablet broken");
    assert.equal(other.status, 409);
    assert.equal(other.body.error, "media_already_missing");
    assert.deepEqual(await marksAndClears(id), { marks: 1, clears: 0 });
  });

  it("refuses a verified file, a deleted one, and one on a Closed or Cancelled work order", async () => {
    const s = await site("Refusals Plant");
    const order = await workOrder(s.id, s.asset);
    const done = fileOf(randomBytes(1000));
    const verified = await attach(s.id, order, done);
    await put(speakerToken, verified.id, 0, done.parts[0] as Uint8Array);
    const res = await mark(as("Admin"), verified.id, "Lost");
    assert.equal(res.status, 409);
    assert.equal(res.body.error, "media_verified");

    const gone = await attach(s.id, order, fileOf(randomBytes(1000)));
    await withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        "UPDATE media SET deleted_at = now(), purged_at = now(), purge_reason = 'deleted' WHERE id = $1",
        [gone.id],
      ),
    );
    assert.equal((await mark(as("Admin"), gone.id, "Lost")).status, 410);

    await toComplete(order);
    assert.equal((await close(order)).status, 200);
    // New attachment metadata waits in Review after Close. There is no
    // attached file to mark until the reviewer accepts it (#177).
    const late = await attach(s.id, order, fileOf(randomBytes(1000)));
    assert.equal(late.receipt.outcome, "late");
    const closed = await mark(as("Admin"), late.id, "Lost");
    assert.equal(closed.status, 404);
    assert.equal(closed.body.error, "not_found");

    const cancelled = await workOrder(s.id, s.asset);
    const waiting = await attach(s.id, cancelled, fileOf(randomBytes(1000)));
    await call(as("Planner"), "POST", `/api/work-orders/${cancelled}/cancel`, {
      from: "approved",
      reason: "Duplicate of another job",
    });
    const refused = await mark(as("Admin"), waiting.id, "Lost");
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, "work_order_locked");
  });

  it("holds the same rules in the database, whatever the writer", async () => {
    const s = await site("Trigger Plant");
    const order = await workOrder(s.id, s.asset);
    const done = fileOf(randomBytes(1000));
    const verified = await attach(s.id, order, done);
    await put(speakerToken, verified.id, 0, done.parts[0] as Uint8Array);
    const waiting = await attach(s.id, order, fileOf(randomBytes(1000)));
    const sql = (text: string, id: string, role?: Role) =>
      withActor(h.pool, people.get("Supervisor") ?? "", async (tx) => {
        if (role) await setAuditContext(tx, { role: { role, company: false } });
        return tx.client.query(text, [id]);
      });
    await assert.rejects(
      sql(
        "UPDATE media SET missing_at = now(), missing_reason = 'Lost' WHERE id = $1",
        verified.id,
      ),
      /media_verified/,
    );
    await assert.rejects(
      sql("UPDATE media SET missing_at = now() WHERE id = $1", waiting.id),
      /media_missing_whole/,
    );
    // A mark with no role acted in is refused whole.
    await assert.rejects(
      sql(
        "UPDATE media SET missing_at = now(), missing_reason = 'Lost' WHERE id = $1",
        waiting.id,
      ),
      /media_missing_whole/,
    );
    await sql(
      "UPDATE media SET missing_at = now(), missing_by = 'someone else', missing_by_role = 'Admin', missing_reason = 'Lost' WHERE id = $1",
      waiting.id,
      "Supervisor",
    );
    const stamped = await h.pool.query(
      "SELECT missing_by, missing_by_name, missing_by_role FROM media WHERE id = $1",
      [waiting.id],
    );
    assert.deepEqual(stamped.rows[0], {
      missing_by: people.get("Supervisor"),
      missing_by_name: "Supervisor Person",
      missing_by_role: "Supervisor",
    });
    await assert.rejects(
      sql(
        "UPDATE media SET missing_reason = 'Other' WHERE id = $1",
        waiting.id,
      ),
      /media_already_missing/,
    );
    await assert.rejects(
      sql(
        "UPDATE media SET missing_at = NULL, missing_by = NULL, missing_by_name = NULL, missing_by_role = NULL, missing_reason = NULL WHERE id = $1",
        waiting.id,
      ),
      /media_fixed/,
    );
  });
});

describe("the mark lets Close through and deletes nothing (WO rule 20)", () => {
  it("refuses Close through the API, sync and the database before the mark, and allows each after", async () => {
    const s = await site("Close Plant");
    const closeBy = {
      api: async (order: string) => {
        const res = await close(order);
        return res.status === 200 ? "closed" : (res.body.error ?? "");
      },
      sync: async (order: string) => {
        const res = await call(as("Supervisor"), "POST", "/api/sync/push", {
          changes: [
            {
              change_id: `close-${++changes}`,
              table: "work_order",
              record_id: order,
              site_id: s.id,
              op: "command",
              fields: { kind: "close", from: "complete" },
              base: {},
              made_at: new Date().toISOString(),
            },
          ],
        });
        const receipt = res.body.receipts?.[0];
        return receipt?.outcome === "applied"
          ? "closed"
          : ((receipt && "detail" in receipt && receipt.detail) ?? "");
      },
      database: async (order: string) => {
        try {
          await withActor(h.pool, people.get("Supervisor") ?? "", (tx) =>
            tx.client.query(
              "UPDATE work_order SET status = 'closed' WHERE id = $1",
              [order],
            ),
          );
          return "closed";
        } catch (err) {
          return (err as Error).message;
        }
      },
    };
    for (const [path, closeIt] of Object.entries(closeBy)) {
      const order = await workOrder(s.id, s.asset);
      const file = fileOf(randomBytes(PART * 2 + 10));
      const { id } = await attach(s.id, order, file);
      await put(speakerToken, id, 0, file.parts[0] as Uint8Array);
      await toComplete(order);
      assert.equal(await closeIt(order), "work_order_media_uploading", path);
      assert.equal(
        (await mark(as("Manager"), id, "Phone fell into the tank")).status,
        200,
        path,
      );
      assert.equal(await closeIt(order), "closed", path);
      assert.equal(await statusOf(order), "closed", path);
      // Nothing deleted: the file's row and the part it sent are still there.
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM media WHERE id = $1 AND deleted_at IS NULL AND purged_at IS NULL",
          [id],
        ),
        1,
        path,
      );
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM media_part WHERE media_id = $1 AND data IS NOT NULL",
          [id],
        ),
        1,
        path,
      );
    }
  });

  it("shows the mark, in the highest role the marker holds, on the work order and in its audit trail", async () => {
    const s = await site("Audit Plant");
    const order = await workOrder(s.id, s.asset);
    const { id } = await attach(s.id, order, fileOf(randomBytes(1000)));
    await withActor(h.pool, h.admin, async (tx) => {
      const member = await tx.client.query(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL",
        [s.id, people.get("Supervisor")],
      );
      await updateRecord(tx, "site_member", member.rows[0].id, {
        roles: ["Supervisor", "Manager"],
      });
    });
    await mark(as("Supervisor"), id, "Phone lost on the line");
    const detail = await call(as("Viewer"), "GET", `/api/work-orders/${order}`);
    const [file] = detail.body.media as Array<Record<string, unknown>>;
    assert.equal(file?.id, id);
    assert.deepEqual(
      {
        ...(file?.missing as Record<string, unknown>),
        at: undefined,
      },
      {
        at: undefined,
        by: people.get("Supervisor"),
        name: "Supervisor Person",
        role: "Manager",
        reason: "Phone lost on the line",
      },
    );
    assert.equal(file?.arrived_after_missing, false);
    const trail = await call(
      as("Manager"),
      "GET",
      `/api/sites/${s.id}/audit?table=work_order&record=${order}`,
    );
    const entry = trail.body.entries?.find(
      (e) => e.action === "Marked missing",
    );
    assert.ok(entry, trail.body.entries?.map((e) => e.action).join(", "));
    assert.equal(entry.kind, "Work orders");
    assert.deepEqual(entry.fields, [
      { name: "Missing reason", before: null, after: "Phone lost on the line" },
    ]);
  });
});

describe("a file that arrives after the mark (WO rule 20)", () => {
  it("attaches on a Closed work order, clears the mark in the audit trail and leaves the status alone", async () => {
    const s = await site("Late Plant");
    const order = await workOrder(s.id, s.asset);
    const file = fileOf(randomBytes(PART * 2 + 10));
    const { id } = await attach(s.id, order, file);
    const [p0, p1, p2] = file.parts as [Uint8Array, Uint8Array, Uint8Array];
    await put(speakerToken, id, 0, p0);
    await toComplete(order);
    await mark(as("Supervisor"), id, "Phone lost on the line");
    assert.equal((await close(order)).status, 200);
    assert.equal(await markedOnRow(id), true);
    assert.deepEqual(await marksAndClears(id), { marks: 1, clears: 0 });

    // The phone turns up and finishes its upload.
    assert.equal((await put(speakerToken, id, 1, p1)).body.verified_at, null);
    const last = await put(speakerToken, id, 2, p2);
    assert.equal(last.status, 200);
    assert.ok(last.body.verified_at);
    assert.equal(await statusOf(order), "closed");
    assert.equal(await markedOnRow(id), false);
    assert.deepEqual(await marksAndClears(id), { marks: 1, clears: 1 });

    const detail = await call(as("Viewer"), "GET", `/api/work-orders/${order}`);
    const [shown] = detail.body.media as Array<Record<string, unknown>>;
    assert.equal(shown?.missing, null);
    assert.ok(shown?.verified_at);
    assert.equal(shown?.arrived_after_missing, true);
    assert.equal(detail.body.work_order?.status, "closed");

    const trail = await call(
      as("Manager"),
      "GET",
      `/api/sites/${s.id}/audit?table=work_order&record=${order}`,
    );
    const cleared = trail.body.entries?.find(
      (e) => e.action === "Arrived, mark cleared",
    );
    assert.ok(cleared, trail.body.entries?.map((e) => e.action).join(", "));
    assert.deepEqual(cleared.fields, [
      { name: "Missing reason", before: "Phone lost on the line", after: null },
    ]);
    assert.equal(
      (await mark(as("Supervisor"), id, "Lost again")).body.error,
      "media_verified",
    );
  });

  it("takes no part from a phone whose access ended, marked or not", async () => {
    const s = await site("Ended Plant");
    const order = await workOrder(s.id, s.asset);
    const leaver = await h.person("Lee Park");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: s.id,
        person_id: leaver,
        roles: ["Technician"],
      }),
    );
    const leaverToken = (await h.signIn(leaver)).token;
    const file = fileOf(randomBytes(PART + 10));
    const id = crypto.randomUUID();
    const pushed = await call(leaverToken, "POST", "/api/sync/push", {
      changes: [
        {
          change_id: `ended-${++changes}`,
          table: "media",
          record_id: id,
          site_id: s.id,
          op: "create",
          fields: {
            work_order_id: order,
            kind: "photo",
            mime_type: "image/jpeg",
            byte_size: file.bytes.length,
            part_size: PART,
            part_count: file.parts.length,
            duration_ms: null,
            digest: file.digest,
          },
          base: {},
          made_at: new Date().toISOString(),
        },
      ],
    });
    assert.equal(pushed.body.receipts?.[0]?.outcome, "applied");
    await mark(as("Supervisor"), id, "Lee's phone was handed in broken");
    const ended = await call(
      adminToken,
      "POST",
      `/api/people/${leaver}/end-access`,
      {},
    );
    assert.equal(ended.status, 200);
    for (const [i, part] of file.parts.entries())
      assert.equal((await put(leaverToken, id, i, part)).status, 401);
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM media_part WHERE media_id = $1",
        [id],
      ),
      0,
    );
    assert.equal(await markedOnRow(id), true);
  });
});
