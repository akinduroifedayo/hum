import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type CloseOutValues,
  DEFAULT_CLOSE_OUT_RULES,
  DEFAULT_PICK_LISTS,
  type DraftProposal,
} from "@hum/session";
import { createMediaService } from "../src/media.ts";
import { type DraftFixture, setUpDrafts } from "./close-out-draft-fixture.ts";

// Confirming, editing and dismissing Hum's close-out draft, and what
// Complete and Close wait for while one is pending (#165; WO rules 10, 11,
// 13; AI rules 2, 4, 6). Complete goes ahead while a draft is on its way;
// Close and automatic Close wait for the confirm.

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

interface Entry {
  table: string;
  action: string;
  actorName: string;
  fields: Array<{ name: string; before: string | null; after: string | null }>;
}

describe("confirming Hum's close-out draft (#165)", () => {
  let f: DraftFixture;

  before(async () => {
    f = await setUpDrafts();
  });
  after(() => f.h.close());

  const move = (who: string, wo: string, kind: string, from: string) =>
    f.call(who, "POST", `/api/work-orders/${wo}/${kind}`, { from });

  const confirm = (
    who: string,
    wo: string,
    body: Record<string, unknown> = {},
    path = "draft/confirm",
  ) =>
    f.call(who, "POST", `/api/work-orders/${wo}/close-out/${path}`, {
      seen: EMPTY,
      proposal: PROPOSAL,
      edits: {},
      ...body,
    });

  const activity = async (wo: string): Promise<Entry[]> => {
    const res = await f.call(
      "Supervisor",
      "GET",
      `/api/sites/${f.site.id}/audit?${new URLSearchParams({ table: "work_order", record: wo })}`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return (res.body as unknown as { entries: Entry[] }).entries;
  };

  it("lets Complete go while a draft is pending, and holds Close for the fields and the confirm", async () => {
    const wo = await f.inProgress();
    // With no recording, Complete waits for the typed fields as before.
    const bare = await move("Dana", wo, "complete", "in_progress");
    assert.equal(bare.body.error, "work_order_closeout_incomplete");
    // Recorded offline, its bytes not yet up: the draft is on its way.
    await f.record(wo, { upload: false });
    const done = await move("Dana", wo, "complete", "in_progress");
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.work_order?.status, "complete");
    const close = await move("Supervisor", wo, "close", "complete");
    assert.equal(close.status, 409);
    assert.ok(
      ["work_order_media_uploading", "work_order_closeout_incomplete"].includes(
        String(close.body.error),
      ),
    );
  });

  it("holds Complete as before when the site doesn't draft, or once the draft is dismissed", async () => {
    await f.feature(false);
    try {
      const wo = await f.inProgress();
      await f.record(wo);
      const refused = await move("Dana", wo, "complete", "in_progress");
      assert.equal(refused.body.error, "work_order_closeout_incomplete");
    } finally {
      await f.feature(true);
    }
    const wo = await f.inProgress();
    await f.record(wo);
    const dismissed = await f.call(
      "Dana",
      "POST",
      `/api/work-orders/${wo}/close-out/draft/dismiss`,
      {},
    );
    assert.equal(dismissed.status, 200, JSON.stringify(dismissed.body));
    const refused = await move("Dana", wo, "complete", "in_progress");
    assert.equal(refused.body.error, "work_order_closeout_incomplete");
    const entries = await activity(wo);
    const entry = entries.find((e) => e.action === "AI draft dismissed");
    assert.equal(entry?.actorName, "Dana Reyes");
    assert.deepEqual(entry?.fields, [
      { name: "AI draft", before: "Waiting for a confirm", after: "Dismissed" },
    ]);
  });

  it("fills only empty fields, keeps the typed cause, confirms, raises the follow-up and records each field", async () => {
    const wo = await f.inProgress();
    const typedCause = { key: "other", text: "Hose rubbed on the guard" };
    await f.call("Dana", "PATCH", `/api/work-orders/${wo}/close-out`, {
      cause: typedCause,
    });
    await f.record(wo);
    assert.equal((await f.draftOf(wo))?.state, "ready");
    const stale = await confirm("Dana", wo, {
      seen: { ...EMPTY, cause: typedCause },
      proposal: { ...PROPOSAL, follow_up: null },
    });
    assert.equal(stale.body.error, "work_order_closeout_draft_changed");
    const notOffered = await confirm("Dana", wo, {
      seen: { ...EMPTY, cause: typedCause },
      edits: { cause: { key: "wear", text: "Wear" } },
    });
    assert.equal(notOffered.status, 400);

    const done = await confirm("Dana", wo, {
      seen: { ...EMPTY, cause: typedCause },
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const detail = (await f.call("Dana", "GET", `/api/work-orders/${wo}`)).body;
    assert.deepEqual(detail.closeout?.cause, typedCause);
    assert.deepEqual(detail.closeout?.problem, PROPOSAL.problem);
    assert.deepEqual(detail.closeout?.parts_used, PROPOSAL.parts_used);
    assert.equal(detail.closeout?.confirmed_by_name, "Dana Reyes");
    assert.equal(detail.closeout_draft?.state, "confirmed");
    assert.ok(detail.closeout_draft?.confirmed_at);
    assert.deepEqual(
      detail.closeout_ai_fields?.map((e) => [e.field, e.decision]),
      [
        ["problem", "confirmed"],
        ["remedy", "confirmed"],
        ["parts_used", "confirmed"],
        ["follow_up", "confirmed"],
      ],
    );
    const followUpId = detail.closeout_ai_fields?.at(-1)?.follow_up_id;
    assert.ok(followUpId);
    const followUp = (
      await f.call("Planner", "GET", `/api/work-orders/${followUpId}`)
    ).body.work_order;
    assert.equal(followUp?.status, "approved");
    assert.equal(followUp?.work_type, "corrective");
    assert.equal(followUp?.follow_up_of, wo);
    assert.equal(followUp?.title, PROPOSAL.follow_up?.title);

    const entries = await activity(wo);
    const titles = entries.map((e) => e.action);
    for (const title of [
      "AI draft confirmed · Problem",
      "AI draft confirmed · Remedy",
      "AI draft confirmed · Parts used",
      "AI draft confirmed · Follow-up",
    ])
      assert.ok(titles.includes(title), title);
    const problem = entries.find(
      (e) => e.action === "AI draft confirmed · Problem",
    );
    assert.equal(problem?.actorName, "Dana Reyes");
    assert.deepEqual(problem?.fields, [
      { name: "Problem", before: null, after: "Leaking" },
    ]);

    // The draft is decided once.
    const twice = await f.call(
      "Dana",
      "POST",
      `/api/work-orders/${wo}/close-out/draft/dismiss`,
      {},
    );
    assert.equal(twice.body.error, "work_order_closeout_draft_decided");
  });

  it("records an edit with Hum's draft before and the saved value after, and a field left out", async () => {
    const wo = await f.inProgress();
    await f.record(wo);
    const done = await confirm("Dana", wo, {
      edits: { cause: { key: "misalignment", text: "" }, follow_up: null },
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.deepEqual(done.body.closeout?.cause, {
      key: "misalignment",
      text: "Misalignment",
    });
    const entries = await activity(wo);
    const edited = entries.find((e) => e.action === "AI draft edited · Cause");
    assert.equal(edited?.actorName, "Dana Reyes");
    assert.deepEqual(edited?.fields, [
      { name: "Cause", before: "Wear", after: "Misalignment" },
    ]);
    const left = entries.find(
      (e) => e.action === "AI draft dismissed · Follow-up",
    );
    assert.deepEqual(left?.fields, [
      {
        name: "Follow-up",
        before: "New work order: Check manifold seals on CP-03",
        after: "Not used",
      },
    ]);
    const followUps = await f.h.pool.query(
      "SELECT 1 FROM work_order WHERE follow_up_of = $1",
      [wo],
    );
    assert.equal(followUps.rowCount, 0);
  });

  it("closes a confirmed close-out whose Parts used was left out: No parts used (#837)", async () => {
    const wo = await f.inProgress();
    await f.record(wo);
    const done = await move("Dana", wo, "complete", "in_progress");
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const confirmed = await confirm("Dana", wo, {
      edits: { parts_used: null, follow_up: null },
    });
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    assert.deepEqual(confirmed.body.closeout?.parts_used, []);
    const close = await move("Supervisor", wo, "close", "complete");
    assert.equal(close.status, 200, JSON.stringify(close.body));
    assert.equal(close.body.work_order?.status, "closed");
    const detail = (await f.call("Dana", "GET", `/api/work-orders/${wo}`)).body;
    assert.equal(
      detail.closeout_ai_fields?.find((e) => e.field === "parts_used")
        ?.decision,
      "dismissed",
    );
  });

  it("lets a Q8 stand-in confirm in the technician's place, named in the trail; a follow-up only from one who plans", async () => {
    const wo = await f.inProgress();
    await f.record(wo);
    const standIn = {
      for: f.id("Dana"),
      reason: "has_left",
      note: null,
    };
    const supervisor = await confirm(
      "Supervisor",
      wo,
      standIn,
      "draft/confirm-for",
    );
    assert.equal(supervisor.status, 403, JSON.stringify(supervisor.body));
    const notOnIt = await confirm(
      "Planner",
      wo,
      { ...standIn, for: f.id("Ahmed") },
      "draft/confirm-for",
    );
    assert.equal(notOnIt.body.error, "work_order_closeout_confirm_for_invalid");
    const done = await confirm(
      "Supervisor",
      wo,
      { ...standIn, edits: { follow_up: null } },
      "draft/confirm-for",
    );
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.closeout?.confirmed_by_name, "Sam Kim");
    assert.equal(done.body.closeout?.confirmed_for_name, "Dana Reyes");
    const entries = await activity(wo);
    const problem = entries.find(
      (e) => e.action === "AI draft confirmed · Problem for Dana Reyes",
    );
    assert.equal(problem?.actorName, "Sam Kim");
    assert.deepEqual(
      problem?.fields.map((x) => [x.name, x.after]),
      [
        ["Problem", "Leaking"],
        ["Confirmed for", "Dana Reyes"],
        ["Why they couldn't", "Has left"],
      ],
    );
  });

  it("waits to close automatically until the draft is confirmed, then closes", async () => {
    const wo = await f.inProgress();
    await withActor(f.h.pool, "system:migration", (tx) =>
      createRecord(tx, "site_closeout_setting", {
        site_id: f.site.id,
        rules: JSON.stringify({
          ...DEFAULT_CLOSE_OUT_RULES,
          breakdown: {
            ...DEFAULT_CLOSE_OUT_RULES.breakdown,
            close_automatically: true,
          },
        }),
        lists: JSON.stringify(DEFAULT_PICK_LISTS),
      }),
    );
    await f.record(wo);
    const done = await move("Dana", wo, "complete", "in_progress");
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.work_order?.status, "complete");
    // Nor does a Supervisor close it by hand before the confirm.
    const early = await move("Supervisor", wo, "close", "complete");
    assert.equal(early.body.error, "work_order_closeout_incomplete");
    const confirmed = await confirm("Dana", wo, { edits: { follow_up: null } });
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    const detail = (await f.call("Dana", "GET", `/api/work-orders/${wo}`)).body;
    assert.equal(detail.work_order?.status, "closed");
    const entries = await activity(wo);
    assert.ok(
      entries.some((e) => e.action === "Work order closed automatically"),
    );
  });

  it("clears a recording kept until the draft is confirmed from the draft's own confirmed time, which a later edit never clears", async () => {
    await withActor(f.h.pool, f.h.admin, (tx) =>
      updateRecord(tx, "site", f.site.id, {
        recording_keep: "until_confirmed",
      }),
    );
    const wo = await f.inProgress();
    const note = await f.record(wo);
    const sweep = () => createMediaService({ pool: f.h.appPool }).sweep();
    const purged = async () =>
      (
        await f.h.pool.query<{
          purge_reason: string | null;
          updated_by: string;
        }>("SELECT purge_reason, updated_by FROM media WHERE id = $1", [note])
      ).rows[0];
    await sweep();
    assert.equal((await purged())?.purge_reason, null, "kept until confirmed");
    const done = await confirm("Dana", wo, { edits: { follow_up: null } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    // An edit after clears the close-out's confirm, never the draft's.
    await f.call("Dana", "PATCH", `/api/work-orders/${wo}/close-out`, {
      note: "Tested at 6 bar",
    });
    const detail = (await f.call("Dana", "GET", `/api/work-orders/${wo}`)).body;
    assert.equal(detail.closeout?.confirmed_at, null);
    assert.ok(detail.closeout_draft?.confirmed_at);
    await sweep();
    assert.deepEqual(await purged(), {
      purge_reason: "retention",
      updated_by: "system:retention",
    });
  });
});
