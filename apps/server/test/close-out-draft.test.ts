import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { DEFAULT_PICK_LISTS, draftOffer } from "@hum/session";
import { createAiGateway } from "../src/ai.ts";
import { createCloseOutDrafts } from "../src/close-out-draft.ts";
import {
  type DraftFixture,
  GOOD_ANSWER,
  MANAGED,
  setUpDrafts,
} from "./close-out-draft-fixture.ts";

// Drafting a close-out from a recording (#165; WO rule 11; AI rules 1, 4,
// 8, 9). Hum sends the recording to the site's AI destination once it is
// verified, keeps the answer as the work order's draft written as Hum, and
// keeps typed fields through drafting, failure and Try again.

const OTHER_CAUSE = { key: "other", text: "Hose rubbed on the guard" };

describe("drafting a close-out from a recording (#165)", () => {
  let f: DraftFixture;

  before(async () => {
    f = await setUpDrafts();
  });
  after(() => f.h.close());

  it("drafts once the recording is verified, as Hum, sending only what the Admin sees listed", async () => {
    const wo = await f.inProgress();
    const linked = randomUUID();
    assert.equal(
      (
        await f.call("Dana", "POST", "/api/comments", {
          id: linked,
          table: "work_order",
          record: wo,
          body: "Look at the worn seal",
        })
      ).status,
      201,
    );
    const withdrawn = randomUUID();
    assert.equal(
      (
        await f.call("Dana", "POST", "/api/comments", {
          id: withdrawn,
          table: "work_order",
          record: wo,
          body: "Earlier observation",
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await f.call("Dana", "POST", `/api/comments/${withdrawn}/versions`, {
          id: randomUUID(),
          kind: "withdraw",
        })
      ).status,
      201,
    );
    await f.record(wo, { kind: "photo", size: 2000 });
    const before = f.sent.length;
    const note = await f.record(wo, { upload: false });
    assert.equal(f.sent.length, before, "nothing is sent before the upload");
    assert.equal(await f.draftOf(wo), null);

    const again = await f.record(wo);
    const draft = await f.draftOf(wo);
    assert.equal(draft?.state, "ready");
    assert.equal(draft?.source_media_id, again);
    assert.notEqual(draft?.source_media_id, note);
    assert.equal(draft?.transcript, GOOD_ANSWER.transcript);
    assert.equal(draft?.spoken_language, "es");
    assert.equal(draft?.language, "en");
    assert.deepEqual(draft?.proposal, {
      problem: { key: "leaking", text: "Leaking" },
      cause: { key: "wear", text: "Wear" },
      remedy: { key: "replaced", text: "Replaced part" },
      parts_used: [{ name: "O-ring 12 mm", quantity: 2 }],
      follow_up: { title: "Check manifold seals on CP-03" },
    });

    const request = f.sent.at(-1);
    assert.ok(request);
    assert.equal(request?.feature, "structured_close_out");
    assert.deepEqual(Object.keys(request?.data ?? {}).sort(), [
      "asset",
      "comments",
      "language",
      "photos",
      "pick_lists",
      "recording",
      "typed",
      "work_type",
    ]);
    const sources = (request.data.comments as string[]).map(
      (source) => JSON.parse(source) as { id: string; body: string },
    );
    assert.deepEqual(
      sources.map(({ id, body }) => [id, body]),
      [[linked, "Look at the worn seal"]],
    );
    assert.equal(request?.data.work_type, "breakdown");
    assert.equal(request?.data.language, "en");
    assert.equal(request?.data.asset, "Case Packer CP-04 · Line 3");
    assert.equal(
      Buffer.from(String(request?.data.recording), "base64").length,
      3000,
    );
    assert.equal((request?.data.photos as string[] | undefined)?.length, 1);

    const audit = await f.h.pool.query<{ created_by: string; action: string }>(
      "SELECT created_by, action FROM audit_entry WHERE table_name = 'closeout_draft' AND record_id = $1 ORDER BY id",
      [wo],
    );
    assert.deepEqual(
      audit.rows.map((r) => [r.action, r.created_by]),
      [
        ["create", "system:ai"],
        ["update", "system:ai"],
      ],
    );
  });

  it("names the agent or integration that wrote a comment, never as a person (#1473)", async () => {
    const wo = await f.inProgress();
    const said = await f.call("Dana", "POST", "/api/comments", {
      id: randomUUID(),
      table: "work_order",
      record: wo,
      body: "Look at the worn seal",
    });
    assert.equal(said.status, 201);
    for (const [kind, name] of [
      ["agent", "Plant Copilot"],
      ["integration", "Line Watch"],
    ]) {
      const program = await withActor(
        f.h.pool,
        "system:migration",
        async (tx) => {
          const { rows } = await tx.client.query<{ organisation_id: string }>(
            "SELECT organisation_id FROM site WHERE id = $1",
            [f.site.id],
          );
          const organisation_id = rows[0]?.organisation_id;
          const { id } = await createRecord(tx, "person", {
            organisation_id,
            name,
          });
          await createRecord(tx, "agent", { id, organisation_id, kind });
          return id;
        },
      );
      await withActor(f.h.pool, program, async (tx) => {
        const id = randomUUID();
        await createRecord(tx, "comment", {
          id,
          site_id: f.site.id,
          work_order_id: wo,
          to_requester: false,
        });
        await createRecord(tx, "comment_version", {
          id,
          site_id: f.site.id,
          comment_id: id,
          number: 1,
          kind: "post",
          body: "Seal pressure fell overnight",
          mentions: JSON.stringify([]),
        });
      });
    }

    await f.record(wo);
    const request = f.sent.at(-1);
    assert.ok(request);
    assert.deepEqual(
      (request.data.comments as string[]).map(
        (source) => (JSON.parse(source) as { author: string }).author,
      ),
      ["Dana Reyes", "Agent Plant Copilot", "Integration Line Watch"],
    );
  });

  it("drafts once per recording: a second verify or Try again on a ready draft sends nothing", async () => {
    const wo = await f.inProgress();
    const note = await f.record(wo);
    const sent = f.sent.length;
    await f.h.closeOutDrafts.recordingVerified(note);
    const retried = await f.call(
      "Dana",
      "POST",
      `/api/work-orders/${wo}/close-out/draft/retry`,
      {},
    );
    assert.equal(retried.status, 200);
    assert.equal(retried.body.closeout_draft?.state, "ready");
    await f.h.closeOutDrafts.idle();
    assert.equal(f.sent.length, sent);
    assert.equal((await f.draftOf(wo))?.attempts, 1);
  });

  it("keeps a typed cause through a malformed answer and Try again, which offers only the empty fields", async () => {
    const wo = await f.inProgress();
    const typed = await f.call(
      "Dana",
      "PATCH",
      `/api/work-orders/${wo}/close-out`,
      {
        cause: OTHER_CAUSE,
      },
    );
    assert.equal(typed.status, 200);
    f.reply.next = { status: 200, body: { ...GOOD_ANSWER, time_worked: 4.3 } };
    await f.record(wo);
    const failed = await f.draftOf(wo);
    assert.equal(failed?.state, "failed");
    assert.equal(failed?.failed_reason, "malformed");
    assert.equal(failed?.proposal, null);
    const sentTyped = JSON.parse(String(f.sent.at(-1)?.data.typed));
    assert.deepEqual(sentTyped.cause, OTHER_CAUSE);

    f.reply.next = { status: 200, body: GOOD_ANSWER };
    const retried = await f.call(
      "Dana",
      "POST",
      `/api/work-orders/${wo}/close-out/draft/retry`,
      {},
    );
    assert.equal(retried.status, 200);
    await f.h.closeOutDrafts.idle();
    const detail = (await f.call("Dana", "GET", `/api/work-orders/${wo}`)).body;
    assert.equal(detail.closeout_draft?.state, "ready");
    assert.equal(detail.closeout_draft?.attempts, 2);
    assert.deepEqual(detail.closeout?.cause, OTHER_CAUSE);
    const offer = draftOffer(
      detail.closeout_draft?.proposal as NonNullable<
        NonNullable<typeof detail.closeout_draft>["proposal"]
      >,
      detail.closeout ?? null,
    );
    assert.equal(offer.cause, null, "a typed cause is never offered over");
    assert.deepEqual(offer.problem, { key: "leaking", text: "Leaking" });
  });

  it("records an unreachable provider, and lets the technician or a Q8 stand-in try again, no one else", async () => {
    const wo = await f.inProgress();
    f.reply.next = "unreachable";
    await f.record(wo);
    assert.equal((await f.draftOf(wo))?.failed_reason, "unreachable");
    f.reply.next = { status: 503, body: { error: "busy" } };
    for (const who of ["Viewer", "Ahmed"]) {
      const refused = await f.call(
        who,
        "POST",
        `/api/work-orders/${wo}/close-out/draft/retry`,
        {},
      );
      assert.equal(refused.status, 403, who);
    }
    await f.call(
      "Planner",
      "POST",
      `/api/work-orders/${wo}/close-out/draft/retry`,
      {},
    );
    await f.h.closeOutDrafts.idle();
    assert.equal((await f.draftOf(wo))?.failed_reason, "unreachable");
    f.reply.next = { status: 200, body: GOOD_ANSWER };
    await f.call(
      "Dana",
      "POST",
      `/api/work-orders/${wo}/close-out/draft/retry`,
      {},
    );
    await f.h.closeOutDrafts.idle();
    const draft = await f.draftOf(wo);
    assert.equal(draft?.state, "ready");
    assert.equal(draft?.attempts, 3);
  });

  it("sends nothing and keeps no draft while Structured close-out is off at the site (AI rules 8, 11)", async () => {
    await f.feature(false);
    try {
      const wo = await f.inProgress();
      const sent = f.sent.length;
      await f.record(wo);
      assert.equal(f.sent.length, sent);
      assert.equal(await f.draftOf(wo), null);
      const retried = await f.call(
        "Dana",
        "POST",
        `/api/work-orders/${wo}/close-out/draft/retry`,
        {},
      );
      assert.equal(retried.status, 409);
      assert.equal(retried.body.error, "work_order_closeout_draft_ai_off");
      assert.equal(f.sent.length, sent);
    } finally {
      await f.feature(true);
    }
  });

  it("sends a draft cut off mid-call again from the sweep", async () => {
    const wo = await f.inProgress();
    const sent = f.sent.length;
    f.reply.next = "hold";
    const recording = f.record(wo);
    let version: number;
    try {
      await f.waitForRequest(sent);
      const later = createCloseOutDrafts({
        pool: f.h.appPool,
        gateway: createAiGateway({
          pool: f.h.appPool,
          config: MANAGED,
          fetch: async () => Response.json(GOOD_ANSWER),
        }),
        now: () => Date.now() + 10 * 60 * 1000,
      });
      assert.equal(await later.sweep(), 1);
      await later.idle();
      const draft = await f.draftOf(wo);
      assert.equal(draft?.state, "ready");
      assert.equal(draft?.attempts, 2);
      version = draft.version;
    } finally {
      f.reply.next = { status: 200, body: GOOD_ANSWER };
      f.release();
      await recording;
    }
    // The cut-off answer arriving late is dropped: Hum sent it again since.
    assert.equal((await f.draftOf(wo))?.version, version);
  });

  it("never drafts for Closed or Cancelled work", async () => {
    const wo = await f.inProgress();
    await withActor(f.h.pool, "system:migration", (tx) =>
      createRecord(tx, "site_closeout_setting", {
        site_id: f.site.id,
        rules: JSON.stringify(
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
        ),
        lists: JSON.stringify(DEFAULT_PICK_LISTS),
      }),
    );
    await f.call("Dana", "POST", `/api/work-orders/${wo}/complete`, {
      from: "in_progress",
    });
    const closed = await f.call(
      "Supervisor",
      "POST",
      `/api/work-orders/${wo}/close`,
      {
        from: "complete",
      },
    );
    assert.equal(closed.status, 200, JSON.stringify(closed.body));
    const sent = f.sent.length;
    // A new recording after Close waits in Review with its bytes (#177).
    await f.record(wo, { upload: false, outcome: "late" });
    assert.equal(f.sent.length, sent);
    assert.equal(await f.draftOf(wo), null);
  });
});
