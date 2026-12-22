import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  newReportChart,
  type ReportRun,
  type SavedReport,
  type SavedReportDraft,
  sameReportContent,
} from "@hum/session";
import { renameReport } from "../src/reports/builder/builder-edits.ts";
import {
  createReportAuthor,
  openReportAuthor,
  type ReportAuthorApi,
  type ReportAuthorTarget,
} from "../src/reports/builder/report-author.ts";

const id = (n: number) =>
  `40000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-22T08:00:00.000Z";
const REPORT = id(1);
const definition = { charts: [newReportChart(id(2), "backlog_count")] };
const published: SavedReport = {
  id: REPORT,
  name: "Open work",
  definition,
  revision: 3,
  access: "owner",
};
const refused = (error: string) => ({ ok: false, error: { error } }) as const;
const okay = <T>(value: T) => ({ ok: true, value }) as const;

const runOf = (run: string, state: ReportRun["state"]): ReportRun => ({
  id: run,
  report_id: null,
  name: "Open work",
  state,
  progress: { done: state === "ready" ? 1 : 0, total: 1 },
  started_at: AT,
  finished_at: state === "running" ? null : AT,
  results: state === "ready" ? [] : null,
});

function server(start: {
  report?: SavedReport | null;
  drafts?: SavedReportDraft[];
}) {
  const state = {
    report: start.report ?? null,
    drafts: start.drafts ?? [],
    saves: 0,
    runs: [] as string[],
    cancelled: [] as string[],
    offline: false,
    /** The next save lands, but its answer is lost. */
    loseAnswer: false,
    finish: true,
    /** Whether the next publications reach the server without an answer, or never reach it. */
    publishing: "answered" as "answered" | "lost" | "unsent",
    /** The draft revision each finished draft was published at, and the report revision it became. */
    finished: new Map<string, { draft: number; report: number }>(),
  };
  const api: ReportAuthorApi = {
    ask: async () => refused("server_error"),
    open: async () =>
      state.report ? okay(state.report) : refused("not_found"),
    drafts: async () =>
      state.offline ? refused("no_connection") : okay(state.drafts),
    async saveDraft(_site, draft, content) {
      if (state.offline) return refused("no_connection");
      const before = state.drafts.find((each) => each.id === draft);
      if (before?.base === content.base && sameReportContent(before, content))
        return okay(before);
      if ((before?.revision ?? 0) !== content.revision)
        return refused("changed");
      const saved = { ...content, id: draft, revision: content.revision + 1 };
      state.drafts = [saved];
      state.saves += 1;
      if (state.loseAnswer) {
        state.loseAnswer = false;
        return refused("no_connection");
      }
      return okay(saved);
    },
    async discardDraft(_site, draft, revision) {
      if (state.offline) return refused("no_connection");
      const before = state.drafts.find((each) => each.id === draft);
      if (before && before.revision !== revision) return refused("changed");
      state.drafts = state.drafts.filter((each) => each.id !== draft);
      return okay(undefined);
    },
    async publish(_site, draft, revision) {
      if (state.publishing === "unsent") return refused("no_connection");
      const done = state.finished.get(draft);
      if (done && state.report)
        return done.draft === revision && done.report === state.report.revision
          ? okay(state.report)
          : refused("changed");
      const mine = state.drafts.find((each) => each.id === draft);
      if (!mine) return refused("not_found");
      const behind = mine.base !== (state.report?.revision ?? 0);
      if (mine.revision !== revision || behind) return refused("changed");
      state.report = {
        id: mine.report_id,
        name: mine.name,
        definition,
        revision: mine.base + 1,
        access: "owner",
      };
      state.drafts = [];
      state.finished.set(draft, { draft: revision, report: mine.base + 1 });
      return state.publishing === "lost"
        ? refused("no_connection")
        : okay(state.report);
    },
    async start(_site, run) {
      state.runs.push(run);
      return okay(runOf(run, state.finish ? "ready" : "running"));
    },
    run: async (_site, run) =>
      okay(runOf(run, state.finish ? "ready" : "running")),
    async cancel(_site, run) {
      state.cancelled.push(run);
      return okay(runOf(run, "cancelled"));
    },
  };
  return { api, state };
}

const settled = async () => {
  for (let turn = 0; turn < 20; turn += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

async function edit(
  target: ReportAuthorTarget,
  start: Parameters<typeof server>[0],
) {
  return openOn(server(start), target);
}

async function openOn(
  { api, state }: ReturnType<typeof server>,
  target: ReportAuthorTarget,
  firstId = 100,
) {
  let n = firstId;
  const newId = () => id(n++);
  const opened = await openReportAuthor({ site: "s1", target, api, newId });
  assert.ok(opened.ok);
  const author = createReportAuthor({
    site: "s1",
    start: opened.start,
    api,
    newId,
    wait: () => new Promise((resolve) => setImmediate(resolve)),
  });
  const rename = (name: string) =>
    author.session.change(
      renameReport(author.session.current().edits.present, name),
    );
  return { author, state, rename };
}
const theReport: ReportAuthorTarget = { kind: "report", id: REPORT };

describe("editing a report", () => {
  it("keeps each change in a private draft until it is published", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    rename("Open work by asset");
    await settled();
    assert.equal(state.report?.name, "Open work");
    assert.equal(state.drafts[0]?.name, "Open work by asset");
    assert.equal(author.current().saved, true);
    assert.equal(author.current().changed, true);

    const report = await author.publish();
    assert.equal(report?.name, "Open work by asset");
    assert.equal(report?.id, REPORT);
    assert.equal(author.current().changed, false);
    assert.deepEqual(state.drafts, []);
  });

  it("recovers a draft left earlier, and discarding it brings back the report", async () => {
    const draft: SavedReportDraft = {
      id: id(9),
      report_id: REPORT,
      base: 3,
      revision: 2,
      name: "Half done",
      definition,
    };
    const { author, state } = await edit(theReport, {
      report: published,
      drafts: [draft],
    });
    const nameNow = () => author.session.current().edits.present.name;
    assert.equal(author.current().recovered, true);
    assert.equal(nameNow(), "Half done");
    assert.equal(await author.discard(), true);
    assert.equal(nameNow(), "Open work");
    assert.deepEqual(state.drafts, []);
    await settled();
  });

  it("holds back a publication over someone else's, then keeps the author's words", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    rename("Mine");
    await settled();
    state.report = { ...published, name: "Theirs", revision: 4 };
    assert.equal(await author.publish(), null);
    assert.equal(author.current().problem, "published_since");
    assert.equal(state.report.name, "Theirs");

    assert.equal(await author.settle("mine"), true);
    assert.equal(state.report.name, "Theirs");
    assert.equal((await author.publish())?.name, "Mine");
  });

  it("confirms a publication whose answer was lost", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    rename("Mine");
    await settled();
    state.publishing = "lost";
    assert.equal(await author.publish(), null);
    assert.equal(author.current().problem, "no_connection");
    state.publishing = "answered";
    author.retry();
    await settled();
    assert.equal(author.current().problem, null);
    assert.equal(author.current().changed, false);
    assert.equal(author.current().published?.name, "Mine");
    assert.equal(state.report?.revision, 4);
  });

  it("keeps the author's words when another window published instead", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    rename("Mine");
    await settled();
    const [draft] = state.drafts;
    assert.ok(draft);
    state.publishing = "unsent";
    assert.equal(await author.publish(), null);

    state.publishing = "answered";
    state.drafts = [];
    state.report = { ...published, name: "Theirs", revision: 4 };
    state.finished.set(draft.id, { draft: draft.revision + 1, report: 4 });
    author.retry();
    await settled();
    const now = author.current();
    assert.equal(now.problem, "changed");
    assert.equal(now.saved, false);
    assert.equal(now.changed, true);
    assert.equal(now.draft.edits.present.name, "Mine");
    assert.equal(state.report.name, "Theirs");

    assert.equal(await author.settle("mine"), true);
    assert.equal(state.report.name, "Theirs");
    assert.partialDeepStrictEqual(state.drafts, [{ name: "Mine", base: 4 }]);
  });

  it("keeps mine only over the draft the notice was about", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    rename("Mine");
    await settled();
    const [draft] = state.drafts;
    assert.ok(draft);
    state.drafts = [{ ...draft, name: "Theirs", revision: 2 }];
    rename("Mine again");
    await settled();
    assert.equal(author.current().problem, "changed");
    assert.equal(author.current().conflict_moved, false);

    state.drafts = [{ ...draft, name: "Restored", revision: 3 }];
    assert.equal(await author.settle("mine"), false);
    assert.equal(author.current().problem, "changed");
    assert.equal(author.current().conflict_moved, true);
    assert.equal(author.current().saved, false);
    assert.equal(state.drafts[0]?.name, "Restored");
    assert.equal(author.session.current().edits.present.name, "Mine again");

    assert.equal(await author.settle("mine"), true);
    assert.equal(author.current().problem, null);
    assert.partialDeepStrictEqual(state.drafts, [
      { name: "Mine again", revision: 4 },
    ]);
  });

  it("asks again when the report is published before the author chooses", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    rename("Mine");
    await settled();
    state.report = { ...published, name: "Theirs", revision: 4 };
    assert.equal(await author.publish(), null);
    state.report = { ...published, name: "Newer", revision: 5 };
    assert.equal(await author.settle("mine"), false);
    assert.equal(author.current().problem, "published_since");
    assert.equal(author.current().conflict_moved, true);
    assert.equal(state.drafts[0]?.base, 3);
    assert.equal(await author.settle("mine"), true);
    assert.equal(state.drafts[0]?.base, 5);
  });

  it("keeps changes on screen without a connection and saves them on retry", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    state.offline = true;
    rename("Kept");
    await settled();
    assert.equal(author.current().problem, "no_connection");
    assert.equal(author.current().saved, false);
    state.offline = false;
    author.retry();
    await settled();
    assert.equal(author.current().problem, null);
    assert.equal(state.drafts[0]?.name, "Kept");
  });

  it("saves the last change when the screen closes", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    rename("Last words");
    assert.equal(await author.leave(), true);
    assert.equal(state.drafts[0]?.name, "Last words");
    assert.deepEqual(state.runs, []);
  });

  it("doesn't save a report that has no chart yet", async () => {
    const { author, state, rename } = await edit(
      { kind: "new", name: "Blank", definition: { charts: [] } },
      {},
    );
    rename("Still blank");
    await settled();
    assert.equal(state.saves, 0);
    assert.equal(author.current().incomplete, "needs_chart");
    assert.equal(await author.publish(), null);
  });
});

const firstDraft: SavedReportDraft = {
  id: id(9),
  report_id: REPORT,
  base: 3,
  revision: 1,
  name: "First",
  definition,
};

describe("one draft open in two tabs", () => {
  const twoTabs = async () => {
    const shared = server({ report: published, drafts: [firstDraft] });
    const here = await openOn(shared, theReport, 100);
    const there = await openOn(shared, theReport, 200);
    return { state: shared.state, here, there };
  };

  it("keeps the newer save when the older tab discards", async () => {
    const { state, here, there } = await twoTabs();
    there.rename("Second");
    assert.equal(await there.author.finish(), true);
    assert.equal(state.drafts[0]?.revision, 2);

    assert.equal(await here.author.discard(), true);
    assert.equal(here.author.current().problem, "changed");
    assert.equal(here.author.current().saving, false);
    assert.equal(state.drafts[0]?.name, "Second");

    assert.equal(await here.author.settle("theirs"), true);
    assert.equal(here.author.session.current().edits.present.name, "Second");
    assert.equal(await here.author.discard(), true);
    assert.deepEqual(state.drafts, []);
    await settled();
  });

  it("keeps a newer save when the author picks the published version", async () => {
    const { state, here, there } = await twoTabs();
    state.report = { ...published, name: "Theirs", revision: 4 };
    assert.equal(await here.author.publish(), null);
    assert.equal(here.author.current().problem, "published_since");
    there.rename("Second");
    assert.equal(await there.author.finish(), true);

    assert.equal(await here.author.settle("theirs"), false);
    assert.equal(here.author.current().problem, "changed");
    assert.equal(here.author.current().conflict_moved, true);
    assert.equal(state.drafts[0]?.name, "Second");

    assert.equal(await here.author.settle("theirs"), true);
    assert.equal(here.author.session.current().edits.present.name, "Second");
    assert.equal(state.drafts[0]?.name, "Second");
    await settled();
  });

  it("keeps a save that lands while the published version is being picked", async () => {
    const shared = server({ report: published, drafts: [firstDraft] });
    const { api, state } = shared;
    const { author } = await openOn(shared, theReport);
    state.report = { ...published, name: "Theirs", revision: 4 };
    assert.equal(await author.publish(), null);
    assert.equal(author.current().problem, "published_since");

    const { discardDraft } = api;
    api.discardDraft = async (...asked) => {
      state.drafts = [{ ...firstDraft, name: "Second", revision: 2 }];
      return discardDraft(...asked);
    };
    assert.equal(await author.settle("theirs"), false);
    assert.equal(author.current().problem, "changed");
    assert.equal(author.current().conflict_moved, true);
    assert.equal(author.session.current().edits.present.name, "First");
    assert.equal(state.drafts[0]?.name, "Second");
  });

  it("keeps mine at once after a refused discard, unless the draft moved again", async () => {
    for (const moved of [false, true]) {
      const { state, here, there } = await twoTabs();
      there.rename("Second");
      assert.equal(await there.author.finish(), true);
      assert.equal(await here.author.discard(), true);
      assert.equal(here.author.current().problem, "changed");
      assert.equal(here.author.current().saved, false);
      if (moved) {
        there.rename("Third");
        assert.equal(await there.author.finish(), true);
        assert.equal(await here.author.settle("mine"), false);
        assert.equal(here.author.current().conflict_moved, true);
        assert.equal(state.drafts[0]?.name, "Third");
      }
      assert.equal(await here.author.settle("mine"), true);
      assert.equal(state.drafts[0]?.name, "First");
      await settled();
    }
  });

  it("still offers the other draft when the report is published too", async () => {
    const { state, here, there } = await twoTabs();
    there.rename("Second");
    assert.equal(await there.author.finish(), true);
    assert.equal(await here.author.discard(), true);
    state.report = { ...published, name: "Theirs", revision: 4 };

    assert.equal(await here.author.settle("mine"), false);
    assert.equal(here.author.current().problem, "changed");
    assert.equal(here.author.current().conflict_moved, true);
    assert.equal(await here.author.settle("theirs"), true);
    assert.equal(here.author.session.current().edits.present.name, "Second");
    assert.equal(state.drafts[0]?.name, "Second");
    await settled();
  });
});

describe("discarding when answers go missing", () => {
  it("discards its own save that landed without an answer", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    state.loseAnswer = true;
    rename("Landed");
    assert.equal(await author.finish(), false);
    assert.equal(state.drafts[0]?.revision, 1);

    assert.equal(await author.discard(), true);
    assert.equal(author.current().problem, null);
    assert.deepEqual(state.drafts, []);
    assert.equal(author.session.current().edits.present.name, "Open work");
    await settled();
  });

  it("shows the publication that landed without an answer", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    rename("Mine");
    await settled();
    state.publishing = "lost";
    assert.equal(await author.publish(), null);
    assert.equal(author.current().problem, "no_connection");

    assert.equal(await author.discard(), true);
    assert.equal(author.current().problem, null);
    assert.equal(author.current().changed, false);
    assert.equal(author.current().published?.revision, 4);
    assert.equal(author.session.current().edits.present.name, "Mine");
    await settled();
  });

  it("keeps the draft and the words on screen when a discard fails", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    rename("Kept");
    assert.equal(await author.finish(), true);
    state.offline = true;
    assert.equal(await author.discard(), true);
    assert.equal(author.current().problem, "no_connection");
    assert.equal(author.session.current().edits.present.name, "Kept");
    assert.equal(state.drafts[0]?.name, "Kept");
  });
});

describe("leaving a report", () => {
  it("says a change would be lost until its save lands", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    assert.equal(author.unsaved(), false);
    state.offline = true;
    rename("Offline");
    assert.equal(author.unsaved(), true);
    assert.equal(await author.finish(), false);
    state.offline = false;
    assert.equal(await author.finish(), true);
    assert.equal(author.unsaved(), false);
    assert.equal(state.drafts[0]?.name, "Offline");
  });

  it("saves a change made while an older one is saving", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    rename("Older");
    const finishing = author.finish();
    await Promise.resolve();
    rename("Latest");
    assert.equal(await finishing, true);
    assert.equal(state.drafts[0]?.name, "Latest");
  });

  it("reports a change lost with the screen, unless the person agreed", async () => {
    for (const agreed of [false, true]) {
      const { author, state, rename } = await edit(theReport, {
        report: published,
      });
      state.offline = true;
      rename("Lost");
      if (agreed) author.forgo();
      assert.equal(await author.leave(), agreed);
    }
  });

  it("doesn't hold a new report nobody has changed", async () => {
    const { author } = await edit(
      { kind: "new", name: "Blank", definition: { charts: [] } },
      {},
    );
    assert.equal(author.unsaved(), false);
    assert.equal(await author.leave(), true);
  });
});

describe("previewing a report", () => {
  it("runs once for figures and not again for a new name", async () => {
    const { author, state, rename } = await edit(theReport, {
      report: published,
    });
    author.preview();
    await settled();
    assert.deepEqual(author.current().preview.results, []);
    rename("Another name");
    await settled();
    assert.equal(state.runs.length, 1);
  });

  it("stops the run on the server when the author cancels it", async () => {
    const { author, state } = await edit(theReport, { report: published });
    state.finish = false;
    author.preview();
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(author.current().preview.running, true);
    author.cancelPreview();
    await settled();
    assert.equal(author.current().preview.problem, "cancelled");
    assert.deepEqual(state.cancelled, state.runs);
  });
});
