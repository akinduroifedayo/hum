import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createRecord, type RecordFields, withActor } from "@hum/db";
import {
  type Action,
  allowedMoves,
  can,
  moveFrom,
  nextStatus,
  parseConflictRow,
  type Role,
  type WorkOrderMoveKind,
  type WorkOrderStatus,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { assetsOf } from "../../mobile/src/assets/store.ts";
import { inboxOf } from "../../mobile/src/inbox/model.ts";
import {
  checklistOf,
  recordResult,
} from "../../mobile/src/work-orders/checklist.ts";
import {
  createWorkOrder,
  editWorkOrder,
  eventsOf,
  logTime,
  moveWorkOrder,
  planWorkOrder,
  timeEntriesOf,
  workOrdersOf,
} from "../../mobile/src/work-orders/store.ts";
import { parseConflictsView } from "../../web/src/conflicts-view.ts";
import { reviewQueueOf } from "../../web/src/review-model.ts";
import {
  count,
  type Device,
  noCloseOutRequired,
  startSyncHarness,
} from "./sync-harness.ts";

// Field reliability, all together (#179): three phones go offline on shared
// work orders and between them make 500 changes to the work orders' fields
// and status, their time, their checklists and their photos and recordings.
// The web edits fields the phones also edit, cancels one work order the
// phones keep working on, and one checklist is signed off before the
// phones lose signal. They come back through lost replies, 503s and
// restarts. Nothing is lost, every clash is in the Conflict Inbox, and
// exactly the entries that came too late are in the review queue.

const ACTIONS = 500;
const PART = 64 * 1024;
const MAX_ROUNDS = 150;

type ActionKind =
  | "wo_create"
  | "wo_edit"
  | "wo_plan"
  | "wo_move"
  | "time"
  | "checklist"
  | "photo"
  | "recording";

/** What each kind needs of a role, and how often it is picked. */
const KINDS: Record<ActionKind, { needs: Action; weight: number }> = {
  wo_create: { needs: "planWorkOrders", weight: 4 },
  wo_edit: { needs: "editWorkOrders", weight: 40 },
  wo_plan: { needs: "planWorkOrders", weight: 8 },
  wo_move: { needs: "startAndCompleteWork", weight: 36 },
  time: { needs: "startAndCompleteWork", weight: 10 },
  checklist: { needs: "startAndCompleteWork", weight: 12 },
  photo: { needs: "startAndCompleteWork", weight: 3 },
  recording: { needs: "startAndCompleteWork", weight: 3 },
};
const ALL_KINDS = Object.keys(KINDS) as ActionKind[];
const WO_KINDS: readonly ActionKind[] = [
  "wo_create",
  "wo_edit",
  "wo_plan",
  "wo_move",
];
const ENTRY_KINDS: readonly ActionKind[] = [
  "time",
  "checklist",
  "photo",
  "recording",
];
const TABLE_OF: Record<ActionKind, string> = {
  wo_create: "work_order",
  wo_edit: "work_order",
  wo_plan: "work_order",
  wo_move: "work_order",
  time: "work_order_time",
  checklist: "checklist_result",
  photo: "media",
  recording: "media",
};
const CREATES: readonly ActionKind[] = [
  "wo_create",
  "time",
  "checklist",
  "photo",
  "recording",
];

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function readPart(file: string, offset: number, length: number) {
  const handle = await fs.promises.open(file, "r");
  try {
    const out = new Uint8Array(length);
    const { bytesRead } = await handle.read(out, 0, length, offset);
    return out.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

interface Phone {
  name: string;
  role: Role;
  person: string;
  device: Device;
  faults: FaultInjectingTransport;
  restarts: number;
}

interface Entry {
  phone: Phone;
  kind: ActionKind;
  table: string;
  record_id: string;
  work_order_id: string;
  fields: Record<string, unknown>;
}

/** A field value as text, so "12.00" from Postgres and 12 compare. */
const asText = (value: unknown): string =>
  value === null || value === undefined
    ? "null"
    : typeof value === "number" ||
        (typeof value === "string" && /^\d+(\.\d+)?$/.test(value))
      ? String(Number(value))
      : String(value);

const NEEDS_REASON: readonly WorkOrderMoveKind[] = ["back", "cancel", "reopen"];

interface Step {
  id: string;
  kind: "pass_fail" | "reading" | "note";
}

const frozen = <T>(value: T): T => {
  if (value !== null && typeof value === "object") {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
};

/**
 * Every hand-off from the script to a phone goes through here. What the
 * script sent is captured and frozen before the call, and the phone gets its
 * own deep copy, so nothing the phone does to its arguments can reach what
 * the test expects.
 */
const handOff = <T extends object, R>(
  args: T,
  call: (copy: T) => R,
): { sent: T; made: R } => {
  const sent = frozen(structuredClone(args));
  return { sent, made: call(structuredClone(args)) };
};

test("#179 three phones offline on work orders, time, checklists, photos and recordings: 500 actions, zero lost, every clash shown, every late entry in review", async (t) => {
  const started = Date.now();
  const h = await startSyncHarness();
  const files = fs.mkdtempSync(path.join(os.tmpdir(), "hum-combined-files-"));
  t.after(async () => {
    fs.rmSync(files, { recursive: true, force: true });
    await h.close();
  });
  const plannerA = await h.person("Priya Nair");
  const plannerB = await h.person("Omar Haddad");
  const supervisor = await h.person("Sam Kim");
  const webPlanner = await h.person("Lena Brandt");
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(h.pool, site.id);
  const { assets, shift } = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [plannerA, "Planner"],
      [plannerB, "Planner"],
      [supervisor, "Supervisor"],
      [webPlanner, "Planner"],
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
    const shift = await createRecord(tx, "site_shift", {
      site_id: site.id,
      name: "Every day",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2000-01-01",
    });
    return { assets: made, shift };
  });

  // What each phone's own signal check reports: it marks what it queues
  // while this is true as made offline.
  let noSignal = false;
  const phone = async (
    name: string,
    role: Role,
    person: string,
    seed: number,
  ): Promise<Phone> => {
    let faults: FaultInjectingTransport | undefined;
    const device = await h.device(
      person,
      name,
      (http) => {
        faults = new FaultInjectingTransport(http, {}, seed);
        return faults;
      },
      readPart,
      () => noSignal,
    );
    assert.ok(faults);
    return { name, role, person, device, faults, restarts: 0 };
  };
  // Two Planners, because only a Planner edits a work order's fields and
  // two phones must clash on the same field.
  const phones = [
    await phone("planner-a", "Planner", plannerA, 179),
    await phone("planner-b", "Planner", plannerB, 1790),
    await phone("supervisor", "Supervisor", supervisor, 17900),
  ];
  const [a] = phones as [Phone, Phone, Phone];
  for (const kind of ALL_KINDS)
    assert.ok(
      phones.some((p) => can(p.role, KINDS[kind].needs)),
      `some phone may do ${kind}`,
    );
  const actor = (p: Phone) => ({ id: p.person, name: p.name, role: p.role });
  const shown = (p: Phone) =>
    workOrdersOf(
      p.device.store,
      site.id,
      actor(p),
      assetsOf(p.device.store, site.id),
    ).orders;
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  // Online: Planner A makes the work orders. Moves happen only on the
  // status pool, field edits and plans only on the edit pool (and edits on
  // the work pool), and time, checklists and files only on the work pool,
  // the signed-off one and the one the web cancels. So no phone's move can
  // make another phone's entry late by chance: the late ones are forced.
  const seedSent = new Map<
    string,
    { title: string; hours: unknown; day: string | null }
  >();
  const make = (title: string, i: number) => {
    const asset = assets[i % assets.length];
    assert.ok(asset);
    const { sent, made } = handOff(
      {
        siteId: site.id,
        input: {
          asset_id: asset.id,
          location_id: asset.location_id,
          title,
          work_type: "corrective",
          sub_type_id: null,
          description: null,
          estimated_hours: 2,
          urgency: "normal",
        } as const,
      },
      (c) => createWorkOrder(a.device.store, c.siteId, c.input),
    );
    assert.ok(made.ok);
    seedSent.set(made.id, {
      title: sent.input.title,
      hours: sent.input.estimated_hours,
      day: null,
    });
    return made.id;
  };
  const statusPool = Array.from({ length: 10 }, (_, i) =>
    make(`Status work ${i + 1}`, i),
  );
  const editPool = Array.from({ length: 8 }, (_, i) =>
    make(`Edit work ${i + 1}`, i),
  );
  const workPool = Array.from({ length: 4 }, (_, i) =>
    make(`Field work ${i + 1}`, i),
  );
  const cancelledOrder = make("Duplicate inspection", 1);
  for (const id of [...statusPool, ...editPool]) {
    const { sent, made } = handOff(
      { id, plan: { scheduled_day: day(0), scheduled_shift_id: shift.id } },
      (c) => planWorkOrder(a.device.store, c.id, c.plan),
    );
    assert.ok(made.ok);
    const seed = seedSent.get(sent.id);
    assert.ok(seed);
    seed.day = sent.plan.scheduled_day;
  }
  await a.device.engine.syncUntilDrained();
  assert.equal(a.device.store.pendingCount(), 0);
  // A checklist is signed off by someone on the work (WO rule 22), so the
  // one signed off before the phones go offline is assigned to all three.
  const signedOrder = await withActor(h.pool, plannerA, async (tx) => {
    const asset = assets[0];
    assert.ok(asset);
    return (
      await createRecord(tx, "work_order", {
        site_id: site.id,
        asset_id: asset.id,
        location_id: asset.location_id,
        title: "Signed-off inspection",
        work_type: "inspection",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date().toISOString(),
        finish_by: new Date(Date.now() + 4 * 3_600_000).toISOString(),
        lead_id: plannerA,
        assignee_ids: JSON.stringify([plannerB, supervisor]),
      })
    ).id;
  });
  const entryOrders = [...workPool, signedOrder, cancelledOrder];
  const steps = new Map<string, Step[]>();
  await withActor(h.pool, plannerA, async (tx) => {
    for (const order of entryOrders) {
      const list: Step[] = [];
      for (const [position, kind] of (
        [
          "pass_fail",
          "reading",
          "note",
          "pass_fail",
          "reading",
          "note",
        ] as const
      ).entries())
        list.push({
          id: (
            await createRecord(tx, "checklist_step", {
              site_id: site.id,
              work_order_id: order,
              position: position + 1,
              kind,
              title: `Step ${position + 1}`,
              required: kind !== "note",
            })
          ).id,
          kind,
        });
      steps.set(order, list);
    }
  });
  await a.device.engine.pull();

  const random = seeded(2026179);
  const pick = <T>(items: readonly T[]): T | undefined =>
    items[Math.floor(random() * items.length)];
  const resultFields = (
    p: Phone,
    step: Step,
  ): Record<string, string | number> =>
    step.kind === "pass_fail"
      ? { outcome: random() < 0.8 ? "pass" : "fail" }
      : step.kind === "reading"
        ? { reading: Math.round(random() * 150) / 10 }
        : { note: `${p.name} looked` };

  // Planner A records the required steps of one checklist while the phones
  // have signal; it is signed off on the web once they've lost it, so the
  // optional steps they still record on it reach Hum late.
  await a.device.engine.pull();
  const onTime: string[] = [];
  const signedOnA = shown(a).find((w) => w.id === signedOrder);
  assert.ok(signedOnA);
  for (const step of steps.get(signedOrder) ?? [])
    if (step.kind !== "note") {
      const { made } = handOff(
        {
          order: signedOnA,
          step,
          result: resultFields(a, step),
          now: new Date().toISOString(),
        },
        (c) => recordResult(a.device.store, c.order, c.step, c.result, c.now),
      );
      assert.ok(made.ok);
      onTime.push(made.id);
    }
  await a.device.engine.syncUntilDrained();
  for (const p of phones) await p.device.engine.pull();
  const seeded_ = [...statusPool, ...editPool, ...entryOrders];
  for (const p of phones) {
    const ids = new Set(shown(p).map((w) => w.id));
    for (const id of seeded_) assert.ok(ids.has(id), `${p.name} holds ${id}`);
  }

  // No signal on any phone.
  for (const p of phones) p.faults.setProfile({ offline: true });
  noSignal = true;
  const eventsBefore = new Map(
    (
      await h.pool.query<{ work_order_id: string; n: string }>(
        `SELECT work_order_id, count(*) AS n FROM work_order_event
         WHERE work_order_id = ANY($1) GROUP BY work_order_id`,
        [statusPool],
      )
    ).rows.map((r) => [r.work_order_id, Number(r.n)]),
  );
  // What every phone last pulled: the start of the expected state.
  const pulled = new Map(
    (
      await h.pool.query<{
        id: string;
        status: WorkOrderStatus;
        title: string;
        estimated_hours: string | null;
        scheduled_day: string | null;
      }>(
        `SELECT id, status, title, estimated_hours::text,
                scheduled_day::text FROM work_order WHERE id = ANY($1)`,
        [seeded_],
      )
    ).rows.map((r) => [r.id, r]),
  );
  assert.equal(pulled.size, seeded_.length);
  // The seed Planner A made online is what Hum holds, before any phone or
  // the web touches it.
  for (const [id, seed] of seedSent) {
    const row = pulled.get(id);
    assert.ok(row, `seed ${id}`);
    assert.equal(row.title, seed.title, `seed ${id} title`);
    assert.equal(
      asText(row.estimated_hours),
      asText(seed.hours),
      `seed ${id} hours`,
    );
    assert.equal(asText(row.scheduled_day), asText(seed.day), `seed ${id} day`);
  }

  // Meanwhile on the web: a Planner edits fields the phones will also edit,
  // and cancels a work order the phones keep logging work on.
  const webToken = (await h.signIn(webPlanner)).token;
  const web = (method: string, url: string, body: unknown) =>
    h.app.request(`http://hum.test${url}`, {
      method,
      headers: { ...h.bearer(webToken), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const webEdited = editPool.slice(0, 3);
  for (const id of webEdited) {
    const res = await web("PATCH", `/api/work-orders/${id}`, {
      estimated_hours: 9,
    });
    assert.equal(res.status, 200, await res.text());
  }
  const cancelled = await web(
    "POST",
    `/api/work-orders/${cancelledOrder}/cancel`,
    { from: "approved", reason: "Duplicate of another job" },
  );
  assert.equal(cancelled.status, 200, await cancelled.text());
  const signOff = await h.app.request(
    `http://hum.test/api/work-orders/${signedOrder}/checklist/sign-off`,
    {
      method: "POST",
      headers: {
        ...h.bearer((await h.signIn(plannerA)).token),
        "content-type": "application/json",
      },
      body: JSON.stringify({ id: randomUUID() }),
    },
  );
  assert.equal(signOff.status, 201, await signOff.text());

  // The ledger: every queued change, whose it is and what it touched.
  const ledger = new Map<string, Entry>();
  let fileNo = 0;
  let bytes = 0;
  let parts = 0;
  const queued = (
    p: Phone,
    kind: ActionKind,
    recordId: string,
    workOrderId: string,
    expected: Record<string, unknown>,
    changeId?: string,
  ): string => {
    const last = p.device.store.outbox().at(-1)?.change;
    assert.ok(last, `${p.name} queued ${kind}`);
    assert.equal(last.table, TABLE_OF[kind]);
    assert.equal(last.record_id, recordId);
    const id = changeId ?? last.change_id;
    assert.equal(id, last.change_id);
    assert.equal(ledger.has(id), false, "each change is queued once");
    // The whole payload, built from what the script sent (see handOff):
    // no field the phone queues goes uncompared, and none is missing.
    assert.deepEqual(last.fields, expected, `${kind} ${id} payload`);
    ledger.set(id, {
      phone: p,
      kind,
      table: TABLE_OF[kind],
      record_id: recordId,
      work_order_id: workOrderId,
      fields: expected,
    });
    return id;
  };
  const orderOf = (p: Phone, id: string) => shown(p).find((w) => w.id === id);

  /** Does one action of `kind` on `p`; null when it doesn't fit the moment. */
  const perform = (
    kind: ActionKind,
    p: Phone,
    target?: string,
    value?: { field: "title" | "estimated_hours"; tag: string },
  ): string | null => {
    const n = ledger.size;
    switch (kind) {
      case "wo_create": {
        const asset = pick(assets);
        assert.ok(asset);
        const input = {
          asset_id: asset.id,
          location_id: asset.location_id,
          title: `${p.name} offline work ${n}`,
          work_type: "inspection",
          sub_type_id: null,
          description: null,
          estimated_hours: null,
          urgency: "high",
        } as const;
        const { sent, made } = handOff({ siteId: site.id, input }, (c) =>
          createWorkOrder(p.device.store, c.siteId, c.input),
        );
        assert.ok(made.ok);
        // "Created directly by a Planner, starts at Approved" (specs/hum-v1.md,
        // Status moves).
        return queued(p, kind, made.id, made.id, {
          ...sent.input,
          status: "approved",
        });
      }
      case "wo_edit": {
        const id = target ?? pick([...editPool, ...workPool]);
        assert.ok(id);
        const order = orderOf(p, id);
        assert.ok(order);
        const field =
          value?.field ?? pick(["title", "estimated_hours"] as const);
        const tag = value?.tag ?? `${n}`;
        // Each phone writes from its own range, never the seed's 2 or the
        // web's 9, so two authors never send the same value (checked below).
        const edit =
          field === "title"
            ? { title: `${order.title.split(" ·")[0]} · ${p.name} ${tag}` }
            : { estimated_hours: 11 + phones.indexOf(p) * 10 + (n % 5) };
        const { sent, made } = handOff({ id, edit }, (c) =>
          editWorkOrder(p.device.store, c.id, c.edit),
        );
        assert.ok(made.ok);
        return queued(p, kind, sent.id, sent.id, sent.edit);
      }
      case "wo_plan": {
        const id = pick(editPool);
        assert.ok(id);
        const plan = {
          scheduled_day: day(
            1 + phones.indexOf(p) * 10 + Math.floor(random() * 10),
          ),
        };
        const { sent, made } = handOff({ id, plan }, (c) =>
          planWorkOrder(p.device.store, c.id, c.plan),
        );
        if (!made.ok) return null;
        return queued(p, kind, sent.id, sent.id, sent.plan);
      }
      case "wo_move": {
        // Cancelled is the end of the line, so a cancel is picked rarely or
        // the status pool would soon hold nothing left to move.
        const movesOf = (status: WorkOrderStatus) =>
          allowedMoves(status, (action) => can(p.role, action));
        const id = pick(
          statusPool.filter(
            (w) => movesOf(orderOf(p, w)?.status ?? "cancelled").length > 0,
          ),
        );
        if (!id) return null;
        const order = orderOf(p, id);
        assert.ok(order);
        const moves = movesOf(order.status);
        const onward = moves.filter((m) => m.kind !== "cancel");
        const move =
          onward.length > 0 && random() >= 0.03 ? pick(onward) : pick(moves);
        if (!move) return null;
        const before = p.device.store.pendingCount();
        const reason = `${p.name} step ${n}`;
        const command = moveFrom(order.status, move.kind, reason);
        const { sent, made } = handOff({ id, command }, (c) =>
          moveWorkOrder(p.device.store, c.id, c.command),
        );
        if (!made.ok) {
          assert.equal(p.device.store.pendingCount(), before);
          return null;
        }
        // What the operator chose, not what moveFrom made of it: back,
        // cancel and reopen carry the reason they typed (parseWorkOrderMove).
        return queued(p, kind, sent.id, sent.id, {
          kind: move.kind,
          from: order.status,
          ...(NEEDS_REASON.includes(move.kind) ? { reason } : {}),
        });
      }
      case "time": {
        const id = target ?? pick(entryOrders);
        assert.ok(id);
        const start = Date.now() - (2 * 3_600_000 + n * 60_000);
        const span = {
          started_at: new Date(start).toISOString(),
          ended_at: new Date(
            start + (10 + Math.floor(random() * 50)) * 60_000,
          ).toISOString(),
        };
        const { sent, made } = handOff(
          {
            order: { id, site_id: site.id },
            person: p.person,
            entry: { kind: "manual", ...span } as const,
          },
          (c) => logTime(p.device.store, c.order, c.person, c.entry),
        );
        assert.ok(made.ok);
        return queued(p, kind, made.id, sent.order.id, {
          work_order_id: sent.order.id,
          person_id: sent.person,
          ...sent.entry,
        });
      }
      case "checklist": {
        // A step the phone shows without a result: recording one again would
        // take back the earlier unsent result instead of adding one.
        const open = (id: string) => {
          const order = orderOf(p, id);
          if (!order) return [];
          const rows = checklistOf(
            p.device.store,
            order,
          ).state.sections.flatMap((section) => section.steps);
          return (steps.get(id) ?? []).filter((step) =>
            rows.some((row) => row.step.id === step.id && !row.counted),
          );
        };
        const id = target ?? pick(entryOrders.filter((w) => open(w).length));
        if (!id) return null;
        const order = orderOf(p, id);
        const step = pick(open(id));
        assert.ok(order && step);
        const { sent, made } = handOff(
          {
            id,
            order,
            step,
            result: resultFields(p, step),
            now: new Date().toISOString(),
          },
          (c) => recordResult(p.device.store, c.order, c.step, c.result, c.now),
        );
        assert.ok(made.ok, `${p.name} records on ${id}`);
        return queued(p, kind, made.id, sent.id, {
          work_order_id: sent.id,
          step_id: sent.step.id,
          recorded_at: sent.now,
          ...sent.result,
        });
      }
      case "photo":
      case "recording": {
        const id = target ?? pick(entryOrders);
        assert.ok(id);
        const recording = kind === "recording";
        const size = 1 + Math.floor(random() * PART * 2);
        const content = new Uint8Array(size).map(() =>
          Math.floor(random() * 256),
        );
        const file = path.join(files, `${p.name}-${fileNo++}`);
        fs.writeFileSync(file, content);
        const hashes: Uint8Array[] = [];
        for (let at = 0; at < size; at += PART)
          hashes.push(sha256(content.subarray(at, at + PART)));
        const sent = {
          kind: recording ? ("recording" as const) : ("photo" as const),
          mime_type: recording ? "audio/mp4" : "image/jpeg",
          byte_size: size,
          part_size: PART,
          part_count: hashes.length,
          duration_ms: recording ? 1000 + Math.floor(random() * 60_000) : null,
          digest: mediaDigest(hashes),
        };
        const handed = handOff(
          {
            siteId: site.id,
            recordTable: "work_order",
            recordId: id,
            path: file,
            fields: sent,
          } as const,
          (c) => p.device.store.attachMedia(c),
        );
        const { made } = handed;
        bytes += size;
        parts += hashes.length;
        return queued(
          p,
          kind,
          made.media_id,
          handed.sent.recordId,
          { ...handed.sent.fields, work_order_id: handed.sent.recordId },
          made.change_id,
        );
      }
    }
  };

  // Forced first, through the same `perform`: both Planners edit title and
  // hours on the three work orders whose hours the web edited;
  // every phone logs time, a result and a file on the cancelled work order
  // and records a result on the signed-off one.
  const [pa, pb, ps] = phones as [Phone, Phone, Phone];
  const forcedEdits: Array<{ change: string; record: string; field: string }> =
    [];
  for (const id of webEdited)
    for (const p of [pa, pb])
      for (const field of ["title", "estimated_hours"] as const) {
        const change = perform("wo_edit", p, id, { field, tag: "forced" });
        assert.ok(change);
        forcedEdits.push({ change, record: id, field });
      }
  const forced: Array<[ActionKind, Phone, string]> = [];
  for (const p of phones)
    forced.push(
      ["time", p, cancelledOrder],
      ["checklist", p, cancelledOrder],
      [p === ps ? "recording" : "photo", p, cancelledOrder],
      ["checklist", p, signedOrder],
    );
  for (const [kind, p, target] of forced)
    assert.ok(perform(kind, p, target), `forced ${kind} on ${p.name}`);

  // Then the weighted mix, round the phones, each only what its role may do.
  const choose = (p: Phone): ActionKind => {
    const mine = ALL_KINDS.filter((k) => can(p.role, KINDS[k].needs));
    const total = mine.reduce((s, k) => s + KINDS[k].weight, 0);
    let roll = random() * total;
    for (const k of mine) {
      roll -= KINDS[k].weight;
      if (roll < 0) return k;
    }
    return mine.at(-1) as ActionKind;
  };
  let skipped = 0;
  for (let turn = 0; ledger.size < ACTIONS; turn++) {
    const p = phones[turn % phones.length] as Phone;
    let done: string | null = null;
    for (let tries = 0; tries < 20 && done === null; tries++) {
      done = perform(choose(p), p);
      if (done === null) skipped++;
    }
    assert.ok(done, `${p.name} found something to do`);
  }

  const entries = [...ledger.entries()];
  const byKind = (kinds: readonly ActionKind[]) =>
    entries.filter(([, e]) => kinds.includes(e.kind));
  const perKind = Object.fromEntries(
    ALL_KINDS.map((k) => [k, byKind([k]).length]),
  ) as Record<ActionKind, number>;
  assert.equal(ledger.size, ACTIONS, "exactly 500 offline actions");
  assert.ok(
    byKind(WO_KINDS).length > ACTIONS / 2,
    `work order actions lead: ${JSON.stringify(perKind)}`,
  );
  for (const k of WO_KINDS) assert.ok(perKind[k] > 0, k);
  assert.ok(perKind.time >= 40, `${perKind.time} time entries`);
  assert.ok(perKind.checklist >= 60, `${perKind.checklist} results`);
  assert.ok(perKind.photo + perKind.recording >= 20, "files");
  assert.ok(
    perKind.photo >= 5 && perKind.recording >= 5,
    "photos and recordings",
  );
  for (const p of phones)
    assert.ok(
      entries.some(([, e]) => e.phone === p),
      `${p.name} took part`,
    );
  assert.equal(
    phones.reduce((sum, p) => sum + p.device.store.pendingCount(), 0),
    ACTIONS,
    "every offline action is kept on its phone",
  );
  // The script never has two authors (the seed and the web included) put
  // the same value in one field, so a stale edit always differs from what
  // Hum holds: whether it clashes is settled by who wrote first.
  const authorsOf = new Map<string, string>();
  const claim = (key: string, value: unknown, author: string) => {
    const k = `${key} ${asText(value)}`;
    const had = authorsOf.get(k);
    assert.ok(!had || had === author, `${k}: ${had} and ${author}`);
    authorsOf.set(k, author);
  };
  for (const [id, r] of pulled) {
    claim(`${id} title`, r.title, "seed");
    claim(`${id} estimated_hours`, r.estimated_hours, "seed");
    claim(`${id} scheduled_day`, r.scheduled_day, "seed");
  }
  for (const id of webEdited) claim(`${id} estimated_hours`, 9, "web");
  for (const [, e] of byKind(["wo_edit", "wo_plan"]))
    for (const [field, value] of Object.entries(e.fields))
      claim(`${e.record_id} ${field}`, value, e.phone.person);

  // Signal comes back, badly: every first reply lost, then 503s, lost
  // replies, cut-off parts and restarts.
  for (const p of phones) {
    p.faults.setProfile({ offline: false, dropReplyRate: 1 });
    noSignal = false;
    await p.device.engine.push().catch(() => {});
    p.device.restart();
    p.restarts++;
  }
  for (const p of phones)
    p.faults.setProfile({ serverErrorRate: 0.15, dropReplyRate: 0.12 });
  const left = () =>
    phones.reduce(
      (n, p) =>
        n + p.device.store.pendingCount() + p.device.store.mediaInFlight(),
      0,
    );
  let rounds = 0;
  for (; rounds < MAX_ROUNDS && left() > 0; rounds++)
    for (const p of phones) {
      if (random() < 0.15) {
        p.device.restart();
        p.restarts++;
      }
      const { engine } = p.device;
      const pushed = await engine.push().catch(() => {
        p.device.restart();
        p.restarts++;
        return false;
      });
      if (pushed) await p.device.engine.uploadMedia().catch(() => false);
      await p.device.engine.pull().catch(() => {});
    }
  for (const p of phones)
    p.faults.setProfile({ serverErrorRate: 0, dropReplyRate: 0 });
  for (const p of phones) await p.device.engine.syncUntilDrained();
  for (const p of phones) await p.device.engine.pull();
  for (const p of phones) {
    assert.equal(p.device.store.pendingCount(), 0, `${p.name} drained`);
    assert.equal(p.device.store.mediaInFlight(), 0, `${p.name} uploaded`);
  }

  // 1. Zero lost: every change is in Hum's log once, as its phone sent it.
  const ids = [...ledger.keys()];
  const stored = await h.pool.query<{
    change_id: string;
    outcome: string;
    table_name: string;
    record_id: string;
    person_id: string;
    fields: Record<string, unknown>;
    sync_seq: string;
    made_offline: boolean | null;
    reason: string | null;
    payload_table: string;
    payload_record: string;
    payload_op: string;
  }>(
    `SELECT change_id, outcome, table_name, record_id, person_id,
            payload->'fields' AS fields, sync_seq,
            payload->>'table' AS payload_table,
            payload->>'record_id' AS payload_record,
            payload->>'op' AS payload_op,
            (payload->>'made_offline')::boolean AS made_offline,
            concat_ws(' ', response->>'reason', response->>'detail') AS reason
     FROM sync_change WHERE change_id = ANY($1)`,
    [ids],
  );
  const answered = new Map(stored.rows.map((r) => [r.change_id, r.outcome]));
  const lost = ids.filter((id) => !answered.has(id));
  assert.deepEqual(lost, [], "no change is lost");
  for (const row of stored.rows) {
    const e = ledger.get(row.change_id);
    assert.ok(e);
    assert.equal(row.table_name, e.table, row.change_id);
    assert.equal(row.record_id, e.record_id, row.change_id);
    assert.equal(row.person_id, e.phone.person, row.change_id);
    assert.deepEqual(row.fields, e.fields, `${row.change_id} as sent`);
    // What Hum replays on Accept, as sent.
    assert.equal(row.payload_table, e.table, `${row.change_id} payload table`);
    assert.equal(
      row.payload_record,
      e.record_id,
      `${row.change_id} payload record`,
    );
    assert.equal(
      row.payload_op,
      CREATES.includes(e.kind)
        ? "create"
        : e.kind === "wo_move"
          ? "command"
          : "update",
      `${row.change_id} payload op`,
    );
    assert.equal(row.made_offline, true, `${row.change_id} made offline`);
  }
  // The expected outcome of every change, worked out from the script and
  // what the phones last pulled. The one thing taken from Hum is the order
  // it took the changes in (sync_seq); what it answered is only compared.
  // - A new work order applies.
  // - Time, results and files are only ever added: late on the work order
  //   the web cancelled and for results on the checklist it signed off,
  //   applied everywhere else.
  // - An edit or plan (each sends one field) clashes when another author
  //   wrote that field since the phones pulled, else applies. A phone's own
  //   earlier write doesn't count: its later edits carry the new version.
  // - A move whose from-status is no longer the work order's is refused.
  //   So is a move to Scheduled once Scheduled -> Planned has taken its
  //   day and shift off (WO rule 7, #144): the status pool is never
  //   planned again. Every other move applies.
  const lateBy = (e: Entry) =>
    (ENTRY_KINDS.includes(e.kind) && e.work_order_id === cancelledOrder) ||
    (e.kind === "checklist" && e.work_order_id === signedOrder);
  // Fields of the work orders only edits and plans touch (moves, which can
  // clear a schedule, stay on the status pool).
  const held_ = new Map<string, { value: unknown; by: string }>();
  for (const id of [...editPool, ...workPool]) {
    const r = pulled.get(id);
    assert.ok(r, id);
    held_.set(`${id} title`, { value: r.title, by: "seed" });
    held_.set(`${id} estimated_hours`, {
      value: r.estimated_hours,
      by: "seed",
    });
    held_.set(`${id} scheduled_day`, { value: r.scheduled_day, by: "seed" });
  }
  // The seed is what the phones pulled; the web wrote after that.
  for (const id of webEdited)
    held_.set(`${id} estimated_hours`, { value: 9, by: "web" });
  const statusOf = new Map([...pulled].map(([id, r]) => [id, r.status]));
  const dayOf = new Map([...pulled].map(([id, r]) => [id, r.scheduled_day]));
  const outcomeOf = new Map<string, string>();
  /** For each change that should clash: the value Hum held then. */
  const heldAtClash = new Map<string, unknown>();
  const wrong: string[] = [];
  for (const row of [...stored.rows].sort(
    (x, y) => Number(x.sync_seq) - Number(y.sync_seq),
  )) {
    const e = ledger.get(row.change_id);
    assert.ok(e);
    let expected: string;
    if (e.kind === "wo_create") expected = "applied";
    else if (ENTRY_KINDS.includes(e.kind))
      expected = lateBy(e) ? "late" : "applied";
    else if (e.kind === "wo_edit" || e.kind === "wo_plan") {
      const [field, value] = Object.entries(e.fields)[0] ?? [];
      assert.equal(
        Object.keys(e.fields).length,
        1,
        `${row.change_id} one field`,
      );
      const k = `${e.record_id} ${field}`;
      const now = held_.get(k);
      assert.ok(now, k);
      const stale = now.by !== "seed" && now.by !== e.phone.person;
      expected = stale ? "conflict" : "applied";
      if (stale) heldAtClash.set(row.change_id, now.value);
      else held_.set(k, { value, by: e.phone.person });
    } else {
      const from = e.fields.from as WorkOrderStatus;
      const kind = e.fields.kind as WorkOrderMoveKind;
      const to = nextStatus(from, kind)?.to;
      assert.ok(to, `${row.change_id} is a move`);
      if (statusOf.get(e.record_id) !== from) expected = "refused";
      else if (to === "scheduled" && dayOf.get(e.record_id) === null)
        expected = "refused";
      else {
        expected = "applied";
        statusOf.set(e.record_id, to);
        if (from === "scheduled" && to === "planned")
          dayOf.set(e.record_id, null);
      }
    }
    outcomeOf.set(row.change_id, expected);
    if (row.outcome !== expected)
      wrong.push(
        `${e.kind} ${row.change_id} ${JSON.stringify(e.fields)}: ${row.outcome} ${row.reason ?? ""}, not ${expected}`,
      );
  }
  assert.deepEqual(wrong, [], "Hum answered every change as the script says");
  const outcomes: Record<string, number> = {};
  for (const id of ids) {
    const o = outcomeOf.get(id) ?? "lost";
    outcomes[o] = (outcomes[o] ?? 0) + 1;
  }
  const idsWith = (outcome: string) =>
    ids.filter((id) => outcomeOf.get(id) === outcome);

  const reviewRows = await h.pool.query<{
    id: string;
    change_id: string;
    record_id: string;
    table_name: string;
    late_reason: string;
    client_person_id: string;
  }>(
    `SELECT id, change_id, record_id, table_name, late_reason, client_person_id
     FROM sync_conflict WHERE site_id = $1 AND route = 'review_queue'`,
    [site.id],
  );
  const held = async (table: string, recordIds: string[]) =>
    new Set(
      (
        await h.pool.query<{ id: string }>(
          `SELECT id FROM ${table} WHERE id = ANY($1)`,
          [recordIds],
        )
      ).rows.map((r) => r.id),
    );
  const placed: Record<string, number> = {};
  for (const kind of CREATES) {
    const mine = byKind([kind]);
    const inTable = await held(
      TABLE_OF[kind],
      mine.map(([, e]) => e.record_id),
    );
    for (const [id, e] of mine) {
      const outcome = outcomeOf.get(id);
      const waiting = reviewRows.rows.filter(
        (r) => r.record_id === e.record_id,
      );
      const filed = inTable.has(e.record_id);
      const refused = outcome === "refused";
      assert.equal(
        Number(filed) + Number(waiting.length > 0) + Number(refused),
        1,
        `${kind} ${e.record_id} lands exactly once (${outcome}, filed ${filed}, waiting ${waiting.length})`,
      );
      assert.ok(waiting.length <= 1, "waits once");
      assert.equal(filed, outcome === "applied" || outcome === "merged");
      assert.equal(waiting.length > 0, outcome === "late");
      const where = filed ? "filed" : waiting.length ? "review" : "refused";
      placed[where] = (placed[where] ?? 0) + 1;
    }
  }
  // What Hum filed holds the values the phone sent.
  // Strict: a number may come back as numeric text and a time as a Date or
  // in another zone, nothing else (no arrays or objects that print alike).
  const same = (held: unknown, sent: unknown) =>
    typeof sent === "number"
      ? (typeof held === "number" ||
          (typeof held === "string" && /^-?\d+(\.\d+)?$/.test(held))) &&
        Number(held) === sent
      : typeof sent === "string" && /^\d{4}-\d{2}-\d{2}T/.test(sent)
        ? held instanceof Date
          ? held.getTime() === Date.parse(sent)
          : typeof held === "string" && Date.parse(held) === Date.parse(sent)
        : JSON.stringify(held) === JSON.stringify(sent);
  for (const kind of CREATES) {
    const filed = byKind([kind]).filter(([id]) =>
      ["applied", "merged"].includes(outcomeOf.get(id) ?? ""),
    );
    const rows = new Map(
      (
        await h.pool.query<Record<string, unknown> & { id: string }>(
          `SELECT * FROM ${TABLE_OF[kind]} WHERE id = ANY($1)`,
          [filed.map(([, e]) => e.record_id)],
        )
      ).rows.map((row) => [row.id, row]),
    );
    for (const [id, e] of filed) {
      const row = rows.get(e.record_id);
      assert.ok(row, `${kind} ${id} filed`);
      for (const [field, value] of Object.entries(e.fields))
        assert.ok(
          field in row && same(row[field], value),
          `${kind} ${id} keeps ${field}`,
        );
      assert.equal(row.created_by, e.phone.person, `${kind} ${id} author`);
      for (const gone of ["deleted_at", "purged_at"])
        if (gone in row) assert.equal(row[gone], null, `${kind} ${id} ${gone}`);
    }
  }
  // Every field the script touched holds the last value the model says
  // applied: the seed's or the web's when every phone edit of it clashed.
  const fieldsSeen = new Set<string>();
  for (const [k, { value, by }] of held_) {
    const [id, field] = k.split(" ");
    assert.ok(id && field && /^[a-z_]+$/.test(field), k);
    if (by !== "seed" && by !== "web") fieldsSeen.add(field);
    const v = (
      await h.pool.query<{ v: string | null }>(
        `SELECT ${field}::text AS v FROM work_order WHERE id = $1`,
        [id],
      )
    ).rows[0]?.v;
    assert.equal(asText(v), asText(value), `${k} (last written by ${by})`);
  }
  for (const field of ["title", "estimated_hours", "scheduled_day"])
    assert.ok(fieldsSeen.has(field), `${field} edits checked`);
  // Every work order the phones moved is where the model's moves left it.
  for (const id of statusPool) {
    const status = (
      await h.pool.query<{ status: string }>(
        "SELECT status FROM work_order WHERE id = $1",
        [id],
      )
    ).rows[0]?.status;
    assert.equal(status, statusOf.get(id), `${id} status`);
    const held = (
      await h.pool.query<{ v: string | null }>(
        "SELECT scheduled_day::text AS v FROM work_order WHERE id = $1",
        [id],
      )
    ).rows[0]?.v;
    assert.equal(asText(held), asText(dayOf.get(id)), `${id} day`);
    // Nothing edits these fields here, so a move must leave them as seeded.
    const kept = (
      await h.pool.query<{ title: string; estimated_hours: string | null }>(
        "SELECT title, estimated_hours::text FROM work_order WHERE id = $1",
        [id],
      )
    ).rows[0];
    const seed = seedSent.get(id);
    assert.ok(kept && seed, id);
    assert.equal(kept.title, seed.title, `${id} title kept through moves`);
    assert.equal(
      asText(kept.estimated_hours),
      asText(seed.hours),
      `${id} hours kept`,
    );
  }

  // Every move Hum applied is a step in its work order's history, in the
  // order Hum took them, and nothing else moved those work orders.
  let movesChecked = 0;
  for (const id of statusPool) {
    const applied = stored.rows
      .filter(
        (r) =>
          r.record_id === id &&
          ledger.get(r.change_id)?.kind === "wo_move" &&
          outcomeOf.get(r.change_id) === "applied",
      )
      .sort((x, y) => Number(x.sync_seq) - Number(y.sync_seq))
      .map((r) => {
        const sent = ledger.get(r.change_id)?.fields ?? {};
        const from = sent.from as WorkOrderStatus;
        const kind = sent.kind as WorkOrderMoveKind;
        return `${from}>${nextStatus(from, kind)?.to} ${sent.reason ?? null}`;
      });
    const steps = (
      await h.pool.query<{
        from_status: string;
        to_status: string;
        reason: string | null;
      }>(
        `SELECT from_status, to_status, reason FROM work_order_event
         WHERE work_order_id = $1 ORDER BY created_at, id`,
        [id],
      )
    ).rows
      .slice(eventsBefore.get(id) ?? 0)
      .map((e) => `${e.from_status}>${e.to_status} ${e.reason}`);
    assert.deepEqual(steps, applied, `${id} moved as Hum applied`);
    movesChecked += applied.length;
  }
  assert.ok(movesChecked > 0, "applied moves checked");

  // Nothing more than was sent: no row Hum made up or wrote twice.
  const filedOf = (kind: ActionKind) =>
    byKind([kind]).filter(([id]) => outcomeOf.get(id) === "applied").length;
  assert.equal(
    await count(
      h.pool,
      "SELECT count(*) AS n FROM work_order WHERE site_id = $1",
      [site.id],
    ),
    seeded_.length + filedOf("wo_create"),
  );
  assert.equal(
    await count(
      h.pool,
      "SELECT count(*) AS n FROM work_order_time WHERE site_id = $1",
      [site.id],
    ),
    filedOf("time"),
  );
  assert.equal(
    await count(
      h.pool,
      "SELECT count(*) AS n FROM checklist_result WHERE site_id = $1",
      [site.id],
    ),
    filedOf("checklist") + onTime.length,
  );

  // Every file Hum filed it holds once, whole and verified; every file that
  // came late has no media row yet (it waits for acceptance, WO rule 18),
  // and its phone keeps the file and shows it as Needs review.
  const media = await h.pool.query<{
    id: string;
    verified: boolean;
    parts: string;
    part_count: number;
  }>(
    `SELECT m.id, m.verified_at IS NOT NULL AS verified, m.part_count,
            (SELECT count(*) FROM media_part p WHERE p.media_id = m.id AND p.data IS NOT NULL) AS parts
     FROM media m WHERE m.site_id = $1 ORDER BY m.id`,
    [site.id],
  );
  const files_ = byKind(["photo", "recording"]);
  const filedFiles = files_.filter(([id]) => outcomeOf.get(id) === "applied");
  const lateFiles = files_.filter(([id]) => outcomeOf.get(id) === "late");
  assert.equal(filedFiles.length + lateFiles.length, files_.length);
  assert.deepEqual(
    media.rows.map((r) => r.id),
    filedFiles.map(([, e]) => e.record_id).sort(),
  );
  for (const row of media.rows) {
    assert.ok(row.verified, `${row.id} verified`);
    assert.equal(Number(row.parts), row.part_count, `${row.id} whole`);
  }
  // Filed bytes are the bytes the phone was given.
  for (const [, e] of filedFiles) {
    const parts = await h.pool.query<{ data: Buffer; part_index: number }>(
      `SELECT data, part_index FROM media_part
       WHERE media_id = $1 AND data IS NOT NULL ORDER BY part_index`,
      [e.record_id],
    );
    assert.deepEqual(
      parts.rows.map((r) => r.part_index),
      parts.rows.map((_, i) => i),
      `${e.record_id} parts where a download reads them`,
    );
    const bytes = Buffer.concat(parts.rows.map((r) => r.data));
    const hashes: Uint8Array[] = [];
    for (let at = 0; at < bytes.length; at += PART)
      hashes.push(sha256(bytes.subarray(at, at + PART)));
    assert.equal(bytes.length, e.fields.byte_size, `${e.record_id} bytes`);
    assert.equal(
      mediaDigest(hashes),
      e.fields.digest,
      `${e.record_id} same file`,
    );
  }
  for (const [, e] of lateFiles) {
    const item = e.phone.device.store
      .mediaOn("work_order", e.work_order_id)
      .find((m) => m.id === e.record_id);
    assert.equal(item?.sync, "needs_review", `${e.record_id} needs review`);
    assert.ok(item?.path && fs.existsSync(item.path), "its phone keeps it");
    const kept = fs.readFileSync(item.path);
    const keptHashes: Uint8Array[] = [];
    for (let at = 0; at < kept.length; at += PART)
      keptHashes.push(sha256(kept.subarray(at, at + PART)));
    assert.equal(kept.length, e.fields.byte_size, `${e.record_id} whole`);
    assert.equal(
      mediaDigest(keptHashes),
      e.fields.digest,
      `${e.record_id} unchanged`,
    );
  }

  // 2. Every clash is shown to a person: in the Conflict Inbox a
  // Supervisor opens, once per clashing change, with its values on the
  // author's phone. Every refusal shows on its phone as Needs review.
  const clashes = await h.pool.query<{
    id: string;
    change_id: string;
    record_id: string;
    field: string;
    client_person_id: string;
  }>(
    `SELECT id, change_id, record_id, field, client_person_id
     FROM sync_conflict WHERE site_id = $1 AND route = 'conflict_inbox'`,
    [site.id],
  );
  assert.ok(clashes.rows.length > 0, "the phones clashed");
  assert.equal(clashes.rows.length, outcomes.conflict ?? 0);
  assert.deepEqual(
    new Set(clashes.rows.map((r) => r.change_id)),
    new Set(idsWith("conflict")),
  );
  for (const id of webEdited) {
    assert.ok(
      clashes.rows.some(
        (r) => r.record_id === id && r.field === "estimated_hours",
      ),
      `the web's edit of ${id} clashed`,
    );
    assert.ok(
      clashes.rows.some((r) => r.record_id === id && r.field === "title"),
      `two phones' titles for ${id} clashed`,
    );
    // Both Planners' hours were stale against the web's; of their two
    // titles, the first Hum takes applies and the second clashes.
    const forcedHere = (field: string) =>
      forcedEdits
        .filter((f) => f.record === id && f.field === field)
        .map((f) => outcomeOf.get(f.change))
        .sort();
    assert.deepEqual(forcedHere("estimated_hours"), ["conflict", "conflict"]);
    assert.deepEqual(forcedHere("title"), ["applied", "conflict"]);
  }
  const supervisorToken = (await h.signIn(supervisor)).token;
  const inboxRes = await h.app.request(
    `http://hum.test/api/sites/${site.id}/conflicts`,
    { headers: h.bearer(supervisorToken) },
  );
  assert.equal(inboxRes.status, 200);
  const inbox = (await inboxRes.json()) as {
    open: Array<{ row: unknown; record: unknown }>;
    review: Array<{
      row: unknown;
      record: {
        code: string | null;
        name: string | null;
        work_order_id: string | null;
      } | null;
    }>;
    sees_all: boolean;
  };
  // Each work order's code and title as Hum holds them, for what the inbox names.
  const orderNames = new Map(
    (
      await h.pool.query<{ id: string; code: string; title: string }>(
        "SELECT id, code, title FROM work_order WHERE site_id = $1",
        [site.id],
      )
    ).rows.map((r) => [r.id, r]),
  );
  // Read the way the apps read them: a row they can't parse never shows.
  const openShown = inbox.open.map((c) => parseConflictRow(c.row));
  assert.ok(
    openShown.every((c) => c?.detail === true && c.status === "open"),
    "every clash shows with its values",
  );
  assert.equal(openShown.length, clashes.rows.length, "each clash shows once");
  assert.deepEqual(
    new Map(openShown.map((c) => [c?.id, c?.field])),
    new Map(clashes.rows.map((r) => [r.id, r.field])),
    "every clash is open in the Conflict Inbox",
  );
  // The inbox lists a clash only with its record, and Keep device writes
  // the value the phone sent.
  const sentFor = new Map(clashes.rows.map((r) => [r.id, r]));
  for (const [i, c] of openShown.entries()) {
    assert.ok(c?.detail);
    const item = inbox.open[i];
    assert.ok(
      item?.record &&
        typeof item.record === "object" &&
        !Array.isArray(item.record),
      `${c.id} record`,
    );
    const row = sentFor.get(c.id);
    assert.ok(row);
    const e = ledger.get(row.change_id);
    assert.ok(e && c.field in e.fields, `${c.id} ${c.field} was sent`);
    assert.equal(c.record_id, e.record_id, `${c.id} is on the record sent`);
    assert.equal(c.table_name, e.table, `${c.id} names the record's kind`);
    assert.equal(
      asText(c.base_value),
      asText(pulled.get(e.record_id)?.[c.field as "title"]),
      `${c.id} was: what its phone last pulled`,
    );
    assert.ok(
      same(c.client_value, e.fields[c.field]),
      `${c.id} keeps the phone's ${c.field}`,
    );
    assert.ok(heldAtClash.has(row.change_id), `${c.id} was a forced clash`);
    const competing = heldAtClash.get(row.change_id);
    assert.equal(
      asText(c.server_value),
      asText(competing),
      `${c.id} shows Hum's competing ${c.field}`,
    );
    // What a choice compares against: the field as Hum holds it now.
    const record = item.record as {
      code: string | null;
      name: string | null;
      value: unknown;
      field_version: number;
    };
    assert.ok(record.field_version > 0, `${c.id} field version`);
    const named = orderNames.get(e.record_id);
    assert.ok(named, `${c.id} is on a work order`);
    assert.equal(
      record.code,
      named.code,
      `${c.id} shows its work order's code`,
    );
    assert.equal(
      record.name,
      named.title,
      `${c.id} shows its work order's name`,
    );
    assert.equal(
      asText(record.value),
      asText(held_.get(`${e.record_id} ${c.field}`)?.value),
      `${c.id} shows the ${c.field} Hum holds now`,
    );
  }
  // On the author's phone, through the phone's own Inbox.
  const phoneInbox = (p: Phone) =>
    inboxOf(p.device.store, site.id, [p.role], new Map(), p.person);
  for (const row of clashes.rows) {
    const e = ledger.get(row.change_id);
    assert.ok(e, row.id);
    assert.equal(row.record_id, e.record_id, `${row.id} record`);
    assert.equal(row.client_person_id, e.phone.person, `${row.id} author`);
    const item = phoneInbox(e.phone).items.find(
      (i) => i.kind === "clash" && i.id === row.id,
    );
    assert.ok(
      item?.kind === "clash",
      `${e.phone.name} shows its clash ${row.id}`,
    );
    assert.equal(item.conflict.record_id, e.record_id);
    assert.equal(item.conflict.table_name, e.table);
    assert.equal(
      asText(item.now.value),
      asText(held_.get(`${e.record_id} ${row.field}`)?.value),
      `${e.phone.name} sees the ${row.field} Hum holds now for ${row.id}`,
    );
    assert.equal(item.conflict.field, row.field);
    assert.equal(
      asText(item.conflict.base_value),
      asText(pulled.get(e.record_id)?.[row.field as "title"]),
      `${e.phone.name} sees what it last pulled as Was for ${row.id}`,
    );
    assert.ok(same(item.conflict.client_value, e.fields[row.field]));
    assert.equal(
      asText(item.conflict.server_value),
      asText(heldAtClash.get(row.change_id)),
      `${e.phone.name} sees Hum's competing ${row.field} for ${row.id}`,
    );
  }
  for (const p of phones) {
    const refusedHere = new Set(
      idsWith("refused").filter((id) => ledger.get(id)?.phone === p),
    );
    assert.deepEqual(
      new Set(
        phoneInbox(p)
          .items.filter((i) => i.kind === "not_applied")
          .map((i) => i.id),
      ),
      refusedHere,
      `${p.name} shows every refused change as Needs review`,
    );
    for (const i of phoneInbox(p).items)
      if (i.kind === "not_applied") {
        const e = ledger.get(i.id);
        assert.ok(e, i.id);
        assert.equal(i.refusal.change.record_id, e.record_id, `${i.id} record`);
        assert.deepEqual(
          i.refusal.change.fields,
          e.fields,
          `${p.name} keeps what ${i.id} tried`,
        );
      }
    for (const w of shown(p))
      if (w.refusal) assert.equal(w.sync, "needs_review", `${p.name} ${w.id}`);
  }

  // 3. Every late entry is in the review queue, once, for the reason it
  // was late, and it is exactly the forced set: everything on the cancelled
  // work order, and the results for the signed-off checklist.
  const lateIds = idsWith("late");
  assert.equal(reviewRows.rows.length, lateIds.length);
  for (const id of lateIds) {
    const e = ledger.get(id);
    assert.ok(e);
    const rows = reviewRows.rows.filter((r) => r.change_id === id);
    assert.equal(rows.length, 1, `${id} waits once`);
    const row = rows[0];
    assert.ok(row);
    assert.equal(row.table_name, e.table);
    assert.equal(row.record_id, e.record_id);
    assert.equal(row.client_person_id, e.phone.person);
    assert.equal(
      row.late_reason,
      e.work_order_id === cancelledOrder ? "cancelled" : "signed_off",
      `${e.kind} ${id}`,
    );
    const mine = phoneInbox(e.phone).sent.filter((i) => i.id === row.id);
    assert.equal(
      mine.length,
      1,
      `${e.phone.name} shows its late entry ${row.id}`,
    );
    const shownEntry = mine[0]?.entry;
    assert.ok(shownEntry);
    assert.equal(shownEntry.change_id, id);
    assert.equal(shownEntry.table_name, e.table, `${row.id} kind`);
    assert.equal(shownEntry.record_id, e.record_id, `${row.id} record`);
    assert.equal(shownEntry.op, "create", `${row.id} op`);
    assert.deepEqual(
      Object.keys(shownEntry.fields).sort(),
      Object.keys(e.fields).sort(),
    );
    for (const [field, value] of Object.entries(e.fields))
      assert.ok(
        same(shownEntry.fields[field], value),
        `${e.phone.name} late ${row.id} ${field}`,
      );
  }
  // Late entries are all creates: time, checklist results and files.
  assert.ok(
    lateIds.every((id) => CREATES.includes(ledger.get(id)?.kind as ActionKind)),
  );
  const supervisorPhone = phones.find((p) => p.role === "Supervisor");
  assert.ok(supervisorPhone);
  assert.equal(
    phoneInbox(supervisorPhone).review.length,
    reviewRows.rows.length,
    "the Supervisor's phone shows each late entry once",
  );
  assert.deepEqual(
    new Map(
      phoneInbox(supervisorPhone).review.map((i) => [i.id, i.entry.change_id]),
    ),
    new Map(reviewRows.rows.map((r) => [r.id, r.change_id])),
    "the Supervisor's phone shows the whole review queue",
  );
  for (const i of phoneInbox(supervisorPhone).review) {
    const e = ledger.get(i.entry.change_id);
    assert.ok(e, i.id);
    assert.equal(i.entry.op, "create", `${i.id} op on the Supervisor's phone`);
    assert.equal(i.entry.record_id, e.record_id, `${i.id} record`);
    assert.equal(i.entry.table_name, e.table, `${i.id} kind`);
    assert.equal(
      i.entry.late_reason,
      e.work_order_id === cancelledOrder ? "cancelled" : "signed_off",
    );
    assert.deepEqual(
      Object.keys(i.entry.fields).sort(),
      Object.keys(e.fields).sort(),
    );
    for (const [field, value] of Object.entries(e.fields))
      assert.ok(
        same(i.entry.fields[field], value),
        `Supervisor's phone ${i.id} ${field}: ${JSON.stringify(i.entry.fields[field])}`,
      );
  }
  assert.equal(inbox.sees_all, true, "the Supervisor sees the review queue");
  // Read through the web's own decoder and queue, so a row it repeats or drops counts (#845).
  const webQueue = reviewQueueOf(parseConflictsView(inbox));
  const reviewShown = webQueue.items.map(({ entry }) => entry);
  assert.equal(
    webQueue.total,
    reviewRows.rows.length,
    "the queue counts each late entry once",
  );
  assert.equal(
    reviewShown.length,
    reviewRows.rows.length,
    "each late entry is in the review queue once",
  );
  assert.deepEqual(
    new Map(reviewShown.map((e) => [e.id, e.change_id])),
    new Map(reviewRows.rows.map((r) => [r.id, r.change_id])),
    "every late entry is in the review queue, each for its own change",
  );
  // Each with what its author sent, for the person deciding it.
  for (const entry of reviewShown) {
    const e = ledger.get(entry.change_id);
    assert.ok(e, `${entry.id} names its change`);
    assert.equal(entry.table_name, e.table, `${entry.id} kind`);
    assert.equal(entry.record_id, e.record_id, `${entry.id} record`);
    const on = webQueue.items.find((i) => i.entry.id === entry.id)?.record;
    const order = orderNames.get(e.work_order_id);
    assert.ok(on && order, `${entry.id} shows with its work order`);
    assert.equal(on.work_order_id, e.work_order_id, `${entry.id} work order`);
    assert.equal(on.code, order.code, `${entry.id} work order code`);
    assert.equal(on.name, order.title, `${entry.id} work order name`);
    assert.equal(entry.op, "create", `${entry.id} op`);
    assert.equal(
      entry.late_reason,
      e.work_order_id === cancelledOrder ? "cancelled" : "signed_off",
      `${entry.id} reason`,
    );
    assert.ok(Object.keys(e.fields).length > 0);
    assert.deepEqual(
      Object.keys(entry.fields).sort(),
      Object.keys(e.fields).sort(),
      `${entry.id} shows only what was sent`,
    );
    for (const [field, value] of Object.entries(e.fields))
      assert.ok(
        same(entry.fields[field], value),
        `${entry.id} shows ${field}: ${JSON.stringify(entry.fields[field])} vs ${JSON.stringify(value)}`,
      );
  }
  const expectedLate = entries
    .filter(
      ([, e]) =>
        (ENTRY_KINDS.includes(e.kind) && e.work_order_id === cancelledOrder) ||
        (e.kind === "checklist" && e.work_order_id === signedOrder),
    )
    .map(([id]) => id);
  assert.deepEqual(new Set(lateIds), new Set(expectedLate));
  const lateOf = (kinds: readonly ActionKind[]) =>
    lateIds.filter((id) => kinds.includes(ledger.get(id)?.kind as ActionKind))
      .length;
  assert.ok(lateOf(["time"]) > 0, "late time");
  assert.ok(lateOf(["checklist"]) > 0, "late results");
  assert.ok(lateOf(["photo", "recording"]) > 0, "late files");

  // 4. History stays valid and every phone shows what Hum holds.
  const orders = await h.pool.query<{
    id: string;
    status: WorkOrderStatus;
    version: number;
    title: string;
    estimated_hours: string | null;
    scheduled_day: string | null;
  }>(
    "SELECT id, status, version, title, estimated_hours, scheduled_day::text FROM work_order WHERE site_id = $1",
    [site.id],
  );
  const events = await h.pool.query<{
    id: string;
    work_order_id: string;
    kind: string;
    from_status: WorkOrderStatus | null;
    to_status: WorkOrderStatus;
    reason: string | null;
  }>(
    `SELECT id, work_order_id, kind, from_status, to_status, reason
     FROM work_order_event WHERE site_id = $1 ORDER BY created_at, id`,
    [site.id],
  );
  const MOVES: WorkOrderMoveKind[] = [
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
        MOVES.some((kind) => nextStatus(was, kind)?.to === step.to_status),
        `${was} → ${step.to_status} is in the move table`,
      );
      if (["moved_back", "cancelled", "reopened"].includes(step.kind))
        assert.ok(step.reason, "a move that needs a reason kept it");
      transitions++;
    }
    assert.equal(chain.at(-1)?.to_status, order.status);
  }
  for (const p of phones)
    for (const r of orders.rows) {
      const local = p.device.store.record("work_order", r.id);
      assert.equal(local?.version, r.version, `${p.name} holds ${r.id}`);
      assert.equal(local?.data.status, r.status);
      assert.equal(local?.data.title, r.title);
      assert.equal(
        local?.data.estimated_hours == null
          ? null
          : Number(local.data.estimated_hours),
        r.estimated_hours === null ? null : Number(r.estimated_hours),
      );
      assert.equal(
        local?.data.scheduled_day ?? null,
        r.scheduled_day,
        `${p.name} holds ${r.id}'s day`,
      );
    }
  const sameValue = same;
  const filedEntries = entries.filter(
    ([id, e]) =>
      CREATES.includes(e.kind) &&
      ["applied", "merged"].includes(outcomeOf.get(id) ?? ""),
  );
  assert.ok(filedEntries.length > 0);
  for (const p of phones)
    for (const [, e] of filedEntries) {
      // The pulled copy, not the phone's own outbox.
      const local = p.device.store
        .confirmedRecords(e.table)
        .find((r) => r.id === e.record_id);
      assert.ok(local, `${p.name} holds ${e.kind} ${e.record_id}`);
      assert.equal(
        local.data.created_by,
        e.phone.person,
        `${p.name} ${e.record_id} author`,
      );
      for (const gone of ["deleted_at", "purged_at"])
        if (gone in local.data)
          assert.equal(
            local.data[gone],
            null,
            `${p.name} ${e.record_id} ${gone}`,
          );
      for (const [field, value] of Object.entries(e.fields))
        assert.ok(
          sameValue(local.data[field], value),
          `${p.name} ${e.kind} ${e.record_id} ${field}: ${JSON.stringify(local.data[field])}`,
        );
    }

  // Through the phone's own views, which drop a row they can't read: every
  // phone shows every filed work order, time entry, checklist result and
  // verified file, and every step of every work order's history.
  for (const p of phones) {
    const orders_ = shown(p);
    for (const r of orders.rows) {
      const w = orders_.find((o) => o.id === r.id);
      assert.ok(w, `${p.name} shows work order ${r.id}`);
      assert.equal(w.status, r.status, `${p.name} ${r.id} status`);
      assert.equal(w.title, r.title, `${p.name} ${r.id} title`);
      assert.equal(
        w.estimated_hours,
        r.estimated_hours === null ? null : Number(r.estimated_hours),
        `${p.name} ${r.id} estimate`,
      );
    }
    for (const [, e] of filedEntries) {
      const where = `${p.name} shows ${e.kind} ${e.record_id}`;
      if (e.kind === "wo_create")
        assert.ok(
          orders_.some((w) => w.id === e.record_id),
          where,
        );
      else if (e.kind === "time")
        assert.ok(
          timeEntriesOf(p.device.store, e.work_order_id).some(
            (t) => t.id === e.record_id,
          ),
          where,
        );
      else if (e.kind === "checklist") {
        const order = orders_.find((w) => w.id === e.work_order_id);
        assert.ok(order, where);
        assert.ok(
          checklistOf(p.device.store, order)
            .state.sections.flatMap((x) => x.steps)
            .some((st) => st.results.some((r) => r.id === e.record_id)),
          where,
        );
      } else
        assert.ok(
          p.device.store
            .mediaOn("work_order", e.work_order_id)
            .some((m) => m.id === e.record_id && m.verified),
          where,
        );
    }
    for (const order of orders.rows) {
      const onPhone = new Map(
        eventsOf(p.device.store, order.id, []).map((ev) => [ev.id, ev]),
      );
      for (const ev of events.rows.filter(
        (x) => x.work_order_id === order.id,
      )) {
        const mine = onPhone.get(ev.id);
        assert.ok(mine, `${p.name} shows event ${ev.id}`);
        assert.equal(mine.kind, ev.kind, `${p.name} event ${ev.id} kind`);
        assert.equal(
          mine.to_status,
          ev.to_status,
          `${p.name} event ${ev.id} to`,
        );
        assert.equal(mine.reason, ev.reason, `${p.name} event ${ev.id} reason`);
      }
    }
  }

  // 5. The faults happened.
  const faults = phones.reduce(
    (sum, p) => ({
      injected_503s: sum.injected_503s + p.faults.stats.injected503s,
      dropped_replies: sum.dropped_replies + p.faults.stats.droppedReplies,
      cut_parts: sum.cut_parts + p.faults.stats.cutParts,
      lost_part_replies: sum.lost_part_replies + p.faults.stats.lostPartReplies,
      restarts: sum.restarts + p.restarts,
    }),
    {
      injected_503s: 0,
      dropped_replies: 0,
      cut_parts: 0,
      lost_part_replies: 0,
      restarts: 0,
    },
  );
  assert.ok(faults.injected_503s > 0, "503s");
  assert.ok(faults.dropped_replies > 0, "lost replies");
  assert.ok(faults.restarts > 0, "restarts");

  const lateByReason: Record<string, number> = {};
  for (const r of reviewRows.rows)
    lateByReason[r.late_reason] = (lateByReason[r.late_reason] ?? 0) + 1;
  console.log(
    JSON.stringify(
      {
        test: "#179 combined hostile offline run",
        devices: phones.length,
        roles: phones.map((p) => p.role),
        seeded_online: seeded_.length,
        offline_actions: ledger.size,
        per_kind: perKind,
        per_phone: Object.fromEntries(
          phones.map((p) => [
            p.name,
            entries.filter(([, e]) => e.phone === p).length,
          ]),
        ),
        skipped_picks: skipped,
        files: { count: files_.length, parts, bytes },
        stored_in_sync_change: ids.length - lost.length,
        lost: lost.length,
        outcomes,
        created_records: placed,
        conflicts_shown_in_inbox: inbox.open.length,
        late_in_review_queue: inbox.review.length,
        late_by_reason: lateByReason,
        late_by_kind: {
          time: lateOf(["time"]),
          checklist: lateOf(["checklist"]),
          media: lateOf(["photo", "recording"]),
        },
        refused_shown_on_phones: phones.reduce(
          (n, p) => n + p.device.store.notApplied().length,
          0,
        ),
        work_orders_on_hum: orders.rows.length,
        status_steps_checked: transitions,
        faults,
        hostile_rounds: rounds,
        duration_ms: Date.now() - started,
      },
      null,
      2,
    ),
  );
});
