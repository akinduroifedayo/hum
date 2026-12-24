import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Follow,
  type FollowEvent,
  focusesRecord,
  follow,
  followStart,
  mayAct,
} from "../src/work-orders/arrow-follow.ts";

/** Runs the events and lists every order the page would load on the way. */
function run(events: FollowEvent[], from: Follow = followStart("a")) {
  const loads: string[] = [];
  let state = from;
  for (const event of events) {
    const before = state.wanted;
    state = follow(state, event);
    if (state.wanted && state.wanted !== before) loads.push(state.wanted);
  }
  return { state, loads };
}
const arrow = (id: string): FollowEvent => ({ type: "arrow", id });
const step: FollowEvent = { type: "step", unsaved: false };
const release = (unsaved = false): FollowEvent => ({
  type: "release",
  unsaved,
});

describe("the record follows the arrows (#1345)", () => {
  it("reads one order at a time while a key is held, then the newest row", () => {
    const first = run([arrow("b"), step, arrow("c"), step, arrow("d"), step]);
    assert.equal(first.state.shown, "a");
    assert.equal(first.state.ring, "d");
    assert.deepEqual(first.loads, ["b"]);
    assert.equal(mayAct(first.state), false);

    const answered = run([{ type: "settled", id: "b" }, step], first.state);
    assert.equal(answered.state.shown, "b");
    assert.deepEqual(answered.loads, []);

    const rested = run([{ type: "rested", id: "b" }, step], answered.state);
    assert.deepEqual(rested.loads, ["d"]);
    assert.equal(rested.state.shown, "b");
  });

  it("ends on the last row when the key comes up during a read", () => {
    const { state, loads } = run([arrow("b"), step, arrow("c"), release()]);
    assert.deepEqual(loads, ["b", "c"]);
    assert.equal(follow(state, { type: "settled", id: "b" }).shown, "a");
    assert.equal(follow(state, { type: "settled", id: "c" }).shown, "c");
  });

  it("stops the old record acting until the new one is on screen", () => {
    const { state } = run([arrow("b"), release()]);
    assert.equal(mayAct(state), false);
    const shown = follow(state, { type: "settled", id: "b" });
    assert.equal(shown.shown, "b");
    assert.equal(mayAct(shown), true);
  });

  it("keeps the ring where it is when an earlier row's record comes up", () => {
    const { state } = run([
      arrow("b"),
      release(),
      arrow("c"),
      { type: "settled", id: "b" },
    ]);
    assert.equal(state.shown, "b");
    assert.equal(state.ring, "c");
    assert.equal(mayAct(state), true);
  });

  it("loads nothing when the ring comes back to the record", () => {
    assert.deepEqual(run([arrow("b"), arrow("a"), release()]).loads, []);
    const { state } = run([arrow("b"), step, arrow("a"), release()]);
    assert.equal(mayAct(state), true);
    assert.equal(follow(state, { type: "settled", id: "b" }).shown, "a");
  });

  it("ignores a key that comes up without an arrow", () => {
    const start = followStart("a");
    assert.equal(follow(start, release()), start);
  });

  it("moves focus into the record on Enter, once it is the one shown", () => {
    const same = follow(followStart("a"), {
      type: "enter",
      id: "a",
      unsaved: false,
    });
    assert.equal(focusesRecord(same), true);
    assert.equal(focusesRecord(follow(same, { type: "entered" })), false);

    const other = follow(followStart("a"), {
      type: "enter",
      id: "b",
      unsaved: false,
    });
    assert.equal(focusesRecord(other), false);
    assert.equal(
      focusesRecord(follow(other, { type: "settled", id: "b" })),
      true,
    );
  });

  it("opens a clicked order by its ID without taking focus", () => {
    const { state, loads } = run([
      arrow("b"),
      { type: "open", id: "d", unsaved: false },
      { type: "settled", id: "d" },
    ]);
    assert.deepEqual(loads, ["d"]);
    assert.equal(state.shown, "d");
    assert.equal(state.ring, null);
    assert.equal(focusesRecord(state), false);
  });

  it("moves only the ring over unsaved typing, and Enter asks", () => {
    const typing: FollowEvent = { type: "step", unsaved: true };
    const moved = run([
      arrow("b"),
      typing,
      release(true),
      arrow("c"),
      typing,
      release(true),
    ]);
    assert.deepEqual(moved.loads, []);
    assert.equal(moved.state.ring, "c");
    assert.equal(moved.state.shown, "a");

    const asked = follow(moved.state, {
      type: "enter",
      id: "c",
      unsaved: true,
    });
    assert.deepEqual(asked.asking, { id: "c", enter: true });
    assert.equal(asked.wanted, null);
    assert.equal(mayAct(asked), true);

    const stayed = follow(asked, { type: "stay" });
    assert.equal(stayed.asking, null);
    assert.equal(stayed.shown, "a");

    const left = follow(asked, { type: "leave" });
    assert.equal(left.wanted, "c");
    assert.equal(left.enter, true);
  });

  it("lets Enter into the record being typed in without asking", () => {
    const state = follow(followStart("a"), {
      type: "enter",
      id: "a",
      unsaved: true,
    });
    assert.equal(state.asking, null);
    assert.equal(focusesRecord(state), true);
  });

  it("starts over when something else opens a record", () => {
    const { state } = run([arrow("b"), release(), { type: "shown", id: "z" }]);
    assert.deepEqual(state, followStart("z"));
    assert.equal(follow(state, { type: "settled", id: "b" }).shown, "z");
  });
});
