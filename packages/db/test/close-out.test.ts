import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Close-out by hand in the database (#162; WO rules 11 and 23). Sample:
// WO-1048 Pneumatic gripper air leak at manifold, Dana Reyes and Sam Kim.

interface CloseOutRow extends RecordFields {
  cause: { key: string; text: string } | null;
  confirmed_at: Date | null;
  confirmed_by: string | null;
  confirmed_by_name: string | null;
  confirmed_for: string | null;
  confirmed_for_name: string | null;
}

const lists = () => {
  const three = {
    problem: [
      { key: "leaking", name: "Leaking", retired_at: null, retired_by: null },
    ],
    cause: [{ key: "wear", name: "Wear", retired_at: null, retired_by: null }],
    remedy: [
      {
        key: "replaced",
        name: "Replaced part",
        retired_at: null,
        retired_by: null,
      },
    ],
  };
  return Object.fromEntries(
    [
      "breakdown",
      "corrective",
      "preventive",
      "inspection",
      "safety",
      "improvement",
    ].map((t) => [t, three]),
  );
};

describe("close-out in the database (#162)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let site: Site;
  let order: RecordFields;
  let dana: string;
  let sam: string;

  async function asDana<T>(fn: (tx: ActorTx) => Promise<T>) {
    return withActor(pool, dana, fn);
  }
  async function refusal(): Promise<string | null> {
    const res = await pool.query<{ refusal: string | null }>(
      "SELECT hum_closeout_refusal(w) AS refusal FROM work_order w WHERE id = $1",
      [order.id],
    );
    return res.rows[0]?.refusal ?? null;
  }

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, "system:migration", async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Northfield Foods",
      });
      site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Dallas Plant 02",
        code: "D02",
        time_zone: "UTC",
        currency: "USD",
      });
      const person = async (name: string) =>
        (
          await createRecord<RecordFields>(tx, "person", {
            organisation_id: org.id,
            name,
          })
        ).id;
      dana = await person("Dana Reyes");
      sam = await person("Sam Kim");
      const hall = await createRecord<RecordFields>(tx, "location", {
        site_id: site.id,
        name: "Line 3",
      });
      order = await createRecord<RecordFields>(tx, "work_order", {
        site_id: site.id,
        location_id: hall.id,
        title: "Pneumatic gripper air leak at manifold",
        work_type: "breakdown",
        status: "approved",
        urgency: "high",
        priority: 1,
        target_from: new Date(),
        finish_by: new Date(Date.now() + 4 * 3_600_000),
      });
    });
  });
  after(() => close());

  it("waits for every field Breakdown requires, then for the confirm", async () => {
    assert.equal(await refusal(), "work_order_closeout_incomplete");
    await asDana((tx) =>
      createRecord(tx, "work_order_closeout", {
        id: order.id,
        site_id: site.id,
        problem: JSON.stringify({ key: "leaking", text: "Leaking" }),
        cause: JSON.stringify({
          key: "other",
          text: "Hose rubbed on the guard",
        }),
        remedy: JSON.stringify({ key: "replaced", text: "Replaced part" }),
        parts_used: JSON.stringify([]),
      }),
    );
    // Time worked is the time people logged, never typed.
    assert.equal(await refusal(), "work_order_closeout_incomplete");
    // A site that doesn't ask for time on Breakdown.
    await withActor(pool, "system:migration", (tx) =>
      createRecord(tx, "site_closeout_setting", {
        site_id: site.id,
        rules: JSON.stringify({
          ...Object.fromEntries(
            [
              "corrective",
              "preventive",
              "inspection",
              "safety",
              "improvement",
            ].map((t) => [
              t,
              { required: ["time"], close_automatically: false },
            ]),
          ),
          breakdown: {
            required: ["problem", "cause", "remedy", "parts"],
            close_automatically: false,
          },
        }),
        lists: JSON.stringify(lists()),
      }),
    );
    assert.equal(await refusal(), "work_order_closeout_unconfirmed");
    await asDana((tx) =>
      updateRecord(tx, "work_order_closeout", order.id, {
        confirmed_at: new Date(),
      }),
    );
    assert.equal(await refusal(), null);
  });

  it("stamps who confirmed and for whom, and an edit afterwards needs a new confirm", async () => {
    const forDana = await withActor(pool, sam, (tx) =>
      updateRecord<CloseOutRow>(tx, "work_order_closeout", order.id, {
        confirmed_at: new Date(0),
        confirmed_for: dana,
        confirm_reason: "has_left",
      }),
    );
    assert.equal(forDana.confirmed_by, sam);
    assert.equal(forDana.confirmed_by_name, "Sam Kim");
    assert.equal(forDana.confirmed_for_name, "Dana Reyes");
    assert.ok((forDana.confirmed_at as Date).getTime() > 0);

    // Dana's own confirm afterwards is hers alone.
    const hers = await asDana((tx) =>
      updateRecord<CloseOutRow>(tx, "work_order_closeout", order.id, {
        confirmed_at: new Date(1),
        confirmed_for: null,
        confirm_reason: null,
      }),
    );
    assert.equal(hers.confirmed_by, dana);
    assert.equal(hers.confirmed_for, null);
    assert.equal(hers.confirmed_for_name, null);

    const edited = await asDana((tx) =>
      updateRecord<CloseOutRow>(tx, "work_order_closeout", order.id, {
        cause: JSON.stringify({ key: "wear", text: "Wear" }),
      }),
    );
    assert.equal(edited.confirmed_at, null);
    assert.equal(edited.confirmed_for, null);
    assert.equal(await refusal(), "work_order_closeout_unconfirmed");
  });

  it("refuses confirming in your own place, a hand-set confirmer, and bad values", async () => {
    await assert.rejects(
      asDana((tx) =>
        updateRecord(tx, "work_order_closeout", order.id, {
          confirmed_at: new Date(),
          confirmed_for: dana,
          confirm_reason: "has_left",
        }),
      ),
      /work_order_closeout_confirm_for_invalid/,
    );
    await assert.rejects(
      asDana((tx) =>
        updateRecord(tx, "work_order_closeout", order.id, {
          confirmed_by_name: "Someone else",
        }),
      ),
      /work_order_closeout_kept/,
    );
    for (const bad of [
      { cause: JSON.stringify({ key: "other", text: " padded " }) },
      { parts_used: JSON.stringify([{ name: "Fitting", quantity: 0 }]) },
      { parts_used: JSON.stringify([{ name: "Fitting" }]) },
    ])
      await assert.rejects(
        asDana((tx) => updateRecord(tx, "work_order_closeout", order.id, bad)),
        /violates check constraint/,
      );
  });

  it("never removes a list entry", async () => {
    const shorter = lists();
    (shorter.breakdown as { problem: unknown[] }).problem = [];
    await assert.rejects(
      withActor(pool, "system:migration", async (tx) => {
        const row = await tx.client.query<{ id: string }>(
          "SELECT id FROM site_closeout_setting WHERE site_id = $1",
          [site.id],
        );
        await updateRecord(
          tx,
          "site_closeout_setting",
          row.rows[0]?.id as string,
          {
            lists: JSON.stringify({ ...lists(), breakdown: shorter.breakdown }),
          },
        );
      }),
      /closeout_entry_kept/,
    );
  });
});
