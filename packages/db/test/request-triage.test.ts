import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import pg from "pg";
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

// Triage in the database (#168, WO rule 3): a request is decided once, by a
// person, with who and when stamped from the actor; the first decision to
// reach Hum stands and a later one is refused `request_decided`.

const SETUP = "system:test-setup";
const HEX = "a".repeat(64);

interface Request extends RecordFields {
  state: string;
  work_order_id: string | null;
  reject_reason: string | null;
  decided_at: Date | null;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_role: string | null;
}

interface Place {
  site: Site;
  hall: RecordFields;
  motor: RecordFields;
  pump: RecordFields;
  planner: string;
  other: string;
}

async function setReason(tx: ActorTx, reason: string) {
  await tx.client.query("SELECT set_config('hum.reason', $1, true)", [reason]);
}

async function asRole(tx: ActorTx, role: string) {
  await setAuditContext(tx, { role: { role, company: false } });
}

function refusedWith(code: string) {
  return (err: unknown) =>
    err instanceof pg.DatabaseError && err.message === code;
}

describe("request triage in the database (#168)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let place: Place;

  before(async () => {
    ({ pool, close } = await freshDatabase());
    place = await withActor(pool, SETUP, async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Northfield Foods",
      });
      const site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Dallas Plant 02",
        code: "D02",
        time_zone: "UTC",
        currency: "USD",
      });
      const hall = await createRecord<RecordFields>(tx, "location", {
        site_id: site.id,
        name: "Line 3",
      });
      const motor = await createRecord<RecordFields>(tx, "asset", {
        site_id: site.id,
        location_id: hall.id,
        name: "Drive Motor M-304",
      });
      const pump = await createRecord<RecordFields>(tx, "asset", {
        site_id: site.id,
        location_id: hall.id,
        name: "Pump P-2",
      });
      const planner = await createRecord<RecordFields>(tx, "person", {
        organisation_id: org.id,
        name: "Priya Nair",
      });
      const other = await createRecord<RecordFields>(tx, "person", {
        organisation_id: org.id,
        name: "Lena Okafor",
      });
      return { site, hall, motor, pump, planner: planner.id, other: other.id };
    });
  });
  after(() => close());

  async function sent(assetId: string | null = place.motor.id) {
    return withActor(pool, place.planner, (tx) =>
      createRecord<Request>(tx, "request", {
        id: randomUUID(),
        site_id: place.site.id,
        asset_id: assetId,
        location_id: place.hall.id,
        description: "Squealing from the drive end since the changeover.",
        token_hash: randomUUID().replace(/-/g, "").padEnd(64, "0"),
        device_hash: HEX,
        ip_hash: HEX,
      }),
    );
  }

  function order(tx: ActorTx, assetId: string | null = place.motor.id) {
    return createRecord<RecordFields>(tx, "work_order", {
      site_id: place.site.id,
      asset_id: assetId,
      location_id: place.hall.id,
      title: "Replace drive-end bearing",
      work_type: "corrective",
      status: "approved",
      urgency: "high",
      priority: 1,
      target_from: new Date(),
      finish_by: new Date(Date.now() + 4 * 3_600_000),
    });
  }

  it("stamps who decided, in which role and when from the actor, whatever the writer sent", async () => {
    const request = await sent();
    const decided = await withActor(pool, place.planner, async (tx) => {
      await asRole(tx, "Planner");
      return updateRecord<Request>(tx, "request", request.id, {
        state: "rejected",
        reject_reason: "Already fixed",
        decided_by: place.other,
        decided_by_name: "Someone else",
        decided_at: new Date("2001-01-01T00:00:00Z"),
      });
    });
    assert.equal(decided.state, "rejected");
    assert.equal(decided.decided_by, place.planner);
    assert.equal(decided.decided_by_name, "Priya Nair");
    assert.equal(decided.decided_role, "Planner");
    assert.ok(
      decided.decided_at && Date.now() - decided.decided_at.getTime() < 60_000,
    );
    const entry = await pool.query(
      `SELECT created_by, after_value ->> 'state' AS state FROM audit_entry
       WHERE table_name = 'request' AND record_id = $1 AND action = 'update'`,
      [request.id],
    );
    assert.deepEqual(entry.rows, [
      { created_by: place.planner, state: "rejected" },
    ]);
  });

  it("refuses a rejection with no reason", async () => {
    const request = await sent();
    await assert.rejects(
      withActor(pool, place.planner, (tx) =>
        updateRecord(tx, "request", request.id, { state: "rejected" }),
      ),
      refusedWith("request_reason_required"),
    );
  });

  it("refuses a second decision: the first one stands", async () => {
    const request = await sent();
    await withActor(pool, place.other, (tx) =>
      updateRecord(tx, "request", request.id, {
        state: "rejected",
        reject_reason: "Not a maintenance job",
      }),
    );
    await assert.rejects(
      withActor(pool, place.planner, async (tx) => {
        const made = await order(tx);
        return updateRecord(tx, "request", request.id, {
          state: "approved",
          work_order_id: made.id,
          reject_reason: null,
        });
      }),
      refusedWith("request_decided"),
    );
    const kept = await pool.query<Request>(
      "SELECT * FROM request WHERE id = $1",
      [request.id],
    );
    assert.equal(kept.rows[0]?.decided_by, place.other);
    assert.equal(kept.rows[0]?.state, "rejected");
  });

  it("lets the first of two decisions racing for the row stand", async () => {
    const request = await sent();
    const first = await pool.connect();
    try {
      await first.query("BEGIN");
      await first.query("SELECT set_config('hum.actor', $1, true)", [
        place.other,
      ]);
      await first.query(
        "UPDATE request SET state = 'rejected', reject_reason = 'Already fixed' WHERE id = $1",
        [request.id],
      );
      const second = withActor(pool, place.planner, (tx) =>
        updateRecord(tx, "request", request.id, {
          state: "rejected",
          reject_reason: "Not enough detail to act on",
        }),
      );
      await new Promise((r) => setTimeout(r, 200));
      await first.query("COMMIT");
      await assert.rejects(second, refusedWith("request_decided"));
    } finally {
      first.release();
    }
  });

  it("approves only into a work order made with the decision, on the request's asset, once", async () => {
    const older = await withActor(pool, place.planner, (tx) => order(tx));
    const request = await sent();
    await assert.rejects(
      withActor(pool, place.planner, (tx) =>
        updateRecord(tx, "request", request.id, {
          state: "approved",
          work_order_id: older.id,
        }),
      ),
      refusedWith("request_work_order_not_new"),
    );
    await assert.rejects(
      withActor(pool, place.planner, async (tx) => {
        const elsewhere = await order(tx, place.pump.id);
        return updateRecord(tx, "request", request.id, {
          state: "approved",
          work_order_id: elsewhere.id,
        });
      }),
      refusedWith("request_work_order_not_new"),
    );
    const twin = await sent();
    await assert.rejects(
      withActor(pool, place.planner, async (tx) => {
        const made = await order(tx);
        await updateRecord(tx, "request", request.id, {
          state: "approved",
          work_order_id: made.id,
        });
        return updateRecord(tx, "request", twin.id, {
          state: "approved",
          work_order_id: made.id,
        });
      }),
      refusedWith("request_work_order_not_new"),
    );
    const approved = await withActor(pool, place.planner, async (tx) => {
      const made = await order(tx);
      return updateRecord<Request>(tx, "request", request.id, {
        state: "approved",
        work_order_id: made.id,
      });
    });
    assert.equal(approved.state, "approved");
    assert.equal(approved.decided_by_name, "Priya Nair");
  });

  it("merges only into a live, open work order at the request's site", async () => {
    const request = await sent();
    const cancelled = await withActor(pool, place.planner, async (tx) => {
      const made = await order(tx);
      await setReason(tx, "Duplicate");
      return updateRecord<RecordFields>(tx, "work_order", made.id, {
        status: "cancelled",
      });
    });
    await assert.rejects(
      withActor(pool, place.planner, (tx) =>
        updateRecord(tx, "request", request.id, {
          state: "merged",
          work_order_id: cancelled.id,
        }),
      ),
      refusedWith("request_work_order_locked"),
    );
    await assert.rejects(
      withActor(pool, place.planner, (tx) =>
        updateRecord(tx, "request", request.id, {
          state: "merged",
          work_order_id: randomUUID(),
        }),
      ),
      refusedWith("request_work_order_missing"),
    );
    const open = await withActor(pool, place.planner, (tx) => order(tx));
    const merged = await withActor(pool, place.planner, (tx) =>
      updateRecord<Request>(tx, "request", request.id, {
        state: "merged",
        work_order_id: open.id,
      }),
    );
    assert.equal(merged.state, "merged");
    assert.equal(merged.work_order_id, open.id);
  });

  it("refuses a decision from a requester or from Hum itself", async () => {
    const request = await sent();
    for (const actor of [`request:${request.id}`, "system:review-queue"])
      await assert.rejects(
        withActor(pool, actor, (tx) =>
          updateRecord(tx, "request", request.id, {
            state: "rejected",
            reject_reason: "Already fixed",
          }),
        ),
        refusedWith("request_decider"),
      );
  });

  it("never lets who or when change without a decision", async () => {
    const request = await sent();
    await assert.rejects(
      withActor(pool, place.planner, (tx) =>
        updateRecord(tx, "request", request.id, { decided_by: place.planner }),
      ),
      refusedWith("request_fixed"),
    );
    await withActor(pool, place.planner, (tx) =>
      updateRecord(tx, "request", request.id, {
        state: "rejected",
        reject_reason: "Already fixed",
      }),
    );
    await assert.rejects(
      withActor(pool, place.planner, (tx) =>
        updateRecord(tx, "request", request.id, {
          decided_by_name: "Someone else",
        }),
      ),
      refusedWith("request_fixed"),
    );
  });
});
