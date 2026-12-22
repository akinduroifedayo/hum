import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createReportLeave,
  saveBeforeLeaving,
} from "../src/reports/builder/report-leave.ts";

const tick = () => new Promise((resolve) => setImmediate(resolve));

function leaving() {
  const saves: ((safe: boolean) => void)[] = [];
  const seen: string[] = [];
  const state = { asking: false };
  const leave = createReportLeave({
    save: () => new Promise((resolve) => saves.push(resolve)),
    ask: (asking) => {
      state.asking = asking;
    },
  });
  const start = (name: string) =>
    leave.start(
      () => seen.push(`go ${name}`),
      () => seen.push(`stay ${name}`),
    );
  const answer = async (at: number, safe: boolean) => {
    saves[at]?.(safe);
    await tick();
  };
  return { leave, start, answer, seen, state };
}

describe("leaving the report builder", () => {
  it("goes only once the save lands", async () => {
    const { start, answer, seen, state } = leaving();
    start("back");
    await tick();
    assert.deepEqual(seen, []);
    await answer(0, true);
    assert.deepEqual(seen, ["go back"]);
    assert.equal(state.asking, false);
  });

  it("asks when the save fails, and stays or goes as answered", async () => {
    const { leave, start, answer, seen, state } = leaving();
    start("first");
    await answer(0, false);
    assert.equal(state.asking, true);
    assert.deepEqual(seen, []);
    leave.keep();
    assert.equal(state.asking, false);
    start("second");
    await answer(1, false);
    leave.discard();
    assert.deepEqual(seen, ["stay first", "go second"]);
  });

  it("asks at once when the person tries again during a slow save", async () => {
    const { leave, start, answer, seen, state } = leaving();
    start("first");
    start("second");
    assert.equal(state.asking, true);
    leave.keep();
    await answer(0, true);
    await answer(1, true);
    assert.deepEqual(seen, ["stay first", "stay second"]);
  });

  it("goes nowhere after the move is called off", async () => {
    const { start, answer, seen, state } = leaving();
    const drop = start("back");
    drop();
    await answer(0, true);
    assert.deepEqual(seen, []);
    assert.equal(state.asking, false);
  });
});

describe("saving before leaving", () => {
  const typing = (typed: string[], lands: boolean) => {
    const saved: string[] = [];
    let present = "";
    let kept = "";
    const commit = () => {
      present = typed.shift() ?? present;
    };
    const author = {
      unsaved: () => present !== kept,
      async finish() {
        if (lands) {
          kept = present;
          saved.push(kept);
        }
        return lands;
      },
    };
    return { saved, leave: () => saveBeforeLeaving(author, commit) };
  };

  it("saves words still in a field, and words typed during that save", async () => {
    const { saved, leave } = typing(["one", "one two"], true);
    assert.equal(await leave(), true);
    assert.deepEqual(saved, ["one", "one two"]);
  });

  it("stops at a failed save", async () => {
    assert.equal(await typing(["one"], false).leave(), false);
  });
});
