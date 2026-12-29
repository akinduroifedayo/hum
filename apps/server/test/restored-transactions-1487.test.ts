import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import { AGENT_WRITES_HEADER, agentWrites, type Role } from "@hum/session";
import { emitEvent } from "../src/events.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// A transaction ID belongs to one PostgreSQL cluster (#1487). After a restore
// the new cluster gives out IDs that restored rows already carry, so an equal
// ID alone doesn't show that one transaction wrote two rows.

// biome-ignore lint/suspicious/noExplicitAny: answers of several routes
type Answer = any;
type Who = Role | "Agent";

let h: SyncHarness;
let proposals: ReturnType<typeof services>["agentProposals"];
let site = "";
let hall = "";
let clock = Date.now();
let agent = "";
const people = new Map<Who, { id: string; headers: Record<string, string> }>();

const id = (who: Who) => people.get(who)?.id as string;

async function api(who: Who, method: string, path: string, body?: object) {
  const res = await h.app.request(
    `http://hum.test${path}`,
    {
      method,
      headers: callHeaders({
        ...people.get(who)?.headers,
        [AGENT_WRITES_HEADER]: agentWrites.join(),
      }),
      ...(body && { body: JSON.stringify(body) }),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  const answer: Answer = await res.json();
  assert.ok(res.status < 300, `${method} ${path}: ${JSON.stringify(answer)}`);
  return answer;
}

/** Everything written so far becomes a restored copy's rows. */
const restore = () =>
  h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");

async function lastWrite(record: string): Promise<string> {
  const { rows } = await h.pool.query<{ xid: string }>(
    `SELECT sync_txid::text AS xid FROM audit_entry
     WHERE record_id = $1 ORDER BY id DESC LIMIT 1`,
    [record],
  );
  return rows[0]?.xid as string;
}

/**
 * Gives every row of transaction `from` the ID `to`, as if their clusters had
 * given out the same one. A fixture's stand-in for restored rows only.
 */
async function sameId(from: string, to: string): Promise<void> {
  const { rows: tables } = await h.pool.query<{ name: string }>(
    `SELECT table_name AS name FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'sync_txid'`,
  );
  const loader = await h.pool.connect();
  try {
    await loader.query("BEGIN");
    await loader.query("SET LOCAL session_replication_role = replica");
    for (const value of ["before_value", "after_value"])
      await loader.query(
        `UPDATE audit_entry
         SET ${value} = jsonb_set(${value}, '{sync_txid}', to_jsonb($2::text))
         WHERE ${value} ->> 'sync_txid' = $1`,
        [from, to],
      );
    for (const { name } of tables)
      await loader.query(
        `UPDATE "${name}" SET sync_txid = $2::xid8 WHERE sync_txid = $1::xid8`,
        [from, to],
      );
    await loader.query("COMMIT");
  } finally {
    loader.release();
  }
}

const makeAsset = (name: string) =>
  withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "asset", { site_id: site, location_id: hall, name }),
  );

async function makeOrder(more: Record<string, unknown> = {}) {
  const asset = await makeAsset("Case Packer CP-04");
  const made = await api(
    "Planner",
    "POST",
    `/api/sites/${site}/work-orders`,
    orderInput(asset.id, more),
  );
  return made.work_order.id as string;
}

const orderInput = (asset: string, more: Record<string, unknown> = {}) => ({
  asset_id: asset,
  location_id: null,
  title: "Replace the infeed belt",
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: 2,
  urgency: "normal",
  ...more,
});

const move = (
  order: string,
  kind: string,
  from: string,
  who: Who = "Planner",
  reason?: string,
) =>
  api(who, "POST", `/api/work-orders/${order}/${kind}`, {
    from,
    ...(reason && { reason }),
  });

async function activity(
  table: string,
  record: string,
  more = "",
): Promise<Answer[]> {
  const page = await api(
    "Admin",
    "GET",
    `/api/sites/${site}/audit?table=${table}&record=${record}${more}`,
  );
  return page.entries;
}

before(async () => {
  h = await startSyncHarness({ now: () => clock });
  proposals = services(
    h.appPool,
    undefined,
    undefined,
    () => clock,
  ).agentProposals;
  site = (await h.createSite("Lakeside Plant", [])).id;
  await noCloseOutRequired(h.pool, site);
  for (const role of [
    "Admin",
    "Planner",
    "Technician",
    "Supervisor",
    "Manager",
  ] as const) {
    const person = await h.person(`Sample ${role}`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: role === "Admin" ? ["Admin", "Planner"] : [role],
      }),
    );
    const { token } = await h.signIn(person);
    people.set(role, { id: person, headers: h.bearer(token) });
  }
  hall = (
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: site, name: "Hall 1" }),
    )
  ).id;
  const { token } = await h.signIn(h.admin);
  people.set("Admin", { id: h.admin, headers: h.bearer(token) });
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: h.admin,
      roles: ["Admin", "Planner"],
    }),
  );
  const added = await api("Admin", "POST", "/api/agents", {
    name: "Belt Watch",
    acts_for_id: null,
    sites: [{ site_id: site, roles: ["Planner"] }],
    company_role: null,
  });
  agent = added.agent.id;
  people.set("Agent", { id: agent, headers: h.bearer(added.key.key) });
});
after(() => h?.close());

describe("two restored writes that carry one transaction ID (#1487)", () => {
  it("each status move in Activity keeps its own reason, before and after two restores", async () => {
    const order = await makeOrder();
    const sentBack: string[] = [];
    for (const reason of [
      "No belt in stock",
      "Wrong belt width",
      "Line runs",
    ]) {
      await move(order, "plan", "approved");
      await move(order, "back", "planned", "Supervisor", reason);
      sentBack.push(await lastWrite(order));
      if (reason !== "Line runs") await restore();
    }
    const [first, second, third] = sentBack as [string, string, string];
    await sameId(first, third);
    await sameId(second, third);
    const reasons = (await activity("work_order", order))
      .map((entry) => entry.reason)
      .filter(Boolean);
    assert.deepEqual(reasons, [
      "Line runs",
      "Wrong belt width",
      "No belt in stock",
    ]);
  });

  it("an asset's retirement and restoring keep their own reasons in Activity", async () => {
    const asset = await makeAsset("Old Labeller LB-1");
    await api("Manager", "POST", `/api/assets/${asset.id}/retire`, {
      reason: "Beyond repair",
      children: "move_up",
      child_ids: [],
    });
    const retired = await lastWrite(asset.id);
    await restore();
    await api("Manager", "POST", `/api/assets/${asset.id}/restore`, {
      reason: "Needed for spares",
    });
    const back = await lastWrite(asset.id);
    await restore();
    await sameId(retired, back);
    const entries = await activity("asset", asset.id);
    assert.deepEqual(entries.map((entry) => entry.reason).filter(Boolean), [
      "Needed for spares",
      "Beyond repair",
    ]);
  });

  it("what an undone import removed or kept takes no reason from an earlier write", async () => {
    const send = {
      file_name: "assets.csv",
      file: Buffer.from(
        "ID,Name,Location\nA1,Spare Fan,Hall 1\nA2,Old Pump,Hall 1\n",
      ).toString("base64"),
      mapping: {
        kind: "asset",
        columns: [null, "name", "location"],
        identify: 0,
      },
    };
    const path = `/api/sites/${site}/imports`;
    const { digest } = await api("Admin", "POST", `${path}/preview`, send);
    const batch = await api("Admin", "POST", path, {
      ...send,
      id: randomUUID(),
      digest,
    });
    const [fan, pump] = ["A1", "A2"].map(
      (source) =>
        batch.outcomes.find((o: Answer) => o.source_id === source).record_id,
    );
    const retire = (asset: string, reason: string) =>
      api("Manager", "POST", `/api/assets/${asset}/retire`, {
        reason,
        children: "move_up",
        child_ids: [],
      });
    await retire(pump, "Beyond repair");
    const retired = await lastWrite(pump);
    await restore();
    await retire(fan, "On loan");
    await api("Manager", "POST", `/api/assets/${fan}/restore`, {
      reason: "Back from loan",
    });
    const back = await lastWrite(fan);
    await restore();
    const undo = `${path}/${batch.id}/undo`;
    // Hum undoes no import from before a restore (Import rule 31). It once
    // did, and what that wrote is still read: here, as if never restored.
    assert.deepEqual(await api("Admin", "GET", undo), {
      state: "unavailable",
      before_restore: true,
    });
    const { rows } = await h.pool.query("SELECT base_seq FROM sync_epoch");
    const restoredAt = (seq: string) =>
      h.pool.query("UPDATE sync_epoch SET base_seq = $1", [seq]);
    await restoredAt("0");
    await api("Admin", "POST", undo, {
      digest: (await api("Admin", "GET", undo)).digest,
    });
    await restoredAt(rows[0].base_seq);
    const undone = await lastWrite(pump);
    assert.equal(await lastWrite(fan), undone, "one transaction undoes both");
    await sameId(retired, undone);
    await sameId(back, undone);
    const latest = async (asset: string) =>
      (await activity("asset", asset))
        .slice(0, 2)
        .map((entry) => [entry.action, entry.reason ?? null]);
    assert.deepEqual((await latest(fan))[0], [
      "Removed by undoing an import",
      null,
    ]);
    const [kept, before] = await latest(pump);
    assert.deepEqual(kept, ["Kept, with its import undone", null]);
    assert.equal(before?.[1], "Beyond repair");
  });

  it("a person's own edit isn't shown as an agent's proposal, or in the agent's Activity", async () => {
    const order = await makeOrder();
    const proposed = await api("Agent", "PATCH", `/api/work-orders/${order}`, {
      estimated_hours: 6,
      reason: "The last three belts took six hours",
    });
    const proposal = proposed.proposal.id;
    const { proposal: seen } = await api(
      "Planner",
      "GET",
      `/api/agent-proposals/${proposal}`,
    );
    await api("Planner", "POST", `/api/agent-proposals/${proposal}/confirm`, {
      seen: seen.seen,
    });
    clock += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await proposals.finalizeDue(), 1);
    const confirmed = await lastWrite(order);
    await restore();
    await api("Planner", "PATCH", `/api/work-orders/${order}`, {
      title: "Replace both belts",
    });
    const edited = await lastWrite(order);
    await restore();
    await sameId(confirmed, edited);

    const proposedBy = (entries: Answer[], field: string) =>
      entries
        .filter((entry) => entry.fields[0]?.name === field)
        .map((entry) => entry.proposedBy);
    const all = await activity("work_order", order);
    assert.deepEqual(proposedBy(all, "Title"), [undefined]);
    assert.deepEqual(proposedBy(all, "Estimated duration"), ["Belt Watch"]);
    const own = await activity("work_order", order, `&actor=${agent}`);
    assert.deepEqual(proposedBy(own, "Title"), []);
    assert.deepEqual(proposedBy(own, "Estimated duration"), ["Belt Watch"]);
  });

  it("an agent's two granted writes stay two in its last activity", async () => {
    await api("Admin", "PUT", `/api/agents/${agent}/grants`, {
      site_id: site,
      action: "editWorkOrders",
      on: true,
    });
    const order = await makeOrder();
    const write = async (estimated_hours: number) => {
      const answer = await api("Agent", "PATCH", `/api/work-orders/${order}`, {
        estimated_hours,
        reason: "The belt is wider than planned",
      });
      assert.ok(!answer.proposal, "written under its grant");
      return lastWrite(order);
    };
    const first = await write(5);
    await restore();
    const second = await write(7);
    await restore();
    await sameId(first, second);
    const { activity: last } = await api(
      "Admin",
      "GET",
      `/api/agents/${agent}`,
    );
    assert.deepEqual(
      last.recent
        .filter((r: Answer) => r.work_order_id === order && r.kind === "wrote")
        .map((r: Answer) => r.fields),
      [["estimated_hours"], ["estimated_hours"]],
    );
  });

  it("a repeated create answers with its own priority, not one a later override gave", async () => {
    const asset = await makeAsset("Case Sealer CS-2");
    const order = randomUUID();
    const input = orderInput(asset.id, { id: order });
    const path = `/api/sites/${site}/work-orders`;
    await api("Planner", "POST", path, input);
    const made = await lastWrite(order);
    const { work_order } = await api("Planner", "POST", path, input);
    await restore();
    await api("Planner", "POST", `/api/work-orders/${order}/priority`, {
      from: work_order.priority,
      to: 1,
      reason: "Line is down now",
    });
    const overridden = await lastWrite(order);
    await restore();
    await sameId(made, overridden);
    const again = await api("Planner", "POST", path, input);
    assert.equal(again.work_order.priority, 1);
  });

  describe("a PM's meter note and Activity line keep what made them", () => {
    const at = (day: number) =>
      new Date(clock - (100 - day) * 86_400_000).toISOString();
    const post = (who: Who, meter: string, kind: string, body: object) =>
      api(who, "POST", `/api/sites/${site}/meters/${meter}/${kind}`, body);

    async function read(meter: string, day: number, value: number) {
      const reading = randomUUID();
      await post("Technician", meter, "readings", {
        id: reading,
        value,
        source: "typed",
        recorded_at: at(day),
      });
      return reading;
    }

    /** A PM on a 500 hr meter whose first order was completed at 460 hr. */
    async function completedOnce(name: string, beforeComplete?: number) {
      const asset = await makeAsset(name);
      const { meter } = await api(
        "Admin",
        "POST",
        `/api/sites/${site}/assets/${asset.id}/meters`,
        {
          name: "Run hours",
          kind: "hours",
          unit: "hr",
          flag_multiple: 1000,
          starting_reading: {
            id: randomUUID(),
            value: 0,
            source: "typed",
            recorded_at: at(0),
          },
        },
      );
      const { pm } = await api("Planner", "POST", `/api/sites/${site}/pms`, {
        asset_id: asset.id,
        title: "Change compressor oil",
        mode: "floating",
        meter_id: meter.id,
        meter_interval: 500,
        start_reading: 0,
      });
      const detail = () =>
        api("Planner", "GET", `/api/sites/${site}/pms/${pm.id}`);
      await read(meter.id, 30, 460);
      const { open_work_order: order } = await detail();
      const flagged =
        beforeComplete && (await read(meter.id, 31, beforeComplete));
      await move(order.id, "plan", "approved");
      await readyToSchedule(h.appPool, id("Planner"), order.id);
      await move(order.id, "schedule", "planned");
      await move(order.id, "start", "scheduled", "Technician");
      await move(order.id, "complete", "in_progress", "Technician");
      return { pm: pm.id, meter: meter.id, flagged, detail };
    }

    it("a confirmed reading's, over a later void's", async () => {
      // 600 hr in a day is flagged, so the completion counted 460.
      const s = await completedOnce("Air Compressor AC-5", 1_060);
      await post("Planner", s.meter, "decisions", {
        kind: "confirm",
        reading_id: s.flagged,
      });
      const confirmed = await lastWrite(s.pm);
      const { meter_note: note } = await s.detail();
      assert.equal(note.kind, "start_corrected");
      await restore();
      clock += 86_400_000;
      const misread = await read(s.meter, 100, 1_070);
      await post("Planner", s.meter, "decisions", {
        kind: "void",
        reading_id: misread,
        reason: "Misread dial",
      });
      const { rows } = await h.pool.query<{ xid: string }>(
        "SELECT sync_txid::text AS xid FROM meter_decision WHERE reading_id = $1",
        [misread],
      );
      await restore();
      await sameId(confirmed, rows[0]?.xid as string);
      assert.deepEqual((await s.detail()).meter_note, note);
      const lines = await activity("pm", s.pm);
      assert.ok(lines.some((l) => l.action === "Start point corrected"));
    });

    it("a late reading's, over a later reading's", async () => {
      const s = await completedOnce("Air Compressor AC-6");
      await read(s.meter, 40, 480);
      const late = await lastWrite(s.pm);
      const { meter_note: note } = await s.detail();
      assert.equal(note.kind, "start_corrected");
      await restore();
      clock += 86_400_000;
      const next = await lastWrite(await read(s.meter, 100, 490));
      await restore();
      await sameId(late, next);
      assert.deepEqual((await s.detail()).meter_note, note);
    });
  });
});

describe("a write whose transaction ID restored rows already carry (#1487)", () => {
  before(() => {
    clock = Date.now();
  });

  /** Restores, with every earlier write to `record`, or to an order's time, carrying the ID `tx` has. */
  async function restoreCarrying(
    tx: ActorTx,
    record: string,
    table: "audit_entry" | "work_order_time" = "audit_entry",
  ): Promise<void> {
    const { rows } = await tx.client.query<{ xid: string }>(
      "SELECT pg_current_xact_id()::text AS xid",
    );
    const { rows: older } = await h.pool.query<{ xid: string }>(
      `SELECT DISTINCT sync_txid::text AS xid FROM ${table}
       WHERE ${table === "audit_entry" ? "record_id" : "work_order_id"} = $1`,
      [record],
    );
    for (const { xid } of older) await sameId(xid, rows[0]?.xid as string);
    await restore();
  }

  /** Work with the technician's timer running, then put on hold by them. */
  async function onHold() {
    const order = await makeOrder();
    await api("Planner", "PATCH", `/api/work-orders/${order}`, {
      lead_id: id("Technician"),
    });
    await move(order, "plan", "approved");
    await readyToSchedule(h.appPool, id("Planner"), order);
    await move(order, "schedule", "planned");
    await move(order, "start", "scheduled", "Technician");
    await api("Technician", "POST", `/api/work-orders/${order}/time`, {
      kind: "start",
    });
    const held = await api(
      "Technician",
      "POST",
      `/api/work-orders/${order}/hold`,
      { from: "in_progress", reason_key: "parts" },
    );
    return { order, hold: held.holds[0] };
  }

  it("an event tells only what its own transaction changed, after each of two restores", async () => {
    const order = await makeOrder();
    const pump = await makeAsset("Feed Pump P-1");
    await withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "asset", pump.id, { name: "Feed Pump P-2" }),
    );
    for (const name of ["Feed Pump P-3", "Feed Pump P-4"])
      await withActor(h.appPool, h.admin, async (tx) => {
        await restoreCarrying(tx, pump.id);
        await updateRecord(tx, "asset", pump.id, { name });
        await updateRecord(tx, "asset", pump.id, { model: name });
        await emitEvent(tx, {
          kind: "work_reopened",
          siteId: site,
          recordId: order,
          changed: [{ table: "asset", id: pump.id }],
        });
      });
    const { rows: told } = await h.pool.query<{ fields: unknown }>(
      `SELECT c -> 'fields' AS fields FROM hum_event e, jsonb_array_elements(e.changes) c
       WHERE c ->> 'record_id' = $1 AND e.kind = 'work_reopened' ORDER BY e.created_at`,
      [pump.id],
    );
    assert.deepEqual(
      told.map((row) => row.fields),
      [
        {
          name: { before: "Feed Pump P-2", after: "Feed Pump P-3" },
          model: { before: null, after: "Feed Pump P-3" },
        },
        {
          name: { before: "Feed Pump P-3", after: "Feed Pump P-4" },
          model: { before: "Feed Pump P-3", after: "Feed Pump P-4" },
        },
      ],
    );
  });

  it("a rule's write after a restored one with its ID is an event of its own, under its own cause", async () => {
    const [rule, other] = [randomUUID(), randomUUID()];
    // The restored row was written by `was`; then `writers` write in turn.
    for (const [was, writers] of [
      [null, [rule]],
      [rule, [rule]],
      [rule, [null, rule]],
      [other, [rule, other]],
    ] as const) {
      const pump = await makeAsset("Feed Pump P-1");
      const write = async (tx: ActorTx, by: string | null, name: string) => {
        await tx.client.query(
          "SELECT set_config('hum.caused_by_rule', $1, true)",
          [by ?? ""],
        );
        await updateRecord(tx, "asset", pump.id, { name });
      };
      await withActor(h.appPool, h.admin, (tx) => write(tx, was, "Restored"));
      const { rows: old } = await h.pool.query<{ id: string }>(
        "SELECT id FROM hum_event WHERE record_id = $1",
        [pump.id],
      );
      await withActor(h.appPool, h.admin, async (tx) => {
        await restoreCarrying(tx, pump.id);
        for (const [i, by] of writers.entries())
          await write(tx, by, `Write ${i}`);
      });
      const { rows } = await h.pool.query(
        `SELECT caused_by_rule AS by, changes -> 0 -> 'fields' -> 'name' AS name
         FROM hum_event WHERE record_id = $1 AND id <> ALL ($2)
         ORDER BY changes -> 0 -> 'audit_entry_id'`,
        [pump.id, old.map((event) => event.id)],
      );
      assert.deepEqual(
        rows,
        writers.map((by, i) => ({
          by,
          name: {
            before: i === 0 ? "Restored" : `Write ${i - 1}`,
            after: `Write ${i}`,
          },
        })),
      );
    }
  });

  it("a request is approved only into a work order made with the decision, not a restored one", async () => {
    const order = await makeOrder();
    const { rows } = await h.pool.query<{ asset_id: string }>(
      "SELECT asset_id FROM work_order WHERE id = $1",
      [order],
    );
    const request = await withActor(h.appPool, id("Planner"), (tx) =>
      createRecord(tx, "request", {
        id: randomUUID(),
        site_id: site,
        asset_id: rows[0]?.asset_id,
        location_id: hall,
        description: "The infeed belt slips under load.",
        token_hash: "b".repeat(64),
        device_hash: "a".repeat(64),
        ip_hash: "a".repeat(64),
      }),
    );
    await assert.rejects(
      withActor(h.appPool, id("Planner"), async (tx) => {
        await restoreCarrying(tx, order);
        await updateRecord(tx, "request", request.id, {
          state: "approved",
          work_order_id: order,
        });
      }),
      /request_work_order_not_new/,
    );
  });

  it("nobody stops another person's timer on the strength of a restored Complete, and a new Complete still does", async () => {
    const order = await makeOrder();
    await withActor(h.appPool, id("Planner"), (tx) =>
      updateRecord(tx, "work_order", order, {
        assignee_ids: JSON.stringify([id("Technician")]),
      }),
    );
    const complete = (tx: ActorTx) =>
      updateRecord(tx, "work_order", order, { status: "complete" });
    const stop = (tx: ActorTx) =>
      createRecord(tx, "work_order_time", {
        site_id: site,
        work_order_id: order,
        person_id: id("Technician"),
        kind: "stop",
        ended_at: new Date(),
        stop_reason: "completed",
      });
    await withActor(h.appPool, id("Technician"), (tx) =>
      createRecord(tx, "work_order_time", {
        site_id: site,
        work_order_id: order,
        person_id: id("Technician"),
        kind: "start",
        started_at: new Date(Date.now() - 60_000),
      }),
    );
    const status = (value: string) => (tx: ActorTx) =>
      updateRecord(tx, "work_order", order, { status: value });
    for (const step of ["planned", "scheduled", "in_progress"]) {
      if (step === "scheduled")
        await readyToSchedule(h.appPool, id("Planner"), order);
      await withActor(h.appPool, id("Supervisor"), status(step));
    }
    await withActor(h.appPool, id("Supervisor"), complete);
    await assert.rejects(
      withActor(h.appPool, id("Supervisor"), async (tx) => {
        await restoreCarrying(tx, order);
        await stop(tx);
      }),
      /work_order_time_not_own/,
    );
    await withActor(h.appPool, id("Supervisor"), async (tx) => {
      await tx.client.query(
        "SELECT set_config('hum.reason', 'Not done', true)",
      );
      await status("in_progress")(tx);
    });
    await withActor(h.appPool, id("Supervisor"), async (tx) => {
      await complete(tx);
      await stop(tx);
    });
  });

  it("a late entry's stop goes on Closed work only in the transaction that accepted its start", async () => {
    const technician = id("Technician");
    const { order, hold } = await onHold();
    await api("Technician", "POST", `/api/work-orders/${order}/resume`, {
      hold_id: hold.id,
    });
    await move(order, "complete", "in_progress", "Technician");
    await move(order, "close", "complete", "Supervisor");

    // The late entry whose start was accepted before the restore.
    const entry = randomUUID();
    const loader = await h.pool.connect();
    try {
      await loader.query("BEGIN");
      await loader.query("SET LOCAL session_replication_role = replica");
      await loader.query(
        `INSERT INTO sync_conflict (id, site_id, table_name, record_id, client_person_id,
           client_device_id, change_id, route, late_reason, late_at)
         SELECT $1::uuid, site_id, 'work_order_time', id, $3, 'sample-phone', $1::text,
           'review_queue', 'closed', now()
         FROM work_order_time WHERE work_order_id = $2 AND kind = 'start'`,
        [entry, order, technician],
      );
      await loader.query("COMMIT");
    } finally {
      loader.release();
    }
    const { rows } = await h.pool.query<{ at: string }>(
      "SELECT started_at::text AS at FROM work_order_hold WHERE id = $1",
      [hold.id],
    );
    await assert.rejects(
      withActor(h.appPool, technician, async (tx) => {
        await restoreCarrying(tx, order, "work_order_time");
        await tx.client.query(
          "SELECT set_config('hum.review_accept', $1, true)",
          [entry],
        );
        await createRecord(tx, "work_order_time", {
          site_id: site,
          work_order_id: order,
          person_id: technician,
          kind: "stop",
          ended_at: rows[0]?.at,
          hold_id: hold.id,
          stop_reason: "hold",
        });
      }),
      /work_order_locked/,
    );
  });

  for (const [what, change] of [
    [
      "an edit",
      async (order: string) => {
        await api("Planner", "PATCH", `/api/work-orders/${order}`, {
          description: "Bring the long ladder",
        });
        return lastWrite(order);
      },
    ],
    [
      "a timer started",
      async (order: string) => {
        const timer = await withActor(h.appPool, id("Technician"), (tx) =>
          createRecord(tx, "work_order_time", {
            site_id: site,
            work_order_id: order,
            person_id: id("Technician"),
            kind: "start",
            started_at: new Date(),
          }),
        );
        return timer.sync_txid;
      },
    ],
  ] as const)
    it(`Undo of a hold is refused after ${what} since, though it carries the hold's ID`, async () => {
      const { order, hold } = await onHold();
      const held = await lastWrite(order);
      await restore();
      await sameId(held, await change(order));
      await assert.rejects(
        api("Technician", "POST", `/api/work-orders/${order}/undo-hold`, {
          hold_id: hold.id,
        }),
        /work_order_changed_since_hold/,
      );
    });

  describe("a program's comments (#1473)", () => {
    const comments = async (order: string, more = "") =>
      (
        await api(
          "Admin",
          "GET",
          `/api/sites/${site}/audit?record=${order}&kind=Comments${more}`,
        )
      ).entries;
    const field = (entry: Answer, name: string) =>
      entry.fields.find((f: Answer) => f.name === name)?.after;
    const says = (entry: Answer) => [
      field(entry, "Comment"),
      entry.underGrant?.join() ?? null,
      field(entry, "Confirmed by") ??
        field(entry, "Edited and confirmed by") ??
        null,
    ];
    const grant = (on: boolean) =>
      api("Admin", "PUT", `/api/agents/${agent}/grants`, {
        site_id: site,
        action: "commentOnWorkOrders",
        on,
      });
    const send = (order: string, body: string) =>
      api("Agent", "POST", `/api/work-orders/${order}/comments`, {
        body,
        reason: "Seen in the run log",
      });
    async function confirm(proposal: string, more: object = {}) {
      const path = `/api/agent-proposals/${proposal}`;
      const { proposal: seen } = await api("Technician", "GET", path);
      await api("Technician", "POST", `${path}/confirm`, {
        seen: seen.seen,
        ...more,
      });
    }
    async function save() {
      clock += REVIEW_UNDO_GRACE_MS + 1;
      assert.equal(await proposals.finalizeDue(), 1);
    }
    /** What a post, or a confirm of one, left behind that never changes. */
    const kept = async (proposal: string) =>
      (
        await h.pool.query(
          `SELECT p.decided_by, p.confirm_reached_at, v.kind, v.number, v.body, v.created_by
           FROM agent_proposal p LEFT JOIN comment_version v ON v.id = p.id WHERE p.id = $1`,
          [proposal],
        )
      ).rows;

    it("each shows once, with its own grant or confirmer", async () => {
      const order = await makeOrder();
      await grant(true);
      const granted = (await send(order, "Belt slips at speed")).written.comment
        .id;
      const first = await lastWrite(granted);
      await grant(false);
      await restore();
      const asIs = (await send(order, "Belt slips again")).proposal.id;
      await confirm(asIs);
      await save();
      const second = await lastWrite(asIs);
      await restore();
      const edited = (await send(order, "Belt slipped thrice")).proposal.id;
      await confirm(edited, {
        edits: { comment: "Belt slipped three times" },
        mentions: [],
      });
      await save();
      const third = await lastWrite(edited);
      await restore();
      await sameId(first, third);
      await sameId(second, third);

      const posts = [
        ["Belt slipped three times", null, "Sample Technician"],
        ["Belt slips again", null, "Sample Technician"],
        ["Belt slips at speed", "Comment on work orders", null],
      ];
      const postsIn = (entries: Answer[]) =>
        entries.filter((e) => e.action === "Comment posted").map(says);
      assert.deepEqual(postsIn(await comments(order)), posts);
      assert.deepEqual(
        postsIn(await comments(order, `&actor=${agent}`)),
        posts,
      );
      const { activity: last } = await api(
        "Admin",
        "GET",
        `/api/agents/${agent}`,
      );
      assert.deepEqual(
        last.recent
          .filter((r: Answer) => r.work_order_id === order)
          .map((r: Answer) => [r.kind, r.outcome?.by_name ?? null]),
        [
          ["proposed", "Sample Technician"],
          ["proposed", "Sample Technician"],
          ["wrote", null],
        ],
      );
    });

    it("hides a comment's own entry only for the version its own transaction wrote", async () => {
      const order = await makeOrder();
      await grant(true);
      const { id: comment } = (await send(order, "One post")).written.comment;
      await grant(false);
      assert.equal((await comments(order)).length, 1);
      await restore();
      // The database never lets a comment stand without words, so this moves its entry.
      const loader = await h.pool.connect();
      try {
        await loader.query("BEGIN");
        await loader.query("SET LOCAL session_replication_role = replica");
        await loader.query(
          `UPDATE audit_entry SET sync_seq = nextval('hum_sync_seq')
           WHERE record_id = $1 AND table_name = 'comment_version'`,
          [comment],
        );
        await loader.query("COMMIT");
      } finally {
        loader.release();
      }
      assert.equal((await comments(order)).length, 2);
    });

    for (const what of ["a new comment", "an edit"] as const)
      it(`saves ${what} confirmed before the restore once, still its author's and its confirmer's`, async () => {
        const order = await makeOrder();
        let proposal = "";
        if (what === "an edit") {
          await grant(true);
          const own = (await send(order, "First words")).written.comment.id;
          await grant(false);
          const path = `/api/work-orders/${order}/comments/${own}`;
          proposal = (
            await api("Agent", "PATCH", path, {
              body: "Better words",
              reason: "The first ones named the wrong belt",
            })
          ).proposal.id;
        } else proposal = (await send(order, "Better words")).proposal.id;
        await confirm(proposal);
        const [before] = await kept(proposal);
        assert.equal(before.kind, null);
        assert.equal(before.confirm_reached_at !== null, what === "an edit");
        const confirmed = await lastWrite(proposal);
        await restore();
        await save();
        await sameId(confirmed, await lastWrite(proposal));
        assert.equal(await proposals.finalizeDue(), 0);
        assert.deepEqual(await kept(proposal), [
          {
            ...before,
            kind: what === "an edit" ? "edit" : "post",
            number: what === "an edit" ? 2 : 1,
            body: "Better words",
            created_by: agent,
          },
        ]);
        assert.deepEqual(
          (await comments(order))
            .map(says)
            .filter((said: Answer[]) => said[0] === "Better words"),
          [["Better words", null, "Sample Technician"]],
        );
      });
  });
});
