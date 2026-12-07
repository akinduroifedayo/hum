import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type CloseOutValues,
  DEFAULT_CLOSE_OUT_RULES,
  DEFAULT_PICK_LISTS,
} from "@hum/session";
import { createAiGateway } from "../src/ai.ts";
import { createCloseOutDrafts } from "../src/close-out-draft.ts";
import {
  type DraftFixture,
  GOOD_ANSWER,
  MANAGED,
  setUpDrafts,
} from "./close-out-draft-fixture.ts";

// An open AI draft holds Close (#165; WO rule 10: automatic closing waits
// until drafted fields are confirmed; WO rule 11: they can't be Closed
// until confirmed), even on a work type that requires only time worked.
// Drafting or ready holds Close by hand and automatic Close; failed,
// dismissed or confirmed holds nothing. Here Breakdown requires only time
// worked, and Corrective too, closing automatically.

const EMPTY: CloseOutValues = {
  problem: null,
  cause: null,
  remedy: null,
  parts_used: null,
  note: null,
};

describe("an open AI draft holds Close (#165)", () => {
  let f: DraftFixture;

  before(async () => {
    f = await setUpDrafts();
    await withActor(f.h.pool, "system:migration", (tx) =>
      createRecord(tx, "site_closeout_setting", {
        site_id: f.site.id,
        rules: JSON.stringify({
          ...DEFAULT_CLOSE_OUT_RULES,
          breakdown: { required: ["time"], close_automatically: false },
          corrective: { required: ["time"], close_automatically: true },
        }),
        lists: JSON.stringify(DEFAULT_PICK_LISTS),
      }),
    );
  });
  after(() => f.h.close());

  const move = (who: string, wo: string, kind: string, from: string) =>
    f.call(who, "POST", `/api/work-orders/${wo}/${kind}`, { from });
  const status = async (wo: string) =>
    (await f.call("Dana", "GET", `/api/work-orders/${wo}`)).body.work_order
      ?.status;
  const draftCommand = (wo: string, path: string, body: object = {}) =>
    f.call("Dana", "POST", `/api/work-orders/${wo}/close-out/draft/${path}`, {
      ...body,
    });
  const confirm = async (wo: string) =>
    draftCommand(wo, "confirm", {
      seen: EMPTY,
      proposal: (await f.draftOf(wo))?.proposal,
      edits: { follow_up: null },
    });

  it("refuses Close by hand while the draft is ready, and closes once it is confirmed", async () => {
    const wo = await f.inProgress();
    await f.record(wo);
    assert.equal((await f.draftOf(wo))?.state, "ready");
    const done = await move("Dana", wo, "complete", "in_progress");
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const early = await move("Supervisor", wo, "close", "complete");
    assert.equal(early.status, 409, JSON.stringify(early.body));
    assert.equal(early.body.error, "work_order_closeout_unconfirmed");
    assert.equal(await status(wo), "complete");
    const confirmed = await confirm(wo);
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    const closed = await move("Supervisor", wo, "close", "complete");
    assert.equal(closed.status, 200, JSON.stringify(closed.body));
    assert.equal(closed.body.work_order?.status, "closed");
  });

  it("doesn't hold Close once the draft is dismissed or failed", async () => {
    const dismissed = await f.inProgress();
    await f.record(dismissed);
    await move("Dana", dismissed, "complete", "in_progress");
    const set = await draftCommand(dismissed, "dismiss");
    assert.equal(set.status, 200, JSON.stringify(set.body));
    const closed = await move("Supervisor", dismissed, "close", "complete");
    assert.equal(closed.status, 200, JSON.stringify(closed.body));

    f.reply.next = { status: 200, body: { transcript: 42 } };
    try {
      const failed = await f.inProgress();
      await f.record(failed);
      assert.equal((await f.draftOf(failed))?.state, "failed");
      await move("Dana", failed, "complete", "in_progress");
      const ok = await move("Supervisor", failed, "close", "complete");
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
    } finally {
      f.reply.next = { status: 200, body: GOOD_ANSWER };
    }
  });

  it("waits to close automatically while the draft is ready, then closes on the confirm", async () => {
    const wo = await f.inProgress("corrective");
    await f.record(wo);
    const done = await move("Dana", wo, "complete", "in_progress");
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.work_order?.status, "complete");
    assert.equal(await status(wo), "complete");
    const confirmed = await confirm(wo);
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    assert.equal(await status(wo), "closed");
    const closedBy = await f.h.pool.query<{ updated_by: string }>(
      "SELECT updated_by FROM work_order WHERE id = $1",
      [wo],
    );
    assert.equal(closedBy.rows[0]?.updated_by, "system:auto-close");
  });

  it("closes automatically once the draft is dismissed", async () => {
    const wo = await f.inProgress("corrective");
    await f.record(wo);
    await move("Dana", wo, "complete", "in_progress");
    assert.equal(await status(wo), "complete");
    const set = await draftCommand(wo, "dismiss");
    assert.equal(set.status, 200, JSON.stringify(set.body));
    assert.equal(await status(wo), "closed");
  });

  it("holds Close while Hum is drafting, and closes automatically when the draft fails", async () => {
    const wo = await f.inProgress("corrective");
    f.reply.next = "hold";
    const recording = f.record(wo);
    while ((await f.draftOf(wo))?.state !== "drafting")
      await new Promise((r) => setTimeout(r, 20));
    f.reply.next = { status: 200, body: GOOD_ANSWER };
    try {
      const done = await move("Dana", wo, "complete", "in_progress");
      assert.equal(done.status, 200, JSON.stringify(done.body));
      assert.equal(done.body.work_order?.status, "complete");
      const early = await move("Supervisor", wo, "close", "complete");
      assert.equal(early.body.error, "work_order_closeout_unconfirmed");

      // The cut-off call is sent again and the provider answers nonsense.
      const later = createCloseOutDrafts({
        pool: f.h.appPool,
        gateway: createAiGateway({
          pool: f.h.appPool,
          config: MANAGED,
          fetch: async (_url, init) =>
            init?.body
              ? Response.json({ transcript: 42 })
              : new Response(null, { status: 204 }),
        }),
        now: () => Date.now() + 10 * 60 * 1000,
      });
      assert.equal(await later.sweep(), 1);
      await later.idle();
      assert.equal((await f.draftOf(wo))?.state, "failed");
      assert.equal(await status(wo), "closed");
    } finally {
      // The cut-off answer arrives late and is dropped.
      f.release();
      await recording;
    }
  });
});
