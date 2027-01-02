import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inLocale, untranslatedWords } from "@hum/i18n";
import {
  type AskAnswer,
  type AskOutcome,
  type AskRequest,
  type AskScope,
  askAnswerText,
  askClearedScope,
  askConversation,
  askSelectionQuestions,
  type BacklogOrder,
  openingBacklogView,
  parseAskReply,
  readAskQuestion,
} from "../src/index.ts";

const LINE_3 = "00000000-0000-4000-8000-0000000000b3";
const LEAD = "00000000-0000-4000-8000-0000000000e1";
const ASSET = "00000000-0000-4000-8000-0000000000a1";
const FROM = "2026-12-15T15:00:00.000Z";
const NOW = "2026-12-22T15:00:00.000Z";
const ZONE = "America/Chicago";

const filtered: AskScope = {
  source: "backlog",
  filters: { ...openingBacklogView.filters, location: LINE_3, assignee: LEAD },
  from: FROM,
};
const whole: AskScope = { ...filtered, filters: openingBacklogView.filters };
const firstWeek: AskScope = {
  source: "first_week",
  filters: openingBacklogView.filters,
  from: null,
};
const asset: AskScope = { source: "asset", id: ASSET };
const job: AskScope = { source: "work_order", id: ASSET };

const order = (id: string, hours: number | null = 2): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 1,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: hours,
  planned_headcount: 2,
  labour_hours_override: null,
  asset: null,
  locations: [{ id: LINE_3, code: null, name: "Line 3" }],
  assigned: [],
});
type Jobs = Extract<AskAnswer, { kind: "jobs" }>;
const answer = (given: Partial<Jobs> = {}): Jobs => ({
  kind: "jobs",
  levels: null,
  orders: [order("1"), order("2", null)],
  before: { as_of: FROM, count: 3 },
  selection: {
    filters: [
      { field: "location", name: "Line 3" },
      { field: "assignee", name: "Sample Lead" },
    ],
    total: 7,
    dated: false,
    cleared: false,
  },
  ...given,
});

describe("reading a question about the selection", () => {
  it("reads the suggested questions and plain wordings of them", () => {
    for (const question of [
      askSelectionQuestions.inspect,
      "What’s selected",
      "what is the current selection?",
      "Which filters are on?",
      "What dates does this cover?",
      "What is excluded and why?",
      "what's left out?",
      "Show the selected jobs",
    ])
      assert.deepEqual(
        readAskQuestion(question, filtered),
        { kind: "selection", clear: false },
        question,
      );
    for (const question of [
      askSelectionQuestions.clear,
      "clear filters",
      "Please clear the selection.",
      "remove all filters",
      "reset my filters",
    ])
      assert.deepEqual(
        readAskQuestion(question, filtered),
        { kind: "selection", clear: true },
        question,
      );
  });

  it("refuses what it would have to guess at", () => {
    for (const question of [
      "clear the backlog",
      "clear",
      "don't clear the filters",
      "clear the location filter",
      "clear the filters and show P1",
      "which jobs are not selected",
      "filter by Line 4",
      "which P1 jobs are selected",
      "why did the selection grow",
    ])
      assert.equal(readAskQuestion(question, filtered), null, question);
  });

  it("is about a list, not one record or the first week", () => {
    for (const scope of [asset, job, firstWeek])
      for (const question of Object.values(askSelectionQuestions))
        assert.equal(readAskQuestion(question, scope), null, scope.source);
  });

  it("leaves the questions about jobs as they were", () => {
    assert.deepEqual(readAskQuestion("show jobs", filtered), {
      kind: "jobs",
      subject: "scope",
      levels: null,
    });
  });

  it("refuses non-English wordings and reads the suggested questions in the test locale", () => {
    for (const question of [
      "¿Qué está seleccionado?",
      "Borrar los filtros",
      "Quitar todos los filtros",
    ])
      assert.equal(readAskQuestion(question, filtered), null, question);

    inLocale("pseudo", () => {
      assert.deepEqual(
        readAskQuestion(askSelectionQuestions.inspect, filtered),
        { kind: "selection", clear: false },
      );
      assert.deepEqual(readAskQuestion(askSelectionQuestions.clear, filtered), {
        kind: "selection",
        clear: true,
      });
      assert.deepEqual(
        askClearedScope(filtered, askSelectionQuestions.clear),
        whole,
      );
    });
  });
});

describe("what an answer about the selection says", () => {
  const text = (given?: Partial<Jobs>) =>
    askAnswerText(answer(given), NOW, ZONE);

  it("names each filter, both dates and what is left out, and why", () => {
    const said = text();
    assert.match(said, /Location “Line 3”/);
    assert.match(said, /Assigned to “Sample Lead”/);
    assert.match(said, /^.*\n2 matching work orders .*22 Dec 2026.*09:00/);
    assert.match(said, /It was 3 on 15 Dec 2026/);
    // Estimates come straight after the jobs they are about.
    assert.ok(said.indexOf("no complete") < said.indexOf("5 more work orders"));
    assert.match(
      said,
      /1 of the matching work orders has no complete estimate/,
    );
    assert.match(said, /Scheduled with a day and shift/);
    assert.match(said, /as it is each time you ask/);
  });

  it("says when its date is fixed", () => {
    const { selection } = answer();
    assert.ok(selection);
    const said = text({ selection: { ...selection, dated: true } });
    assert.match(said, /Later changes don’t show/);
    assert.doesNotMatch(said, /each time you ask/);
  });

  it("says the whole Backlog is covered, and that the page keeps its filters", () => {
    const selection = { filters: [], total: 2, dated: false, cleared: true };
    const cleared = text({ selection });
    assert.match(cleared, /No filters are on in this conversation/);
    assert.match(cleared, /doesn’t change the filters on the page/);
    assert.doesNotMatch(cleared, /more work order/);
    assert.doesNotMatch(
      text({ selection: { ...selection, cleared: false } }),
      /on the page/,
    );
  });

  it("doesn't claim every job has an estimate when none matches", () => {
    assert.doesNotMatch(text({ orders: [] }), /estimate/);
    assert.match(
      text({ orders: [order("1")] }),
      /Every matching work order has/,
    );
  });

  it("leaves an answer about jobs as it was", () => {
    const { selection: _, ...plain } = answer();
    assert.doesNotMatch(askAnswerText(plain, NOW, ZONE), /\n|filter|estimate/i);
  });

  it("translates every selection line in the test locale while keeping line breaks", () => {
    const base = answer().selection;
    assert.ok(base);
    const cases: Partial<Jobs>[] = [
      { selection: { ...base, listed: "missing" } },
      { selection: { ...base, dated: true } },
      {
        selection: { filters: [], total: 2, dated: false, cleared: true },
      },
      { orders: [], selection: base },
    ];
    for (const given of cases) {
      const said = inLocale("pseudo", () => text(given));
      assert.ok(said.includes("\n"), said);
      const stripped = said
        .replaceAll("Line 3", "")
        .replaceAll("Sample Lead", "")
        .replaceAll("Dec", "");
      assert.deepEqual(untranslatedWords(stripped), [], said);
    }
  });
});

describe("what crosses the wire", () => {
  const reply = (selection: unknown) => ({
    state: "ready",
    access: "stamp",
    names: [],
    as_of: NOW,
    answers: [{ ...answer(), selection }],
  });

  it("reads a selection back whole, and refuses a damaged one", () => {
    const good = reply(answer().selection);
    assert.deepEqual(parseAskReply(structuredClone(good)), good);
    const { selection } = answer();
    for (const bad of [
      null,
      7,
      { ...selection, total: 1.5 },
      // Fewer in all than match: one of the two is wrong.
      { ...selection, total: 1 },
      { ...selection, filters: [{ field: "crew", name: "A" }] },
      { ...selection, filters: [{ field: "asset", name: 7 }] },
      { ...selection, dated: "no" },
      { ...selection, cleared: undefined },
    ])
      assert.throws(() => parseAskReply(reply(bad)), JSON.stringify(bad));
  });
});

describe("clearing the selection in a conversation", () => {
  function setup() {
    const sent: AskRequest[] = [];
    let next: AskOutcome | null = null;
    let sourceReads = 0;
    const talk = askConversation({
      ask: async (_site, request) => {
        sent.push(structuredClone(request));
        return (
          next ?? {
            state: "ready",
            access: "stamp-1",
            names: [],
            as_of: NOW,
            answers: request.questions.map(() => answer()),
          }
        );
      },
      onSignedOut: () => {},
    });
    talk.setReader({ key: "p1", siteId: "s1" });
    const settled = () => new Promise<void>((done) => setImmediate(done));
    return {
      talk,
      sent,
      settled,
      source: async () => {
        sourceReads += 1;
        return { state: "open" as const, names: ["Sample chart"] };
      },
      sourceReads: () => sourceReads,
      answerWith: (outcome: AskOutcome | null) => {
        next = outcome;
      },
      async asked(...questions: string[]) {
        for (const question of questions) {
          assert.equal(talk.ask(question), true);
          await settled();
        }
      },
    };
  }

  it("drops the filters and the answers about them, and keeps the dates", async () => {
    const { talk, sent, settled, asked } = setup();
    talk.start(filtered);
    await settled();
    await asked("show jobs", askSelectionQuestions.clear);
    assert.deepEqual(sent.at(-1), {
      scope: whole,
      // The first reply's stamp, so access changed in between still shows.
      access: "stamp-1",
      questions: [askSelectionQuestions.clear],
    });
    await asked("show P1");
    assert.deepEqual(sent.at(-1)?.scope, whole);
    assert.deepEqual(filtered.filters.location, LINE_3);
    const state = talk.read();
    assert.ok(state.kind === "ready");
    assert.deepEqual(
      state.turns.map(({ question }) => question),
      [askSelectionQuestions.clear, "show P1"],
    );
    assert.deepEqual(talk.subject(), { scope: whole, source: null });
  });

  it("stays clear when the check fails and is tried again", async () => {
    const { talk, sent, settled, asked, answerWith } = setup();
    talk.start(filtered);
    await settled();
    answerWith({ state: "unverified" });
    await asked(askSelectionQuestions.clear);
    assert.deepEqual(talk.read(), { kind: "unverified", view: "open" });
    answerWith(null);
    talk.recheck();
    await settled();
    assert.deepEqual(sent.at(-1)?.scope, whole);
    assert.equal(talk.read().kind, "ready");
  });

  it("ends, and shows nothing, when access went before it was cleared", async () => {
    const { talk, settled, asked, answerWith } = setup();
    talk.start(filtered);
    await settled();
    answerWith({ state: "changed" });
    await asked(askSelectionQuestions.clear);
    assert.deepEqual(talk.read(), { kind: "closed", ended: "changed" });
    assert.equal(talk.subject(), null);
  });

  it("is no longer about the chart it started from", async () => {
    const { talk, settled, asked, source, sourceReads } = setup();
    talk.start(filtered, source);
    await settled();
    assert.equal(talk.subject()?.source, source);
    const before = sourceReads();
    await asked(askSelectionQuestions.clear);
    assert.equal(sourceReads(), before);
    assert.equal(talk.subject()?.source, null);
  });

  it("keeps the thread when there is nothing to clear", async () => {
    const { talk, sent, settled, asked } = setup();
    talk.start(whole);
    await settled();
    await asked("show jobs", askSelectionQuestions.clear);
    assert.deepEqual(sent.at(-1)?.questions, [
      "show jobs",
      askSelectionQuestions.clear,
    ]);
  });
});
