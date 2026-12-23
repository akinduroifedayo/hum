import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  activeStepOf,
  checkpointAlert,
  initialsOf,
  minutesOf,
  partStateOf,
  placeParts,
  totalParts,
  typedCost,
} from "../src/work-orders/next/steps-model.ts";

const row = (id: string, open = true, missing = false) => ({
  id,
  open,
  missing,
});
const picked = (id: string, reopened = false) => ({ id, reopened });

describe("the step in use", () => {
  const rows = [row("1", false), row("2"), row("3"), row("4", true, true)];

  it("starts at the first step with no result", () => {
    assert.equal(activeStepOf(rows, null, false), "2");
  });

  it("starts at the first missing step once those are asked for", () => {
    assert.equal(activeStepOf(rows, null, true), "4");
  });

  it("is the step a person opened, until it has a result", () => {
    assert.equal(activeStepOf(rows, picked("3"), false), "3");
    assert.equal(activeStepOf(rows, picked("3"), true), "3");
  });

  it("moves to the next open step below, then back up to one skipped", () => {
    const saved = [row("1", false), row("2"), row("3", false), row("4")];
    assert.equal(activeStepOf(saved, picked("3"), false), "4");
    const last = [row("1", false), row("2"), row("3"), row("4", false)];
    assert.equal(activeStepOf(last, picked("4"), false), "2");
  });

  it("stays on a done step opened again to change its result", () => {
    assert.equal(activeStepOf(rows, picked("1", true), false), "1");
    assert.equal(activeStepOf(rows, picked("1"), false), "2");
  });

  it("is none when every step has a result, or the list is empty", () => {
    const done = [row("1", false), row("2", false)];
    assert.equal(activeStepOf(done, null, true), null);
    assert.equal(activeStepOf(done, picked("2"), true), null);
    assert.equal(activeStepOf([], null, true), null);
  });

  it("starts over when the opened step has left the list", () => {
    assert.equal(activeStepOf(rows, picked("gone"), false), "2");
  });
});

describe("a checkpoint on the list", () => {
  it("stands out only when it is done with a failed step", () => {
    assert.deepEqual(checkpointAlert({ shown: "done", failed: 1 }), {
      icon: "alert",
      tone: "redline",
    });
    assert.equal(checkpointAlert({ shown: "done", failed: 0 }), null);
    assert.equal(checkpointAlert({ shown: "current", failed: 1 }), null);
  });
});

describe("the time being added", () => {
  it("adds hours and minutes, and reads an empty field as none", () => {
    assert.equal(minutesOf("1", "15"), 75);
    assert.equal(minutesOf("", " 45 "), 45);
    assert.equal(minutesOf("", ""), 0);
  });

  it("is nothing while a field isn't a whole number", () => {
    assert.equal(minutesOf("1.5", "0"), null);
    assert.equal(minutesOf("1", "-5"), null);
  });

  it("splits a total into figures and units", () => {
    assert.deepEqual(totalParts("1 h 15 min"), [
      { text: "1", figure: true },
      { text: "h", figure: false },
      { text: "15", figure: true },
      { text: "min", figure: false },
    ]);
    assert.deepEqual(totalParts("$1,240.50"), [
      { text: "$", figure: false },
      { text: "1,240.50", figure: true },
    ]);
  });
});

describe("a person's circle", () => {
  it("has the first letters of the first two words", () => {
    assert.equal(initialsOf("Dana Reyes"), "DR");
    assert.equal(initialsOf("  ana maría lópez "), "AM");
    assert.equal(initialsOf("Émile"), "É");
    assert.equal(initialsOf(""), "");
  });
});

describe("a part of the job", () => {
  it("is short before anything else, then picked, then held", () => {
    assert.equal(partStateOf([4, 1, 2, 1]), "short");
    assert.equal(partStateOf([4, 0, 4, 0]), "picked");
    assert.equal(partStateOf([4, 4, 0, 0]), "held");
    assert.equal(partStateOf([0, 0, 0, 0]), "held");
  });

  it("has its room, its bin's own code and what is said after it", () => {
    assert.deepEqual(placeParts("Main store · Cage · A-04-2"), {
      room: "Main store · Cage",
      bin: "A-04-2",
      rest: "",
    });
    assert.deepEqual(
      placeParts("Main store · A-04-2", "Main store · A-04-2, 3 held"),
      { room: "Main store", bin: "A-04-2", rest: ", 3 held" },
    );
    assert.deepEqual(placeParts("A-04-2"), {
      room: "",
      bin: "A-04-2",
      rest: "",
    });
  });
});

describe("the cost being added", () => {
  it("is the amount the cost will be saved with", () => {
    assert.equal(typedCost(" 12.50 "), "12.50");
    assert.equal(typedCost("12,50"), "12.50");
  });

  it("keeps its value while the cents are still to come", () => {
    assert.equal(typedCost("12."), "12");
    assert.equal(typedCost("12,"), "12");
  });

  it("is nothing while the amount can't be saved", () => {
    for (const text of ["", ".", "abc", "-3", "12.555", "1,200.00"])
      assert.equal(typedCost(text), null, text);
  });
});
