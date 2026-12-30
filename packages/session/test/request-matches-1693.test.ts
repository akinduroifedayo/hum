import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createMatchLookup,
  parseMatchDraft,
  type RequestMatch,
  requestMatchesOf,
} from "../src/index.ts";

const ID = "00000000-0000-4000-8000-000000000001";
const leak: RequestMatch = {
  id: ID,
  description: "Water leaking from the seal",
  sent_at: "2026-12-30T14:00:00.000Z",
};

const settle = () => new Promise<void>((done) => setImmediate(done));

/** A lookup whose answers the test gives by hand, and what it showed. */
function lookup() {
  const asked: {
    description: string;
    answer: (value: readonly RequestMatch[] | null) => void;
    fail: () => void;
  }[] = [];
  const shown: (readonly RequestMatch[])[] = [];
  const it = createMatchLookup({
    ask: (description) =>
      new Promise((answer, reject) =>
        asked.push({ description, answer, fail: () => reject(new Error()) }),
      ),
    show: (matches) => shown.push(matches),
    waitMs: 400,
  });
  return { ...it, asked, shown };
}

describe("matches while a staff member types a request (#1693)", () => {
  it("asks once typing pauses, with the words as they will be sent", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    look.typed("Seal");
    t.mock.timers.tick(399);
    look.typed(" Seal leaking ");
    t.mock.timers.tick(399);
    assert.equal(look.asked.length, 0);
    t.mock.timers.tick(1);
    assert.deepEqual(
      look.asked.map((a) => a.description),
      ["Seal leaking"],
    );
    look.asked[0]?.answer([leak]);
    await settle();
    assert.deepEqual(look.shown, [[leak]]);
    look.typed("Seal leaking");
    t.mock.timers.tick(400);
    assert.equal(look.asked.length, 1);
  });

  it("drops an answer to words since changed, in either order", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    look.typed("Seal leaking");
    t.mock.timers.tick(400);
    look.typed("Guard rattles");
    look.asked[0]?.answer([leak]);
    await settle();
    assert.deepEqual(look.shown, []);
    t.mock.timers.tick(400);
    look.asked[1]?.answer([]);
    await settle();
    assert.deepEqual(look.shown, [[]]);
  });

  it("clears what it showed when access is refused, the ask fails or the words go", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    look.typed("Seal leaking");
    t.mock.timers.tick(400);
    look.asked[0]?.answer([leak]);
    await settle();
    // Back from an opened match: access is checked again for the same words.
    look.again();
    look.asked[1]?.answer(null);
    await settle();
    assert.deepEqual(look.shown, [[leak], []]);
    look.again();
    look.asked[2]?.answer([leak]);
    await settle();
    look.again();
    look.asked[3]?.fail();
    await settle();
    assert.deepEqual(look.shown.at(-1), []);
    look.typed("Seal leaking now");
    look.typed("  ");
    t.mock.timers.tick(400);
    look.again();
    assert.equal(look.asked.length, 4);
    assert.deepEqual(look.shown.at(-1), []);
  });

  it("shows nothing after the form closes or sends", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    look.typed("Seal leaking");
    t.mock.timers.tick(400);
    look.stop();
    look.asked[0]?.answer([leak]);
    await settle();
    look.typed("Seal leaking again");
    t.mock.timers.tick(400);
    assert.equal(look.asked.length, 1);
    assert.deepEqual(look.shown, []);
  });
});

describe("the matches request and answer", () => {
  it("reads a draft's words and its own id, and nothing else", () => {
    assert.deepEqual(parseMatchDraft({ description: " Seal leaking " }), {
      description: "Seal leaking",
      draft_id: null,
    });
    assert.deepEqual(
      parseMatchDraft({ description: "Seal", draft_id: ID.toUpperCase() }),
      { description: "Seal", draft_id: ID },
    );
    for (const body of [
      null,
      {},
      { description: "" },
      { description: "Seal", draft_id: 7 },
      { description: "Seal", site_id: ID },
    ])
      assert.equal(parseMatchDraft(body), null);
  });

  it("refuses an answer that isn't a list of requests", () => {
    assert.deepEqual(requestMatchesOf({ matches: [leak] }), [leak]);
    assert.deepEqual(requestMatchesOf({ matches: [] }), []);
    for (const body of [
      null,
      {},
      { matches: {} },
      { matches: [{ ...leak, id: "7" }] },
      { matches: [{ ...leak, sent_at: "soon" }] },
      { matches: [{ ...leak, description: null }] },
    ])
      assert.throws(() => requestMatchesOf(body));
  });
});
