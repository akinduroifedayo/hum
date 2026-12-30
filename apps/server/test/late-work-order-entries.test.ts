import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import { type Change, mediaDigest, type Receipt, sha256 } from "@hum/sync";
import { runAutomationRules } from "../src/automation-engine.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { automationSteps } from "./automation-steps.ts";
import {
  noCloseOutRequired,
  PASSWORD,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Late work order entries (#177; WO rules 18 and 20, Roles rule 8, #153).
// Sample: Lakeside Plant; Dana Reyes and Tom Ito are technicians, Sam Kim
// supervises, Priya Nair plans, Kai Brandt of Northside Mechanical is a
// contractor guest.

const PART = 64 * 1024;

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
type Answer = Record<string, any>;

let h: SyncHarness;
let skew = 0;
const humNow = () => Date.now() + skew;
const tokens = new Map<string, string>();
const ids = new Map<string, string>();

const staff: Record<string, [string, Role]> = {
  Admin: ["Ana Admin", "Admin"],
  Planner: ["Priya Nair", "Planner"],
  Supervisor: ["Sam Kim", "Supervisor"],
  Dana: ["Dana Reyes", "Technician"],
  Tom: ["Tom Ito", "Technician"],
};

const as = (who: string) => tokens.get(who) ?? "";
const id = (who: string) => ids.get(who) as string;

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
      ...(token ? h.bearer(token) : {}),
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
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    body: (type.includes("json") ? await res.json() : {}) as Answer,
  };
}

type Sent = Omit<Change, "change_id" | "base" | "made_at"> &
  Partial<Pick<Change, "change_id" | "made_at">>;

function changeOf(change: Sent): Change {
  return {
    change_id: randomUUID(),
    base: {},
    made_at: new Date().toISOString(),
    ...change,
  } as Change;
}

async function push(token: string, change: Sent): Promise<Receipt> {
  const r = await call(token, "POST", "/api/sync/push", {
    changes: [
      {
        queued_install: (await h.pool.query("SELECT id FROM sync_epoch"))
          .rows[0].id,
        ...changeOf(change),
      },
    ],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.receipts[0] as Receipt;
}

async function intake(token: string, changes: Change[]) {
  return call(token, "POST", "/api/sync/ended-guest", { changes });
}

const lateId = (receipt: Receipt | undefined): string => {
  assert.equal(receipt?.outcome, "late", JSON.stringify(receipt));
  return receipt?.outcome === "late" ? receipt.review_id : "";
};

async function decide(review: string, fields: Record<string, string | number>) {
  return push(as("Supervisor"), {
    table: "sync_conflict",
    record_id: review,
    site_id: (
      await h.pool.query<{ site_id: string }>(
        "SELECT site_id FROM sync_conflict WHERE id = $1",
        [review],
      )
    ).rows[0]?.site_id as string,
    op: "command",
    fields,
  });
}

/** Moves Hum's clock past every Undo time so far and makes the decisions final. */
async function pastUndo(): Promise<void> {
  skew += REVIEW_UNDO_GRACE_MS + 1;
  await h.sync.finalizeDue();
}

async function review(reviewId: string) {
  const res = await h.pool.query<{
    status: string;
    resolution: string | null;
    late_reason: string;
  }>(
    "SELECT status, resolution, late_reason FROM sync_conflict WHERE id = $1",
    [reviewId],
  );
  return res.rows[0];
}

async function order(woId: string) {
  const res = await h.pool.query<{
    status: string;
    version: number;
    status_version: number;
  }>(
    `SELECT status, version,
            coalesce((field_versions ->> 'status')::int, 1) AS status_version
     FROM work_order WHERE id = $1`,
    [woId],
  );
  return res.rows[0] as {
    status: string;
    version: number;
    status_version: number;
  };
}

async function rows(sql: string, params: unknown[]): Promise<number> {
  return (await h.pool.query(sql, params)).rowCount ?? 0;
}

interface Plant {
  id: string;
  asset: string;
  otherAsset: string;
}

async function plant(name: string): Promise<Plant> {
  const site = await h.createSite(name, [], ["Viewer"]);
  await noCloseOutRequired(h.pool, site.id);
  return withActor(h.pool, h.admin, async (tx) => {
    for (const who of Object.keys(staff))
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id(who),
        roles: [staff[who]?.[1]],
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
    const other = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Labeller L-2",
      location_id: line.id,
    });
    return { id: site.id, asset: asset.id, otherAsset: other.id };
  });
}

async function workOrder(
  site: Plant,
  asset = site.asset,
  workType = "corrective",
): Promise<string> {
  const made = await call(
    as("Planner"),
    "POST",
    `/api/sites/${site.id}/work-orders`,
    {
      asset_id: asset,
      location_id: null,
      title: "Realign conveyor drive",
      work_type: workType,
      urgency: "normal",
    },
  );
  assert.equal(made.status, 201, JSON.stringify(made.body));
  return made.body.work_order.id;
}

async function move(
  who: string,
  woId: string,
  kind: string,
  body: Record<string, unknown>,
) {
  const moved = await call(
    as(who),
    "POST",
    `/api/work-orders/${woId}/${kind}`,
    body,
  );
  assert.equal(moved.status, 200, `${kind}: ${JSON.stringify(moved.body)}`);
}

/** Planned, scheduled and started by Dana. */
async function started(woId: string): Promise<void> {
  await move("Planner", woId, "plan", { from: "approved" });
  await readyToSchedule(h.pool, id("Planner"), woId);
  await move("Planner", woId, "schedule", { from: "planned" });
  await move("Dana", woId, "start", { from: "scheduled" });
}

async function retire(asset: string) {
  const res = await call(as("Admin"), "POST", `/api/assets/${asset}/retire`, {
    reason: "Scrapped after the line rebuild",
    children: "move_up",
    child_ids: [],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
}

function manualTime(site: Plant, woId: string, person: string): Sent {
  const end = Date.now() - 60_000;
  return {
    table: "work_order_time",
    record_id: randomUUID(),
    site_id: site.id,
    op: "create",
    fields: {
      work_order_id: woId,
      person_id: person,
      kind: "manual",
      started_at: new Date(end - 30 * 60_000).toISOString(),
      ended_at: new Date(end).toISOString(),
    },
  };
}

function closeOutNote(site: Plant, woId: string, note: string): Sent {
  return {
    table: "work_order_closeout",
    record_id: woId,
    site_id: site.id,
    op: "create",
    fields: { note },
  };
}

function fileOf(bytes: Uint8Array) {
  const parts: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += PART)
    parts.push(bytes.subarray(at, at + PART));
  return { bytes, parts, digest: mediaDigest(parts.map((p) => sha256(p))) };
}

function photoOf(
  site: Plant,
  woId: string,
  file: ReturnType<typeof fileOf>,
): Sent {
  return {
    table: "media",
    record_id: randomUUID(),
    site_id: site.id,
    op: "create",
    fields: {
      work_order_id: woId,
      kind: "photo",
      mime_type: "image/jpeg",
      byte_size: file.bytes.length,
      part_size: PART,
      part_count: file.parts.length,
      duration_ms: null,
      digest: file.digest,
    },
  };
}

async function upload(
  token: string,
  mediaId: string,
  file: ReturnType<typeof fileOf>,
) {
  let last: Awaited<ReturnType<typeof call>> | undefined;
  for (const [i, part] of file.parts.entries())
    last = await call(token, "PUT", `/api/media/${mediaId}/parts/${i}`, part, {
      "x-hum-part-sha256": createHash("sha256").update(part).digest("hex"),
    });
  return last;
}

async function guest(
  site: Plant,
  name: string,
): Promise<{ id: string; token: string }> {
  const email = `${name.toLowerCase().replace(/\W+/g, ".")}@northside.example`;
  const invited = await call(
    as("Planner"),
    "POST",
    `/api/sites/${site.id}/guests`,
    { name, email, ends_on: "2099-12-31" },
  );
  assert.equal(invited.status, 201, JSON.stringify(invited.body));
  const used = await call("", "POST", `/api/links/${invited.body.link.token}`, {
    password: PASSWORD,
    client: "phone",
    device_id: randomUUID(),
  });
  assert.equal(used.status, 200, JSON.stringify(used.body));
  return { id: invited.body.guest.id, token: used.body.token };
}

before(async () => {
  h = await startSyncHarness({ now: humNow });
  for (const [who, [name]] of Object.entries(staff)) {
    const person = await h.person(name);
    ids.set(who, person);
    tokens.set(who, (await h.signIn(person)).token);
  }
});

after(() => h.close());

describe("an entry on a work order whose asset is Retired (#177, #153)", () => {
  it("records a retired asset's physical reading on arrival and keeps it when a Supervisor rejects it", async () => {
    const site = await plant("Rebuilt Pressworks");
    const { id: meter } = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "meter", {
        site_id: site.id,
        asset_id: site.asset,
        name: "Strokes",
        kind: "counter",
        unit: "strokes",
      }),
    );
    await retire(site.asset);
    const entry = await push(as("Dana"), {
      site_id: site.id,
      table: "meter_reading",
      record_id: randomUUID(),
      op: "create",
      fields: { meter_id: meter, source: "typed", value: 25 },
    });
    const reviewId = lateId(entry);
    const detail = async () =>
      (
        await call(
          as("Supervisor"),
          "GET",
          `/api/sites/${site.id}/meters/${meter}`,
        )
      ).body;
    assert.equal((await detail()).last_confirmed.value, 25);
    assert.equal((await review(reviewId))?.late_reason, "retired");
    assert.equal(
      (await decide(reviewId, { kind: "reject", reason: "Different machine" }))
        .outcome,
      "applied",
    );
    await pastUndo();
    const history = await detail();
    assert.equal(history.last_confirmed, null);
    assert.equal(history.readings[0].status, "void");
    assert.equal(history.decisions[0].reason, "Different machine");
  });

  it("waits in review, then attaches time to the Closed work order without reopening it", async () => {
    const site = await plant("Retired Plant");
    const wo = await workOrder(site);
    await started(wo);
    await move("Dana", wo, "complete", { from: "in_progress" });
    await move("Supervisor", wo, "close", { from: "complete" });
    await retire(site.asset);

    const time = manualTime(site, wo, id("Dana"));
    const timeReview = lateId(await push(as("Dana"), time));
    assert.equal((await review(timeReview))?.late_reason, "retired");
    // Retired wins over Closed, and nothing is written before a decision.
    assert.equal(
      await rows("SELECT 1 FROM work_order_time WHERE id = $1", [
        time.record_id,
      ]),
      0,
    );

    const note = closeOutNote(site, wo, "Bearing noise before shutdown");
    const noteReview = lateId(await push(as("Dana"), note));
    assert.equal((await review(noteReview))?.late_reason, "retired");

    const accepted = await decide(timeReview, { kind: "accept", seen: 0 });
    assert.notEqual(accepted.outcome, "refused", JSON.stringify(accepted));
    const kept = await decide(noteReview, { kind: "accept", seen: 0 });
    assert.notEqual(kept.outcome, "refused", JSON.stringify(kept));
    await pastUndo();

    assert.deepEqual(await review(timeReview), {
      status: "resolved",
      resolution: "accepted",
      late_reason: "retired",
    });
    assert.equal((await review(noteReview))?.resolution, "noted");
    assert.equal(
      await rows(
        "SELECT 1 FROM work_order_time WHERE id = $1 AND created_by = $2",
        [time.record_id, id("Dana")],
      ),
      1,
    );
    assert.equal((await order(wo)).status, "closed");
    assert.equal(
      await rows(
        "SELECT 1 FROM work_order_event WHERE work_order_id = $1 AND kind = 'reopened'",
        [wo],
      ),
      0,
      "a work order on a Retired asset is never reopened",
    );
    assert.equal(
      await rows(
        "SELECT 1 FROM work_order_closeout WHERE id = $1 AND note IS NOT NULL",
        [wo],
      ),
      0,
      "the late close-out stays a note",
    );
  });

  it("does not reopen Closed work when its asset retires while a late entry waits", async () => {
    const site = await plant("Asset Retires During Review");
    const wo = await workOrder(site);
    await started(wo);
    await move("Dana", wo, "complete", { from: "in_progress" });
    await move("Supervisor", wo, "close", { from: "complete" });

    const time = manualTime(site, wo, id("Dana"));
    const timeReview = lateId(await push(as("Dana"), time));
    assert.equal((await review(timeReview))?.late_reason, "closed");

    await retire(site.asset);
    const accepted = await decide(timeReview, { kind: "accept", seen: 0 });
    assert.notEqual(accepted.outcome, "refused", JSON.stringify(accepted));
    await pastUndo();

    assert.equal((await review(timeReview))?.resolution, "accepted");
    assert.equal(
      await rows("SELECT 1 FROM work_order_time WHERE id = $1", [
        time.record_id,
      ]),
      1,
    );
    assert.equal((await order(wo)).status, "closed");
  });

  it("keeps the reviewer's reason for a rejected entry and writes nothing", async () => {
    const site = await plant("Rejected Plant");
    const wo = await workOrder(site);
    await started(wo);
    await retire(site.asset);
    const time = manualTime(site, wo, id("Dana"));
    const entry = lateId(await push(as("Dana"), time));
    await decide(entry, { kind: "reject", reason: "Logged on the wrong job" });
    await pastUndo();
    const res = await h.pool.query<{ reject_reason: string }>(
      "SELECT reject_reason FROM sync_conflict WHERE id = $1",
      [entry],
    );
    assert.equal(res.rows[0]?.reject_reason, "Logged on the wrong job");
    assert.equal(
      await rows("SELECT 1 FROM work_order_time WHERE id = $1", [
        time.record_id,
      ]),
      0,
    );
  });
});

describe("an entry made before the device saw someone else's Complete (#177)", () => {
  it("replays held details, registers missing details and refuses a missing parent after restore (#1487)", async () => {
    const site = await plant("East Assembly");
    const wo = await workOrder(site);
    await started(wo);
    const file = fileOf(randomBytes(PART + 10));
    const photo = changeOf(photoOf(site, wo, file));
    assert.equal((await push(as("Dana"), photo)).outcome, "applied");
    const first = file.parts[0];
    assert.ok(first);
    assert.equal(
      (
        await call(
          as("Dana"),
          "PUT",
          `/api/media/${photo.record_id}/parts/0`,
          first,
          {
            "x-hum-part-sha256": createHash("sha256")
              .update(first)
              .digest("hex"),
          },
        )
      ).status,
      200,
    );
    await h.pool.query("UPDATE sync_epoch SET id=gen_random_uuid()");
    const replay = await push(as("Dana"), { ...photo, before_restore: true });
    assert.equal(replay.replayed, true);
    assert.ok(
      (await upload(as("Dana"), photo.record_id, file))?.body.verified_at,
    );
    const newPhoto = await push(as("Dana"), {
      ...photoOf(site, wo, file),
      before_restore: true,
    });
    assert.equal(newPhoto.outcome, "applied");
    const orphan = await push(as("Dana"), {
      ...photoOf(site, randomUUID(), file),
      before_restore: true,
    });
    assert.equal(orphan.outcome, "refused");
    const complete = await push(as("Supervisor"), {
      table: "work_order",
      record_id: wo,
      site_id: site.id,
      op: "command",
      fields: { kind: "complete", from: "in_progress" },
      before_restore: true,
    });
    assert.equal(complete.outcome, "refused");
    assert.equal((await order(wo)).status, "in_progress");
  });

  it("holds entries with a future access generation or status version for review (#1487)", async () => {
    const site = await plant("Return Plant");
    const wo = await workOrder(site);
    await started(wo);
    const {
      rows: [author],
    } = await h.pool.query<{ access_generation: number }>(
      "SELECT access_generation FROM person WHERE id=$1",
      [id("Dana")],
    );
    assert.ok(author);
    const access = await push(as("Dana"), {
      ...manualTime(site, wo, id("Dana")),
      access: author.access_generation + 1,
    });
    assert.equal((await review(lateId(access)))?.late_reason, "access_ended");
    await move("Supervisor", wo, "complete", { from: "in_progress" });
    const coincident = await push(as("Dana"), {
      ...manualTime(site, wo, id("Dana")),
      before_restore: true,
      seen_status: (await order(wo)).status_version,
    });
    assert.equal((await review(lateId(coincident)))?.late_reason, "completed");
    const status = await push(as("Dana"), {
      ...manualTime(site, wo, id("Dana")),
      seen_status: (await order(wo)).status_version + 1,
    });
    assert.equal((await review(lateId(status)))?.late_reason, "completed");
    assert.equal(
      await rows("SELECT 1 FROM work_order_time WHERE work_order_id=$1", [wo]),
      0,
    );
  });

  it("is late only when the author's device hadn't seen Complete", async () => {
    const site = await plant("Complete Plant");
    const wo = await workOrder(site);
    await started(wo);
    const before = await order(wo);
    await move("Supervisor", wo, "complete", { from: "in_progress" });
    const now = await order(wo);
    assert.ok(now.status_version > before.status_version);

    const unseen = await push(as("Dana"), {
      ...closeOutNote(site, wo, "Drive belt replaced"),
      seen_status: before.status_version,
    });
    const entry = lateId(unseen);
    assert.equal((await review(entry))?.late_reason, "completed");
    assert.equal(
      await rows("SELECT 1 FROM work_order_closeout WHERE id = $1", [wo]),
      0,
    );

    // The same author, after their device saw Complete: the normal path.
    const seen = await push(as("Tom"), {
      ...manualTime(site, wo, id("Tom")),
      seen_status: now.status_version,
    });
    assert.equal(seen.outcome, "applied", JSON.stringify(seen));

    // Accept applies it; Complete stays Complete.
    await decide(entry, { kind: "accept", seen: 0 });
    await pastUndo();
    assert.equal((await review(entry))?.resolution, "accepted");
    assert.equal((await order(wo)).status, "complete");
    assert.equal(
      await rows(
        "SELECT 1 FROM work_order_closeout WHERE id = $1 AND note = $2",
        [wo, "Drive belt replaced"],
      ),
      1,
    );
  });

  it("isn't late for the author who completed it, or for a phone that sends no status", async () => {
    const site = await plant("Own Complete Plant");
    const wo = await workOrder(site);
    await started(wo);
    const before = await order(wo);
    await move("Dana", wo, "complete", { from: "in_progress" });
    const own = await push(as("Dana"), {
      ...manualTime(site, wo, id("Dana")),
      seen_status: before.status_version,
    });
    assert.equal(own.outcome, "applied", JSON.stringify(own));
    const older = await push(as("Tom"), manualTime(site, wo, id("Tom")));
    assert.equal(older.outcome, "applied", JSON.stringify(older));
  });
});

describe("a file for a Cancelled work order (#177, WO rule 20)", () => {
  it("waits in review, then attaches with the status unchanged and its bytes follow", async () => {
    const site = await plant("Cancelled Plant");
    const wo = await workOrder(site);
    await started(wo);
    await move("Supervisor", wo, "cancel", {
      from: "in_progress",
      reason: "Line decommissioned",
    });
    const file = fileOf(randomBytes(PART + 10));
    const photo = photoOf(site, wo, file);
    const entry = lateId(await push(as("Dana"), photo));
    assert.equal((await review(entry))?.late_reason, "cancelled");
    assert.equal(
      await rows("SELECT 1 FROM media WHERE id = $1", [photo.record_id]),
      0,
    );

    // A review row that isn't being accepted lets nothing past the lock.
    await assert.rejects(
      withActor(h.appPool, id("Dana"), (tx) =>
        createRecord(tx, "media", {
          ...photo.fields,
          id: photo.record_id,
          site_id: site.id,
        }),
      ),
      /work_order_locked/,
    );
    // Nor can the author send its parts before Hum keeps the file.
    assert.notEqual(
      (await upload(as("Dana"), photo.record_id, file))?.status,
      200,
    );

    await decide(entry, { kind: "accept", seen: 0 });
    await pastUndo();
    assert.equal((await review(entry))?.resolution, "accepted");
    assert.equal((await order(wo)).status, "cancelled");
    const sent = await upload(as("Dana"), photo.record_id, file);
    assert.ok(sent?.body.verified_at, JSON.stringify(sent?.body));
  });
});

describe("a guest's queued work after their access ended (#177, Roles rule 8)", () => {
  it("holds only assigned PM readings from the ended guest, then releases or voids each after Undo", async () => {
    const site = await plant("Dial works");
    const pm = await workOrder(site, site.asset, "preventive");
    const repair = await workOrder(site);
    const kai = await guest(site, "Kai Dial");
    for (const wo of [pm, repair])
      assert.equal(
        (
          await call(as("Planner"), "PATCH", `/api/work-orders/${wo}`, {
            lead_id: id("Dana"),
            assignee_ids: [kai.id],
          })
        ).status,
        200,
      );
    const meters = await withActor(h.pool, h.admin, async (tx) => {
      const make = (asset: string) =>
        createRecord(tx, "meter", {
          site_id: site.id,
          asset_id: asset,
          name: "Cycles",
          kind: "counter",
          unit: "cycles",
        });
      return [
        (await make(site.asset)).id,
        (await make(site.otherAsset)).id,
      ] as const;
    });
    const [meter, other] = meters;
    // A rule on confirmed readings waits for the review too (Event rule 2).
    const rules = automationSteps(h.appPool, h.pool);
    const rule = await rules.addOn(id("Planner"), site.id, {
      name: "Readings",
      event: "meter_reading_confirmed",
      conditions: [{ kind: "asset", value: site.asset }],
      actions: [{ kind: "notify", people: [id("Dana")], roles: [], crews: [] }],
    });
    /** The readings the rule ran for so far. */
    const ran = async () => {
      while ((await runAutomationRules(h.appPool)) > 0);
      const { rows } = await h.pool.query<{ reading: string }>(
        `SELECT e.record_id AS reading FROM automation_rule_run run
         JOIN hum_event e ON e.id = run.event_id
         WHERE run.rule_id = $1 ORDER BY run.created_at`,
        [rule],
      );
      return rows.map((row) => row.reading);
    };
    const take = (m: string, w: string, value: number) =>
      changeOf({
        op: "create",
        table: "meter_reading",
        site_id: site.id,
        record_id: randomUUID(),
        access: 0,
        fields: { meter_id: m, work_order_id: w, value, source: "typed" },
      });
    assert.equal(
      (await push(kai.token, take(meter, repair, 0))).outcome,
      "refused",
    );
    const online = take(meter, pm, 10);
    assert.equal((await push(kai.token, online)).outcome, "applied");
    assert.deepEqual(await ran(), [online.record_id]);
    const keep = take(meter, pm, 14),
      reject = take(meter, pm, 20);
    assert.equal(
      (await call(as("Admin"), "POST", `/api/people/${kai.id}/end-access`, {}))
        .status,
      200,
    );
    const ended = await h.auth.endedGuest(kai.token);
    assert.ok(ended);
    assert.deepEqual(
      await h.sync.pushEndedGuest({ ...ended, device_id: randomUUID() }, [
        keep,
      ]),
      [],
    );
    assert.deepEqual(
      await h.sync.pushEndedGuest({ ...ended, person_id: id("Dana") }, [keep]),
      [],
    );
    const answer = await intake(kai.token, [
      keep,
      reject,
      take(other, pm, 2),
      take(meter, repair, 5),
      { ...take(meter, pm, 2), table: "meter_decision" },
    ]);
    assert.equal(answer.status, 200);
    const receipts = answer.body.receipts as Receipt[];
    assert.deepEqual(
      receipts.map((r) => r.change_id),
      [keep.change_id, reject.change_id],
    );
    const detail = async () =>
      (
        await call(
          as("Supervisor"),
          "GET",
          `/api/sites/${site.id}/meters/${meter}`,
        )
      ).body;
    let history = await detail();
    assert.equal(history.confirmed.length, 1);
    assert.equal(
      history.readings.filter((r: { status: string }) => r.status === "held")
        .length,
      2,
    );
    assert.deepEqual(await ran(), [online.record_id]);
    assert.equal(
      (await intake(kai.token, [keep])).body.receipts[0].replayed,
      true,
    );
    assert.equal(
      (await decide(lateId(receipts[0]), { kind: "accept", seen: 0 })).outcome,
      "applied",
    );
    assert.equal(
      (
        await decide(lateId(receipts[1]), {
          kind: "reject",
          reason: "Wrong dial",
        })
      ).outcome,
      "applied",
    );
    assert.equal((await detail()).confirmed.length, 1);
    assert.deepEqual(await ran(), [online.record_id]);
    await pastUndo();
    assert.deepEqual(await ran(), [online.record_id, keep.record_id]);
    history = await detail();
    assert.deepEqual(
      history.confirmed.map((r: { value: number }) => r.value),
      [10, 14],
    );
    assert.equal(
      history.readings.find((r: { id: string }) => r.id === reject.record_id)
        .status,
      "void",
    );
    assert.equal(
      history.decisions.find((d: { kind: string }) => d.kind === "void").reason,
      "Wrong dial",
    );
    assert.ok(
      history.decisions.every(
        (d: { created_by: string }) => d.created_by === id("Supervisor"),
      ),
    );
  });

  it("an Admin's end: the old token reads nothing and keeps only queued assigned work, in review", async () => {
    const site = await plant("Guest Plant");
    const mine = await workOrder(site);
    const theirs = await workOrder(site, site.otherAsset);
    const kai = await guest(site, "Kai Brandt");
    const assigned = await call(
      as("Planner"),
      "PATCH",
      `/api/work-orders/${mine}`,
      { lead_id: id("Dana"), assignee_ids: [kai.id] },
    );
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
    await started(mine);
    const generation = async () =>
      (
        await h.pool.query<{ n: number }>(
          "SELECT access_generation AS n FROM person WHERE id = $1",
          [kai.id],
        )
      ).rows[0]?.n as number;
    const queuedAt = await generation();

    // Made on Kai's phone with no signal, before the end.
    const time = changeOf({
      ...manualTime(site, mine, kai.id),
      access: queuedAt,
    });
    const file = fileOf(randomBytes(PART + 10));
    const photo = changeOf({ ...photoOf(site, mine, file), access: queuedAt });
    const elsewhere = changeOf({
      ...manualTime(site, theirs, kai.id),
      access: queuedAt,
    });

    // A live token is not an ended one.
    assert.equal((await intake(kai.token, [time])).status, 401);
    assert.equal((await intake(as("Dana"), [time])).status, 401);

    const ended = await call(
      as("Admin"),
      "POST",
      `/api/people/${kai.id}/end-access`,
      {},
    );
    assert.equal(ended.status, 200, JSON.stringify(ended.body));
    const endedGeneration = await generation();
    assert.equal(endedGeneration, queuedAt + 1);

    // No ordinary access with the old token.
    for (const [method, path, body] of [
      ["POST", "/api/sync/push", { changes: [time] }],
      ["POST", "/api/sync/pull", { cursors: {} }],
      ["GET", `/api/work-orders/${mine}`, undefined],
      ["GET", "/api/session", undefined],
    ] as const)
      assert.equal(
        (await call(kai.token, method, path, body)).status,
        401,
        `${method} ${path}`,
      );

    const newer = changeOf({
      ...manualTime(site, mine, kai.id),
      access: endedGeneration,
    });
    const afterEnd = changeOf({
      ...manualTime(site, mine, kai.id),
      access: queuedAt,
      made_at: new Date(Date.now() + 60 * 60_000).toISOString(),
    });
    const answer = await intake(kai.token, [
      time,
      photo,
      elsewhere,
      newer,
      afterEnd,
    ]);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const receipts = answer.body.receipts as Receipt[];
    // Only the queued assigned work, and each receipt names the entry only.
    assert.deepEqual(
      receipts.map((r) => r.change_id),
      [time.change_id, photo.change_id],
    );
    for (const r of receipts)
      assert.deepEqual(
        { ...r, review_id: "" },
        {
          change_id: r.change_id,
          outcome: "late",
          review_id: "",
          record_version: 0,
          field_versions: {},
          conflicts: [],
        },
      );
    const timeEntry = lateId(receipts[0]);
    const photoEntry = lateId(receipts[1]);
    assert.equal((await review(timeEntry))?.late_reason, "access_ended");
    // Nothing written, no file kept, and no part taken from the old token.
    assert.equal(
      await rows("SELECT 1 FROM work_order_time WHERE id = $1", [
        time.record_id,
      ]),
      0,
    );
    assert.equal(
      await rows("SELECT 1 FROM media WHERE id = $1", [photo.record_id]),
      0,
    );
    assert.equal((await upload(kai.token, photo.record_id, file))?.status, 401);

    // Sent again: the same receipt, no second entry.
    const again = await intake(kai.token, [time]);
    assert.equal(again.body.receipts[0]?.review_id, timeEntry);
    assert.equal(
      await rows("SELECT 1 FROM sync_conflict WHERE change_id = $1", [
        time.change_id,
      ]),
      1,
    );

    // The Supervisor accepts: written as Kai's, still without access.
    await decide(timeEntry, { kind: "accept", seen: 0 });
    await decide(photoEntry, { kind: "accept", seen: 0 });
    await pastUndo();
    assert.equal((await review(timeEntry))?.resolution, "accepted");
    assert.equal(
      await rows(
        "SELECT 1 FROM work_order_time WHERE id = $1 AND created_by = $2",
        [time.record_id, kai.id],
      ),
      1,
    );
    assert.equal(
      await rows(
        "SELECT 1 FROM media WHERE id = $1 AND created_by = $2 AND verified_at IS NULL",
        [photo.record_id, kai.id],
      ),
      1,
      "the file is kept unverified: its bytes wait on Kai's phone",
    );
    assert.equal((await upload(kai.token, photo.record_id, file))?.status, 401);

    // A restore ends the ended token's use; the bytes go up the normal way.
    const restored = await call(
      as("Admin"),
      "POST",
      `/api/people/${kai.id}/restore`,
      { ends_on: "2099-01-31" },
    );
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    assert.equal((await intake(kai.token, [newer])).status, 401);
    const back = await call(
      "",
      "POST",
      `/api/links/${restored.body.link.token}`,
      { password: PASSWORD, client: "phone", device_id: randomUUID() },
    );
    assert.equal(back.status, 200, JSON.stringify(back.body));
    const sent = await upload(back.body.token, photo.record_id, file);
    assert.ok(sent?.body.verified_at, JSON.stringify(sent?.body));
  });

  it("refuses a session closed by an earlier end that a restore undid", async () => {
    const site = await plant("Episode Plant");
    const wo = await workOrder(site);
    const kai = await guest(site, "Kai Episode");
    await call(as("Planner"), "PATCH", `/api/work-orders/${wo}`, {
      lead_id: id("Dana"),
      assignee_ids: [kai.id],
    });
    const first = await call(
      as("Admin"),
      "POST",
      `/api/people/${kai.id}/end-access`,
      {},
    );
    assert.equal(first.status, 200);
    await call(as("Admin"), "POST", `/api/people/${kai.id}/restore`, {
      ends_on: "2099-01-31",
    });
    await call(as("Admin"), "POST", `/api/people/${kai.id}/end-access`, {});
    const stale = await intake(kai.token, [
      changeOf({ ...manualTime(site, wo, kai.id), access: 0 }),
    ]);
    assert.equal(stale.status, 401);
  });
});
