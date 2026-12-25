import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AskAnswer,
  type AskOutcome,
  type AskReply,
  type AskRequest,
  type AskScope,
  askAnswerText,
  askConversation,
  askFailure,
  askScopeText,
  type BacklogOrder,
  MAX_ASK_QUESTIONS,
  openingBacklogView,
  parseAskReply,
  parseAskRequest,
  readAskQuestion,
} from "../src/index.ts";

const ASSET_A = "00000000-0000-4000-8000-0000000000a1";
const ASSET_B = "00000000-0000-4000-8000-0000000000a2";
const LINE_3 = "00000000-0000-4000-8000-0000000000b3";
const JOB = "00000000-0000-4000-8000-0000000000c1";
const FROM = "2026-12-15T15:00:00.000Z";
const NOW = "2026-12-22T15:00:00.000Z";
const ZONE = "America/Chicago";

const order = (id: string): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 1,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  asset: { id: ASSET_A, code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: LINE_3, code: null, name: "Line 3" }],
  assigned: [],
});
const jobs = (...ids: string[]): AskAnswer => ({
  kind: "jobs",
  levels: null,
  orders: ids.map(order),
  before: null,
});
const DRAFT: AskAnswer = {
  kind: "draft",
  draft: {
    source: { id: JOB, code: "WO-0001", title: "Replace seal" },
    title: "Check the seal again",
    asset_id: ASSET_A,
    location_id: null,
  },
};
const assetScope = (id: string): AskScope => ({ source: "asset", id });
const line3: AskScope = {
  source: "backlog",
  filters: { ...openingBacklogView.filters, location: LINE_3 },
  from: FROM,
};
const wholeSite: AskScope = {
  source: "home",
  filters: openingBacklogView.filters,
  from: null,
};
const jobScope: AskScope = { source: "work_order", id: JOB };

describe("reading an Ask Hum question", () => {
  it("reads which jobs are wanted inside the scope", () => {
    for (const [question, scope, expected] of [
      [
        "Which backlog jobs concern this asset?",
        assetScope(ASSET_A),
        { kind: "jobs", subject: "scope", levels: null },
      ],
      ["show P1", line3, { kind: "jobs", subject: "scope", levels: [1] }],
      [
        "Which P2 jobs are at this location?",
        line3,
        { kind: "jobs", subject: "scope", levels: [2] },
      ],
      [
        "jobs by priority",
        wholeSite,
        { kind: "jobs", subject: "scope", levels: [1, 2, 3, 4] },
      ],
      [
        "which jobs concern this asset",
        jobScope,
        { kind: "jobs", subject: "asset", levels: null },
      ],
    ] as const)
      assert.deepEqual(readAskQuestion(question, scope), expected, question);
  });

  it("refuses what it would have to guess at", () => {
    for (const [question, scope] of [
      ["", wholeSite],
      ["please", wholeSite],
      ["show P1 on Line 4", line3],
      ["why did it rise", line3],
      ["jobs not on this asset", assetScope(ASSET_A)],
      ["jobs for this asset", wholeSite],
      ["jobs for this location", assetScope(ASSET_A)],
      ["jobs at this site", line3],
      ["is this job about this asset", jobScope],
      ["x".repeat(400), wholeSite],
    ] as const)
      assert.equal(readAskQuestion(question, scope), null, question);
  });

  it("takes a follow-up's title from the person, and only on a work order", () => {
    assert.deepEqual(
      readAskQuestion("Draft a follow-up:  Check the   seal again", jobScope),
      { kind: "draft", title: "Check the seal again" },
    );
    for (const [question, scope] of [
      ["draft a follow-up", jobScope],
      ["draft a follow-up:  ", jobScope],
      [`draft a follow-up: ${"x".repeat(201)}`, jobScope],
      ["draft a follow-up: Check the seal", assetScope(ASSET_A)],
      ["draft a follow-up: Check the seal", wholeSite],
    ] as const)
      assert.equal(readAskQuestion(question, scope), null, question);
  });
});

describe("what crosses the wire", () => {
  const request: AskRequest = {
    scope: line3,
    access: null,
    questions: ["show P1"],
  };

  it("reads a request back whole and refuses a damaged one", () => {
    const dated = { ...request, scope: { ...line3, to: NOW } };
    for (const each of [request, dated])
      assert.deepEqual(parseAskRequest(structuredClone(each)), each);
    for (const body of [
      { ...request, scope: { ...line3, to: null } },
      { ...request, scope: { ...line3, to: 7 } },
      { ...request, scope: { ...line3, to: "yesterday" } },
      null,
      {},
      { ...request, scope: { source: "asset", id: "7" } },
      { ...request, scope: { source: "chart", id: ASSET_A } },
      { ...request, scope: { source: "backlog", filters: {}, from: null } },
      { ...request, scope: { ...line3, from: 7 } },
      { ...request, access: 7 },
      { ...request, questions: "show P1" },
      { ...request, questions: ["x".repeat(500)] },
      { ...request, questions: Array(MAX_ASK_QUESTIONS + 1).fill("show P1") },
    ])
      assert.throws(() => parseAskRequest(body), JSON.stringify(body));
  });

  it("refuses a malformed reply instead of showing part of it", () => {
    const reply: AskReply = {
      state: "ready",
      access: "stamp",
      names: ["Line 3"],
      as_of: NOW,
      answers: [
        jobs("1"),
        {
          kind: "jobs",
          levels: [1],
          orders: [],
          before: { as_of: FROM, count: null },
        },
        DRAFT,
        { kind: "unsupported" },
      ],
    };
    assert.deepEqual(parseAskReply(structuredClone(reply)), reply);
    assert.deepEqual(parseAskReply({ state: "changed" }), { state: "changed" });
    for (const body of [
      undefined,
      { state: "no_access" },
      { ...reply, access: null },
      { ...reply, names: [1] },
      { ...reply, as_of: "today" },
      { ...reply, answers: [{ kind: "jobs", levels: null, orders: [{}] }] },
      { ...reply, answers: [{ kind: "invented" }] },
    ])
      assert.throws(() => parseAskReply(body), JSON.stringify(body));
  });

  it("reads lost access, a lost session and no answer apart", () => {
    for (const error of ["not_found", "role_refused"])
      assert.deepEqual(askFailure(error), { state: "no_access" });
    for (const error of ["signed_out", "session_ended"] as const)
      assert.deepEqual(askFailure(error), { state: "signed_out", error });
    for (const error of [
      "no_connection",
      "server_error",
      "bad_request",
      "records_changed",
    ])
      assert.deepEqual(askFailure(error), { state: "unverified" });
  });
});

describe("Ask Hum's words", () => {
  it("labels the original scope", () => {
    assert.equal(askScopeText(line3, ["Line 3"]), "Line 3 · Backlog");
    assert.equal(askScopeText(wholeSite, []), "Home");
    assert.equal(
      askScopeText(assetScope(ASSET_A), ["AST-0001 · Filler F-1"]),
      "AST-0001 · Filler F-1",
    );
  });

  it("dates both counts, and never shows missing history as zero", () => {
    const text = (count: number | null) =>
      askAnswerText(
        {
          kind: "jobs",
          levels: null,
          orders: [order("1")],
          before: { as_of: FROM, count },
        },
        NOW,
        ZONE,
      );
    assert.match(text(0), /^1 matching work order .*22 Dec 2026.*0 on 15 Dec/);
    assert.doesNotMatch(text(null), /\b0\b/);
    assert.match(text(null), /15 Dec 2026/);
  });

  it("says why it proposes a follow-up", () => {
    assert.match(askAnswerText(DRAFT, NOW, ZONE), /You asked .*WO-0001/);
  });
});

function setup() {
  const sent: (AskRequest & {
    site: string;
    answer: (outcome: AskOutcome) => Promise<void>;
    fail: () => Promise<void>;
  })[] = [];
  const lost: string[] = [];
  const settle = () => new Promise<void>((done) => setImmediate(done));
  const talk = askConversation({
    ask: (site, request) =>
      new Promise((resolve, reject) => {
        sent.push({
          site,
          ...structuredClone(request),
          answer: (outcome) => {
            resolve(outcome);
            return settle();
          },
          fail: () => {
            reject(new Error("dropped"));
            return settle();
          },
        });
      }),
    onSignedOut: (error) => lost.push(error),
  });
  talk.setReader({ key: "p1/s1/Planner", siteId: "s1" });
  const last = () => {
    const call = sent.at(-1);
    assert.ok(call);
    return call;
  };
  const ready = (names: string[], ...answers: AskAnswer[]): AskReply => ({
    state: "ready",
    access: "stamp-1",
    names,
    as_of: NOW,
    answers,
  });
  const open = async (scope: AskScope, name: string, answer: AskAnswer) => {
    talk.start(scope);
    await last().answer(ready([name]));
    talk.ask("show jobs");
    await last().answer(ready([name], answer));
  };
  const shown = () => JSON.stringify(talk.read());
  return { talk, sent, lost, last, ready, open, shown };
}

const CLOSED = { kind: "closed", ended: null };

describe("one Ask Hum conversation", () => {
  it("shows no label until the server has verified it", async () => {
    const { talk, last, ready } = setup();
    talk.start(line3);
    assert.deepEqual(talk.read(), { kind: "checking", view: "open" });
    assert.deepEqual(last().questions, []);
    await last().answer(ready(["Line 3"]));
    assert.partialDeepStrictEqual(talk.read(), {
      kind: "ready",
      view: "open",
      scope: line3,
      names: ["Line 3"],
      turns: [],
    });
  });

  it("never lets one asset's late answer reach another", async () => {
    const { talk, sent, last, ready, open, shown } = setup();
    await open(assetScope(ASSET_A), "Filler A", jobs("1"));
    talk.ask("show P1");
    const late = last();
    talk.start(assetScope(ASSET_B));
    assert.deepEqual(talk.read(), { kind: "checking", view: "open" });
    await late.answer(ready(["Filler A"], jobs("1"), jobs("1")));
    assert.doesNotMatch(shown(), /Filler A|WO-1/);
    assert.deepEqual(last().scope, assetScope(ASSET_B));
    assert.equal(last().access, null);
    await last().answer(ready(["Filler B"]));
    assert.match(shown(), /Filler B/);
    assert.doesNotMatch(shown(), /Filler A|WO-1/);
    assert.equal(sent.length, 4);
  });

  it("withholds the thread while a follow-up waits, one at a time", async () => {
    const { talk, sent, last, open, ready, shown } = setup();
    await open(line3, "Line 3", jobs("1"));
    assert.equal(talk.ask("  "), false);
    assert.match(shown(), /WO-1/);
    const drawn: unknown[] = [];
    talk.subscribe(() => drawn.push(talk.read()));
    assert.equal(talk.ask("show P1"), true);
    assert.deepEqual(drawn, [{ kind: "checking", view: "open" }]);
    assert.equal(talk.ask("show P2"), false);
    assert.equal(sent.length, 3);
    assert.equal(last().access, "stamp-1");
    assert.deepEqual(last().questions, ["show jobs", "show P1"]);
    await last().answer(ready(["Line 3"], jobs("1"), jobs("2")));
    assert.match(shown(), /WO-1.*WO-2/);
  });

  for (const state of ["changed", "ai_off", "no_access"] as const)
    it(`never redraws old names or answers when a follow-up finds ${state}`, async () => {
      const { talk, last, open } = setup();
      await open(line3, "Line 3", jobs("1"));
      const drawn: unknown[] = [];
      talk.subscribe(() => drawn.push(talk.read()));
      talk.ask("show P1");
      await last().answer({ state });
      assert.deepEqual(drawn, [
        { kind: "checking", view: "open" },
        { kind: "closed", ended: state },
      ]);
    });

  it("follows a citation, then restores the original scope", async () => {
    const { talk, last, open, ready, shown } = setup();
    await open(line3, "Line 3", jobs("1"));
    const drawn: unknown[] = [];
    talk.subscribe(() => drawn.push(talk.read()));
    const followed = talk.followCitation("1");
    assert.deepEqual(talk.read(), { kind: "checking", view: "open" });
    await last().answer(ready(["Line 3"], jobs("1")));
    assert.equal(await followed, true);
    assert.deepEqual(drawn.at(-1), talk.read(), "whoever draws it was told");
    assert.partialDeepStrictEqual(talk.read(), {
      kind: "ready",
      view: "minimized",
      names: ["Line 3"],
      turns: [],
    });
    assert.doesNotMatch(shown(), /WO-1/);

    talk.restore();
    assert.deepEqual(talk.read(), { kind: "checking", view: "open" });
    assert.deepEqual(last().scope, line3);
    assert.deepEqual(last().questions, ["show jobs"]);
    await last().answer(ready(["Line 3"], jobs("1", "2")));
    assert.match(shown(), /WO-2/);
  });

  it("doesn't open a citation the answer no longer supports", async () => {
    const { talk, last, open, ready } = setup();
    await open(line3, "Line 3", jobs("1"));
    const followed = talk.followCitation("1");
    await last().answer(ready(["Line 3"], jobs("2")));
    assert.equal(await followed, false);
    assert.partialDeepStrictEqual(talk.read(), { kind: "ready", view: "open" });
  });

  it("confirms a minimized answer again without showing it", async () => {
    const { talk, last, open, ready, shown } = setup();
    await open(line3, "Line 3", jobs("1"));
    talk.minimize();
    await last().answer(ready(["Line 3"]));
    const drawn: string[] = [];
    talk.subscribe(() => drawn.push(shown()));
    const lists = (id: string) =>
      talk.confirm(
        (answer) =>
          answer.kind === "jobs" &&
          answer.orders.some((each) => each.id === id),
      );
    for (const [id, listed] of [
      ["1", true],
      ["2", false],
    ] as const) {
      const confirmed = lists(id);
      assert.deepEqual(last().questions, ["show jobs"]);
      await last().answer(ready(["Line 3"], jobs("1")));
      assert.equal(await confirmed, listed);
    }
    assert.doesNotMatch(drawn.join(), /WO-1/);
    const late = lists("1");
    const superseded = last();
    talk.recheck();
    await superseded.answer(ready(["Line 3"], jobs("1")));
    assert.equal(await late, false);
  });

  it("drops a citation whose conversation ended while it was checked", async () => {
    const { talk, last, open, ready } = setup();
    await open(line3, "Line 3", jobs("1"));
    const followed = talk.followCitation("1");
    talk.setReader({ key: "p1/s2/Planner", siteId: "s2" });
    await last().answer(ready(["Line 3"], jobs("1")));
    assert.equal(await followed, false);
    assert.deepEqual(talk.read(), CLOSED);
  });

  it("withholds even the minimized label until it is checked", async () => {
    const { talk, last, open, ready, shown } = setup();
    await open(line3, "Line 3", jobs("1"));
    talk.minimize();
    assert.deepEqual(talk.read(), { kind: "checking", view: "minimized" });
    assert.deepEqual(last().questions, []);
    await last().answer(ready(["Line 3"]));
    assert.match(shown(), /Line 3/);
    talk.recheck();
    assert.deepEqual(talk.read(), { kind: "checking", view: "minimized" });
  });

  it("ignores an answer that lands after minimizing, and asks again on restore", async () => {
    const { talk, last, open, ready, shown } = setup();
    await open(line3, "Line 3", jobs("1"));
    talk.ask("show P1");
    const late = last();
    talk.minimize();
    await late.answer(ready(["Line 3"], jobs("1"), jobs("2")));
    assert.deepEqual(talk.read(), { kind: "checking", view: "minimized" });
    await last().answer(ready(["Line 3"]));
    assert.doesNotMatch(shown(), /WO-/);
    talk.restore();
    assert.deepEqual(last().questions, ["show jobs", "show P1"]);
  });

  for (const [why, outcome] of [
    ["a permission changed on the same site", { state: "changed" }],
    ["AI was turned off", { state: "ai_off" }],
    ["access was lost", { state: "no_access" }],
  ] as const)
    it(`clears a minimized thread when ${why}`, async () => {
      const { talk, sent, last, open } = setup();
      await open(line3, "Line 3", jobs("1"));
      talk.minimize();
      await last().answer(outcome);
      assert.deepEqual(talk.read(), { kind: "closed", ended: outcome.state });
      const calls = sent.length;
      talk.restore();
      talk.recheck();
      assert.equal(talk.ask("show jobs"), false);
      assert.equal(sent.length, calls);
    });

  it("clears before another account, site or role is drawn, and says nothing", async () => {
    for (const reader of [
      { key: "p2/s1/Planner", siteId: "s1" },
      { key: "p1/s2/Planner", siteId: "s2" },
      { key: "p1/s1/Viewer", siteId: "s1" },
      null,
    ]) {
      const { talk, last, open, ready } = setup();
      await open(line3, "Line 3", jobs("1"));
      talk.minimize();
      const drawn: unknown[] = [];
      talk.subscribe(() => drawn.push(talk.read()));
      talk.setReader(reader);
      assert.deepEqual(talk.read(), CLOSED);
      await last().answer(ready(["Line 3"]));
      assert.deepEqual(talk.read(), CLOSED);
      assert.deepEqual(drawn, [CLOSED]);
    }
  });

  it("keeps the thread when the same reader is set again", async () => {
    const { talk, open, shown } = setup();
    await open(line3, "Line 3", jobs("1"));
    talk.setReader({ key: "p1/s1/Planner", siteId: "s1" });
    assert.match(shown(), /WO-1/);
  });

  it("withholds everything it can't verify, and recovers on retry", async () => {
    const { talk, last, open, ready, shown } = setup();
    await open(line3, "Line 3", jobs("1"));
    talk.ask("show P1");
    await last().fail();
    assert.deepEqual(talk.read(), { kind: "unverified", view: "open" });
    talk.recheck();
    assert.equal(last().access, "stamp-1");
    await last().answer({ state: "unverified" });
    assert.deepEqual(talk.read(), { kind: "unverified", view: "open" });
    talk.recheck();
    await last().answer(ready(["Line 3"], jobs("1"), jobs("2")));
    assert.match(shown(), /WO-2/);
  });

  it("shows a dated scope only answers as of its own end", async () => {
    const { talk, last, ready } = setup();
    const to = "2026-12-20T15:00:00.000Z";
    const dated: AskScope = { ...line3, to };
    talk.start(dated);
    assert.deepEqual(last().scope, dated);
    await last().answer(ready(["Line 3"]));
    assert.deepEqual(talk.read(), { kind: "unverified", view: "open" });
    talk.recheck();
    await last().answer({
      state: "ready",
      access: "stamp-1",
      names: ["Line 3"],
      as_of: to,
      answers: [],
    });
    assert.partialDeepStrictEqual(talk.read(), {
      kind: "ready",
      scope: dated,
      as_of: to,
    });
  });

  it("treats a reply that misses an answer as unverified", async () => {
    const { talk, last, open, ready } = setup();
    await open(line3, "Line 3", jobs("1"));
    talk.ask("show P1");
    await last().answer(ready(["Line 3"], jobs("1")));
    assert.deepEqual(talk.read(), { kind: "unverified", view: "open" });
  });

  it("clears and reports a lost session once", async () => {
    const { talk, last, open, lost } = setup();
    await open(line3, "Line 3", jobs("1"));
    talk.minimize();
    await last().answer({ state: "signed_out", error: "session_ended" });
    assert.deepEqual(talk.read(), { kind: "closed", ended: "signed_out" });
    assert.deepEqual(lost, ["session_ended"]);
  });

  it("starts nothing without a reader", () => {
    const { talk, sent } = setup();
    talk.setReader(null);
    talk.start(wholeSite);
    assert.deepEqual(talk.read(), CLOSED);
    assert.equal(sent.length, 0);
  });

  it("switches scope only when the person starts there", async () => {
    const { talk, last, open, ready } = setup();
    await open(line3, "Line 3", jobs("1"));
    talk.start(jobScope);
    assert.deepEqual(last().scope, jobScope);
    assert.deepEqual(last().questions, []);
    await last().answer(ready(["WO-1 · Job 1"]));
    talk.ask("show jobs");
    assert.deepEqual(last().questions, ["show jobs"]);
  });

  it("drops the oldest question past the limit", async () => {
    const { talk, last, ready } = setup();
    talk.start(line3);
    await last().answer(ready(["Line 3"]));
    for (let n = 0; n <= MAX_ASK_QUESTIONS; n += 1) {
      talk.ask(`show P${(n % 4) + 1}`);
      await last().answer(
        ready(["Line 3"], ...last().questions.map(() => jobs("1"))),
      );
    }
    assert.equal(last().questions.length, MAX_ASK_QUESTIONS);
    assert.equal(last().questions[0], "show P2");
  });
});

describe("a proposed follow-up", () => {
  it("is checked again before the person reviews it", async () => {
    const { talk, last, open, ready } = setup();
    await open(jobScope, "WO-0001", DRAFT);
    const review = talk.reviewDraft(0);
    assert.deepEqual(talk.read(), { kind: "checking", view: "open" });
    await last().answer(ready(["WO-0001"], DRAFT));
    assert.deepEqual(await review, DRAFT.kind === "draft" && DRAFT.draft);
  });

  it("isn't offered for review once the right to make it is gone", async () => {
    const { talk, last, open, ready } = setup();
    await open(jobScope, "WO-0001", DRAFT);
    const refused = talk.reviewDraft(0);
    await last().answer(ready(["WO-0001"], { kind: "not_allowed" }));
    assert.equal(await refused, null);
    const again = talk.reviewDraft(0);
    assert.equal(await again, null);
  });

  it("leaves when rejected, and nothing is sent", async () => {
    const { talk, sent, last, open, ready, shown } = setup();
    await open(jobScope, "WO-0001", jobs("1"));
    assert.equal(talk.removeDraft(0), false);
    talk.ask("draft a follow-up: Check the seal again");
    assert.equal(talk.removeDraft(0), false);
    await last().answer(ready(["WO-0001"], jobs("1"), DRAFT));
    const calls = sent.length;
    assert.equal(talk.removeDraft(1), true);
    assert.equal(sent.length, calls);
    assert.doesNotMatch(shown(), /Check the seal/);
    assert.match(shown(), /WO-1/);
    talk.recheck();
    assert.deepEqual(last().questions, ["show jobs"]);
  });
});
