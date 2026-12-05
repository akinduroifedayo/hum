import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, type RecordFields, withActor } from "@hum/db";
import {
  type Action,
  allowedMoves,
  can,
  moveFrom,
  nextStatus,
  type Role,
  type WorkOrderMoveKind,
  type WorkOrderStatus,
} from "@hum/session";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  createWorkOrder,
  editWorkOrder,
  moveWorkOrder,
  workOrdersOf,
} from "../../mobile/src/work-orders/store.ts";
import { count, type Device, startSyncHarness } from "./sync-harness.ts";

const SEEDED = 12;
const ACTIONS_PER_PHONE = 40;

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
  role: Role;
  person: string;
  device: Device;
  faults: FaultInjectingTransport;
  queued: string[];
  restarts: number;
}

/**
 * Three phones work on the same work orders with no signal (#155): two
 * Planners plan, schedule, edit and make work orders while a Supervisor
 * moves them back, cancels, closes and reopens. Then they sync through
 * injected 503s, lost replies and restarts. Nothing is lost, every move
 * Hum keeps follows the move table, a clash on a field reaches the
 * Conflict Inbox, a move made from a status that changed is refused and
 * shows as Needs review, an edit after Close or Cancel is a late entry,
 * and every phone ends up with Hum's copy.
 */
test("three phones offline on shared work orders: zero lost, valid history, clashes, refusals and late entries", async (t) => {
  const started = Date.now();
  const h = await startSyncHarness();
  t.after(() => h.close());
  const plannerA = await h.person("Priya Nair");
  const plannerB = await h.person("Omar Haddad");
  const supervisor = await h.person("Sam Kim");
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  const { line, assets } = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [plannerA, "Planner"],
      [plannerB, "Planner"],
      [supervisor, "Supervisor"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const place = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const made: { id: string; location_id: string }[] = [];
    for (const name of ["Drive Motor M-304", "Palletizer PZ-1", "Filler F-2"])
      made.push(
        await createRecord<RecordFields & { location_id: string }>(
          tx,
          "asset",
          { site_id: site.id, name, location_id: place.id },
        ),
      );
    return { line: place, assets: made };
  });

  const phone = async (
    name: string,
    role: Role,
    person: string,
    seed: number,
  ): Promise<Phone> => {
    let faults: FaultInjectingTransport | undefined;
    const device = await h.device(person, name, (http) => {
      faults = new FaultInjectingTransport(http, {}, seed);
      return faults;
    });
    assert.ok(faults);
    return { name, role, person, device, faults, queued: [], restarts: 0 };
  };
  const phones = [
    await phone("planner-a", "Planner", plannerA, 155),
    await phone("planner-b", "Planner", plannerB, 1550),
    await phone("supervisor", "Supervisor", supervisor, 15500),
  ];
  const [a, , sup] = phones as [Phone, Phone, Phone];
  const actor = (p: Phone) => ({ id: p.person, name: p.name, role: p.role });
  const shown = (p: Phone) =>
    workOrdersOf(p.device.store, site.id, actor(p)).orders;
  const lastChange = (p: Phone) => {
    const id = p.device.store.outbox().at(-1)?.change.change_id;
    if (id) p.queued.push(id);
  };

  // Online: a Planner makes the shared work orders and every phone pulls them.
  for (let i = 0; i < SEEDED; i++) {
    const asset = assets[i % assets.length];
    assert.ok(asset);
    const made = createWorkOrder(a.device.store, site.id, {
      asset_id: i % 4 === 3 ? null : asset.id,
      location_id: i % 4 === 3 ? line.id : asset.location_id,
      title: `Shared work ${i + 1}`,
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: 2,
    });
    assert.ok(made.ok);
    lastChange(a);
  }
  for (const p of phones) await p.device.engine.syncUntilDrained();
  for (const p of phones) await p.device.engine.pull();
  for (const p of phones) assert.equal(shown(p).length, SEEDED, p.name);

  // Offline: each phone acts on what it sees, the way its role may.
  for (const p of phones) p.faults.setProfile({ offline: true });
  const tally = { creates: 0, edits: 0, moves: 0 };
  const random = seeded(2026);
  const pick = <T>(items: readonly T[]): T | undefined =>
    items[Math.floor(random() * items.length)];
  for (let step = 0; step < ACTIONS_PER_PHONE; step++)
    for (const p of phones) {
      const may = (action: Action) => can(p.role, action);
      const orders = shown(p);
      const roll = random();
      if (p.role === "Planner" && roll < 0.08) {
        const asset = pick(assets);
        assert.ok(asset);
        assert.ok(
          createWorkOrder(p.device.store, site.id, {
            asset_id: asset.id,
            location_id: asset.location_id,
            title: `${p.name} offline work ${step}`,
            work_type: "inspection",
            sub_type_id: null,
            description: null,
            estimated_hours: null,
          }).ok,
        );
        tally.creates++;
        lastChange(p);
        continue;
      }
      const order = pick(orders.slice(0, SEEDED));
      if (!order) continue;
      if (p.role === "Planner" && roll < 0.45) {
        // Both Planners edit the same few fields: clashes by field (WO rule 19).
        const field = pick(["title", "estimated_hours"] as const);
        assert.ok(
          editWorkOrder(
            p.device.store,
            order.id,
            field === "title"
              ? { title: `${order.title.split(" ·")[0]} · ${p.name} ${step}` }
              : { estimated_hours: 1 + (step % 7) },
          ).ok,
        );
        tally.edits++;
        lastChange(p);
        continue;
      }
      const moves = allowedMoves(order.status, may);
      const move = pick(moves);
      if (!move) continue;
      assert.ok(
        moveWorkOrder(
          p.device.store,
          order.id,
          moveFrom(order.status, move.kind, `${p.name} step ${step}`),
        ).ok,
      );
      tally.moves++;
      lastChange(p);
    }
  const offlineActions = tally.creates + tally.edits + tally.moves;
  assert.equal(
    phones.reduce((sum, p) => sum + p.device.store.pendingCount(), 0),
    offlineActions,
    "every offline action is kept on its phone",
  );

  // Back online, each phone is killed after Hum commits its first upload
  // and before the reply arrives; it restarts with that upload unanswered.
  for (const p of phones) {
    p.faults.setProfile({ offline: false, dropReplyRate: 1 });
    await p.device.engine.push().catch(() => {});
    p.device.restart();
    p.restarts++;
  }
  // Then a hostile network, with more restarts.
  for (const p of phones)
    p.faults.setProfile({ serverErrorRate: 0.15, dropReplyRate: 0.12 });
  let rounds = 0;
  for (
    ;
    rounds < 120 && phones.some((p) => p.device.store.pendingCount() > 0);
    rounds++
  ) {
    for (const p of phones) {
      if (random() < 0.15) {
        p.device.restart();
        p.restarts++;
      }
      await p.device.engine.push().catch(() => {
        p.device.restart();
        p.restarts++;
      });
      await p.device.engine.pull().catch(() => {});
    }
  }
  for (const p of phones)
    p.faults.setProfile({ serverErrorRate: 0, dropReplyRate: 0 });
  for (const p of phones) await p.device.engine.syncUntilDrained();
  for (const p of phones) await p.device.engine.pull();

  // Zero lost: every change each phone made is stored exactly once.
  const stored = await h.pool.query<{ change_id: string; outcome: string }>(
    "SELECT change_id, outcome FROM sync_change WHERE table_name = 'work_order'",
  );
  const byId = new Map(stored.rows.map((r) => [r.change_id, r.outcome]));
  const made = phones.flatMap((p) => p.queued);
  const lost = made.filter((id) => !byId.has(id));
  assert.deepEqual(lost, [], "no change is lost");
  assert.equal(new Set(made).size, made.length);
  const outcomes: Record<string, number> = {};
  for (const id of made) {
    const outcome = byId.get(id) ?? "lost";
    outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
  }

  // Every work order a phone made is on Hum exactly once.
  const total = await count(
    h.pool,
    "SELECT count(*) AS n FROM work_order WHERE site_id = $1",
    [site.id],
  );
  assert.equal(total, SEEDED + tally.creates);

  // Every status Hum kept follows the move table, step by step.
  const orders = await h.pool.query<{ id: string; status: WorkOrderStatus }>(
    "SELECT id, status FROM work_order WHERE site_id = $1",
    [site.id],
  );
  const events = await h.pool.query<{
    work_order_id: string;
    kind: string;
    from_status: WorkOrderStatus | null;
    to_status: WorkOrderStatus;
    reason: string | null;
  }>(
    `SELECT work_order_id, kind, from_status, to_status, reason
     FROM work_order_event WHERE site_id = $1 ORDER BY created_at, id`,
    [site.id],
  );
  const KINDS: WorkOrderMoveKind[] = [
    "plan",
    "schedule",
    "start",
    "complete",
    "close",
    "back",
    "cancel",
    "reopen",
  ];
  let transitions = 0;
  for (const order of orders.rows) {
    const chain = events.rows.filter((e) => e.work_order_id === order.id);
    assert.equal(chain[0]?.kind, "created");
    for (let i = 1; i < chain.length; i++) {
      const was = chain[i - 1]?.to_status;
      const step = chain[i];
      assert.ok(was && step);
      assert.equal(
        step.from_status,
        was,
        "each step starts where the last ended",
      );
      assert.ok(
        KINDS.some((kind) => nextStatus(was, kind)?.to === step.to_status),
        `${was} → ${step.to_status} is in the move table`,
      );
      if (["moved_back", "cancelled", "reopened"].includes(step.kind))
        assert.ok(step.reason, "a move that needs a reason kept it");
      transitions++;
    }
    assert.equal(chain.at(-1)?.to_status, order.status);
  }

  // Clashes reached the Conflict Inbox; refused moves wait on their phone;
  // edits after Close or Cancel are late entries.
  const clashes = await count(
    h.pool,
    `SELECT count(*) AS n FROM sync_conflict
     WHERE site_id = $1 AND table_name = 'work_order' AND route = 'conflict_inbox'`,
    [site.id],
  );
  const late = await h.pool.query<{ late_reason: string }>(
    `SELECT late_reason FROM sync_conflict
     WHERE site_id = $1 AND table_name = 'work_order' AND route = 'review_queue'`,
    [site.id],
  );
  assert.equal(late.rows.length, outcomes.late ?? 0);
  assert.ok(
    late.rows.every(
      (r) => r.late_reason === "closed" || r.late_reason === "cancelled",
    ),
  );
  const refusedOnPhones = phones.reduce(
    (sum, p) =>
      sum +
      p.device.store.notApplied().filter((r) => r.change.table === "work_order")
        .length,
    0,
  );
  assert.equal(
    refusedOnPhones,
    outcomes.refused ?? 0,
    "every refused change shows on its phone as Needs review",
  );
  for (const p of phones)
    for (const w of shown(p))
      if (w.refusal) assert.equal(w.sync, "needs_review", `${p.name} ${w.id}`);

  // Every phone ends up with Hum's copy of every work order.
  const rows = await h.pool.query<{
    id: string;
    status: string;
    version: number;
  }>("SELECT id, status, version FROM work_order WHERE site_id = $1", [
    site.id,
  ]);
  for (const p of phones)
    for (const r of rows.rows) {
      const held = p.device.store.record("work_order", r.id);
      assert.equal(held?.version, r.version, `${p.name} holds ${r.id}`);
      assert.equal(held?.data.status, r.status);
    }

  assert.ok(
    phones.some((p) => p.restarts > 0),
    "phones restarted mid-sync",
  );
  const faults = phones.reduce(
    (sum, p) => ({
      injected_503s: sum.injected_503s + p.faults.stats.injected503s,
      dropped_replies: sum.dropped_replies + p.faults.stats.droppedReplies,
      restarts: sum.restarts + p.restarts,
    }),
    { injected_503s: 0, dropped_replies: 0, restarts: 0 },
  );
  console.log(
    JSON.stringify(
      {
        test: "#155 three phones offline on shared work orders",
        devices: phones.length,
        seeded_online: SEEDED,
        offline_actions: offlineActions,
        offline: tally,
        changes_made: made.length,
        stored_in_sync_change: made.length - lost.length,
        lost: lost.length,
        outcomes,
        clashes_in_conflict_inbox: clashes,
        late_entries: late.rows.length,
        refused_shown_on_phones: refusedOnPhones,
        work_orders_on_hum: total,
        status_steps_checked: transitions,
        faults,
        hostile_rounds: rounds,
        duration_ms: Date.now() - started,
      },
      null,
      2,
    ),
  );
  assert.ok(sup.queued.length > 0);
});
