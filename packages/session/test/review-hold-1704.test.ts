import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { onceShown, REVIEW_HOLD_MS, ReviewHold } from "../src/review-hold.ts";
import { heldClock } from "./held-clock.ts";

// The rule both apps use; each app's own tests drive its sheet.

describe("a review's confirm button comes on 600 ms after it shows (#1704)", () => {
  let clock: ReturnType<typeof heldClock>;
  let drawn = 0;
  let hold: ReviewHold;
  beforeEach(() => {
    clock = heldClock();
    drawn = 0;
    hold = new ReviewHold(() => drawn++);
  });
  afterEach(() => clock.restore());

  it("is Ife's 600 ms", () => assert.equal(REVIEW_HOLD_MS, 600));

  it("is off until then, and says so once when it comes on", () => {
    const review = {};
    assert.equal(hold.isOn(review), false, "it hasn't shown yet");
    hold.show(review);
    for (const [ms, on] of [
      [0, false],
      [599, false],
      [1, true],
      [1, true],
    ] as const) {
      clock.pass(ms);
      assert.equal(hold.isOn(review), on);
      assert.equal(hold.takes(review, "key"), on);
    }
    assert.equal(drawn, 1);
    assert.equal(clock.waiting(), 0);
  });

  it("never lets one review's wait turn another on", () => {
    const [first, second] = [{}, {}];
    hold.show(first);
    clock.pass(599);
    hold.show(second);
    clock.pass(599);
    assert.equal(hold.isOn(first), false);
    assert.equal(hold.isOn(second), false);
    assert.equal(drawn, 0);
    clock.pass(1);
    assert.equal(hold.isOn(second), true);
    assert.equal(hold.isOn(first), false);
    hold.show(second);
    assert.equal(hold.isOn(second), false, "shown again, it waits again");
    hold.drop();
    clock.pass(1000);
    assert.equal(hold.isOn(second), false);
    assert.equal(drawn, 1);
  });

  it("waits out a timer that fires early, and one that fires late", () => {
    const review = {};
    const { setTimeout: real } = globalThis;
    for (const [off, comesOn] of [
      [-2, 600],
      [50, 650],
    ] as const) {
      globalThis.setTimeout = ((run: () => void, ms: number) =>
        real(run, ms > 100 ? ms + off : ms)) as typeof setTimeout;
      hold.show(review);
      globalThis.setTimeout = real;
      clock.pass(comesOn - 1);
      assert.equal(hold.isOn(review), false);
      hold.press("pointer");
      clock.pass(1);
      assert.equal(hold.isOn(review), true);
      assert.equal(hold.takes(review, "pointer"), false);
      hold.press("pointer");
      assert.equal(hold.takes(review, "pointer"), true);
    }
  });

  it("judges a finger and a key each by its own start", () => {
    const review = {};
    hold.press("pointer");
    hold.show(review);
    clock.pass(600);
    hold.press("key");
    assert.equal(hold.takes(review, "pointer"), false);
    assert.equal(hold.takes(review, "key"), true);
    hold.lift("pointer");
    assert.equal(hold.takes(review, "pointer"), false, "its click comes first");
    clock.pass(0);
    assert.equal(hold.takes(review, "pointer"), true, "a screen reader's");
    hold.press("pointer");
    hold.lift("pointer");
    hold.press("pointer");
    clock.pass(0);
    hold.show(review);
    clock.pass(600);
    assert.equal(
      hold.takes(review, "pointer"),
      false,
      "the second is still down",
    );
    hold.done("pointer");
    assert.equal(hold.takes(review, "pointer"), true);
  });
});

describe("when a review is taken to be on screen (#1766)", () => {
  const frames = () => {
    let waiting: (() => void)[] = [];
    let begun = 0;
    return {
      next: (run: () => void) => waiting.push(run),
      begin(count: number) {
        for (let i = 0; i < count; i++) {
          const due = waiting;
          waiting = [];
          if (due.length) begun++;
          for (const run of due) run();
        }
        return begun;
      },
    };
  };

  it("is the fourth frame where nothing says when, and once", () => {
    const at = frames();
    let shown = 0;
    onceShown(() => shown++, at.next);
    at.begin(3);
    assert.equal(shown, 0);
    assert.equal(at.begin(10), 4);
    assert.equal(shown, 1);
  });

  it("is when it was seen, but never before the fourth", () => {
    for (const [seenAt, starts] of [
      [1, 4],
      [9, 9],
    ] as const) {
      const at = frames();
      let seen = false;
      let shown = 0;
      onceShown(
        () => shown++,
        at.next,
        () => seen,
      );
      at.begin(seenAt - 1);
      seen = true;
      assert.equal(at.begin(20), starts);
      assert.equal(shown, 1);
    }
  });

  it("doesn't wait for ever, and stops when called off", () => {
    const at = frames();
    let shown = 0;
    onceShown(
      () => shown++,
      at.next,
      () => false,
    );
    assert.equal(at.begin(200), 60);
    assert.equal(shown, 1);
    const off = frames();
    const stop = onceShown(() => shown++, off.next);
    off.begin(3);
    stop();
    assert.equal(off.begin(10), 4);
    assert.equal(shown, 1);
  });
});
