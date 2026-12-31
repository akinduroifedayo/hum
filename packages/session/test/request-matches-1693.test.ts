import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createMatchLookup,
  createSimilarRequests,
  type MatchAnswer,
  parseMatchDraft,
  type RequestMatch,
  requestMatchesOf,
  type SimilarView,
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
  it("asks at once when words can match, then again once typing pauses", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    // One word of four letters or more can't match, so nothing is asked.
    look.typed("Seal is");
    t.mock.timers.tick(400);
    assert.equal(look.asked.length, 0);
    look.typed(" Seal leak ");
    look.typed("Seal leaki");
    look.typed("Seal leaking");
    assert.deepEqual(
      look.asked.map((a) => a.description),
      ["Seal leak"],
    );
    t.mock.timers.tick(399);
    assert.equal(look.asked.length, 1);
    t.mock.timers.tick(1);
    assert.equal(look.asked[1]?.description, "Seal leaking");
    look.asked[1]?.answer([leak]);
    await settle();
    assert.deepEqual(look.shown, [[leak]]);
    look.typed("Seal leaking ");
    t.mock.timers.tick(400);
    assert.equal(look.asked.length, 2);
  });

  it("asks once for words put in whole, as a paste or a kept draft", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    look.typed("Seal leaking");
    t.mock.timers.tick(4000);
    assert.equal(look.asked.length, 1);
  });

  it("drops an answer to words since changed, in either order", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    look.typed("Seal leaking");
    look.typed("Guard rattles");
    look.asked[0]?.answer([leak]);
    await settle();
    assert.deepEqual(look.shown, []);
    t.mock.timers.tick(400);
    look.asked[1]?.answer([]);
    await settle();
    assert.deepEqual(look.shown, [[]]);
    // Back to words whose answer was dropped: they are asked again.
    look.typed("Seal leaking");
    look.typed("Guard rattles");
    t.mock.timers.tick(400);
    assert.equal(look.asked.at(-1)?.description, "Guard rattles");
    assert.equal(look.asked.length, 4);
  });

  it("clears what it showed when access is refused, the ask fails or the words go", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    look.typed("Seal leaking");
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
    t.mock.timers.tick(400);
    look.typed("  ");
    t.mock.timers.tick(400);
    look.again();
    assert.equal(look.asked.length, 4);
    assert.deepEqual(look.shown.at(-1), []);
  });

  it("takes a match away as soon as the words change, however slow the next answer", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    look.typed("Seal leaking");
    look.asked[0]?.answer([leak]);
    await settle();
    t.mock.timers.tick(400);
    look.typed("Guard rattles");
    assert.deepEqual(look.shown, [[leak], []]);
    t.mock.timers.tick(5000);
    assert.deepEqual(look.shown, [[leak], []]);
    look.asked[1]?.answer([leak]);
    await settle();
    assert.deepEqual(look.shown, [[leak], [], [leak]]);
  });

  it("takes a match away with the connection, drops a late answer and asks once it is back", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    look.online(true);
    assert.equal(look.asked.length, 0);
    look.typed("Seal leaking");
    look.asked[0]?.answer([leak]);
    await settle();
    look.again();
    look.online(false);
    assert.deepEqual(look.shown, [[leak], []]);
    look.asked[1]?.answer([leak]);
    await settle();
    look.again();
    look.typed("Seal leaking badly");
    t.mock.timers.tick(4000);
    assert.equal(look.asked.length, 2);
    assert.deepEqual(look.shown, [[leak], []]);
    look.online(true);
    look.online(true);
    assert.deepEqual(
      look.asked.slice(2).map((a) => a.description),
      ["Seal leaking badly"],
    );
    look.asked[2]?.answer([leak]);
    await settle();
    assert.deepEqual(look.shown.at(-1), [leak]);
  });

  it("shows nothing after the form closes or sends", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const look = lookup();
    look.typed("Seal leaking");
    look.stop();
    look.asked[0]?.answer([leak]);
    await settle();
    look.typed("Seal leaking again");
    t.mock.timers.tick(400);
    assert.equal(look.asked.length, 1);
    assert.deepEqual(look.shown, []);
  });
});

/** The opened list, whose answers the test gives by hand. */
function opened() {
  const lists: ((a: MatchAnswer<readonly RequestMatch[]>) => void)[] = [];
  const reads: { id: string; answer: (a: MatchAnswer<string>) => void }[] = [];
  const seen: (SimilarView<string> | null)[] = [];
  const it = createSimilarRequests<string>({
    list: () => new Promise((answer) => lists.push(answer)),
    read: (id) => new Promise((answer) => reads.push({ id, answer })),
    show: (view) => seen.push(view),
  });
  return { ...it, lists, reads, seen, now: () => seen.at(-1) };
}

describe("similar requests, opened over the draft (#1693)", () => {
  it("shows no row until access is checked again, then opens one and comes back", async () => {
    const list = opened();
    list.open();
    assert.deepEqual(list.now(), { at: "list", load: { kind: "loading" } });
    list.lists[0]?.({ kind: "ok", value: [leak] });
    await settle();
    assert.deepEqual(list.now(), {
      at: "list",
      load: { kind: "ready", value: [leak] },
    });
    list.read(ID);
    assert.deepEqual(list.now(), {
      at: "request",
      id: ID,
      load: { kind: "loading" },
    });
    list.reads[0]?.answer({ kind: "ok", value: "the request" });
    await settle();
    assert.deepEqual(list.now(), {
      at: "request",
      id: ID,
      load: { kind: "ready", value: "the request" },
    });
    list.back();
    assert.deepEqual(list.now(), { at: "list", load: { kind: "loading" } });
    assert.equal(list.lists.length, 2);
    list.close();
    assert.equal(list.now(), null);
  });

  it("says the same for refused access and for no matches", async () => {
    for (const answer of [
      { kind: "gone" },
      { kind: "ok", value: [] },
    ] as const) {
      const list = opened();
      list.open();
      list.lists[0]?.(answer);
      await settle();
      assert.deepEqual(list.now(), { at: "list", load: { kind: "gone" } });
    }
    const list = opened();
    list.open();
    list.read(ID);
    list.reads[0]?.answer({ kind: "gone" });
    await settle();
    assert.deepEqual(list.now(), {
      at: "request",
      id: ID,
      load: { kind: "gone" },
    });
  });

  it("asks again for what failed, and only for that", async () => {
    const list = opened();
    list.open();
    list.lists[0]?.({ kind: "failed" });
    await settle();
    assert.deepEqual(list.now(), { at: "list", load: { kind: "failed" } });
    list.retry();
    assert.equal(list.lists.length, 2);
    list.lists[1]?.({ kind: "ok", value: [leak] });
    await settle();
    list.read(ID);
    list.reads[0]?.answer({ kind: "failed" });
    await settle();
    list.retry();
    assert.deepEqual(
      list.reads.map((r) => r.id),
      [ID, ID],
    );
    assert.equal(list.lists.length, 2);
  });

  it("drops an answer for a page the person has left", async () => {
    const list = opened();
    list.open();
    list.read(ID);
    list.lists[0]?.({ kind: "ok", value: [leak] });
    await settle();
    assert.equal(list.now()?.at, "request");
    list.close();
    list.reads[0]?.answer({ kind: "ok", value: "late" });
    await settle();
    assert.equal(list.now(), null);
    list.retry();
    assert.equal(list.now(), null);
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
