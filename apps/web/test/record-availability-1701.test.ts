import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Availability,
  confirmed,
  isGone,
  openRecord,
  type Read,
  type Rule,
  refused,
} from "../src/record-availability.ts";
import {
  comments,
  GONE,
  hum,
  LOADED_COMMENTS,
} from "./activity-unavailable-rig.ts";
import { mount } from "./drive-component.ts";
import { settle } from "./drive-form.ts";

// The one fact behind a record's Activity (#1701): whether Hum still has it.

const { useCommentThread } = await import("../src/comments/Thread.tsx");

const ORDER: Rule = { reads: ["history", "comments"], together: true };
const ASSET: Rule = { reads: ["history", "comments"], together: false };
const HISTORY_ONLY: Rule = { reads: ["history"], together: false };
const COMMENTS_ONLY: Rule = { reads: ["comments"], together: false };

/** Plays asks and answers: `ask` numbers itself from 1. */
function play(rule: Rule, steps: (["ask"] | ["ok" | "gone", Read, number])[]) {
  let now: Availability = openRecord("r");
  for (const step of steps)
    if (step[0] === "ask") now = { ...now, asked: now.asked + 1 };
    else
      now =
        step[0] === "ok"
          ? confirmed(now, step[1], step[2])
          : refused(now, step[1], step[2], rule);
  return {
    history: isGone(now, "history", rule),
    comments: isGone(now, "comments", rule),
    dropped: now.dropped,
  };
}

describe("whether Hum still has a record", () => {
  it("takes both of a work order's reads to bring it back", () => {
    for (const [said, first, then] of [
      ["history", "comments", "history"],
      ["comments", "history", "comments"],
      ["comments", "comments", "history"],
    ] as const) {
      const gone = play(ORDER, [["ask"], ["gone", said, 1], ["ask"], ["ask"]]);
      assert.ok(gone.history && gone.comments);
      const half = play(ORDER, [
        ["ask"],
        ["gone", said, 1],
        ["ask"],
        ["ask"],
        ["ok", first, 2],
      ]);
      assert.ok(half.history && half.comments);
      const whole = play(ORDER, [
        ["ask"],
        ["gone", said, 1],
        ["ask"],
        ["ask"],
        ["ok", first, 2],
        ["ok", then, 3],
      ]);
      assert.ok(!whole.history && !whole.comments);
    }
  });

  it("asks only for the reads there are", () => {
    for (const [rule, read] of [
      [HISTORY_ONLY, "history"],
      [COMMENTS_ONLY, "comments"],
    ] as const) {
      assert.equal(play(rule, [["ask"], ["gone", read, 1]])[read], true);
      assert.equal(
        play(rule, [["ask"], ["gone", read, 1], ["ask"], ["ok", read, 2]])[
          read
        ],
        false,
      );
    }
  });

  it("keeps an asset's history when only its comments went, not the reverse", () => {
    const some = play(ASSET, [["ask"], ["gone", "comments", 1]]);
    assert.deepEqual([some.history, some.comments], [false, true]);
    const all = play(ASSET, [["ask"], ["gone", "history", 1]]);
    assert.deepEqual([all.history, all.comments], [true, true]);
    const back = play(ASSET, [
      ["ask"],
      ["gone", "history", 1],
      ["ask"],
      ["ok", "history", 2],
    ]);
    assert.deepEqual([back.history, back.comments], [false, true]);
  });

  it("listens to no answer from before the refusal, or from before a newer one", () => {
    const early = play(ORDER, [
      ["ask"],
      ["ask"],
      ["gone", "history", 1],
      ["ok", "comments", 2],
      ["ok", "history", 1],
    ]);
    assert.ok(early.history && early.comments);
    const late = play(ORDER, [
      ["ask"],
      ["ask"],
      ["ok", "history", 2],
      ["gone", "history", 1],
    ]);
    assert.equal(late.history, false);
    const twice = play(ORDER, [
      ["ask"],
      ["ask"],
      ["gone", "history", 1],
      ["gone", "comments", 2],
    ]);
    assert.deepEqual(twice.dropped, { history: 1, comments: 1 });
  });

  it("starts over with the next record, where no older answer counts", () => {
    const first = refused(
      { ...openRecord("a"), asked: 3 },
      "history",
      3,
      ORDER,
    );
    const next = openRecord("b", first);
    assert.equal(isGone(next, "history", ORDER), false);
    assert.equal(refused(next, "history", 3, ORDER), next);
    assert.equal(confirmed(next, "history", 2), next);
  });
});

describe("a comment thread with no history beside it", () => {
  it("holds its own refusal, as on a purchase order", async () => {
    let shown: ReturnType<typeof useCommentThread> = null;
    const drawn = mount(() => {
      shown = useCommentThread(
        { table: "purchase_order", id: "po-1" },
        { id: "p-1", name: "Example Person", roles: ["Manager"] },
        "scope",
        true,
        0,
      );
      return null;
    }, {});
    const turn = async () => {
      for (let i = 0; i < 4; i++) {
        drawn.tree();
        await settle();
      }
      drawn.tree();
      assert.ok(shown);
      return { gone: shown.gone, comments: shown.comments.map((c) => c.body) };
    };
    const again = async () => {
      (shown as unknown as { reload(): void }).reload();
      return turn();
    };
    hum.comments = [200, comments("Quote is in")];
    globalThis.fetch = (async () => {
      const say = hum.comments;
      if (say === "no answer" || typeof say === "function")
        throw new TypeError("no connection");
      return Response.json(say[1], { status: say[0] });
    }) as typeof fetch;
    assert.deepEqual(await turn(), { gone: false, comments: ["Quote is in"] });
    hum.comments = GONE;
    assert.deepEqual(await again(), { gone: true, comments: [] });
    hum.comments = "no answer";
    assert.deepEqual(await again(), { gone: true, comments: [] });
    hum.comments = LOADED_COMMENTS;
    assert.deepEqual(await again(), {
      gone: false,
      comments: ["Bearing is noisy"],
    });
  });
});
