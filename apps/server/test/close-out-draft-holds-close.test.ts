import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  AGENT_WRITES_HEADER,
  agentWrites,
  type CloseOutValues,
  DEFAULT_CLOSE_OUT_RULES,
  DEFAULT_PICK_LISTS,
  parseAgentProposalAnswer,
  parseAgentProposalDecision,
  parseAgentProposalDetail,
  parseAgentProposalError,
  parseAgentWithKey,
} from "@hum/session";
import { type Change, mediaDigest, sha256 } from "@hum/sync";
import { runMove } from "../src/agent-status.ts";
import { createAiGateway } from "../src/ai.ts";
import { createCloseOutDrafts } from "../src/close-out-draft.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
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
// dismissed or confirmed holds nothing. The draft is set drafting when the
// recording is verified, so work completed offline before its bytes arrive
// waits too. Here Breakdown requires only time worked, and Corrective too,
// closing automatically.

const EMPTY: CloseOutValues = {
  problem: null,
  cause: null,
  remedy: null,
  parts_used: null,
  note: null,
};

describe("an open AI draft holds Close (#165)", () => {
  let f: DraftFixture;
  let clock = Date.now();
  let review = false;

  before(async () => {
    f = await setUpDrafts({
      now: () => clock,
      reviewOutsideWrites: () => review,
    });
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
  /** Dana's phone sends a recording's create made with no signal, and anything after it. */
  const pushOffline = async (
    wo: string,
    bytes: Buffer,
    after: Array<Pick<Change, "table" | "record_id" | "op" | "fields">> = [],
  ) => {
    const media = randomUUID();
    const changes: Array<
      Pick<Change, "table" | "record_id" | "op" | "fields">
    > = [
      {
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
      },
      ...after,
    ];
    const session = await f.h.signIn(f.id("Dana"));
    const receipts = await f.h.sync.push(
      {
        person_id: f.id("Dana"),
        device_id: session.device_id,
        client: "phone",
      },
      changes.map((c) => ({
        ...c,
        change_id: randomUUID(),
        site_id: f.site.id,
        base: {},
        made_at: new Date().toISOString(),
        made_offline: true,
      })),
    );
    assert.ok(
      receipts.every((r) => r.outcome === "applied"),
      JSON.stringify(receipts),
    );
    return media;
  };
  /** The recording's one part, once the phone has a signal. */
  const upload = (media: string, bytes: Buffer) =>
    f.call("Dana", "PUT", `/api/media/${media}/parts/0`, bytes, {
      "x-hum-part-sha256": Buffer.from(sha256(bytes)).toString("hex"),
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

  async function proposeMove(
    wo: string,
    command: "close" | "complete" | "hold",
    body: object,
  ) {
    const admin = await f.h.signIn(f.h.admin);
    const added = await f.call(
      "Supervisor",
      "POST",
      "/api/agents",
      {
        kind: "agent",
        name: "Gripper Log",
        acts_for_id: null,
        sites: [{ site_id: f.site.id, roles: ["Supervisor"] }],
        company_role: null,
      },
      f.h.bearer(admin.token),
    );
    assert.equal(added.status, 201);
    const { key } = parseAgentWithKey(added.body);

    const offered = await f.call(
      "Supervisor",
      "POST",
      `/api/work-orders/${wo}/${command}`,
      { reason: "Gripper seal replaced", accept_proposal: true, ...body },
      { authorization: `Bearer ${key.key}`, "x-hum-request-id": randomUUID() },
    );
    assert.equal(offered.status, 202, JSON.stringify(offered.body));
    const id = parseAgentProposalAnswer(offered.body).proposal.id;
    const path = `/api/agent-proposals/${id}`;
    const reads = { [AGENT_WRITES_HEADER]: agentWrites.join(",") };
    const view = async () => {
      const res = await f.call("Supervisor", "GET", path, undefined, reads);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return parseAgentProposalDetail(res.body).proposal;
    };
    const confirm = async (body: object = {}) =>
      f.call(
        "Supervisor",
        "POST",
        `${path}/confirm`,
        { seen: (await view()).seen, ...body },
        reads,
      );
    const undo = () => f.call("Supervisor", "POST", `${path}/undo`, {}, reads);
    const saved = async () =>
      (
        await f.h.pool.query(
          `SELECT w.status, w.field_versions->'status' AS status_version,
                d.state AS draft, p.status AS proposal, p.pending, p.returned_as
         FROM work_order w JOIN closeout_draft d ON d.id=w.id
         JOIN agent_proposal p ON p.work_order_id=w.id
         WHERE w.id=$1 AND p.id=$2`,
          [wo, id],
        )
      ).rows[0];
    return { wo, view, confirm, undo, saved };
  }

  async function closeProposal() {
    await f.feature(true);
    const wo = await f.inProgress();
    await f.record(wo);
    assert.equal((await f.draftOf(wo))?.state, "ready");
    assert.equal(
      (await move("Dana", wo, "complete", "in_progress")).status,
      200,
    );
    await f.feature(false);
    return proposeMove(wo, "close", { from: "complete" });
  }

  it("previews and applies the exact reviewed outcome with a ready close-out draft", async (t) => {
    review = true;
    await f.feature(true);
    t.after(async () => {
      review = false;
      await f.feature(true);
    });
    const finalize = async () => {
      clock += REVIEW_UNDO_GRACE_MS + 1;
      assert.equal(await f.h.agentProposals.finalizeDue(), 1);
    };
    const readyOrder = async () => {
      const wo = await f.inProgress("corrective");
      await f.record(wo);
      assert.equal((await f.draftOf(wo))?.state, "ready");
      return wo;
    };

    const wo = await readyOrder();
    const completion = await proposeMove(wo, "complete", {
      from: "in_progress",
    });
    const shown = await completion.view();
    assert.equal(shown.move?.expected_status, "complete");
    assert.equal(
      shown.rows.find((r) => r.field === "status")?.proposed.value,
      "complete",
    );
    assert.equal(
      (await completion.confirm({ expected_status: "complete" })).status,
      200,
    );
    await finalize();
    assert.equal(await status(wo), "complete");
    assert.equal((await f.draftOf(wo))?.state, "ready");

    const another = await readyOrder();
    await f.feature(false);
    const revision = await proposeMove(another, "complete", {
      from: "in_progress",
    });
    assert.equal((await revision.view()).move?.expected_status, "closed");
    await f.feature(true);
    const initial = await revision.saved();
    const edit = { edits: { status: "closed" }, expected_status: "closed" };
    const enabled = (await revision.view()).move?.targets;
    assert.equal(enabled?.includes("complete"), true);
    assert.equal(enabled?.includes("closed"), false);
    const refused = await revision.confirm(edit);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, "proposal_changed");
    assert.deepEqual(await revision.saved(), initial);

    await f.feature(false);
    const disabled = (await revision.view()).move?.targets;
    assert.equal(disabled?.includes("closed"), true);
    assert.equal(disabled?.includes("complete"), false);
    assert.equal((await revision.confirm(edit)).status, 200);
    assert.deepEqual(await revision.saved(), {
      ...initial,
      pending: "confirm",
    });
    await f.feature(true);
    await finalize();
    const changed =
      "The proposed result changed. Review it again before confirming.";
    const returned = await revision.view();
    assert.equal(returned.move?.returned, changed);
    assert.equal(returned.state, "waiting");
    assert.equal(returned.decided, null);
    assert.equal(returned.move?.expected_status, "complete");
    assert.equal(
      returned.rows.find((r) => r.field === "status")?.proposed.value,
      "complete",
    );
    assert.equal(returned.record?.status, "in_progress");
    assert.deepEqual(await revision.saved(), {
      ...initial,
      returned_as: "move_outcome_changed",
    });

    const refusal = parseAgentProposalError(refused.body);
    assert.equal(refusal?.error, "proposal_changed");
    assert.equal(refusal.message, changed);
    assert.equal(refusal.proposal.state, "waiting");
    assert.equal(refusal.proposal.move?.expected_status, "complete");
    assert.equal(refusal.proposal.move?.returned, null);

    await f.feature(false);
    assert.equal((await revision.confirm(edit)).status, 200);
    await finalize();
    assert.equal(await status(another), "closed");
    const saved = await revision.view();
    assert.equal(saved.final, true);
    assert.equal(
      saved.rows.find((r) => r.field === "status")?.saved?.value,
      "closed",
    );
  });

  it("refuses authenticated proposal Confirm like human Close when drafting is enabled", async (t) => {
    const proposal = await closeProposal();
    await f.feature(true);
    const before = await proposal.saved();
    const human = await move("Supervisor", proposal.wo, "close", "complete");
    const shown = (await proposal.view()).move;
    const confirmed = await proposal.confirm();
    const after = await proposal.saved();
    t.diagnostic(
      JSON.stringify({
        before,
        human: {
          status: human.status,
          error: human.body.error,
        },
        shown,
        confirm: {
          status: confirmed.status,
          error: confirmed.body.error,
        },
        after,
      }),
    );
    assert.equal(human.status, 409);
    assert.equal(human.body.error, "work_order_closeout_unconfirmed");
    assert.equal(confirmed.status, human.status);
    assert.equal(confirmed.body.error, human.body.error);
    assert.equal(shown?.blocked_code, human.body.error);
    assert.deepEqual(after, before);
  });

  it("rechecks drafting after Undo and allows Close with drafting off", async (t) => {
    t.after(() => f.feature(true));
    const proposal = await closeProposal();
    const before = await proposal.saved();
    const confirmed = await proposal.confirm();
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    const held = parseAgentProposalDecision(confirmed.body).proposal;
    assert.equal(held.final, false);
    assert.ok(held.undo_until);
    const during = await proposal.saved();
    assert.deepEqual(during, { ...before, pending: "confirm" });
    assert.equal(await f.h.agentProposals.finalizeDue(), 0);

    await f.feature(true);
    const human = await move("Supervisor", proposal.wo, "close", "complete");
    assert.equal(human.status, 409);
    assert.equal(human.body.error, "work_order_closeout_unconfirmed");
    clock += REVIEW_UNDO_GRACE_MS + 1;
    const expired = await proposal.undo();
    assert.equal(expired.status, 409);
    assert.equal(expired.body.error, "undo_too_late");
    assert.equal(await f.h.agentProposals.finalizeDue(), 1);
    const after = await proposal.saved();
    const shown = (await proposal.view()).move;
    t.diagnostic(
      JSON.stringify({
        before,
        during,
        undoUntil: held.undo_until,
        human: {
          status: human.status,
          error: human.body.error,
        },
        expired,
        after,
        shown,
      }),
    );
    assert.deepEqual(after, { ...before, returned_as: human.body.error });
    assert.equal(shown?.blocked_code, human.body.error);
    assert.equal(shown?.returned, shown?.blocked);

    await f.feature(false);
    const retried = await proposal.confirm();
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    clock += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await f.h.agentProposals.finalizeDue(), 1);
    const closed = await proposal.saved();
    t.diagnostic(JSON.stringify({ draftingOff: closed }));
    assert.equal(closed.status, "closed");
    assert.equal(closed.proposal, "confirmed");
    assert.equal(closed.pending, null);
  });

  it("runMove uses the site's current drafting setting", async (t) => {
    t.after(() => f.feature(true));
    await f.feature(true);
    const wo = await f.inProgress();
    await f.record(wo);
    assert.equal((await f.draftOf(wo))?.state, "ready");
    assert.equal(
      (await move("Dana", wo, "complete", "in_progress")).status,
      200,
    );
    const close = () =>
      withActor(f.h.appPool, f.id("Supervisor"), (tx) =>
        runMove(
          tx,
          wo,
          { kind: "close", from: "complete" },
          () => clock,
          f.h.closeOutDrafts.drafting,
        ),
      );
    const enabled = await close();
    t.diagnostic(
      JSON.stringify({
        draftingEnabled:
          "error" in enabled ? enabled.error : enabled.row.status,
        persistedStatus: await status(wo),
      }),
    );
    assert.deepEqual(enabled, { error: "work_order_closeout_unconfirmed" });
    assert.equal(await status(wo), "complete");

    await f.feature(false);
    const disabled = await close();
    assert.ok("row" in disabled);
    assert.equal(await status(wo), "closed");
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
    const sent = f.sent.length;
    f.reply.next = "hold";
    const recording = f.record(wo);
    try {
      await f.waitForRequest(sent);
      assert.equal((await f.draftOf(wo))?.state, "drafting");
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
      f.reply.next = { status: 200, body: GOOD_ANSWER };
      f.release();
      await recording;
    }
  });

  it("waits for the draft from a recording uploaded after an offline Complete, then closes automatically on the confirm", async () => {
    const wo = await f.inProgress("corrective");
    const bytes = randomBytes(3000);
    const media = await pushOffline(wo, bytes, [
      {
        table: "work_order",
        record_id: wo,
        op: "command",
        fields: { kind: "complete", from: "in_progress" },
      },
    ]);
    assert.equal(await status(wo), "complete");
    assert.equal(await f.draftOf(wo), null);

    const sent = f.sent.length;
    f.reply.next = "hold";
    try {
      const put = await upload(media, bytes);
      assert.equal(put.status, 200, JSON.stringify(put.body));
      // The verify set the draft drafting before anything could close it.
      const drafting = await f.draftOf(wo);
      assert.equal(drafting?.state, "drafting");
      assert.equal(drafting?.source_media_id, media);
      assert.equal(await status(wo), "complete");
      // The same part again verifies nothing new and starts no second draft.
      const again = await upload(media, bytes);
      assert.equal(again.status, 200, JSON.stringify(again.body));
      await f.waitForRequest(sent);
    } finally {
      f.reply.next = { status: 200, body: GOOD_ANSWER };
      f.release();
    }
    await f.h.closeOutDrafts.idle();
    const ready = await f.draftOf(wo);
    assert.equal(ready?.state, "ready");
    assert.equal(ready?.attempts, 1);
    assert.equal(f.sent.length, sent + 1);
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

  it("starts no draft for a recording whose bytes arrive after Close", async () => {
    const wo = await f.inProgress();
    const bytes = randomBytes(3000);
    const media = await pushOffline(wo, bytes);
    const done = await move("Dana", wo, "complete", "in_progress");
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const missing = await f.call(
      "Supervisor",
      "POST",
      `/api/media/${media}/missing`,
      { reason: "Phone left in the locker" },
    );
    assert.equal(missing.status, 200, JSON.stringify(missing.body));
    const closed = await move("Supervisor", wo, "close", "complete");
    assert.equal(closed.status, 200, JSON.stringify(closed.body));

    const sent = f.sent.length;
    const put = await upload(media, bytes);
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.ok(
      (put.body as { verified_at?: string }).verified_at,
      "the file attaches to Closed work",
    );
    await f.h.closeOutDrafts.idle();
    assert.equal(await f.draftOf(wo), null);
    assert.equal(f.sent.length, sent);
    assert.equal(await status(wo), "closed");
  });
});
