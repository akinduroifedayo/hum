import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  filterReportChart,
  isUnresolvedReportChart,
  newReportChart,
  type ReportChart,
  type ReportDraftAsk,
  type ReportDraftChart,
  type ReportDraftDefinition,
  type ReportDraftReply,
  type ReportRun,
  type ReportRunSource,
  showReportChartAs,
} from "@hum/session";
import { observeWrites, writeSignal } from "../src/api-call.ts";
import { createReportBuilderApi } from "../src/report-builder-api.ts";
import {
  createReportDraftSession,
  type ReportDraftApi,
} from "../src/report-draft-session.ts";

const id = (n: number) =>
  `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-22T08:00:00.000Z";
const PUMP = id(1);
const pumps = filterReportChart(newReportChart(id(10), "downtime"), {
  asset_type: PUMP,
});
const drafted = (chart: ReportChart): ReportDraftReply => ({
  kind: "draft",
  chart,
  assumptions: [{ kind: "equipment", name: "Pump" }],
});
const compliance = newReportChart(id(11), "pm_compliance");
const proposal: ReportDraftReply = {
  kind: "formula",
  chart: compliance.id,
  measure: "pm_compliance",
  calculation: {
    name: "Cycles",
    description: null,
    formula: {
      expression: { kind: "count", where: null },
      classes: null,
      formats: [],
    },
    comparison: { kind: "none" },
  },
};
const runOf = (state: "running" | "ready"): ReportRun => ({
  id: id(40),
  report_id: null,
  name: "Cycles",
  state,
  progress: { done: state === "ready" ? 1 : 0, total: 1 },
  started_at: AT,
  finished_at: state === "ready" ? AT : null,
  results: state === "ready" ? [] : null,
});

type Answer = Awaited<ReturnType<ReportDraftApi["ask"]>>;
const ok = (value: ReportDraftReply): Answer => ({ ok: true, value });
const failed = (error: string): Answer => ({ ok: false, error: { error } });

function open(
  answers: (Answer | Promise<Answer>)[],
  charts: ReportDraftChart[] = [],
  dates?: ReportDraftDefinition["dates"],
) {
  const asks: ReportDraftAsk[] = [];
  const runs: ReportRunSource[] = [];
  const signals: (AbortSignal | undefined)[] = [];
  let access = true;
  let n = 50;
  const gone = { ok: false, error: { error: "not_found" } } as const;
  const session = createReportDraftSession({
    site: "s1",
    start: { name: "Pumps", definition: { charts, ...(dates && { dates }) } },
    newId: () => id(n++),
    wait: async () => {},
    api: {
      async ask(_site, ask, signal) {
        asks.push(ask);
        signals.push(signal);
        const next = answers.shift();
        assert.ok(next, "an ask nobody expected");
        return next;
      },
      async start(_site, _id, source) {
        runs.push(source);
        return access ? { ok: true, value: runOf("running") } : gone;
      },
      run: async () => (access ? { ok: true, value: runOf("ready") } : gone),
    },
  });
  return {
    session,
    asks,
    runs,
    signals,
    charts: () => {
      const { definition } = session.current().edits.present;
      return definition.charts.flatMap((chart) =>
        isUnresolvedReportChart(chart) ? [] : [chart],
      );
    },
    endAccess: () => {
      access = false;
    },
  };
}
const held = () => {
  let settle: (answer: Answer) => void = () => {};
  const answer = new Promise<Answer>((resolve) => {
    settle = resolve;
  });
  return { answer, settle };
};

describe("drafting in a conversation", () => {
  it("puts the draft in the report as one change to undo and redo", async () => {
    const { session, charts, runs } = open([ok(drafted(pumps))]);
    await session.ask("Pumps by downtime this quarter");
    assert.deepEqual(charts(), [pumps]);
    assert.deepEqual(session.assumptions(), [
      { kind: "equipment", name: "Pump" },
    ]);
    session.undo();
    assert.deepEqual(charts(), []);
    assert.deepEqual(session.assumptions(), []);
    session.redo();
    assert.deepEqual(charts(), [pumps]);
    assert.equal(session.assumptions().length, 1);
    assert.equal(runs.length, 0);
  });

  it("refines the same chart with what was said, through a change by hand", async () => {
    const table = showReportChartAs(pumps, "table");
    const { session, asks, charts } = open([
      ok(drafted(pumps)),
      ok(drafted(table)),
      ok(drafted(pumps)),
    ]);
    await session.ask("Pumps by downtime");
    const titled = { ...pumps, title: "Pump stops" };
    session.change({ name: "Pumps", definition: { charts: [titled] } });
    assert.deepEqual(session.assumptions(), []);
    await session.ask("As a table");
    assert.deepEqual(asks[1]?.chart, titled);
    assert.deepEqual(asks[1]?.earlier, ["Pumps by downtime"]);
    assert.deepEqual(charts(), [table]);

    session.undo();
    await session.ask("Try again");
    assert.deepEqual(asks[2]?.earlier, ["Pumps by downtime"]);
  });

  it("answers a question with a pick, or with more words", async () => {
    const question = ok({
      kind: "ask",
      about: "measure",
      choices: ["downtime", "time_to_repair"],
    });
    const picking = open([question, ok(drafted(pumps))]);
    await picking.session.ask("Worst pumps");
    assert.deepEqual(picking.charts(), []);
    await picking.session.pick({ measure: "downtime" });
    assert.deepEqual(picking.asks[1], {
      request: "Worst pumps",
      earlier: [],
      chart: null,
      picked: { measure: "downtime", asset_type: null },
    });
    assert.equal(picking.session.current().question, null);

    const typing = open([question, ok(drafted(pumps))]);
    await typing.session.ask("Worst pumps");
    await typing.session.ask("By downtime");
    assert.deepEqual(typing.asks[1]?.earlier, ["Worst pumps"]);
  });

  it("says which words still wait on a question about a chart it refines", async () => {
    const question = ok({
      kind: "ask",
      about: "measure",
      choices: ["downtime"],
    });
    const { session, asks } = open([
      ok(drafted(pumps)),
      question,
      question,
      ok({ kind: "none", reason: "unavailable" }),
      ok(drafted(showReportChartAs(pumps, "table"))),
      ok(drafted(pumps)),
    ]);
    await session.ask("Pumps by downtime");
    await session.ask("Show Line 4");
    await session.ask("The worst");
    await session.pick({ measure: "downtime" });
    await session.ask("By downtime");
    await session.ask("As bars");
    assert.deepEqual(
      asks.map(({ pending }) => pending),
      [undefined, undefined, 1, 1, 2, undefined],
    );
    assert.deepEqual(asks[4]?.earlier, [
      "Pumps by downtime",
      "Show Line 4",
      "The worst",
    ]);
  });

  it("keeps the question and earlier picks when an answer fails", async () => {
    const { session, asks } = open([
      ok({ kind: "ask", about: "measure", choices: ["downtime"] }),
      failed("no_connection"),
      ok({
        kind: "ask",
        about: "equipment",
        choices: [{ id: PUMP, name: "Pump" }],
      }),
      ok(drafted(pumps)),
    ]);
    await session.ask("Worst machines");
    await session.pick({ measure: "downtime" });
    assert.equal(session.current().problem, "no_connection");
    assert.equal(session.current().question?.about, "measure");
    await session.pick({ measure: "downtime" });
    await session.ask("The pumps");
    assert.deepEqual(asks[3], {
      request: "The pumps",
      earlier: ["Worst machines"],
      chart: null,
      picked: { measure: "downtime", asset_type: null },
    });
    assert.equal(session.current().question, null);
  });

  it("keeps the author's own change and drops the answer it overtook", async () => {
    const late = held();
    const { session, charts, signals } = open([late.answer], [compliance]);
    const asked = session.ask("Pumps by downtime");
    assert.equal(session.current().asking, true);
    session.change({ name: "Renamed", definition: { charts: [compliance] } });
    assert.equal(signals[0]?.aborted, true);
    late.settle(ok(drafted(pumps)));
    await asked;
    assert.deepEqual(charts(), [compliance]);
    assert.equal(session.current().asking, false);
    assert.equal(session.current().problem, "edited");
  });

  it("keeps the report when AI is off, and every change by hand still works", async () => {
    const { session, charts } = open(
      [ok({ kind: "none", reason: "ai_off" }), failed("no_connection")],
      [compliance],
    );
    await session.ask("Pumps by downtime");
    assert.equal(session.current().problem, "ai_off");
    session.change({
      name: "By hand",
      definition: { charts: [compliance, pumps] },
    });
    assert.deepEqual(charts(), [compliance, pumps]);
    session.undo();
    assert.deepEqual(charts(), [compliance]);
    session.redo();
    await session.ask("Again");
    assert.equal(session.current().problem, "no_connection");
    assert.deepEqual(charts(), [compliance, pumps]);
  });

  it("clears the report, its history and the words once access ends", async () => {
    const { session } = open([ok(drafted(pumps)), failed("not_found")]);
    await session.ask("Pumps by downtime");
    await session.ask("As a table");
    const state = session.current();
    assert.equal(state.closed, true);
    assert.doesNotMatch(JSON.stringify(state), /Pumps|downtime|3000000/);
    await session.ask("Pumps again");
    session.undo();
    assert.equal(session.current().closed, true);
  });
});

describe("a proposed formula", () => {
  const proposed = async () => {
    const opened = open([ok(proposal)], [compliance]);
    opened.session.select(compliance.id);
    await opened.session.ask("Count the cycles");
    return opened;
  };

  it("stays out of the report until accepted, and one undo removes it", async () => {
    const { session, charts, runs } = await proposed();
    assert.deepEqual(charts(), [compliance]);
    assert.equal(runs.length, 0);
    session.acceptFormula();
    assert.equal(charts()[0]?.calculation?.name, "Cycles");
    assert.equal(session.current().proposal, null);
    session.undo();
    assert.deepEqual(charts(), [compliance]);
  });

  it("previews only when asked, with the author's edit", async () => {
    const { session, charts, runs } = await proposed();
    assert.ok(proposal.kind === "formula");
    assert.equal(
      session.editFormula({ ...proposal.calculation, name: "" }),
      false,
    );
    assert.equal(
      session.editFormula({ ...proposal.calculation, name: "All cycles" }),
      true,
    );
    await session.previewFormula();
    assert.equal(session.current().preview?.state, "ready");
    const [source] = runs;
    assert.ok(source?.kind === "definition");
    assert.equal(source.definition.charts[0]?.calculation?.name, "All cycles");
    assert.deepEqual(charts(), [compliance]);
    session.editFormula(proposal.calculation);
    assert.equal(session.current().preview, null);
  });

  it("previews beside a chart Hum can't read, and keeps that chart (#1291)", async () => {
    const retired: ReportDraftChart = {
      id: id(12),
      title: "Old measure",
      unresolved: { measure: "retired_measure" },
    };
    const { session, runs } = open([ok(proposal)], [retired, compliance]);
    session.select(compliance.id);
    await session.ask("Count the cycles");
    await session.previewFormula();
    const [source] = runs;
    assert.ok(source?.kind === "definition");
    assert.deepEqual(
      source.definition.charts.map((chart) => chart.id),
      [compliance.id],
    );
    session.acceptFormula();
    const [kept, changed] = session.current().edits.present.definition.charts;
    assert.deepEqual(kept, retired);
    assert.ok(changed && !isUnresolvedReportChart(changed));
    assert.equal(changed.calculation?.name, "Cycles");
  });

  it("leaves nothing behind when rejected or when access ends", async () => {
    const rejected = await proposed();
    rejected.session.rejectFormula();
    assert.equal(rejected.session.current().proposal, null);
    assert.deepEqual(rejected.charts(), [compliance]);

    const ended = await proposed();
    ended.endAccess();
    await ended.session.previewFormula();
    assert.equal(ended.session.current().closed, true);
    assert.equal(ended.session.current().proposal, null);
  });
});

describe("a report with shared dates (#1269)", () => {
  const NOVEMBER = {
    period: { kind: "fixed", from: "2026-11-01", to: "2026-11-30" },
    comparison: { kind: "none" },
  } as const;
  const DECEMBER = {
    period: { kind: "to_date", unit: "month" },
    comparison: { kind: "none" },
  } as const;
  const following = (chart: ReportChart) =>
    ({ ...chart, dates: { kind: "inherit" } }) as ReportChart;
  const pumpsShared = following(pumps);

  it("sends them with each ask and keeps them when a draft lands", async () => {
    const { session, asks } = open(
      [
        ok({ kind: "ask", about: "measure", choices: ["downtime"] }),
        ok(drafted(pumpsShared)),
      ],
      [],
      NOVEMBER,
    );
    await session.ask("Worst pumps");
    await session.pick({ measure: "downtime" });
    assert.deepEqual(
      asks.map(({ dates }) => dates),
      [NOVEMBER, NOVEMBER],
    );
    assert.deepEqual(session.current().edits.present.definition, {
      charts: [pumpsShared],
      dates: NOVEMBER,
    });
  });

  it("drops an answer and old assumptions once they change", async () => {
    const late = held();
    const { session, charts } = open(
      [ok(drafted(pumpsShared)), late.answer],
      [],
      NOVEMBER,
    );
    await session.ask("Pumps by downtime");
    assert.equal(session.assumptions().length, 1);
    const asked = session.ask("As a table");
    session.change({
      name: "Pumps",
      definition: { charts: [pumpsShared], dates: DECEMBER },
    });
    late.settle(ok(drafted(showReportChartAs(pumpsShared, "table"))));
    await asked;
    assert.deepEqual(charts(), [pumpsShared]);
    assert.equal(session.current().problem, "edited");
    assert.deepEqual(session.assumptions(), []);
    session.undo();
    assert.equal(session.assumptions().length, 1);
  });

  it("previews a formula over them", async () => {
    const { session, runs } = open(
      [ok(proposal)],
      [following(compliance)],
      NOVEMBER,
    );
    session.select(compliance.id);
    await session.ask("Count the cycles");
    await session.previewFormula();
    const [source] = runs;
    assert.ok(source?.kind === "definition");
    assert.deepEqual(source.definition.dates, NOVEMBER);
    assert.deepEqual(source.definition.charts[0]?.dates, { kind: "inherit" });
  });
});

it("asks through the site's own route without reloading Activity", async () => {
  const paths: string[] = [];
  const api = createReportBuilderApi(
    observeWrites(async (path) => {
      paths.push(String(path));
      return Response.json(drafted(pumps));
    }),
  );
  const before = writeSignal.current();
  const answer = await api.ask("s 1", {
    request: "Pumps",
    earlier: [],
    chart: null,
    picked: { measure: null, asset_type: null },
  });
  assert.deepEqual(answer, { ok: true, value: drafted(pumps) });
  assert.deepEqual(paths, ["/api/sites/s%201/report-drafts/ask"]);
  assert.equal(writeSignal.current(), before);
});
