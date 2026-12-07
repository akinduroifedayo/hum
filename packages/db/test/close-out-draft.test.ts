import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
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

// AI close-out drafts in the database (#165; WO rules 10, 11; AI rules 4,
// 6, 9). Sample: WO-1048 Pneumatic gripper air leak at manifold, Dana
// Reyes's 0:42 note, Sam Kim confirming in her place.

interface DraftRow extends RecordFields {
  state: string;
  attempts: number;
  decided_by: string | null;
  decided_by_name: string | null;
  confirmed_at: Date | null;
  language: string;
  source_digest: string;
}

const proposal = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "wear", text: "Wear" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "O-ring 12 mm", quantity: 2 }],
  follow_up: { title: "Check manifold seals on CP-03" },
};

describe("AI close-out drafts in the database (#165)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let site: Site;
  let hall: RecordFields;
  let dana: string;
  let sam: string;

  const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
    withActor(pool, actor, fn);
  const ai = <T>(fn: (tx: ActorTx) => Promise<T>) => as("system:ai", fn);

  async function refused(fn: () => Promise<unknown>, code: string) {
    await assert.rejects(fn, (err: Error) => err.message === code);
  }

  async function newOrder(): Promise<RecordFields> {
    return as("system:migration", (tx) =>
      createRecord<RecordFields>(tx, "work_order", {
        site_id: site.id,
        location_id: hall.id,
        title: "Pneumatic gripper air leak at manifold",
        work_type: "breakdown",
        status: "approved",
        urgency: "high",
        priority: 1,
        target_from: new Date(),
        finish_by: new Date(Date.now() + 4 * 3_600_000),
      }),
    );
  }

  /** Dana's recording on the work order, uploaded and verified. */
  async function recording(orderId: string, verified = true): Promise<string> {
    const bytes = Buffer.from(`note for ${orderId}`);
    const part = createHash("sha256").update(bytes).digest();
    const id = randomUUID();
    await as(dana, async (tx) => {
      await createRecord(tx, "media", {
        id,
        site_id: site.id,
        work_order_id: orderId,
        kind: "recording",
        mime_type: "audio/mp4",
        byte_size: bytes.length,
        part_size: 64 * 1024,
        part_count: 1,
        duration_ms: 42_000,
        digest: createHash("sha256").update(part).digest("hex"),
      });
      if (!verified) return;
      await tx.client.query(
        `INSERT INTO media_part (site_id, media_id, part_index, byte_size, sha256, data)
         VALUES ($1, $2, 0, $3, $4, $5)`,
        [site.id, id, bytes.length, part.toString("hex"), bytes],
      );
      await updateRecord(tx, "media", id, { verified_at: new Date() });
    });
    return id;
  }

  async function draft(orderId: string, mediaId: string): Promise<DraftRow> {
    return ai((tx) =>
      createRecord<DraftRow>(tx, "closeout_draft", {
        id: orderId,
        site_id: site.id,
        state: "drafting",
        source_media_id: mediaId,
        source_digest: "",
        language: "en",
      }),
    );
  }

  const ready = (orderId: string) =>
    ai((tx) =>
      updateRecord<DraftRow>(tx, "closeout_draft", orderId, {
        state: "ready",
        transcript: "La pinza perdía aire en el colector.",
        spoken_language: "es",
        proposal: JSON.stringify(proposal),
      }),
    );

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
      hall = await createRecord<RecordFields>(tx, "location", {
        site_id: site.id,
        name: "Line 3",
      });
    });
  });
  after(() => close());

  it("gives every site English until an Admin picks a language", async () => {
    const res = await pool.query<{ language: string }>(
      "SELECT language FROM site WHERE id = $1",
      [site.id],
    );
    assert.equal(res.rows[0]?.language, "en");
    await refused(
      () =>
        as("system:migration", (tx) =>
          updateRecord(tx, "site", site.id, { language: "English" }),
        ),
      'new row for relation "site" violates check constraint "site_language_check"',
    );
  });

  it("lets only Hum start a draft, from a verified recording on the work order", async () => {
    const order = await newOrder();
    const unverified = await recording(order.id, false);
    await refused(
      () => draft(order.id, unverified),
      "work_order_closeout_draft_invalid",
    );
    const note = await recording(order.id);
    await refused(
      () =>
        as(dana, (tx) =>
          createRecord(tx, "closeout_draft", {
            id: order.id,
            site_id: site.id,
            state: "drafting",
            source_media_id: note,
            source_digest: "",
            language: "en",
          }),
        ),
      "work_order_closeout_draft_kept",
    );
    const made = await draft(order.id, note);
    assert.equal(made.state, "drafting");
    assert.equal(made.attempts, 1);
    assert.match(made.source_digest, /^[0-9a-f]{64}$/);
  });

  it("moves between drafting, ready and failed only as Hum, counting each try", async () => {
    const order = await newOrder();
    const note = await recording(order.id);
    await draft(order.id, note);
    await ai((tx) =>
      updateRecord(tx, "closeout_draft", order.id, {
        state: "failed",
        failed_reason: "unreachable",
      }),
    );
    const retried = await ai((tx) =>
      updateRecord<DraftRow>(tx, "closeout_draft", order.id, {
        state: "drafting",
        failed_reason: null,
      }),
    );
    assert.equal(retried.attempts, 2);
    const done = await ready(order.id);
    assert.equal(done.state, "ready");
    await refused(
      () =>
        ai((tx) =>
          updateRecord(tx, "closeout_draft", order.id, {
            proposal: JSON.stringify({ ...proposal, follow_up: null }),
          }),
        ),
      "work_order_closeout_draft_kept",
    );
    await refused(
      () =>
        as(dana, (tx) =>
          updateRecord(tx, "closeout_draft", order.id, {
            proposal: JSON.stringify({ ...proposal, cause: null }),
          }),
        ),
      "work_order_closeout_draft_kept",
    );
  });

  it("stamps who confirmed and when, once, and keeps the decision final", async () => {
    const order = await newOrder();
    await draft(order.id, await recording(order.id));
    await refused(
      () =>
        as(dana, (tx) =>
          updateRecord(tx, "closeout_draft", order.id, { state: "confirmed" }),
        ),
      "work_order_closeout_draft_kept",
    );
    await ready(order.id);
    const confirmed = await as(dana, (tx) =>
      updateRecord<DraftRow>(tx, "closeout_draft", order.id, {
        state: "confirmed",
        decided_by: sam,
      }),
    );
    assert.equal(confirmed.decided_by, dana);
    assert.equal(confirmed.decided_by_name, "Dana Reyes");
    assert.ok(confirmed.confirmed_at instanceof Date);
    await refused(
      () =>
        as(dana, (tx) =>
          updateRecord(tx, "closeout_draft", order.id, { state: "dismissed" }),
        ),
      "work_order_closeout_draft_decided",
    );
    await refused(
      () =>
        ai((tx) =>
          updateRecord(tx, "closeout_draft", order.id, { state: "drafting" }),
        ),
      "work_order_closeout_draft_decided",
    );
  });

  it("keeps a ledger row per decided field only from the person who confirmed", async () => {
    const order = await newOrder();
    await draft(order.id, await recording(order.id));
    await ready(order.id);
    const row = {
      site_id: site.id,
      work_order_id: order.id,
      field: "cause",
      decision: "edited",
      ai_value: JSON.stringify(proposal.cause),
      saved_value: JSON.stringify({
        key: "other",
        text: "Hose rubbed on guard",
      }),
      decided_for: dana,
      confirm_reason: "has_left",
    };
    const insert = (tx: ActorTx) =>
      tx.client.query<{ decided_by_name: string; decided_for_name: string }>(
        `INSERT INTO closeout_ai_field (site_id, work_order_id, field, decision, ai_value,
           saved_value, decided_for, confirm_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING decided_by_name, decided_for_name`,
        Object.values(row),
      );
    await refused(() => as(sam, insert), "work_order_closeout_draft_invalid");
    await refused(() => ai(insert), "work_order_closeout_draft_needs_person");
    const kept = await as(sam, async (tx) => {
      await updateRecord(tx, "closeout_draft", order.id, {
        state: "confirmed",
      });
      return insert(tx);
    });
    assert.deepEqual(kept.rows[0], {
      decided_by_name: "Sam Kim",
      decided_for_name: "Dana Reyes",
    });
    await assert.rejects(
      as(sam, (tx) =>
        tx.client.query("UPDATE closeout_ai_field SET decision = 'confirmed'"),
      ),
    );
    const audit = await pool.query<{ created_by: string; table_name: string }>(
      "SELECT created_by, table_name FROM audit_entry WHERE table_name = 'closeout_ai_field'",
    );
    assert.deepEqual(audit.rows, [
      { created_by: sam, table_name: "closeout_ai_field" },
    ]);
  });

  it("lets Complete go without typed fields only while Hum says a draft is pending", async () => {
    const order = await newOrder();
    const refusal = async (pending: boolean) =>
      as(dana, async (tx) => {
        if (pending)
          await tx.client.query(
            "SELECT set_config('hum.closeout_draft_pending', $1, true)",
            [order.id],
          );
        const res = await tx.client.query<{
          complete: string | null;
          close: string | null;
        }>(
          `SELECT hum_closeout_complete_refusal(w) AS complete, hum_closeout_refusal(w) AS close
           FROM work_order w WHERE id = $1`,
          [order.id],
        );
        return res.rows[0];
      });
    // No recording yet: the typed fields hold Complete.
    assert.deepEqual(await refusal(true), {
      complete: "work_order_closeout_incomplete",
      close: "work_order_closeout_incomplete",
    });
    await recording(order.id, false);
    // Time worked still holds Complete with a draft pending.
    assert.deepEqual(await refusal(true), {
      complete: "work_order_closeout_incomplete",
      close: "work_order_closeout_incomplete",
    });
    // A site that doesn't ask for time on Breakdown.
    const three = {
      problem: [
        { key: "leaking", name: "Leaking", retired_at: null, retired_by: null },
      ],
      cause: [
        { key: "wear", name: "Wear", retired_at: null, retired_by: null },
      ],
      remedy: [
        {
          key: "replaced",
          name: "Replaced part",
          retired_at: null,
          retired_by: null,
        },
      ],
    };
    const types = [
      "breakdown",
      "corrective",
      "preventive",
      "inspection",
      "safety",
      "improvement",
    ];
    await as("system:migration", (tx) =>
      createRecord(tx, "site_closeout_setting", {
        site_id: site.id,
        rules: JSON.stringify(
          Object.fromEntries(
            types.map((t) => [
              t,
              {
                required: ["problem", "cause", "remedy", "parts"],
                close_automatically: false,
              },
            ]),
          ),
        ),
        lists: JSON.stringify(Object.fromEntries(types.map((t) => [t, three]))),
      }),
    );
    assert.deepEqual(await refusal(true), {
      complete: null,
      close: "work_order_closeout_incomplete",
    });
    // Without Hum saying so, Complete waits as before.
    assert.deepEqual(await refusal(false), {
      complete: "work_order_closeout_incomplete",
      close: "work_order_closeout_incomplete",
    });
  });

  it("holds Close while the draft is drafting or ready, whatever the work type requires, and Complete as before", async () => {
    // The site, whose setting the test above saved, now requires nothing.
    const rules = JSON.stringify(
      Object.fromEntries(
        [
          "breakdown",
          "corrective",
          "preventive",
          "inspection",
          "safety",
          "improvement",
        ].map((t) => [t, { required: [], close_automatically: false }]),
      ),
    );
    await as("system:migration", async (tx) => {
      const row = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_closeout_setting WHERE site_id = $1",
        [site.id],
      );
      assert.ok(row.rows[0], "the site's close-out setting");
      await updateRecord(tx, "site_closeout_setting", row.rows[0].id, {
        rules,
      });
    });
    const refusal = async (orderId: string) =>
      (
        await as(dana, (tx) =>
          tx.client.query<{ complete: string | null; close: string | null }>(
            `SELECT hum_closeout_complete_refusal(w) AS complete, hum_closeout_refusal(w) AS close
             FROM work_order w WHERE id = $1`,
            [orderId],
          ),
        )
      ).rows[0];
    const free = { complete: null, close: null };
    const held = { complete: null, close: "work_order_closeout_unconfirmed" };

    const confirmed = await newOrder();
    assert.deepEqual(await refusal(confirmed.id), free);
    await draft(confirmed.id, await recording(confirmed.id));
    assert.deepEqual(await refusal(confirmed.id), held, "drafting");
    await ready(confirmed.id);
    assert.deepEqual(await refusal(confirmed.id), held, "ready");
    await as(dana, (tx) =>
      updateRecord(tx, "closeout_draft", confirmed.id, { state: "confirmed" }),
    );
    assert.deepEqual(await refusal(confirmed.id), free, "confirmed");

    const failed = await newOrder();
    await draft(failed.id, await recording(failed.id));
    await ai((tx) =>
      updateRecord(tx, "closeout_draft", failed.id, {
        state: "failed",
        failed_reason: "malformed",
      }),
    );
    assert.deepEqual(await refusal(failed.id), free, "failed");

    const dismissed = await newOrder();
    await draft(dismissed.id, await recording(dismissed.id));
    await as(dana, (tx) =>
      updateRecord(tx, "closeout_draft", dismissed.id, { state: "dismissed" }),
    );
    assert.deepEqual(await refusal(dismissed.id), free, "dismissed");
  });

  it("holds Complete again once someone dismisses the draft", async () => {
    const order = await newOrder();
    await draft(order.id, await recording(order.id));
    await as(dana, (tx) =>
      updateRecord(tx, "closeout_draft", order.id, { state: "dismissed" }),
    );
    const res = await as(dana, async (tx) => {
      await tx.client.query(
        "SELECT set_config('hum.closeout_draft_pending', $1, true)",
        [order.id],
      );
      return tx.client.query<{ pending: boolean }>(
        "SELECT hum_closeout_draft_pending(w) AS pending FROM work_order w WHERE id = $1",
        [order.id],
      );
    });
    assert.equal(res.rows[0]?.pending, false);
  });
});
