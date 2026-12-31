import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  type DraftFixture,
  GOOD_ANSWER,
  setUpDrafts,
} from "./close-out-draft-fixture.ts";
import { PASSWORD, readyToSchedule } from "./sync-harness.ts";

// What Hum answers a contractor guest whose press is judged after something
// else happened to the job (#1725). The guest's web says these once the guest
// has left the job (`apps/web/test/guest-save-later-1725.test.ts`), so the
// two list the same refusals. Sample: Noor Haddad, a guest at the drafts site.

const NOTHING_TYPED = {
  problem: null,
  cause: null,
  remedy: null,
  parts_used: null,
  note: null,
};

describe("what Hum answers a guest's late press (#1725)", () => {
  let f: DraftFixture;
  let guest: { id: string; token: string };

  // biome-ignore lint/suspicious/noExplicitAny: answers of many routes
  type Got = { status: number; body: any };
  const noor = async (
    method: string,
    path: string,
    body?: unknown,
    token = guest.token,
  ): Promise<Got> => {
    const res = await f.h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...f.h.bearer(token),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: await res.json() };
  };
  const ok = async (sent: Promise<Got>) => {
    const { status, body } = await sent;
    assert.ok(status < 300, JSON.stringify(body));
    return body;
  };
  const refusal = async (sent: Promise<Got>) => {
    const { status, body } = await sent;
    return [status, body.error];
  };
  const people = (...assignee_ids: string[]) => ({
    lead_id: f.id("Dana"),
    assignee_ids,
  });
  const assign = (job: string, on: boolean) =>
    ok(
      f.call(
        "Planner",
        "PATCH",
        `/api/work-orders/${job}`,
        people(...(on ? [guest.id] : [])),
      ),
    );
  const close = (job: string, path: string, body: unknown = {}) =>
    noor("POST", `/api/work-orders/${job}/close-out/${path}`, body);
  const start = (job: string) =>
    noor("POST", `/api/work-orders/${job}/start`, { from: "scheduled" });

  /** Scheduled work with the guest on it. */
  async function scheduled(): Promise<string> {
    const made = await ok(
      f.call("Planner", "POST", `/api/sites/${f.site.id}/work-orders`, {
        asset_id: f.packer,
        location_id: null,
        title: "Realign conveyor drive",
        work_type: "breakdown",
        urgency: "normal",
      }),
    );
    const job = made.work_order.id;
    await assign(job, true);
    await ok(
      f.call("Planner", "POST", `/api/work-orders/${job}/plan`, {
        from: "approved",
      }),
    );
    await readyToSchedule(f.h.pool, f.h.admin, job);
    await ok(
      f.call("Planner", "POST", `/api/work-orders/${job}/schedule`, {
        from: "planned",
      }),
    );
    return job;
  }
  /** Work under way with Hum's draft on it, ready or failed. */
  async function drafted(state: "ready" | "failed"): Promise<string> {
    const job = await f.inProgress();
    await assign(job, true);
    f.reply.next =
      state === "ready" ? { status: 200, body: GOOD_ANSWER } : "unreachable";
    await f.record(job);
    f.reply.next = { status: 200, body: GOOD_ANSWER };
    assert.equal((await f.draftOf(job))?.state, state);
    return job;
  }
  const complete = (job: string) =>
    ok(
      f.call("Dana", "POST", `/api/work-orders/${job}/complete`, {
        from: "in_progress",
      }),
    );
  const cancel = (job: string, from: string) =>
    ok(
      f.call("Supervisor", "POST", `/api/work-orders/${job}/cancel`, {
        from,
        reason: "Raised twice",
      }),
    );

  before(async () => {
    f = await setUpDrafts();
    const invited = await ok(
      f.call("Planner", "POST", `/api/sites/${f.site.id}/guests`, {
        name: "Noor Haddad",
        email: "noor@northside.example",
        ends_on: "2099-12-31",
      }),
    );
    const used = await ok(
      noor(
        "POST",
        `/api/links/${invited.link.token}`,
        { password: PASSWORD, client: "phone", device_id: randomUUID() },
        "",
      ),
    );
    guest = { id: invited.guest.id, token: used.token };
  });
  after(() => f.h.close());

  it("refuses Start work that was started, sent back, cancelled or taken away", async () => {
    const started = await scheduled();
    await ok(
      f.call("Dana", "POST", `/api/work-orders/${started}/start`, {
        from: "scheduled",
      }),
    );
    assert.deepEqual(await refusal(start(started)), [
      409,
      "work_order_status_changed",
    ]);
    const back = await scheduled();
    await ok(
      f.call("Planner", "POST", `/api/work-orders/${back}/back`, {
        from: "scheduled",
        reason: "Parts are late",
      }),
    );
    assert.deepEqual(await refusal(start(back)), [
      409,
      "work_order_status_changed",
    ]);
    const cancelled = await scheduled();
    await cancel(cancelled, "scheduled");
    assert.deepEqual(await refusal(start(cancelled)), [
      409,
      "work_order_locked",
    ]);
    const lost = await scheduled();
    await assign(lost, false);
    assert.deepEqual(await refusal(start(lost)), [404, "not_found"]);
    const fine = await scheduled();
    assert.equal((await ok(start(fine))).work_order.status, "in_progress");
  });

  it("refuses Start work that waits for approval", async () => {
    const admin = (await f.h.signIn(f.h.admin)).token;
    const rules = `/api/sites/${f.site.id}/approval-rules`;
    await ok(noor("PATCH", rules, { on: true }, admin));
    await ok(
      noor(
        "POST",
        rules,
        {
          name: "Everything",
          work_type: null,
          cost_over: null,
          location_id: null,
          asset_id: null,
          approver_person_id: f.id("Manager"),
          approver_role: null,
          backup_person_id: f.id("Supervisor"),
          forbid_own_request: false,
        },
        admin,
      ),
    );
    const job = await scheduled();
    assert.deepEqual(await refusal(start(job)), [
      409,
      "work_order_waiting_approval",
    ]);
    await ok(noor("PATCH", rules, { on: false }, admin));
  });

  it("refuses to dismiss a draft someone decided, and takes the guest's own again", async () => {
    for (const how of ["dismiss", "confirm"]) {
      const job = await drafted("ready");
      const draft = await f.draftOf(job);
      await ok(
        f.call(
          "Dana",
          "POST",
          `/api/work-orders/${job}/close-out/draft/${how}`,
          {
            ...(how === "confirm" && {
              seen: NOTHING_TYPED,
              proposal: draft?.proposal,
              edits: {},
            }),
          },
        ),
      );
      for (const path of ["draft/dismiss", "draft/retry"])
        assert.deepEqual(
          await refusal(close(job, path)),
          [409, "work_order_closeout_draft_decided"],
          `${path} after ${how}`,
        );
    }
    const job = await drafted("ready");
    for (const _ of ["first", "again"])
      assert.equal(
        (await ok(close(job, "draft/dismiss"))).closeout_draft.state,
        "dismissed",
      );
  });

  it("refuses to try a draft again with AI off, and takes one already going", async () => {
    const job = await drafted("failed");
    await f.feature(false);
    try {
      assert.deepEqual(await refusal(close(job, "draft/retry")), [
        409,
        "work_order_closeout_draft_ai_off",
      ]);
    } finally {
      await f.feature(true);
    }
    for (const _ of ["first", "again"])
      assert.match(
        (await ok(close(job, "draft/retry"))).closeout_draft.state,
        /^(drafting|ready)$/,
      );
    await f.h.closeOutDrafts.idle();
  });

  it("refuses to confirm answers that changed since the guest saw them", async () => {
    const job = await drafted("ready");
    await complete(job);
    await ok(close(job, "draft/dismiss"));
    await ok(
      f.call("Dana", "PATCH", `/api/work-orders/${job}/close-out`, {
        note: "Seal weeps when hot",
      }),
    );
    assert.deepEqual(
      await refusal(close(job, "confirm", { seen: NOTHING_TYPED })),
      [409, "work_order_closeout_changed"],
    );
  });

  it("acknowledges only the entire normalized guest save after a lost reply", async () => {
    const job = await f.inProgress();
    await assign(job, true);
    const path = `/api/work-orders/${job}/close-out`;
    const patch = () =>
      noor("PATCH", path, {
        seen: NOTHING_TYPED,
        note: "  Guard aligned  ",
        parts_used: [{ name: " Seal ", quantity: 2 }],
      });
    const first = await ok(patch());
    assert.equal(first.closeout.note, "Guard aligned");
    assert.deepEqual(first.closeout.parts_used, [
      { name: "Seal", quantity: 2 },
    ]);
    const retry = await ok(patch());
    assert.deepEqual(retry.closeout, first.closeout);
    const staff = await ok(
      f.call("Dana", "PATCH", path, { cause: { key: "wear", text: "Wear" } }),
    );
    assert.deepEqual(await refusal(patch()), [
      409,
      "work_order_closeout_changed",
    ]);
    const detail = await ok(noor("GET", `/api/work-orders/${job}`));
    assert.deepEqual(detail.closeout, staff.closeout);
  });

  it("accepts a revised retry only over the reviewed or submitted snapshot", async () => {
    for (const history of ["missing", "applied", "staff", "other"]) {
      const job = await f.inProgress();
      await assign(job, true);
      const path = `/api/work-orders/${job}/close-out`;
      const submitted = { ...NOTHING_TYPED, note: "Guard aligned" };
      if (history !== "missing")
        await ok(
          noor("PATCH", path, {
            seen: NOTHING_TYPED,
            note: "  Guard aligned ",
          }),
        );
      const retry = {
        seen: NOTHING_TYPED,
        submitted,
        note: "Guard aligned twice",
      };
      if (history === "staff" || history === "other") {
        const staff = await ok(
          f.call(
            "Dana",
            "PATCH",
            path,
            history === "staff"
              ? { note: "Checked by staff" }
              : { parts_used: [{ name: "Oil", quantity: 1 }] },
          ),
        );
        assert.deepEqual(await refusal(noor("PATCH", path, retry)), [
          409,
          "work_order_closeout_changed",
        ]);
        assert.deepEqual(
          (await ok(noor("GET", `/api/work-orders/${job}`))).closeout,
          staff.closeout,
        );
      } else {
        const saved = await ok(noor("PATCH", path, retry));
        assert.equal(saved.closeout.note, retry.note);
        assert.deepEqual(
          (await ok(noor("PATCH", path, retry))).closeout,
          saved.closeout,
        );
      }
    }
  });

  it("checks every alternate as a whole and bounds guest retry requests", async () => {
    const job = await f.inProgress();
    await assign(job, true);
    const path = `/api/work-orders/${job}/close-out`;
    const snapshots = ["A", "B", "C", "D"].map((note) => ({
      ...NOTHING_TYPED,
      note,
    }));
    const retry = (submitted: unknown) =>
      noor("PATCH", path, { seen: NOTHING_TYPED, submitted, note: "Revised" });
    const staff = await ok(
      f.call("Dana", "PATCH", path, {
        note: "B",
        parts_used: [{ name: "Oil", quantity: 1 }],
      }),
    );
    for (const invalid of [
      [],
      [...snapshots, NOTHING_TYPED],
      [null],
      [{ note: "B" }],
    ])
      assert.equal((await retry(invalid)).status, 400);
    for (const candidates of [
      snapshots,
      [
        ...snapshots.slice(0, 3),
        { ...snapshots[3], note: "B", parts_used: staff.closeout.parts_used },
      ],
    ]) {
      assert.deepEqual(await refusal(retry(candidates)), [
        409,
        "work_order_closeout_changed",
      ]);
    }
    assert.deepEqual(
      (await ok(noor("GET", `/api/work-orders/${job}`))).closeout,
      staff.closeout,
    );
    await ok(f.call("Dana", "PATCH", path, { parts_used: null }));
    const saved = await ok(retry(snapshots));
    assert.equal(saved.closeout.note, "Revised");
    assert.deepEqual((await ok(retry(snapshots))).closeout, saved.closeout);
  });

  it("guards a guest PATCH against the whole review, including an absent row", async () => {
    const job = await f.inProgress();
    await assign(job, true);
    const path = `/api/work-orders/${job}/close-out`;
    const seal = (quantity: number) => ({ name: "Seal", quantity });
    const patch = (seen: unknown, changes: object) =>
      noor("PATCH", path, { ...changes, seen });
    const note = "Alignment checked";
    assert.equal((await patch({ note: null }, { note })).status, 400);
    await ok(patch(NOTHING_TYPED, { parts_used: [seal(2)] }));
    const staff = await ok(
      f.call("Dana", "PATCH", path, { parts_used: [seal(5)] }),
    );
    for (const seen of [
      NOTHING_TYPED,
      { ...NOTHING_TYPED, parts_used: [seal(2)] },
    ]) {
      for (const changes of [{ note }, { note, parts_used: [] }]) {
        assert.deepEqual(await refusal(patch(seen, changes)), [
          409,
          "work_order_closeout_changed",
        ]);
      }
    }
    const detail = await ok(noor("GET", `/api/work-orders/${job}`));
    assert.deepEqual(detail.closeout, staff.closeout);
    const saved = await ok(
      patch({ ...NOTHING_TYPED, parts_used: [seal(5)] }, { note }),
    );
    assert.equal(saved.closeout.note, note);
  });

  it("refuses every close-out press on a completed job taken away", async () => {
    for (const state of ["ready", "failed"] as const) {
      const job = await drafted(state);
      await complete(job);
      const press =
        state === "ready"
          ? ["draft/dismiss", "draft/confirm"]
          : ["draft/retry"];
      const body = {
        "draft/dismiss": {},
        "draft/retry": {},
        "draft/confirm": {
          seen: NOTHING_TYPED,
          proposal: (await f.draftOf(job))?.proposal,
          edits: {},
        },
      } as Record<string, unknown>;
      await assign(job, false);
      for (const path of press)
        assert.deepEqual(
          await refusal(close(job, path, body[path])),
          [404, "not_found"],
          path,
        );
    }
  });

  // Complete saves what is typed, confirms it, then moves the job, so an
  // earlier step can be taken and a later one refused.
  for (const [how, answer] of [
    ["cancelled", [409, "work_order_locked"]],
    ["completed by someone else", [409, "work_order_status_changed"]],
    ["taken away", [404, "not_found"]],
  ] as const)
    it(`keeps a guest's saved answers when the job is ${how} before Complete's last step`, async () => {
      // A job with a draft waiting completes with its answers blank.
      const job =
        how === "completed by someone else"
          ? await drafted("ready")
          : await f.inProgress();
      await assign(job, true);
      const saved = await ok(
        noor("PATCH", `/api/work-orders/${job}/close-out`, {
          note: "Seal weeps when hot",
        }),
      );
      assert.equal(saved.closeout.note, "Seal weeps when hot");
      if (how === "cancelled") await cancel(job, "in_progress");
      else if (how === "taken away") await assign(job, false);
      else await complete(job);
      assert.deepEqual(
        await refusal(
          noor("POST", `/api/work-orders/${job}/complete`, {
            from: "in_progress",
          }),
        ),
        answer,
      );
      const held = await ok(
        f.call("Planner", "GET", `/api/work-orders/${job}`),
      );
      assert.equal(held.closeout.note, "Seal weeps when hot");
    });

  it("refuses the first step of Complete, a save, once the job is cancelled or taken away", async () => {
    for (const how of ["cancelled", "taken away"]) {
      const job = await f.inProgress();
      await assign(job, true);
      if (how === "cancelled") await cancel(job, "in_progress");
      else await assign(job, false);
      assert.deepEqual(
        await refusal(
          noor("PATCH", `/api/work-orders/${job}/close-out`, { note: "Seal" }),
        ),
        how === "cancelled" ? [409, "work_order_locked"] : [404, "not_found"],
      );
    }
  });
});
