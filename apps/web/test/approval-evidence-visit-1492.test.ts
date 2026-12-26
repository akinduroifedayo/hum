import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import type { ApprovalBrief, ApprovalEvidence } from "@hum/session";
import {
  createEvidenceVisit,
  type EvidenceTarget,
  type EvidenceView,
} from "../src/approval-evidence-model.ts";
import type {
  ApprovalFailure,
  ApprovalResult,
  ApprovalsApi,
} from "../src/approvals-api.ts";
import { evidence, similar, written } from "./approval-items.ts";

type Evidence = ApprovalResult<ApprovalEvidence>;
type Brief = ApprovalResult<ApprovalBrief>;
interface Call<T> {
  approval: string;
  automatic: boolean;
  signal: AbortSignal | undefined;
  answer: (result: T) => Promise<void>;
}

const land = () => new Promise<void>((done) => setImmediate(done));
const good = <T>(value: T) => ({ ok: true as const, value });
const refused = (error: ApprovalFailure) => ({ ok: false as const, error });
const down = refused({ error: "no_connection" });
const moved = refused({ error: "approval_work_changed", changes: [] });
const noBrief: [string, Brief][] = [
  ["no brief", good({ ai_on: true, ready: true, brief: null })],
  ["AI went off", good({ ai_on: false, ready: false, brief: null })],
  ["the network", down],
  ["a bad answer", refused({ error: "server_error", status: 200 })],
];
const outOfDate: [string, Evidence][] = [
  ["a 409", moved],
  ["other facts", good(evidence("a1", { facts_version: "2" }))],
  ["another approval", good(evidence("a2"))],
  ["a 401", refused({ error: "session_ended" })],
  ["a 403", refused({ error: "role_refused" })],
  ["a 404", refused({ error: "not_found" })],
];
const MINE = { labour: "90.00", total: "90.00" };

const target = (over: Partial<EvidenceTarget> = {}): EvidenceTarget => ({
  key: "me/a1/1",
  approval: "a1",
  facts_version: "1",
  waiting: true,
  ...over,
});

function visit(reread: () => Promise<boolean> = async () => true) {
  const asked: Call<Evidence>[] = [];
  const briefs: Call<Brief>[] = [];
  const rereads: [string, boolean][] = [];
  const seen: EvidenceView[] = [];
  const queue =
    <T>(calls: Call<T>[]) =>
    (approval: string, automatic = false, signal?: AbortSignal) =>
      new Promise<T>((done) =>
        calls.push({
          approval,
          automatic,
          signal,
          answer: (result) => {
            done(result);
            return land();
          },
        }),
      );
  const brief = queue(briefs);
  const api: Pick<ApprovalsApi, "evidence" | "brief"> = {
    evidence: queue(asked),
    brief: (approval, _facts, automatic, signal) =>
      brief(approval, automatic, signal),
  };
  const at = createEvidenceVisit({
    api,
    reread: (approval, automatic) => {
      rereads.push([approval, automatic]);
      return reread();
    },
    show: (view) => seen.push(view),
  });
  return {
    ...at,
    asked,
    briefs,
    rereads,
    seen,
    view: () => {
      const last = seen.at(-1);
      assert.ok(last, "nothing was shown");
      return last;
    },
    /** Opened, with its evidence in. */
    async opened(value = evidence("a1")) {
      at.follow(target(), false);
      await asked[0]?.answer(good(value));
    },
  };
}

beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

describe("evidence, then the brief (#1492)", () => {
  it("asks for the brief once the evidence is in, and holds its place", async () => {
    const at = visit();
    at.follow(target(), false);
    assert.deepEqual([at.asked.length, at.briefs.length], [1, 0]);
    assert.deepEqual(at.view(), {
      key: "me/a1/1",
      similar: "loading",
      brief: null,
    });
    await at.asked[0]?.answer(good(evidence("a1")));
    assert.equal(at.briefs.length, 1);
    assert.equal(at.view().brief, "awaited");
    await at.briefs[0]?.answer(good(written("1")));
    assert.deepEqual(at.view().brief, written("1").brief);
  });

  it("never asks for one with AI off, or once the approval is answered", async () => {
    const off = visit();
    await off.opened(evidence("a1", { ai_on: false }));
    assert.deepEqual([off.briefs.length, off.view().brief], [0, null]);
    const over = visit();
    over.follow(target({ waiting: false }), false);
    await over.asked[0]?.answer(good(evidence("a1")));
    assert.deepEqual([over.briefs.length, over.view().brief], [0, null]);
  });

  for (const [name, answer] of noBrief)
    it(`shows nothing in its place after ${name}, and doesn't ask again`, async () => {
      const at = visit();
      await at.opened();
      await at.briefs[0]?.answer(answer);
      assert.equal(at.view().brief, null);
      assert.ok(Array.isArray(at.view().similar));
      at.follow(target(), true);
      await at.asked[1]?.answer(good(evidence("a1")));
      assert.deepEqual([at.briefs.length, at.rereads], [1, []]);
    });

  it("gives up after three seconds, and leaves a later answer out", async () => {
    const at = visit();
    await at.opened();
    mock.timers.tick(2_999);
    assert.equal(at.view().brief, "awaited");
    mock.timers.tick(1);
    assert.equal(at.view().brief, null);
    assert.equal(at.briefs[0]?.signal?.aborted, true);
    await at.briefs[0]?.answer(good(written("1")));
    assert.equal(at.view().brief, null);
    at.follow(target(), true);
    await at.asked[1]?.answer(good(evidence("a1")));
    assert.equal(at.briefs.length, 1);
  });

  it("drops the brief when the approval is answered under it", async () => {
    const at = visit();
    await at.opened();
    await at.briefs[0]?.answer(good(written("1")));
    at.follow(target({ waiting: false }), false);
    assert.equal(at.view().brief, null);
    assert.ok(Array.isArray(at.view().similar));
  });
});

describe("reading it again with the item", () => {
  it("is marked automatic, keeps what shows, and asks for no new brief", async () => {
    const at = visit();
    await at.opened();
    await at.briefs[0]?.answer(good(written("1")));
    const before = at.view();
    const shown = at.seen.length;
    at.follow(target(), true);
    assert.deepEqual(
      at.asked.map((call) => call.automatic),
      [false, true],
    );
    await at.asked[1]?.answer(good(evidence("a1")));
    assert.equal(at.view(), before);
    assert.equal(at.seen.length, shown, "nothing is drawn or read out again");
    assert.equal(at.briefs.length, 1);
  });

  it("takes labour cost away at once, with the brief written beside it", async () => {
    const at = visit();
    await at.opened(evidence("a1", { similar: [similar("w1", MINE)] }));
    await at.briefs[0]?.answer(good(written("1")));
    at.follow(target(), true);
    const without = evidence("a1", {
      similar: [
        similar("w1", {
          labour: undefined,
          excludes_labour: true,
          total: null,
        }),
      ],
    });
    await at.asked[1]?.answer(good(without));
    assert.deepEqual(at.view().similar, without.similar);
    assert.equal(at.view().brief, "awaited");
    assert.deepEqual(
      at.briefs.map((call) => call.automatic),
      [false, true],
    );
  });

  it("leaves out a brief asked for before the evidence changed", async () => {
    const at = visit();
    await at.opened(evidence("a1", { similar: [similar("w1", MINE)] }));
    at.follow(target(), true);
    await at.asked[1]?.answer(good(evidence("a1", { similar: [] })));
    await at.briefs[0]?.answer(good(written("1")));
    assert.equal(at.view().brief, "awaited");
    assert.equal(at.briefs[0]?.signal?.aborted, true);
  });

  it("keeps what was read when a refresh fails", async () => {
    const at = visit();
    await at.opened();
    at.follow(target(), true);
    await at.asked[1]?.answer(down);
    assert.ok(Array.isArray(at.view().similar));
  });

  it("says a first read failed, stays quiet while it fails, and tries again", async () => {
    const at = visit();
    at.follow(target(), false);
    await at.asked[0]?.answer(down);
    assert.equal(at.view().similar, "failed");
    const shown = at.seen.length;
    at.follow(target(), true);
    await at.asked[1]?.answer(down);
    assert.equal(at.seen.length, shown);
    at.retry();
    assert.equal(at.view().similar, "loading");
    await at.asked[2]?.answer(good(evidence("a1")));
    assert.ok(Array.isArray(at.view().similar));
  });

  it("gives up on evidence that never comes, so the next refresh can ask", async () => {
    const at = visit();
    at.follow(target(), false);
    at.follow(target(), true);
    assert.equal(at.asked.length, 1, "one at a time");
    mock.timers.tick(12_000);
    assert.equal(at.view().similar, "failed");
    assert.equal(at.asked[0]?.signal?.aborted, true);
    at.follow(target(), true);
    assert.equal(at.asked.length, 2);
  });
});

describe("late and mismatched answers", () => {
  it("ignores both for an item, version, site or person no longer shown", async () => {
    const at = visit();
    at.follow(target(), false);
    const next = target({ key: "me/a2/1", approval: "a2" });
    at.follow(next, false);
    await at.asked[0]?.answer(
      good(evidence("a1", { similar: [similar("w1")] })),
    );
    assert.equal(at.view().key, "me/a2/1");
    assert.equal(at.view().similar, "loading");
    await at.asked[1]?.answer(good(evidence("a2")));
    at.follow(target({ ...next, key: "other/a2/1" }), false);
    assert.deepEqual(at.view(), {
      key: "other/a2/1",
      similar: "loading",
      brief: null,
    });
    await at.briefs[0]?.answer(good(written("1")));
    assert.equal(at.view().brief, null);
  });

  it("ignores everything after the reader leaves", async () => {
    const at = visit();
    await at.opened();
    const shown = at.seen.length;
    at.leave();
    await at.briefs[0]?.answer(good(written("1")));
    mock.timers.tick(5_000);
    assert.equal(at.seen.length, shown);
    assert.equal(at.briefs[0]?.signal?.aborted, true);
  });

  for (const [name, answer] of outOfDate)
    it(`takes both away on ${name}, and reads the item once`, async () => {
      const at = visit();
      await at.opened(evidence("a1", { similar: [similar("w1", MINE)] }));
      await at.briefs[0]?.answer(good(written("1")));
      at.follow(target(), true);
      await at.asked[1]?.answer(answer);
      assert.deepEqual(at.view(), {
        key: "me/a1/1",
        similar: "loading",
        brief: null,
      });
      assert.deepEqual(at.rereads, [["a1", true]]);
      at.follow(target(), true);
      await at.asked[2]?.answer(answer);
      assert.equal(at.rereads.length, 1, "no loop");
      assert.equal(at.view().similar, "failed");
      at.follow(target(), true);
      await at.asked[3]?.answer(answer);
      assert.equal(at.rereads.length, 2, "the next refresh may look again");
    });

  it("reads the item once when the brief's facts moved", async () => {
    for (const answer of [moved, good(written("2"))]) {
      const at = visit();
      await at.opened();
      await at.briefs[0]?.answer(answer);
      assert.deepEqual(at.rereads, [["a1", false]]);
      at.follow(target(), false);
      await at.asked[1]?.answer(good(evidence("a1")));
      assert.ok(Array.isArray(at.view().similar));
      assert.deepEqual([at.briefs.length, at.rereads.length], [1, 1]);
    }
  });

  it("offers Try again when the item couldn't be read again", async () => {
    const at = visit(async () => false);
    at.follow(target(), false);
    await at.asked[0]?.answer(moved);
    assert.equal(at.view().similar, "failed");
  });
});
