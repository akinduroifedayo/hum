import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  newReportChart,
  type ReportRun,
  type SavedReport,
  type SavedReportDraft,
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
    finish: true,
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
      if ((before?.revision ?? 0) !== content.revision)
        return refused("changed");
      const saved = { ...content, id: draft, revision: content.revision + 1 };
      state.drafts = [saved];
      state.saves += 1;
      return okay(saved);
    },
    async discardDraft(_site, draft) {
      state.drafts = state.drafts.filter((each) => each.id !== draft);
      return okay(undefined);
    },
    async publish(_site, draft, revision) {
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
      return okay(state.report);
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
  const { api, state } = server(start);
  let n = 100;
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
