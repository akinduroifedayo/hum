import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Availability,
  confirmed,
  isGone,
  isRefused,
  type Read,
  type Rule,
  refused,
  UNKNOWN,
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
  let now: Availability = UNKNOWN;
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

  it("never takes an answer from before a refusal, even once the record is back", () => {
    // A comment is sent (1), history refused (2), then both reads confirm it.
    let now: Availability = { ...UNKNOWN, asked: 2 };
    now = refused(now, "history", 2, ORDER);
    now = confirmed({ ...now, asked: 4 }, "history", 3);
    now = confirmed(now, "comments", 4);
    assert.equal(isGone(now, "comments", ORDER), false);
    assert.equal(confirmed(now, "comments", 1), now);
    assert.equal(refused(now, "comments", 1, ORDER), now);
    assert.equal(isRefused(now, "comments", 1), true);
  });

  it("never takes an answer older than the newest, with nothing refused", () => {
    const now = confirmed({ ...UNKNOWN, asked: 2 }, "comments", 2);
    assert.equal(confirmed(now, "comments", 1), now);
    assert.equal(isRefused(now, "comments", 1), false);
  });

  it("holds both over any order of asks, answers and refusals", () => {
    let seed = 1701;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const reads: Read[] = ["history", "comments"];
    for (let run = 0; run < 3000; run++) {
      const rule = [ORDER, ASSET, HISTORY_ONLY, COMMENTS_ONLY][run % 4] as Rule;
      let now: Availability = UNKNOWN;
      const out: { read: Read; ask: number }[] = [];
      /** What a screen would hold, and every ask from before a refusal. */
      const shown: Partial<Record<Read, number>> = {};
      const past: Record<Read, number> = { history: 0, comments: 0 };
      for (let step = 0; step < 30; step++) {
        const read = rule.reads[random(rule.reads.length)] as Read;
        if (random(3) === 0 || out.length === 0) {
          now = { ...now, asked: now.asked + 1 };
          out.push({ read, ask: now.asked });
          continue;
        }
        const [late] = out.splice(random(out.length), 1);
        assert.ok(late);
        const kind = random(3);
        if (kind === 0) {
          const next = confirmed(now, late.read, late.ask);
          if (next !== now) {
            assert.ok(late.ask > past[late.read]);
            assert.ok(late.ask > (shown[late.read] ?? 0));
            shown[late.read] = late.ask;
          }
          now = next;
        } else if (kind === 1) {
          const next = refused(now, late.read, late.ask, rule);
          if (next !== now) {
            assert.ok(late.ask > (now.confirmed[late.read] ?? 0));
            assert.equal(isGone(next, late.read, rule), true);
            for (const r of reads)
              if (next.dropped[r] !== now.dropped[r]) past[r] = now.asked;
          }
          now = next;
        } // Else it timed out.
        for (const r of rule.reads)
          if (!isGone(now, r, rule) && shown[r] !== undefined)
            assert.ok(
              (shown[r] as number) > past[r] ||
                isRefused(now, r, shown[r] as number),
            );
      }
      // Fresh answers to the reads there are always bring it back.
      for (const read of rule.reads) {
        now = { ...now, asked: now.asked + 1 };
        now = confirmed(now, read, now.asked);
      }
      for (const read of rule.reads)
        assert.equal(isGone(now, read, rule), false);
      for (const { read, ask } of out) {
        assert.equal(confirmed(now, read, ask), now);
        assert.equal(refused(now, read, ask, rule), now);
      }
    }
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
      for (let i = 0; i < 5; i++) {
        drawn.update({});
        drawn.tree();
        await settle();
      }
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
