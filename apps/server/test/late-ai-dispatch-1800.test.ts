import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { withActor } from "@hum/db";
import { createAiGateway } from "../src/ai.ts";
import {
  type CloseOutDraftsService,
  createCloseOutDrafts,
} from "../src/close-out-draft.ts";
import { applyWorkOrderCommand } from "../src/work-orders.ts";
import {
  type DraftFixture,
  GOOD_ANSWER,
  MANAGED,
  setUpDrafts,
} from "./close-out-draft-fixture.ts";
import { setAi } from "./late-ai-race.ts";

// A recording Hum had set out to send when its work moved on without it
// (#1800): it never leaves, and its draft stays as it was. Invented data.

const LATER = () => Date.now() + 10 * 60 * 1000;
const signal = () => {
  let give = () => {};
  const given = new Promise<void>((resolve) => {
    give = resolve;
  });
  return { given, give };
};

describe("a recording about to be sent", () => {
  let f: DraftFixture;
  before(async () => {
    f = await setUpDrafts();
  });
  after(() => f?.h.close());
  const ai = (mode: "on" | "off") =>
    setAi(f.h.appPool, f.h.admin, f.site.id, { mode });
  beforeEach(() => ai("on"));

  /** Another Hum process: it stops with a draft claimed and its request not yet begun, until `go`. */
  function humProcess({ stops = true, now = Date.now } = {}) {
    const reached = signal();
    const go = signal();
    const sent: string[] = [];
    let answer = async () => Response.json(GOOD_ANSWER);
    const gateway = createAiGateway({
      pool: f.h.appPool,
      config: MANAGED,
      fetch: async (_url, init) => {
        sent.push(JSON.parse(String(init?.body)).data.recording);
        return answer();
      },
    });
    const service = createCloseOutDrafts({
      pool: f.h.appPool,
      now,
      gateway: {
        ...gateway,
        async send(...request) {
          if (stops) {
            reached.give();
            await go.given;
          }
          return gateway.send(...request);
        },
      },
    });
    return {
      service,
      sent,
      reached: reached.given,
      go: go.give,
      answers: (next: typeof answer) => {
        answer = next;
      },
    };
  }

  const stored = async (wo: string) =>
    (
      await f.h.pool.query(
        `SELECT d.*, (SELECT count(*)::int FROM audit_entry e
           WHERE e.table_name = 'closeout_draft' AND e.record_id = d.id) AS entries
         FROM closeout_draft d WHERE d.id = $1`,
        [wo],
      )
    ).rows[0];
  const statusOf = async (wo: string) =>
    (await f.h.pool.query("SELECT status FROM work_order WHERE id = $1", [wo]))
      .rows[0].status;
  const done = async (who: string, wo: string, path: string, body: object) => {
    const res = await f.call(
      who,
      "POST",
      `/api/work-orders/${wo}/${path}`,
      body,
    );
    assert.equal(res.status, 200, `${path} ${JSON.stringify(res.body)}`);
  };
  const typed = (text: string) => ({ key: "other", text });
  const BY_HAND = {
    problem: typed("air leak"),
    cause: typed("perished seal"),
    remedy: typed("new seal"),
    parts_used: [{ name: "Seal kit", quantity: 1 }],
  };
  const completedByHand = async (wo: string) => {
    const edited = await f.call(
      "Dana",
      "PATCH",
      `/api/work-orders/${wo}/close-out`,
      BY_HAND,
    );
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    await done("Dana", wo, "close-out/confirm", {
      seen: { ...BY_HAND, note: null },
    });
    await done("Dana", wo, "complete", { from: "in_progress" });
  };
  const closedByHand = async (wo: string) => {
    await completedByHand(wo);
    await done("Supervisor", wo, "close", { from: "complete" });
  };
  const reopened = (wo: string) =>
    done("Supervisor", wo, "reopen", {
      from: "closed",
      reason: "Leak is back",
    });

  /** A work order whose verified recording nobody has drafted from. */
  const recorded = async () => {
    const wo = await f.inProgress();
    await ai("off");
    const media = await f.record(wo);
    await ai("on");
    assert.equal(await stored(wo), undefined);
    return { wo, media };
  };
  const claimed = async (service: CloseOutDraftsService, media: string) =>
    withActor(f.h.appPool, f.id("Dana"), (tx) => service.claim(tx, media));

  /** Every way Hum comes to send a recording. Each starts it on `service`. */
  const ways: [
    string,
    boolean,
    (
      service: CloseOutDraftsService,
      of: { wo: string; media: string },
    ) => Promise<unknown>,
  ][] = [
    [
      "a new recording",
      false,
      async (service, { media }) => {
        await claimed(service, media);
        void service.recordingVerified(media);
      },
    ],
    [
      "Try again",
      false,
      async (service, { wo }) =>
        assert.deepEqual(await service.retry(f.id("Dana"), wo), { ok: true }),
    ],
    [
      "the sweep",
      true,
      async (service, { media }) => {
        await claimed(service, media);
        assert.equal(await service.sweep(), 1);
      },
    ],
  ];

  for (const [way, late, start] of ways) {
    const hum = (stops: boolean) =>
      humProcess({ stops, now: late ? LATER : Date.now });

    it(`from ${way} isn't sent once its work was closed by hand and reopened, and its draft stays as it was`, async () => {
      const job = await recorded();
      const { service, sent, reached, go } = hum(true);
      await start(service, job);
      await reached;
      const was = await stored(job.wo);
      assert.equal(was.state, "drafting");
      await ai("off");
      await closedByHand(job.wo);
      await reopened(job.wo);
      await ai("on");
      go();
      await service.idle();
      assert.equal(sent.length, 0, "provider requests");
      assert.deepEqual(await stored(job.wo), was);
      assert.equal(await statusOf(job.wo), "in_progress");
    });

    it(`from ${way} is sent once otherwise, and its answer kept`, async () => {
      const job = await recorded();
      const { service, sent } = hum(false);
      await start(service, job);
      await service.idle();
      assert.equal(sent.length, 1);
      const kept = await stored(job.wo);
      assert.equal(kept.state, "ready");
      assert.equal(kept.transcript, GOOD_ANSWER.transcript);
    });
  }

  it("isn't sent once its work is closed, or cancelled", async () => {
    for (const [end, status] of [
      [closedByHand, "closed"],
      [
        (wo: string) =>
          done("Supervisor", wo, "cancel", {
            from: "in_progress",
            reason: "Line removed",
          }),
        "cancelled",
      ],
    ] as const) {
      const job = await recorded();
      const { service, sent, reached, go } = humProcess();
      await service.retry(f.id("Dana"), job.wo);
      await reached;
      const was = await stored(job.wo);
      await ai("off");
      await end(job.wo);
      await ai("on");
      go();
      await service.idle();
      assert.equal(sent.length, 0, status);
      assert.deepEqual(await stored(job.wo), was, status);
      assert.equal(await statusOf(job.wo), status);
    }
  });

  it("waits for a Close that is being saved, and then isn't sent", async () => {
    const job = await recorded();
    const { service, sent, reached, go } = humProcess();
    await service.retry(f.id("Dana"), job.wo);
    await reached;
    const was = await stored(job.wo);
    await ai("off");
    await completedByHand(job.wo);
    await withActor(f.h.appPool, f.id("Supervisor"), async (tx) => {
      const closed = await applyWorkOrderCommand(
        tx,
        f.id("Supervisor"),
        job.wo,
        { kind: "close", from: "complete" },
        f.site.id,
      );
      assert.ok(!("error" in closed), JSON.stringify(closed));
      // Closed with AI off and not saved yet, while an Admin turns AI on.
      await ai("on");
      go();
      for (let looks = 0; ; looks += 1) {
        assert.ok(looks < 20_000, "it never waited for the Close");
        const { rowCount } = await f.h.pool.query(
          `SELECT 1 FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (rowCount || sent.length) break;
      }
    });
    await service.idle();
    assert.equal(sent.length, 0);
    assert.deepEqual(await stored(job.wo), was);
  });

  it("is sent only for the newest claim", async () => {
    const job = await recorded();
    const first = humProcess();
    await first.service.retry(f.id("Dana"), job.wo);
    await first.reached;
    const second = humProcess({ stops: false, now: LATER });
    assert.equal(await second.service.sweep(), 1);
    await second.service.idle();
    const kept = await stored(job.wo);
    assert.equal(kept.state, "ready");
    first.go();
    await first.service.idle();
    assert.deepEqual([first.sent.length, second.sent.length], [0, 1]);
    assert.deepEqual(await stored(job.wo), kept);

    // Also while the newer one is still out.
    const next = await recorded();
    const older = humProcess();
    await older.service.retry(f.id("Dana"), next.wo);
    await older.reached;
    const newer = humProcess({ now: LATER });
    assert.equal(await newer.service.sweep(), 1);
    await newer.reached;
    older.go();
    await older.service.idle();
    newer.go();
    await newer.service.idle();
    assert.deepEqual([older.sent.length, newer.sent.length], [0, 1]);
    assert.equal((await stored(next.wo)).state, "ready");
  });

  it("holds its work order only until it starts to leave", async () => {
    const job = await recorded();
    const { service, sent, answers } = humProcess({ stops: false });
    const asked = signal();
    const replies = signal();
    answers(async () => {
      asked.give();
      await replies.given;
      return Response.json(GOOD_ANSWER);
    });
    await service.retry(f.id("Dana"), job.wo);
    await asked.given;
    try {
      // The provider has said nothing, and the work order is anyone's to write.
      await f.h.pool.query(
        "SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE NOWAIT",
        [job.wo],
      );
    } finally {
      replies.give();
      await service.idle();
    }
    assert.equal(sent.length, 1);
    assert.equal((await stored(job.wo)).state, "ready");
  });
});
