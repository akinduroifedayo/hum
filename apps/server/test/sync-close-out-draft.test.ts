import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { CloseOutValues, DraftProposal } from "@hum/session";
import {
  type Change,
  type Json,
  mediaDigest,
  type Receipt,
  sha256,
} from "@hum/sync";
import { type DraftFixture, setUpDrafts } from "./close-out-draft-fixture.ts";

// Close-out drafts from phones (#165; WO rules 11, 18; AI rule 4). Offline
// with AI on, the technician records the note and marks Complete; Hum
// drafts after sync; the confirm comes back from the phone as a close-out
// command, and one that arrives after Close waits in the review queue.

const PROPOSAL: DraftProposal = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "wear", text: "Wear" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "O-ring 12 mm", quantity: 2 }],
  follow_up: { title: "Check manifold seals on CP-03" },
};

const EMPTY: CloseOutValues = {
  problem: null,
  cause: null,
  remedy: null,
  parts_used: null,
  note: null,
};

describe("close-out drafts from phones (#165)", () => {
  let f: DraftFixture;

  before(async () => {
    f = await setUpDrafts();
  });
  after(() => f.h.close());

  const identity = async (who: string) => {
    const session = await f.h.signIn(f.id(who));
    return {
      person_id: f.id(who),
      device_id: session.device_id,
      client: "phone" as const,
    };
  };

  const change = (
    fields: Partial<Change> &
      Pick<Change, "table" | "record_id" | "op" | "fields">,
  ): Change => ({
    change_id: randomUUID(),
    site_id: f.site.id,
    base: {},
    made_at: new Date().toISOString(),
    made_offline: true,
    ...fields,
  });

  const command = (wo: string, fields: Record<string, unknown>) =>
    change({
      table: "work_order_closeout",
      record_id: wo,
      op: "command",
      fields: fields as Record<string, Json>,
    });

  it("takes an offline note and Complete with no typed fields, drafts after sync, and takes the confirm from the phone", async () => {
    const wo = await f.inProgress();
    const bytes = randomBytes(3000);
    const media = randomUUID();
    const dana = await identity("Dana");
    const receipts: Receipt[] = await f.h.sync.push(dana, [
      change({
        table: "media",
        record_id: media,
        op: "create",
        fields: {
          work_order_id: wo,
          kind: "recording",
          mime_type: "audio/mp4",
          byte_size: bytes.length,
          part_size: 64 * 1024,
          part_count: 1,
          duration_ms: 42_000,
          digest: mediaDigest([sha256(bytes)]),
        },
      }),
      change({
        table: "work_order",
        record_id: wo,
        op: "command",
        fields: { kind: "complete", from: "in_progress" },
      }),
    ]);
    assert.deepEqual(
      receipts.map((r) => r.outcome),
      ["applied", "applied"],
      JSON.stringify(receipts),
    );

    // The phone pulls: it learns the site drafts, and has no draft yet.
    const phone = await f.h.device(f.id("Dana"), "dana-draft");
    await phone.engine.pull();
    assert.equal(phone.store.closeOutDrafting(f.site.id), true);
    assert.equal(phone.store.record("closeout_draft", wo), undefined);

    const put = await f.call(
      "Dana",
      "PUT",
      `/api/media/${media}/parts/0`,
      bytes,
      {
        "x-hum-part-sha256": Buffer.from(sha256(bytes)).toString("hex"),
      },
    );
    assert.equal(put.status, 200);
    await f.h.closeOutDrafts.idle();
    await phone.engine.pull();
    const pulled = phone.store.record("closeout_draft", wo);
    assert.equal(pulled?.data.state, "ready");
    assert.deepEqual(pulled?.data.proposal, PROPOSAL);

    const [confirmed] = await f.h.sync.push(dana, [
      command(wo, {
        kind: "confirm_draft",
        seen: EMPTY,
        proposal: PROPOSAL,
        edits: {},
      }),
    ]);
    assert.equal(confirmed?.outcome, "applied", JSON.stringify(confirmed));
    await phone.engine.pull();
    assert.equal(
      phone.store.record("closeout_draft", wo)?.data.state,
      "confirmed",
    );
    assert.equal(
      phone.store
        .records("closeout_ai_field")
        .filter((r) => r.data.work_order_id === wo).length,
      5,
    );
    assert.equal(
      phone.store.record("work_order_closeout", wo)?.data.confirmed_by,
      f.id("Dana"),
    );
  });

  it("tells a phone no site drafts while Structured close-out is off", async () => {
    await f.feature(false);
    try {
      const phone = await f.h.device(f.id("Dana"), "dana-off");
      await phone.engine.pull();
      assert.equal(phone.store.closeOutDrafting(f.site.id), false);
    } finally {
      await f.feature(true);
    }
  });

  it("keeps a draft confirm that reaches Hum after Close as late, for the review queue (WO rule 18)", async () => {
    const wo = await f.inProgress();
    await f.record(wo);
    const done = await f.call(
      "Dana",
      "POST",
      `/api/work-orders/${wo}/complete`,
      {
        from: "in_progress",
      },
    );
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const planner = await f.call(
      "Planner",
      "POST",
      `/api/work-orders/${wo}/close-out/draft/confirm-for`,
      {
        seen: EMPTY,
        proposal: PROPOSAL,
        edits: { follow_up: null },
        for: f.id("Dana"),
        reason: "other",
        note: "Off sick today",
      },
    );
    assert.equal(planner.status, 200, JSON.stringify(planner.body));
    const closed = await f.call(
      "Supervisor",
      "POST",
      `/api/work-orders/${wo}/close`,
      {
        from: "complete",
      },
    );
    assert.equal(closed.status, 200, JSON.stringify(closed.body));

    const [late] = await f.h.sync.push(await identity("Dana"), [
      command(wo, {
        kind: "confirm_draft",
        seen: EMPTY,
        proposal: PROPOSAL,
        edits: {},
      }),
    ]);
    assert.equal(late?.outcome, "late", JSON.stringify(late));
    const detail = (await f.call("Supervisor", "GET", `/api/work-orders/${wo}`))
      .body;
    assert.deepEqual(
      detail.late_closeout?.map((l) => [l.kind, l.late_reason, l.status]),
      [["confirm_draft", "closed", "open"]],
    );
    assert.equal(detail.closeout?.confirmed_by_name, "Priya Nair");
  });
});
