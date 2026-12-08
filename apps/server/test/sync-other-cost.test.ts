import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { type Change, mediaDigest, type Receipt, sha256 } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { addOtherCost } from "../../mobile/src/work-orders/other-cost.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import {
  count,
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

// Other cost from phones with no signal (#416; Labour and other cost rule
// 5). Sample: WO "Replace infeed belt" on Line 3. Dana Reyes leads, Ahmed
// Siddiqui isn't on it, Sam Kim supervises and decides the review queue.

async function setUp() {
  let skew = 0;
  const h = await startSyncHarness({ now: () => Date.now() + skew });
  const supervisor = await h.person("Sam Kim");
  const dana = await h.person("Dana Reyes");
  const ahmed = await h.person("Ahmed Siddiqui");
  const viewer = await h.person("Vic Viewer");
  const site = await h.createSite("Dallas Plant 02", []);
  await noCloseOutRequired(h.pool, site.id);
  const order = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [dana, "Technician"],
      [ahmed, "Technician"],
      [supervisor, "Supervisor"],
      [viewer, "Viewer"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const made = await createRecord(tx, "work_order", {
      site_id: site.id,
      location_id: line.id,
      title: "Replace infeed belt",
      work_type: "corrective",
      status: "approved",
      urgency: "normal",
      priority: 3,
      target_from: new Date().toISOString(),
      finish_by: new Date(Date.now() + 4 * 3_600_000).toISOString(),
      lead_id: dana,
    });
    await tx.client.query(
      "UPDATE work_order SET status = 'planned' WHERE id = $1",
      [made.id],
    );
    return made.id;
  });
  await readyToSchedule(h.pool, h.admin, order);
  for (const status of ["scheduled", "in_progress"])
    await withActor(h.pool, dana, (tx) =>
      tx.client.query("UPDATE work_order SET status = $2 WHERE id = $1", [
        order,
        status,
      ]),
    );
  const send = async (
    person: string,
    change: Partial<Change> &
      Pick<Change, "table" | "record_id" | "op" | "fields">,
  ): Promise<Receipt> => {
    const { device_id } = await h.signIn(person);
    const [receipt] = await h.sync.push(
      { person_id: person, device_id, client: "phone" },
      [
        {
          change_id: randomUUID(),
          site_id: site.id,
          base: {},
          made_at: new Date().toISOString(),
          made_offline: true,
          ...change,
        } as Change,
      ],
    );
    assert.ok(receipt);
    return receipt;
  };
  const cost = (
    person: string,
    fields: Record<string, string | null> = {},
    id: string = randomUUID(),
  ) =>
    send(person, {
      table: "work_order_other_cost",
      record_id: id,
      op: "create",
      fields: {
        work_order_id: order,
        description: "Belt splice kit",
        amount: "64.20",
        category_key: "consumables",
        recorded_at: new Date(Date.now() - 3_600_000).toISOString(),
        ...fields,
      },
    });
  const move = (person: string, kind: string, from: string) =>
    send(person, {
      table: "work_order",
      record_id: order,
      op: "command",
      fields: { kind, from },
    });
  const pastUndo = () => {
    skew += REVIEW_UNDO_GRACE_MS + 1;
    return h.sync.finalizeDue();
  };
  return {
    h,
    site,
    order,
    dana,
    ahmed,
    supervisor,
    viewer,
    cost,
    move,
    send,
    pastUndo,
  };
}

test("an other cost added with no signal uploads once as made offline, at the time it was spent, and every reader pulls it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  let offline = false;
  let faults!: FaultInjectingTransport;
  const bytes = new Uint8Array([255, 216, 255, 217]);
  const phone = await s.h.device(
    s.dana,
    "dana",
    (inner) => {
      faults = new FaultInjectingTransport(inner);
      return faults;
    },
    async () => bytes,
    () => offline,
  );
  await phone.engine.pull();
  offline = true;
  faults.setProfile({ offline });
  const spent = new Date(Date.now() - 2 * 3_600_000).toISOString();
  const receipt = phone.store.attachMedia({
    siteId: s.site.id,
    recordTable: "work_order",
    recordId: s.order,
    path: "receipt.jpg",
    fields: {
      kind: "photo",
      mime_type: "image/jpeg",
      byte_size: bytes.length,
      part_size: 65536,
      part_count: 1,
      duration_ms: null,
      digest: mediaDigest([sha256(bytes)]),
    },
  });
  const made = addOtherCost(
    phone.store,
    {
      id: s.order,
      site_id: s.site.id,
      status: "in_progress",
      lead_id: s.dana,
      assignee_ids: [],
      crew_id: null,
    },
    {
      description: "Scissor lift, half day",
      amount: "95.00",
      category_key: "equipment_hire",
      receipt_media_id: receipt.media_id,
    },
    spent,
    { id: s.dana, roles: ["Technician"], crews: [] },
  );
  assert.ok(made.ok);
  assert.equal(await phone.engine.push(), false);
  assert.equal(phone.store.pendingCount(), 2);
  phone.restart();
  offline = false;
  faults.setProfile({ offline });
  await phone.engine.syncUntilDrained();
  assert.deepEqual(phone.store.notApplied(), []);
  assert.equal(phone.store.pendingCount(), 0);
  const row = await s.h.pool.query(
    `SELECT c.made_offline, c.recorded_at, c.category_name, c.actor_name, c.amount::text,
            m.verified_at, m.id AS receipt
     FROM work_order_other_cost c JOIN media m ON m.id = c.receipt_media_id WHERE c.id = $1`,
    [made.id],
  );
  assert.equal(row.rows[0]?.made_offline, true);
  assert.equal(row.rows[0]?.receipt, receipt.media_id);
  assert.ok(row.rows[0]?.verified_at);
  assert.equal(row.rows[0]?.amount, "95.00");
  assert.equal(row.rows[0]?.category_name, "Equipment hire");
  assert.equal(row.rows[0]?.actor_name, "Dana Reyes");
  assert.equal(row.rows[0]?.recorded_at.toISOString(), spent);
  // Sent again under a new change id, it is the line Hum already holds.
  const again = await s.cost(
    s.dana,
    {
      description: "Scissor lift, half day",
      amount: "95.00",
      category_key: "equipment_hire",
    },
    made.id,
  );
  assert.equal(again.outcome, "applied", JSON.stringify(again));
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM work_order_other_cost"),
    1,
  );
  // Add-only, never a clash.
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM sync_conflict"),
    0,
  );

  const viewer = await s.h.device(s.viewer, "viewer");
  await viewer.engine.pull();
  assert.deepEqual(
    viewer.store
      .records("work_order_other_cost")
      .map((r) => [r.id, r.data.amount, r.data.receipt_media_id]),
    [[made.id, "95.00", receipt.media_id]],
  );
});

test("a phone can't add for someone else's assigned work, a Viewer can't add, and nothing corrects through sync", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const outsider = await s.cost(s.ahmed);
  assert.equal(
    outsider.outcome === "refused" && outsider.detail,
    "work_order_not_assigned",
  );
  const viewer = await s.cost(s.viewer);
  assert.equal(viewer.outcome, "refused", JSON.stringify(viewer));
  const bad = await s.cost(s.dana, { category_key: "catering" });
  assert.equal(
    bad.outcome === "refused" && bad.detail,
    "other_cost_category_invalid",
  );
  const added = await s.cost(s.dana);
  assert.equal(added.outcome, "applied", JSON.stringify(added));
  const correction = await s.send(s.supervisor, {
    table: "work_order_other_cost",
    record_id: randomUUID(),
    op: "create",
    fields: {
      work_order_id: s.order,
      description: "Belt splice kit",
      amount: "60.00",
      category_key: "consumables",
      replaces_id: "x",
      reason: "Receipt",
    },
  });
  assert.equal(correction.outcome, "refused", JSON.stringify(correction));
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM work_order_other_cost"),
    1,
  );
});

test("an other cost that reaches Hum after Close waits in the review queue; accepting reopens the work order and files it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  assert.equal(
    (await s.move(s.dana, "complete", "in_progress")).outcome,
    "applied",
  );
  assert.equal(
    (await s.move(s.supervisor, "close", "complete")).outcome,
    "applied",
  );
  const id = randomUUID();
  const late = await s.cost(s.dana, {}, id);
  assert.equal(late.outcome, "late", JSON.stringify(late));
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM work_order_other_cost"),
    0,
  );
  const review = await s.h.pool.query<{
    id: string;
    late_reason: string;
    record_id: string;
  }>(
    "SELECT id, late_reason, record_id FROM sync_conflict WHERE route = 'review_queue'",
  );
  assert.deepEqual(
    review.rows.map((r) => [r.late_reason, r.record_id]),
    [["closed", id]],
  );
  const decided = await s.send(s.supervisor, {
    table: "sync_conflict",
    record_id: review.rows[0]?.id as string,
    op: "command",
    fields: { kind: "accept", seen: 0 },
  });
  assert.equal(decided.outcome, "applied", JSON.stringify(decided));
  await s.pastUndo();
  const status = await s.h.pool.query<{ status: string }>(
    "SELECT status FROM work_order WHERE id = $1",
    [s.order],
  );
  assert.equal(status.rows[0]?.status, "in_progress");
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM work_order_other_cost WHERE id = $1",
      [id],
    ),
    1,
  );
});
