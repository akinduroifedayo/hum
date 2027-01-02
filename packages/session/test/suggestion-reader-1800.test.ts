import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate as settled } from "node:timers/promises";
import {
  decidedOn,
  parseTriageDecision,
  type RequestSuggestion,
  type SuggestionAnswer,
  suggestionReader,
} from "../src/index.ts";

// Hum's suggestions on a screen while an Admin may withdraw them (#1800), with
// every answer given by hand and in any order. Invented data.

const uuid = (n: number) =>
  `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const high = (id: string): RequestSuggestion => ({
  id: uuid(90),
  request_id: id,
  request_version: 1,
  urgency: { value: "high", reason: "The dock is blocked." },
  duplicate: { work_order_id: uuid(80), reason: "Both name the dock." },
  related_request_id: null,
});

function screen() {
  const asked: { id: string; give: (answer: SuggestionAnswer) => void }[] = [];
  /** Each change of what is on screen, newest last. */
  const seen: string[] = [];
  const reader = suggestionReader(
    (id) => new Promise((give) => asked.push({ id, give })),
    () => void seen.push(Object.keys(reader.shown()).join()),
  );
  const answer = async (say: "on" | "off" | "failed", at = 0) => {
    const [next] = asked.splice(at, 1);
    assert.ok(next, "nothing was asked");
    next.give(
      say === "failed"
        ? say
        : { suggestion: say === "on" ? high(next.id) : null },
    );
    await settled();
  };
  return {
    reader,
    answer,
    seen,
    asked: () => asked.map(({ id }) => id),
    shown: () => Object.keys(reader.shown()).join(),
  };
}
/** A screen that shows suggestions for `ids`. */
async function showing(...ids: string[]) {
  const on = screen();
  on.reader.want(ids);
  on.reader.connect(true);
  while (on.asked().length) await on.answer("on");
  assert.equal(on.shown(), ids.join());
  on.seen.length = 0;
  return on;
}

describe("suggestions an Admin may withdraw", () => {
  it("asks about each request once, three at a time, and one alone when the records are read again", async () => {
    const on = screen();
    on.reader.want(["a", "b", "c", "d"]);
    assert.deepEqual(on.asked(), [], "not with no connection");
    on.reader.connect(true);
    assert.deepEqual(on.asked(), ["a", "b", "c"]);
    for (let n = 0; n < 4; n += 1) await on.answer("on");
    assert.equal(on.shown(), "a,b,c,d");
    on.seen.length = 0;
    for (let n = 0; n < 3; n += 1) {
      on.reader.check();
      assert.deepEqual(on.asked(), ["a"]);
      assert.equal(on.shown(), "a,b,c,d", "it stays while Hum is asked");
      await on.answer("on");
    }
    assert.deepEqual(on.seen, [], "nothing changed on screen");
  });

  for (const refresh of ["check", "resume"] as const) {
    it(`reads a previously empty suggestion again on ${refresh}`, async () => {
      const on = screen();
      on.reader.want(["a"]);
      on.reader.connect(true);
      await on.answer("off");
      on.reader.want(["a"]);
      assert.deepEqual(on.asked(), [], "rendering again does not retry");

      on.reader[refresh]();
      assert.deepEqual(on.asked(), ["a"]);
      on.reader[refresh]();
      assert.deepEqual(on.asked(), ["a"], "the pending read is shared");
      await on.answer("off");
      assert.deepEqual(
        on.asked(),
        ["a"],
        "the newer refresh still needs a read",
      );
      await on.answer("on");
      assert.deepEqual(on.asked(), []);
      assert.equal(on.shown(), "a");
    });
  }

  it("discards a null from before resume and retries after it settles", async () => {
    const on = screen();
    on.reader.want(["a"]);
    on.reader.connect(true);
    on.reader.resume();
    assert.deepEqual(on.asked(), ["a"], "one read per request at a time");
    await on.answer("off");
    assert.deepEqual(
      on.asked(),
      ["a"],
      "the superseded null cannot block a fresh read",
    );
    await on.answer("on");
    assert.equal(on.shown(), "a");
  });

  it("retries one empty read per refresh even when a saved suggestion still works", async () => {
    const on = screen();
    on.reader.want(["a", "b", "c"]);
    on.reader.connect(true);
    await on.answer("on");
    await on.answer("off");
    await on.answer("off");

    on.reader.check();
    await on.answer("on");
    assert.deepEqual(on.asked(), ["b"]);
    await on.answer("off");
    assert.deepEqual(on.asked(), []);

    on.reader.check();
    await on.answer("on");
    assert.deepEqual(on.asked(), ["c"]);
    await on.answer("on");
    assert.equal(on.shown(), "a,c");

    on.reader.check();
    await on.answer("on");
    assert.deepEqual(on.asked(), ["b"]);
    await on.answer("off");
    assert.deepEqual(on.asked(), []);
  });

  it("takes them all away with one answer, and back with one", async () => {
    const on = await showing("a", "b", "c");
    on.reader.check();
    await on.answer("off");
    assert.equal(on.shown(), "");
    await on.answer("off");
    assert.deepEqual(on.asked(), [], "two say it is off");
    on.reader.check();
    await on.answer("on");
    assert.equal(on.shown().length, 5);
    assert.deepEqual(on.asked(), [], "the saved ones aren't downloaded again");
  });

  it("keeps them when only the request it asked about was decided meanwhile", async () => {
    const on = await showing("a", "b");
    on.reader.check();
    await on.answer("off");
    assert.deepEqual(on.asked(), ["b"]);
    await on.answer("on");
    assert.match(on.shown(), /b/);
  });

  it("shows none after the app was away or offline, until Hum has answered", async () => {
    const on = await showing("a", "b");
    for (const leave of [
      () => on.reader.resume(),
      () => {
        on.reader.connect(false);
        assert.deepEqual([on.shown(), on.asked()], ["", []]);
        on.reader.connect(true);
      },
    ]) {
      leave();
      assert.equal(on.shown(), "");
      await on.answer("on");
      assert.equal(on.shown(), "a,b");
    }
  });

  it("shows none when nobody can say, and asks again with the next read", async () => {
    const on = await showing("a");
    on.reader.check();
    await on.answer("failed");
    assert.equal(on.shown(), "");
    assert.deepEqual(on.asked(), []);
    on.reader.check();
    await on.answer("on");
    assert.equal(on.shown(), "a");
  });

  it("isn't brought back by an answer from before the switch, in any order", async () => {
    const on = await showing("a");
    // A new request's read is out while AI goes off, and comes back last.
    on.reader.want(["a", "b"]);
    on.reader.check();
    assert.deepEqual(on.asked(), ["b", "a"]);
    await on.answer("off", 1);
    assert.equal(on.shown(), "");
    await on.answer("on");
    assert.equal(on.shown(), "", "Hum is asked instead");
    while (on.asked().length) await on.answer("off");
    assert.equal(on.shown(), "");

    // So does a check that an older one overtakes.
    const away = await showing("a");
    away.reader.check();
    away.reader.resume();
    await away.answer("off", 1);
    await away.answer("on");
    assert.equal(away.shown(), "");
  });

  it("isn't brought back by the first read of all either", async () => {
    const on = screen();
    on.reader.want(["a"]);
    on.reader.connect(true);
    on.reader.resume();
    await on.answer("on");
    assert.equal(on.shown(), "", "it was asked before the phone was away");
    await on.answer("off");
    assert.equal(on.shown(), "");
  });

  it("reads again what failed, with the next read and not before", async () => {
    const on = screen();
    on.reader.want(["a"]);
    on.reader.connect(true);
    await on.answer("failed");
    assert.deepEqual(on.asked(), []);
    on.reader.check();
    await on.answer("on");
    assert.equal(on.shown(), "a");
  });

  it("checks once more when the records are read while it asks", async () => {
    const on = await showing("a");
    on.reader.check();
    on.reader.check();
    on.reader.check();
    assert.deepEqual(on.asked(), ["a"]);
    await on.answer("on");
    assert.deepEqual(on.asked(), ["a"]);
    await on.answer("off");
    assert.equal(on.shown(), "");
  });
});

describe("a decision beside a suggestion", () => {
  const suggestion = high(uuid(1));
  const approve = (urgency: "high" | "low") => ({
    kind: "approve" as const,
    work_order_id: uuid(2),
    title: "Free the leveller",
    work_type: "corrective" as const,
    urgency,
  });
  const merge = { kind: "merge" as const, work_order_id: uuid(80) };
  const reject = { kind: "reject" as const, reason: "Already fixed" };

  it("says when the person picked what Hum suggested, and only then", () => {
    const named = { suggestion_id: suggestion.id };
    for (const [decision, own, said] of [
      [approve("high"), null, named],
      [approve("high"), "high", { ...named, own_choice: true }],
      [approve("low"), "low", named],
      [merge, null, named],
      [merge, uuid(80), { ...named, own_choice: true }],
      [reject, null, named],
    ] as const) {
      const sent = decidedOn(decision, suggestion, own);
      assert.deepEqual(sent, { ...decision, ...said });
      assert.deepEqual(parseTriageDecision(sent), sent, "Hum reads it");
    }
    assert.deepEqual(decidedOn(approve("high"), null, "high"), approve("high"));
  });
});
