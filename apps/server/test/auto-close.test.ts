import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { pseudo } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  type CloseOutValues,
  DEFAULT_CLOSE_OUT_RULES,
  DEFAULT_PICK_LISTS,
  type Role,
  type WorkOrderDetail,
} from "@hum/session";
import { type Change, mediaDigest, type Receipt, sha256 } from "@hum/sync";
import {
  AUTO_CLOSE_ACTOR,
  closeIfAutomatic,
  NO_DRAFTING,
} from "../src/close-out.ts";
import {
  closeOutRuleAt,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

// Closing automatically (#162, WO rule 10): an Admin sets a work type to
// close automatically; Hum closes a Complete one once its close-out is
// confirmed and every file has arrived or is marked Missing. Sample: Case
// Packer CP-04 on Line 3; Dana Reyes leads, Marco Velez works with her,
// Priya Nair plans, Sam Kim supervises, Mia Manager manages.

const PART = 64 * 1024;

const filled: CloseOutValues = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "other", text: "Hose rubbed on the guard" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "6 mm push-in fitting", quantity: 2 }],
  note: null,
};

interface AuditView {
  action: string;
  actorId: string;
  actorName: string;
  actorRole: string | null;
  reason: string | null;
  source: string | null;
}

type Answer = Partial<WorkOrderDetail> & {
  error?: string;
  receipts?: Receipt[];
  entries?: AuditView[];
  verified_at?: string | null;
};

async function setUp() {
  const h = await startSyncHarness();
  const roleOf: Record<string, Role> = {
    Admin: "Admin",
    Planner: "Planner",
    Supervisor: "Supervisor",
    Manager: "Manager",
    Dana: "Technician",
    Marco: "Team lead",
  };
  const names: Record<string, string> = {
    Admin: "Ana Admin",
    Planner: "Priya Nair",
    Supervisor: "Sam Kim",
    Manager: "Mia Manager",
    Dana: "Dana Reyes",
    Marco: "Marco Velez",
  };
  const people = new Map<string, string>();
  for (const who of Object.keys(roleOf))
    people.set(who, await h.person(names[who] as string));
  const site = await h.createSite("Dallas Plant 02", []);
  const packer = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [roleOf[who]],
      });
    // Breakdown closes automatically here; Corrective doesn't.
    await createRecord(tx, "site_closeout_setting", {
      site_id: site.id,
      rules: JSON.stringify({
        ...DEFAULT_CLOSE_OUT_RULES,
        breakdown: {
          ...DEFAULT_CLOSE_OUT_RULES.breakdown,
          close_automatically: true,
        },
      }),
      lists: JSON.stringify(DEFAULT_PICK_LISTS),
    });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    return createRecord(tx, "asset", {
      site_id: site.id,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
  });
  const tokens = new Map<string, string>();
  for (const [who, person] of people)
    tokens.set(who, (await h.signIn(person)).token);
  const id = (who: string) => people.get(who) as string;

  const call = async (
    who: string,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const raw = body instanceof Uint8Array;
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(tokens.get(who) ?? ""),
        ...(body === undefined
          ? {}
          : {
              "content-type": raw
                ? "application/octet-stream"
                : "application/json",
            }),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { body: raw ? body : JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Answer };
  };

  /** A work order of this type In progress, Dana leading and Marco with her, time logged. */
  const inProgress = async (workType = "breakdown") => {
    const made = await call(
      "Planner",
      "POST",
      `/api/sites/${site.id}/work-orders`,
      {
        asset_id: packer.id,
        location_id: null,
        title: "Pneumatic gripper air leak at manifold",
        work_type: workType,
        sub_type_id: null,
        description: null,
        estimated_hours: 1,
        urgency: "high",
      },
    );
    const wo = made.body.work_order?.id as string;
    await call("Planner", "PATCH", `/api/work-orders/${wo}`, {
      lead_id: id("Dana"),
      assignee_ids: [id("Marco")],
    });
    await call("Planner", "POST", `/api/work-orders/${wo}/plan`, {
      from: "approved",
    });
    await readyToSchedule(h.pool, id("Planner"), wo);
    await call("Planner", "POST", `/api/work-orders/${wo}/schedule`, {
      from: "planned",
    });
    assert.equal(
      (
        await call("Dana", "POST", `/api/work-orders/${wo}/start`, {
          from: "scheduled",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call("Dana", "POST", `/api/work-orders/${wo}/time`, {
          kind: "manual",
          started_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
          ended_at: new Date(Date.now() - 3_600_000).toISOString(),
        })
      ).status,
      201,
    );
    return wo;
  };
  const type = (wo: string, values: Partial<CloseOutValues> = filled) =>
    call("Dana", "PATCH", `/api/work-orders/${wo}/close-out`, values);
  const confirm = (wo: string, seen: CloseOutValues = filled) =>
    call("Dana", "POST", `/api/work-orders/${wo}/close-out/confirm`, { seen });
  const complete = (wo: string) =>
    call("Dana", "POST", `/api/work-orders/${wo}/complete`, {
      from: "in_progress",
    });
  /** Typed, confirmed and Complete. */
  const ready = async (wo: string) => {
    assert.equal((await type(wo)).status, 200);
    assert.equal((await confirm(wo)).status, 200);
  };
  const status = async (wo: string) =>
    (
      await h.pool.query<{ status: string }>(
        "SELECT status FROM work_order WHERE id = $1",
        [wo],
      )
    ).rows[0]?.status;

  /** A file Dana attaches from her phone; its parts not yet sent. */
  const attach = async (wo: string, kind: "photo" | "recording" = "photo") => {
    const bytes = randomBytes(PART + 1000);
    const parts = [bytes.subarray(0, PART), bytes.subarray(PART)];
    const fileId = randomUUID();
    const change: Change = {
      change_id: randomUUID(),
      table: "media",
      record_id: fileId,
      site_id: site.id,
      op: "create",
      fields: {
        work_order_id: wo,
        kind,
        mime_type: kind === "photo" ? "image/jpeg" : "audio/mp4",
        byte_size: bytes.length,
        part_size: PART,
        part_count: parts.length,
        duration_ms: kind === "photo" ? null : 4000,
        digest: mediaDigest(parts.map((p) => sha256(p))),
      },
      base: {},
      made_at: new Date().toISOString(),
    };
    const pushed = await call("Dana", "POST", "/api/sync/push", {
      changes: [change],
    });
    assert.equal(pushed.body.receipts?.[0]?.outcome, "applied");
    const put = (index: number) =>
      call(
        "Dana",
        "PUT",
        `/api/media/${fileId}/parts/${index}`,
        parts[index] as Uint8Array,
        {
          "x-hum-part-sha256": createHash("sha256")
            .update(parts[index] as Uint8Array)
            .digest("hex"),
        },
      );
    return { id: fileId, put };
  };

  return {
    h,
    site,
    id,
    call,
    inProgress,
    type,
    confirm,
    complete,
    ready,
    status,
    attach,
  };
}

test("Complete with the close-out confirmed closes at once, as Hum, with the reason and in words on Activity", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  await s.ready(wo);

  const done = await s.complete(wo);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.work_order?.status, "closed");
  const [completed, closed] = (done.body.events ?? []).slice(-2);
  assert.equal(completed?.to_status, "complete");
  assert.equal(completed?.actor_name, "Dana Reyes");
  assert.equal(closed?.kind, "closed");
  assert.equal(closed?.reason, "Closed automatically");
  assert.equal(closed?.role, null);
  const translated = await forReader("pseudo", () =>
    s.call("Supervisor", "GET", `/api/work-orders/${wo}`),
  );
  assert.equal(
    translated.body.events?.at(-1)?.reason,
    pseudo("Closed automatically"),
  );

  assert.equal(translated.body.closeout?.problem?.text, pseudo("Leaking"));
  assert.equal(translated.body.closeout?.cause?.text, filled.cause?.text);

  const event = await s.h.pool.query<{ created_by: string }>(
    "SELECT created_by FROM work_order_event WHERE work_order_id = $1 AND kind = 'closed'",
    [wo],
  );
  assert.deepEqual(
    event.rows.map((r) => r.created_by),
    [AUTO_CLOSE_ACTOR],
  );

  const activity = await s.call(
    "Supervisor",
    "GET",
    `/api/sites/${s.site.id}/audit?${new URLSearchParams({ table: "work_order", record: wo })}`,
  );
  assert.equal(activity.status, 200, JSON.stringify(activity.body));
  const shown = activity.body.entries?.find(
    (e) => e.action === "Work order closed automatically",
  );
  assert.ok(shown, JSON.stringify(activity.body.entries?.map((e) => e.action)));
  assert.equal(shown.actorName, "Hum");
  assert.equal(shown.actorRole, null);
  assert.equal(shown.reason, "Closed automatically");
  assert.equal(shown.source, "Hum");
  // Dana's Complete stays hers, in her role.
  const hers = activity.body.entries?.find(
    (e) => e.action === "Status changed",
  );
  assert.equal(hers?.actorName, "Dana Reyes");
  assert.equal(hers?.actorRole, "Technician");

  // A repeat does nothing; Closed and Cancelled work is never closed again.
  assert.equal(
    await withActor(s.h.pool, s.id("Supervisor"), (tx) =>
      closeIfAutomatic(tx, wo, NO_DRAFTING),
    ),
    false,
  );
});

test("a work type not set to close automatically stays Complete", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress("corrective");
  await s.ready(wo);
  const done = await s.complete(wo);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.work_order?.status, "complete");
  assert.equal(
    await withActor(s.h.pool, s.id("Supervisor"), (tx) =>
      closeIfAutomatic(tx, wo, NO_DRAFTING),
    ),
    false,
  );
  assert.equal(await s.status(wo), "complete");
});

test("with Checklist required, work with no checklist stays Complete until one is attached (#400)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress("corrective");
  await s.ready(wo);
  assert.equal((await s.complete(wo)).body.work_order?.status, "complete");
  await closeOutRuleAt(s.h.pool, s.site.id, "corrective", {
    required: [...DEFAULT_CLOSE_OUT_RULES.corrective.required, "checklist"],
    close_automatically: true,
  });
  const auto = () =>
    withActor(s.h.pool, s.id("Supervisor"), (tx) =>
      closeIfAutomatic(tx, wo, NO_DRAFTING),
    );
  assert.equal(await auto(), false);
  assert.equal(await s.status(wo), "complete");
  const byHand = await s.call(
    "Supervisor",
    "POST",
    `/api/work-orders/${wo}/close`,
    { from: "complete" },
  );
  assert.equal(byHand.status, 409);
  assert.equal(byHand.body.error, "work_order_closeout_no_checklist");

  await withActor(s.h.pool, s.id("Planner"), (tx) =>
    createRecord(tx, "checklist_step", {
      site_id: s.site.id,
      work_order_id: wo,
      position: 1,
      kind: "note",
      title: "Gripper cycles clean",
      required: false,
    }),
  );
  assert.equal(await auto(), true);
  assert.equal(await s.status(wo), "closed");
});

test("an edit after Complete waits for a new confirm; the confirm closes it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  await s.ready(wo);
  // A photo on its way holds the close at Complete (WO rule 20).
  const photo = await s.attach(wo);
  assert.equal((await s.complete(wo)).body.work_order?.status, "complete");

  // Marco adds a note: the confirm clears, and the photo arriving leaves it Complete.
  const noted = { ...filled, note: "Fitting was cracked" };
  assert.equal(
    (
      await s.call("Marco", "PATCH", `/api/work-orders/${wo}/close-out`, {
        note: noted.note,
      })
    ).status,
    200,
  );
  assert.equal((await photo.put(0)).status, 200);
  const arrived = await photo.put(1);
  assert.equal(arrived.status, 200, JSON.stringify(arrived.body));
  assert.ok(arrived.body.verified_at);
  assert.equal(await s.status(wo), "complete");

  const confirmed = await s.confirm(wo, noted);
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.work_order?.status, "closed");
  assert.equal(confirmed.body.closeout?.confirmed_by_name, "Dana Reyes");
});

test("a confirm in the technician's place closes it too (Q8)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  await s.ready(wo);
  const photo = await s.attach(wo);
  assert.equal((await s.complete(wo)).body.work_order?.status, "complete");
  await s.call("Marco", "PATCH", `/api/work-orders/${wo}/close-out`, {
    note: "Fitting was cracked",
  });
  // Marked Missing, the photo holds nothing, but the edit still waits.
  const marked = await s.call(
    "Supervisor",
    "POST",
    `/api/media/${photo.id}/missing`,
    {
      reason: "Phone lost on the line",
    },
  );
  assert.equal(marked.status, 200, JSON.stringify(marked.body));
  assert.equal(await s.status(wo), "complete");

  const done = await s.call(
    "Manager",
    "POST",
    `/api/work-orders/${wo}/close-out/confirm-for`,
    {
      seen: { ...filled, note: "Fitting was cracked" },
      for: s.id("Dana"),
      reason: "has_left",
      note: null,
    },
  );
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.work_order?.status, "closed");
  assert.equal(done.body.closeout?.confirmed_for_name, "Dana Reyes");
});

test("a file on its way holds it at Complete until it arrives, is marked Missing or is deleted", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const arrives = await s.inProgress();
  await s.ready(arrives);
  const photo = await s.attach(arrives);
  assert.equal((await s.complete(arrives)).body.work_order?.status, "complete");
  await photo.put(0);
  assert.equal(await s.status(arrives), "complete");
  await photo.put(1);
  assert.equal(await s.status(arrives), "closed");

  const lost = await s.inProgress();
  await s.ready(lost);
  const lostPhoto = await s.attach(lost);
  await s.complete(lost);
  assert.equal(await s.status(lost), "complete");
  const marked = await s.call(
    "Supervisor",
    "POST",
    `/api/media/${lostPhoto.id}/missing`,
    {
      reason: "Phone lost on the line",
    },
  );
  assert.equal(marked.status, 200, JSON.stringify(marked.body));
  assert.equal(await s.status(lost), "closed");
  // The file arriving later attaches to the Closed work order (WO rule 20).
  await lostPhoto.put(0);
  assert.equal((await lostPhoto.put(1)).status, 200);
  assert.equal(await s.status(lost), "closed");

  const deleted = await s.inProgress();
  await s.ready(deleted);
  const recording = await s.attach(deleted, "recording");
  await s.complete(deleted);
  assert.equal(await s.status(deleted), "complete");
  const gone = await s.call(
    "Admin",
    "POST",
    `/api/media/${recording.id}/delete`,
    {},
  );
  assert.equal(gone.status, 200, JSON.stringify(gone.body));
  assert.equal(await s.status(deleted), "closed");
});

test("from a phone: the close-out, its confirm and Complete upload in order and Hum closes it; a queued Close after is no refusal", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  const change = (
    table: string,
    op: Change["op"],
    fields: Change["fields"],
  ): Change => ({
    change_id: randomUUID(),
    table,
    record_id: wo,
    site_id: s.site.id,
    op,
    fields,
    base: {},
    made_at: new Date().toISOString(),
    made_offline: true,
  });
  const pushed = await s.call("Dana", "POST", "/api/sync/push", {
    changes: [
      change("work_order_closeout", "create", {
        problem: filled.problem,
        cause: filled.cause,
        remedy: filled.remedy,
        parts_used: filled.parts_used,
      } as unknown as Change["fields"]),
      change("work_order_closeout", "command", {
        kind: "confirm",
        seen: filled,
      } as unknown as Change["fields"]),
      change("work_order", "command", {
        kind: "complete",
        from: "in_progress",
      }),
    ],
  });
  assert.equal(pushed.status, 200, JSON.stringify(pushed.body));
  assert.deepEqual(
    pushed.body.receipts?.map((r) => r.outcome),
    ["applied", "applied", "applied"],
    JSON.stringify(pushed.body.receipts),
  );
  assert.equal(await s.status(wo), "closed");

  // Sam completed nothing, but a Close he queued from Complete wants what is.
  const close = await s.call("Supervisor", "POST", "/api/sync/push", {
    changes: [
      change("work_order", "command", { kind: "close", from: "complete" }),
    ],
  });
  assert.equal(
    close.body.receipts?.[0]?.outcome,
    "applied",
    JSON.stringify(close.body),
  );
  const closes = await s.h.pool.query(
    "SELECT 1 FROM work_order_event WHERE work_order_id = $1 AND kind = 'closed'",
    [wo],
  );
  assert.equal(closes.rowCount, 1);
});
