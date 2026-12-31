import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { afterFrames, REVIEW_HOLD_MS, ReviewHold } from "../src/review-hold.ts";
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

describe("a review shown before its page could say so (#1766)", () => {
  it("counts from when it was shown", () => {
    const clock = heldClock();
    after(clock.restore);
    const hold = new ReviewHold(() => {});
    for (const [late, left] of [
      [250, 350],
      [900, 0],
    ] as const) {
      const review = {};
      hold.show(review, performance.now() - late);
      assert.equal(hold.isOn(review), false);
      if (left) clock.pass(left - 1);
      assert.equal(hold.isOn(review), false);
      clock.pass(left ? 1 : 0);
      assert.equal(hold.isOn(review), true);
      hold.press("pointer", performance.now() - 1);
      assert.equal(hold.takes(review, "pointer"), false);
      hold.press("pointer");
      assert.equal(hold.takes(review, "pointer"), true);
    }
  });
});

describe("a page that stalls across the wait (#1766)", () => {
  it("takes no press from the stall, and one that begins after it", () => {
    const clock = heldClock();
    after(clock.restore);
    const review = {};
    const hold = new ReviewHold(() => {});
    hold.show(review);
    clock.pass(500);
    const during = performance.now() + 150;
    clock.stall(900);
    hold.press("pointer", during);
    assert.equal(hold.takes(review, "pointer"), false);
    clock.pass(0);
    assert.equal(hold.isOn(review), true);
    assert.equal(hold.takes(review, "pointer"), false);
    hold.done("pointer");
    hold.press("pointer");
    assert.equal(hold.takes(review, "pointer"), true);
  });
});

describe("where nothing says that a review was shown (#1766)", () => {
  /** Begins frames until none is asked for, at most `count`. */
  const frames = () => {
    let next: (() => void) | undefined;
    let begun = 0;
    return {
      ask: (run: () => void) => {
        next = run;
      },
      begin(count: number) {
        for (let i = 0; i < count && next; i++) {
          const run = next;
          next = undefined;
          begun++;
          run();
        }
        return begun;
      },
    };
  };
  it("runs once, as the fourth frame begins", () => {
    const at = frames();
    let ran = 0;
    afterFrames(() => ran++, at.ask);
    at.begin(3);
    assert.equal(ran, 0);
    assert.equal(at.begin(10), 4);
    assert.equal(ran, 1);
  });
  it("stops when called off", () => {
    const at = frames();
    let ran = 0;
    const callOff = afterFrames(() => ran++, at.ask);
    at.begin(3);
    callOff();
    assert.equal(at.begin(10), 4);
    assert.equal(ran, 0);
  });
});
