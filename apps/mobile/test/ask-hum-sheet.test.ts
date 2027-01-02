import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AskAnswer,
  type AskOutcome,
  type AskRequest,
  type AskScope,
  askCopy,
  askSelectionQuestions,
  type BacklogOrder,
  type FirstWeekStep,
  filterBacklog,
  firstWeekQuestions,
  openingBacklogView,
  readAskQuestion,
} from "@hum/session";
import {
  askBacklogChange,
  askReaderOf,
  askRestoreText,
  askScopeHere,
  askSession,
  askStarters,
  askSwitchText,
  askTriggerCompact,
  askWholeSite,
  sameAskScope,
} from "../src/ask/session.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const OTHER_SITE = "00000000-0000-4000-8000-000000000d03";
const PERSON = "00000000-0000-4000-8000-0000000000e1";
const ASSET: AskScope = {
  source: "asset",
  id: "00000000-0000-4000-8000-0000000000a1",
};
const JOB: AskScope = {
  source: "work_order",
  id: "00000000-0000-4000-8000-0000000000c1",
};
const urgent: AskScope = {
  source: "backlog",
  filters: { ...openingBacklogView.filters, priority: "1" },
  from: null,
};
const planner = askReaderOf(PERSON, SITE, ["planner"]);

const order = (id: string): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 1,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: null,
  asset: null,
  locations: [],
  assigned: [],
});
const jobs = (...ids: string[]): AskAnswer => ({
  kind: "jobs",
  levels: null,
  orders: ids.map(order),
  before: null,
});
const draftOf = (question: string): AskAnswer => ({
  kind: "draft",
  draft: {
    source: { id: "1", code: "WO-0001", title: "Replace seal" },
    title: question,
    asset_id: ASSET.id,
    location_id: null,
  },
});

const settled = () => new Promise((done) => setTimeout(done, 0));

/** A server that answers from `answer`, or ends with `outcome` when set. */
function world() {
  const sent: AskRequest[] = [];
  const server: {
    outcome: AskOutcome | null;
    answer: (question: string) => AskAnswer;
  } = { outcome: null, answer: () => jobs("7") };
  const session = askSession({
    async ask(_site, request) {
      sent.push(request);
      return (
        server.outcome ?? {
          state: "ready",
          access: "stamp",
          names: ["Line 3"],
          as_of: "2026-12-22T15:00:00.000Z",
          answers: request.questions.map(server.answer),
        }
      );
    },
    onSignedOut: () => {},
  });
  session.setReader(planner);
  const read = () => session.readFor(planner.key);
  return {
    server,
    session,
    sent,
    read,
    place: () => session.placeOf(read()),
    async asked(scope: AskScope, ...questions: string[]) {
      session.open(scope);
      await settled();
      for (const question of questions) {
        assert.ok(session.ask(question));
        await settled();
      }
    },
  };
}

describe("Ask Hum's sheet and restore strip", () => {
  it("ends only the first week's conversation when the list disappears", async () => {
    for (const minimized of [false, true]) {
      const { asked, session, place } = world();
      await asked(askWholeSite("first_week"), firstWeekQuestions.pms_off);
      if (minimized) session.leave();
      session.endFirstWeek();
      await settled();
      assert.equal(place(), null);
      await asked(askWholeSite("backlog"), "show jobs");
      session.endFirstWeek();
      assert.equal(place(), "sheet");
    }
  });

  it("minimizes to its checked context and restores the thread in one tap", async () => {
    const { asked, session, read, place } = world();
    await asked(askWholeSite("backlog"), "show jobs");
    assert.equal(place(), "sheet");
    session.leave();
    assert.equal(place(), "strip");
    assert.doesNotMatch(askRestoreText(read()), /Line 3/);
    await settled();
    assert.equal(askRestoreText(read()), "Return to Line 3 · Backlog");
    session.open(JOB);
    await settled();
    const state = read();
    assert.ok(state.kind === "ready");
    assert.equal(state.scope.source, "backlog");
    assert.equal(state.turns.length, 1);
    assert.equal(place(), "sheet");
  });

  it("keeps both dates of a change through minimize and restore", async () => {
    const { asked, sent, session, read } = world();
    const dates = {
      from: "2026-12-15T15:00:00.000Z",
      to: "2026-12-22T15:00:00.000Z",
    };
    const scope = askWholeSite("backlog", dates);
    await asked(scope, "show jobs");
    session.leave();
    await settled();
    session.restore();
    await settled();
    assert.ok(sent.length > 2);
    for (const request of sent)
      assert.partialDeepStrictEqual(request.scope, dates);
    assert.equal(askSwitchText(read(), scope), null);
    assert.equal(
      askSwitchText(read(), askWholeSite("backlog")),
      "Ask about this page",
    );
    assert.ok(
      !sameAskScope(
        scope,
        askWholeSite("backlog", { ...dates, to: "2026-12-21T15:00:00.000Z" }),
      ),
    );
  });

  it("asks the Backlog change about the filters on the report, not an earlier scope", async () => {
    const { asked, sent, session, read } = world();
    const dates = {
      from: "2026-12-15T15:00:00.000Z",
      to: "2026-12-22T15:00:00.000Z",
    };
    const { filters } = filterBacklog(
      filterBacklog(openingBacklogView, "asset", ASSET.id),
      "priority",
      "1",
    );
    const scope = askBacklogChange(dates, filters);
    assert.deepEqual(scope, { source: "backlog", filters, ...dates });
    assert.deepEqual(
      askBacklogChange(dates, openingBacklogView.filters),
      askWholeSite("backlog", dates),
    );

    await asked(askWholeSite("backlog", dates), "show jobs");
    const earlier = sent.length;
    session.start(scope);
    await settled();
    const fresh = read();
    assert.ok(fresh.kind === "ready");
    assert.deepEqual(fresh.turns, []);
    assert.ok(session.ask("show jobs"));
    await settled();
    session.leave();
    await settled();
    session.restore();
    await settled();
    assert.equal(sent.length, earlier + 4);
    for (const request of sent.slice(earlier))
      assert.deepEqual(request.scope, scope);
    const restored = read();
    assert.ok(restored.kind === "ready");
    assert.equal(restored.turns.length, 1);
  });

  it("carries a phone Backlog drilldown through follow-ups, clearing and asking here again", async () => {
    const { asked, sent, session, read } = world();
    const dates = {
      from: "2026-12-15T15:00:00.000Z",
      to: "2026-12-22T15:00:00.000Z",
    };
    const view = { ...openingBacklogView, listed: "missing" as const };
    const here = askScopeHere({
      report: "backlog",
      order: null,
      asset: null,
      filters: undefined,
      backlog: askBacklogChange(dates, view.filters, view),
    });
    assert.deepEqual(here, {
      source: "backlog",
      filters: view.filters,
      listed: "missing",
      ...dates,
    });
    await asked(here, askSelectionQuestions.inspect);
    assert.ok(session.ask("show jobs"));
    await settled();
    assert.deepEqual(sent.at(-1)?.scope, here);
    assert.ok(session.ask(askSelectionQuestions.clear));
    await settled();
    assert.deepEqual(sent.at(-1)?.scope, askWholeSite("backlog", dates));
    assert.equal(askSwitchText(read(), here), "Ask about this page");
    session.start(here);
    await settled();
    assert.deepEqual(sent.at(-1)?.scope, here);
    assert.equal(askSwitchText(read(), here), null);
  });

  it("leaves no strip behind when nothing was asked", async () => {
    const { asked, session, place } = world();
    await asked(ASSET);
    session.leave();
    assert.equal(place(), null);
  });

  it("opens a cited job only while it is still cited, and leaves the sheet to make way", async () => {
    const { asked, server, session, read, place } = world();
    await asked(ASSET, "show jobs");
    server.answer = () => jobs("8");
    assert.equal(await session.follow("7"), false);
    assert.equal(place(), "sheet");
    assert.equal(await session.follow("8"), true);
    assert.equal(place(), "sheet");
    const state = read();
    assert.ok(state.kind === "ready" && state.turns.length === 1);
    session.leave();
    assert.equal(place(), "strip");
  });

  it("asks again as it leaves when anything changed since the cited job was checked (#1363)", async () => {
    const { asked, session, sent, place } = world();
    await asked(ASSET, "show jobs");
    assert.equal(await session.follow("7"), true);
    assert.ok(session.ask("show open jobs"));
    await settled();
    const before = sent.length;
    session.leave();
    assert.equal(place(), "strip");
    assert.deepEqual(
      sent.slice(before).map(({ questions }) => questions),
      [[]],
    );
  });

  it("opens no cited job once the sheet was put away during the check", async () => {
    const { asked, server, session } = world();
    await asked(ASSET, "show jobs");
    server.answer = () => jobs("8");
    const followed = session.follow("8");
    session.leave();
    assert.equal(await followed, false);
    assert.equal(await session.follow("8"), false);
  });

  it("offers the job on screen without changing the question itself", async () => {
    const { asked, session, read } = world();
    await asked(ASSET, "show jobs");
    assert.equal(askSwitchText(read(), ASSET), null);
    assert.equal(askSwitchText(read(), JOB), "Ask about this job");
    session.start(JOB);
    assert.equal(askSwitchText(read(), ASSET), null);
    await settled();
    const state = read();
    assert.ok(state.kind === "ready");
    assert.ok(sameAskScope(state.scope, JOB));
    assert.deepEqual(state.turns, []);
  });
});

describe("Ask Hum when access changes", () => {
  it("shows another account, site or role nothing, before any effect runs", async () => {
    const { asked, session, read } = world();
    await asked(ASSET, "show jobs");
    for (const other of [
      askReaderOf(PERSON, OTHER_SITE, ["planner"]),
      askReaderOf(PERSON, SITE, ["technician"]),
      askReaderOf("00000000-0000-4000-8000-0000000000e2", SITE, ["planner"]),
    ])
      assert.deepEqual(session.readFor(other.key), {
        kind: "closed",
        ended: null,
      });
    session.setReader(askReaderOf(PERSON, SITE, ["technician"]));
    session.setReader(planner);
    assert.deepEqual(read(), { kind: "closed", ended: null });
  });

  it("keeps the same reader when roles only come in another order", () => {
    assert.deepEqual(
      askReaderOf(PERSON, SITE, ["planner", "technician"]),
      askReaderOf(PERSON, SITE, ["technician", "planner"]),
    );
  });

  it("says why a minimized conversation ended without opening the sheet", async () => {
    const { asked, server, session, read, place } = world();
    await asked(ASSET, "show jobs");
    session.leave();
    await settled();
    server.outcome = { state: "changed" };
    session.recheck();
    await settled();
    assert.equal(place(), "strip");
    assert.equal(askRestoreText(read()), askCopy.ended.changed);
    session.end();
    assert.equal(place(), null);
  });

  it("withholds the context while access can't be verified, then recovers", async () => {
    const { asked, server, session, read } = world();
    await asked(ASSET, "show jobs");
    server.outcome = { state: "unverified" };
    session.leave();
    await settled();
    assert.equal(read().kind, "unverified");
    assert.doesNotMatch(askRestoreText(read()), /Line 3/);
    server.outcome = null;
    session.restore();
    await settled();
    assert.equal(read().kind, "ready");
  });
});

describe("Ask Hum's follow-up drafts", () => {
  const FIRST = "Draft a follow-up: Check the seal";
  const SECOND = "Draft a follow-up: Order a spare";

  it("steps aside for the form and drops only the draft that was saved", async () => {
    const { asked, server, session, read, place } = world();
    server.answer = draftOf;
    await asked(JOB, FIRST, SECOND);
    const review = await session.review(0);
    assert.equal(review?.draft.title, FIRST);
    assert.equal(place(), "sheet");
    session.leave();
    assert.equal(place(), "strip");
    await settled();
    review?.saved();
    session.restore();
    await settled();
    const state = read();
    assert.ok(state.kind === "ready");
    assert.deepEqual(
      state.turns.map(({ question }) => question),
      [SECOND],
    );
  });

  it("keeps a reviewed draft that wasn't saved, and rejects one in place", async () => {
    const { asked, server, session, read } = world();
    server.answer = draftOf;
    await asked(JOB, FIRST);
    assert.ok(await session.review(0));
    session.leave();
    session.restore();
    await settled();
    let state = read();
    assert.ok(state.kind === "ready" && state.turns.length === 1);
    session.reject(0);
    state = read();
    assert.ok(state.kind === "ready" && state.turns.length === 0);
  });

  it("ignores a save that arrives after another conversation started", async () => {
    const { asked, server, session, read } = world();
    server.answer = draftOf;
    await asked(JOB, FIRST);
    const review = await session.review(0);
    session.start(JOB);
    await settled();
    assert.ok(session.ask(SECOND));
    await settled();
    review?.saved();
    const state = read();
    assert.ok(state.kind === "ready" && state.turns.length === 1);
  });
});

describe("Ask Hum's words", () => {
  it("starts only with questions Hum can read in that scope", () => {
    for (const scope of [
      askWholeSite("home"),
      askWholeSite("reports"),
      askWholeSite("backlog"),
      ASSET,
      JOB,
    ])
      for (const { question, fills } of askStarters(scope, true))
        assert.ok(
          readAskQuestion(
            fills ? `${question}Check the seal` : question,
            scope,
          ),
          `${scope.source}: ${question}`,
        );
  });

  it("offers to inspect a Backlog selection, and to clear one with filters on (#1828)", () => {
    const { inspect, clear } = askSelectionQuestions;
    const offered = (scope: AskScope) =>
      askStarters(scope, true)
        .map(({ question }) => question)
        .filter((text) => text === inspect || text === clear);
    assert.deepEqual(offered(urgent), [inspect, clear]);
    assert.deepEqual(offered(askWholeSite("backlog")), [inspect]);
    for (const scope of [askWholeSite("home"), ASSET, JOB])
      assert.deepEqual(offered(scope), []);
  });

  it("clears the filters, leaves its chart behind and offers the page's again (#1828)", async () => {
    const { sent, session, read } = world();
    let reads = 0;
    session.start(urgent, async () => {
      reads += 1;
      return { state: "open", names: ["Sample chart"] };
    });
    await settled();
    assert.equal(askSwitchText(read(), urgent), null);
    const before = reads;
    assert.ok(session.ask(askSelectionQuestions.clear));
    await settled();
    assert.deepEqual(sent.at(-1)?.scope, askWholeSite("backlog"));
    session.synced();
    await settled();
    session.startOver();
    await settled();
    assert.equal(reads, before);
    assert.deepEqual(sent.at(-1)?.scope, askWholeSite("backlog"));
    assert.ok(askSwitchText(read(), urgent));
  });

  it("fits the first week's next step, with up to four questions (#1522)", () => {
    const list = askWholeSite("first_week");
    const words = (step: FirstWeekStep | null, scope: AskScope = list) =>
      askStarters(scope, true, step).map(({ question }) => question);
    const jobs = "Which jobs are in the backlog?";
    const p1 = "Show P1 jobs";
    const p1p2 = "Show P1 and P2 jobs";
    const priority = "Show jobs by priority";
    const steps: [FirstWeekStep | null, string[]][] = [
      ["data", [jobs, priority]],
      ["labels", [p1, jobs]],
      ["people", [priority, p1p2, jobs]],
      ["pms", Object.values(firstWeekQuestions)],
      ["close", [jobs, p1, p1p2, priority]],
      ["report", [priority, jobs]],
      [null, [jobs, p1, priority]],
    ];
    for (const [step, questions] of steps) {
      assert.deepEqual(words(step), questions);
      for (const question of questions)
        assert.ok(readAskQuestion(question, list), question);
    }
    for (const scope of [askWholeSite("home"), ASSET, JOB])
      assert.deepEqual(words("pms", scope), words(null, scope));
    for (const [kind, question] of Object.entries(firstWeekQuestions)) {
      assert.deepEqual(readAskQuestion(question, list), { kind });
      assert.equal(readAskQuestion(question, askWholeSite("home")), null);
    }
  });

  it("offers a draft on a job, and only to someone who may plan work", () => {
    const drafts = (scope: AskScope, mayDraft: boolean) =>
      askStarters(scope, mayDraft).some(({ fills }) => fills);
    assert.equal(drafts(JOB, true), true);
    assert.equal(drafts(JOB, false), false);
    assert.equal(drafts(ASSET, true), false);
  });

  it("draws the button's icon alone where its words would crowd the bar", () => {
    const at = {
      platform: "ios",
      fontScale: 1,
      windowWidth: 390,
      crowded: false,
    } as const;
    assert.equal(askTriggerCompact(at), false);
    assert.equal(askTriggerCompact({ ...at, crowded: true }), true);
    assert.equal(askTriggerCompact({ ...at, fontScale: 2 }), true);
    assert.equal(askTriggerCompact({ ...at, windowWidth: 320 }), true);
  });
});
