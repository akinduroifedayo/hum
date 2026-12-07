import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  count,
  type Device,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

// Checklists on a weak signal (#171; WO rule 22): three people on the same
// work orders record results with no signal, with dropped replies, 503s and
// app restarts. Every result lands exactly once, either filed or (after the
// sign-off) in the review queue, never both and never a clash.

const ORDERS = 3;
const RESULTS_PER_PHONE = 30;

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Phone {
  name: string;
  device: Device;
  faults: FaultInjectingTransport;
  made: string[];
}

interface Step {
  id: string;
  order: string;
  kind: "pass_fail" | "reading" | "note";
}

test("three phones record checklists offline on shared work orders: every result lands once, none clash", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const planner = await h.person("Priya Nair");
  const dana = await h.person("Dana Reyes");
  const marco = await h.person("Marco Velez");
  const lee = await h.person("Lee Park");
  const site = await h.createSite("Dallas Plant 02", []);
  const line = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [planner, "Planner"],
      [dana, "Technician"],
      [marco, "Team lead"],
      [lee, "Technician"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    return (
      await createRecord(tx, "location", { site_id: site.id, name: "Line 3" })
    ).id;
  });
  const steps: Step[] = [];
  const orders: string[] = [];
  for (let i = 0; i < ORDERS; i++) {
    const order = await withActor(h.pool, planner, async (tx) => {
      const made = await createRecord(tx, "work_order", {
        site_id: site.id,
        location_id: line,
        title: `Inspect drive motor ${i + 1}`,
        work_type: "inspection",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date().toISOString(),
        finish_by: new Date(Date.now() + 4 * 3_600_000).toISOString(),
        lead_id: dana,
        assignee_ids: JSON.stringify([marco, lee]),
      });
      for (const [position, kind] of (
        ["pass_fail", "reading", "note"] as const
      ).entries())
        steps.push({
          id: (
            await createRecord(tx, "checklist_step", {
              site_id: site.id,
              work_order_id: made.id,
              position: position + 1,
              kind,
              title: `Step ${position + 1}`,
              required: kind !== "note",
            })
          ).id,
          order: made.id,
          kind,
        });
      await tx.client.query(
        "UPDATE work_order SET status = 'planned' WHERE id = $1",
        [made.id],
      );
      return made.id;
    });
    await readyToSchedule(h.pool, planner, order);
    for (const status of ["scheduled", "in_progress"])
      await withActor(h.pool, dana, (tx) =>
        tx.client.query("UPDATE work_order SET status = $2 WHERE id = $1", [
          order,
          status,
        ]),
      );
    orders.push(order);
  }

  const phone = async (
    name: string,
    person: string,
    seed: number,
  ): Promise<Phone> => {
    let faults: FaultInjectingTransport | undefined;
    const device = await h.device(person, name, (http) => {
      faults = new FaultInjectingTransport(http, {}, seed);
      return faults;
    });
    assert.ok(faults);
    await device.engine.pull();
    return { name, device, faults, made: [] };
  };
  const phones = [
    await phone("dana", dana, 171),
    await phone("marco", marco, 1710),
    await phone("lee", lee, 17100),
  ];
  const [first] = phones as [Phone, Phone, Phone];
  const random = seeded(2026);
  const stepOf = new Map<string, Step>();
  const record = (p: Phone, step: Step) => {
    const made = p.device.store.create("checklist_result", site.id, {
      work_order_id: step.order,
      step_id: step.id,
      ...(step.kind === "pass_fail"
        ? { outcome: random() < 0.8 ? "pass" : "fail" }
        : step.kind === "reading"
          ? { reading: Math.round(random() * 150) / 10 }
          : { note: `${p.name} looked` }),
      recorded_at: new Date().toISOString(),
    });
    p.made.push(made.record_id);
    stepOf.set(made.record_id, step);
  };

  // The first work order is done and signed off before the phones lose
  // signal: whatever they record for it after reaches Hum late.
  const signedOrder = orders[0] as string;
  for (const step of steps.filter((s) => s.order === signedOrder))
    record(first, step);
  first.device.store.create("checklist_signoff", site.id, {
    work_order_id: signedOrder,
    signed_at: new Date().toISOString(),
  });
  await first.device.engine.syncUntilDrained();
  assert.equal(
    await count(h.pool, "SELECT count(*) AS n FROM checklist_signoff"),
    1,
  );
  const onTime = new Set(first.made);
  first.made.length = 0;

  for (const p of phones) p.faults.setProfile({ offline: true });
  for (let i = 0; i < RESULTS_PER_PHONE; i++)
    for (const p of phones) {
      const step = steps[Math.floor(random() * steps.length)];
      assert.ok(step);
      record(p, step);
    }
  const made = phones.flatMap((p) => p.made);
  assert.equal(
    phones.reduce((sum, p) => sum + p.device.store.pendingCount(), 0),
    made.length,
    "every offline result is kept on its phone",
  );

  for (const p of phones) {
    p.faults.setProfile({ offline: false, dropReplyRate: 1 });
    await p.device.engine.push().catch(() => {});
    p.device.restart();
  }
  for (const p of phones)
    p.faults.setProfile({ serverErrorRate: 0.2, dropReplyRate: 0.2 });
  for (
    let rounds = 0;
    rounds < 120 && phones.some((p) => p.device.store.pendingCount() > 0);
    rounds++
  )
    for (const p of phones) {
      if (random() < 0.15) p.device.restart();
      await p.device.engine.push().catch(() => p.device.restart());
      await p.device.engine.pull().catch(() => {});
    }
  for (const p of phones)
    p.faults.setProfile({ serverErrorRate: 0, dropReplyRate: 0 });
  for (const p of phones) await p.device.engine.syncUntilDrained();
  for (const p of phones) await p.device.engine.pull();

  const filed = await h.pool.query<{ id: string; work_order_id: string }>(
    "SELECT id, work_order_id FROM checklist_result",
  );
  const late = await h.pool.query<{
    record_id: string;
    route: string;
    late_reason: string;
  }>("SELECT record_id, route, late_reason FROM sync_conflict");
  const filedIds = filed.rows.map((r) => r.id);
  const lateIds = late.rows.map((r) => r.record_id);
  assert.equal(new Set(filedIds).size, filedIds.length);
  assert.equal(new Set(lateIds).size, lateIds.length, "late once each");
  assert.ok(
    late.rows.every(
      (r) => r.route === "review_queue" && r.late_reason === "signed_off",
    ),
    "never a clash: only results after the sign-off wait, in the review queue",
  );
  for (const id of made) {
    const times =
      filedIds.filter((f) => f === id).length +
      lateIds.filter((l) => l === id).length;
    assert.equal(times, 1, `result ${id} lands exactly once`);
  }
  assert.equal(filed.rows.length, made.length + onTime.size - lateIds.length);
  for (const row of filed.rows)
    if (row.work_order_id === signedOrder)
      assert.ok(onTime.has(row.id), "nothing files itself after the sign-off");
  // Exactly the offline results for the signed-off work order wait.
  assert.deepEqual(
    new Set(lateIds),
    new Set(made.filter((id) => stepOf.get(id)?.order === signedOrder)),
  );
  assert.ok(lateIds.length > 0, "some results reached Hum after the sign-off");
  for (const p of phones) {
    assert.equal(p.device.store.pendingCount(), 0, p.name);
    assert.deepEqual(p.device.store.notApplied(), [], p.name);
  }
  assert.ok(
    phones.some((p) => p.faults.stats.droppedReplies > 0),
    "replies were lost along the way",
  );
});
