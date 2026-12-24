import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AskAnswer,
  type AskOutcome,
  type AskRequest,
  type AskScope,
  askCopy,
  type FormulaExpression,
  type HomeReportPin,
  homeReportPinFrom,
  type MonitorPin,
  type MonitorRead,
  newReportChart,
  openingBacklogView,
  type ReportChart,
  type SavedReport,
} from "@hum/session";
import type { AskedChart } from "../src/ask/chart-scope.ts";
import { type ChartReads, chartSource } from "../src/ask/chart-source.ts";
import {
  askReaderOf,
  askRestoreText,
  askSession,
  askWholeSite,
} from "../src/ask/session.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = uuid(1);
const REPORT = uuid(2);
const PIN = uuid(4);
const FIRST = uuid(10);
const SECOND = uuid(11);
const JOB = uuid(100);
const AT = "2026-12-21T15:00:00.000Z";

const chart = (id: string, title: string): ReportChart => ({
  ...newReportChart(id, "backlog_count"),
  title,
});
const saved: SavedReport = {
  id: REPORT,
  name: "Sample weekly report",
  revision: 1,
  access: "viewer",
  definition: {
    charts: [chart(FIRST, "First chart"), chart(SECOND, "Second chart")],
  },
};
type Asked = Pick<
  AskedChart,
  "origin" | "source" | "measure" | "calculation" | "scope"
>;
const fromReport = (id: string): Asked => ({
  origin: { kind: "report", report: REPORT, chart: id },
  source: null,
  measure: "backlog_count",
  calculation: undefined,
  scope: askWholeSite("reports"),
});
const fromPin: Asked = {
  origin: { kind: "pin", pin: PIN },
  source: { report: REPORT, chart: FIRST },
  measure: "backlog_count",
  calculation: undefined,
  scope: askWholeSite("home"),
};
const fromWidget: Asked = { ...fromPin, source: null };
const answer: AskAnswer = {
  kind: "jobs",
  levels: null,
  orders: [
    {
      id: JOB,
      code: "WO-1",
      title: "Inspect belt",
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
    },
  ],
  before: null,
};
const settled = async () => {
  for (let turns = 0; turns < 5; turns += 1)
    await new Promise((done) => setImmediate(done));
};

const pinReading = (report_pin: HomeReportPin): MonitorRead<MonitorPin> => ({
  kind: "ok",
  value: {
    site_id: SITE,
    as_of: AT,
    filters: openingBacklogView.filters,
    data: { report_pin, home: {}, result: null },
  },
});
const pinOf = (report: SavedReport, chart_id = FIRST) =>
  pinReading(
    homeReportPinFrom({ id: PIN, report_id: report.id, chart_id }, report, {}),
  );

function setup() {
  const world = {
    report: saved,
    refused: null as string | null,
    down: false,
    pin: pinOf(saved),
  };
  const opened: string[] = [];
  const reads: ChartReads = {
    open: async (id) => {
      opened.push(id);
      if (world.down) return { kind: "unreachable" };
      return world.refused
        ? { kind: "refused", error: { error: world.refused } }
        : { kind: "ok", value: world.report };
    },
    pin: async () => world.pin,
  };
  const sent: AskRequest[] = [];
  const lost: string[] = [];
  const talk = askSession({
    async ask(_site, request): Promise<AskOutcome> {
      sent.push(request);
      return {
        state: "ready",
        access: "stamp",
        names: ["Line 3"],
        as_of: AT,
        answers: request.questions.map(() => answer),
      };
    },
    onSignedOut: (error) => lost.push(error),
  });
  const reader = askReaderOf(uuid(50), SITE, ["Planner"]);
  talk.setReader(reader);
  const read = () => talk.readFor(reader.key);
  return {
    world,
    opened,
    sent,
    lost,
    talk,
    read,
    shown: () => JSON.stringify(read()),
    place: () => talk.placeOf(read()),
    async asked(from: Asked, title: string | null = null) {
      talk.start(from.scope, chartSource(reads, from, title));
      await settled();
      assert.ok(talk.ask("show jobs"));
      await settled();
      assert.match(JSON.stringify(read()), /WO-1/);
    },
    async minimize() {
      talk.leave();
      await settled();
      assert.equal(talk.placeOf(read()), "strip");
    },
  };
}

const GONE = { kind: "closed", ended: "no_access" };
const PROTECTED = /Sample|First chart|Second chart|Line 3|WO-1/;

describe("a chart's conversation when its report closes to the person", () => {
  for (const error of ["not_found", "access_refused", "role_refused"])
    it(`ends open or minimized, on the next sync: ${error}`, async () => {
      for (const minimized of [false, true]) {
        const { world, talk, read, place, asked, minimize } = setup();
        await asked(fromReport(FIRST));
        if (minimized) await minimize();
        world.refused = error;
        talk.synced();
        await settled();
        assert.deepEqual(read(), GONE);
        assert.equal(place(), minimized ? "strip" : "sheet");
        assert.equal(askRestoreText(read()), askCopy.ended.no_access);
      }
    });

  it("draws nothing of it while restoring", async () => {
    const { world, talk, read, shown, asked, minimize } = setup();
    await asked(fromReport(FIRST));
    await minimize();
    world.refused = "not_found";
    const drawn: string[] = [];
    talk.subscribe(() => drawn.push(shown()));
    talk.restore();
    await settled();
    assert.deepEqual(read(), GONE);
    assert.doesNotMatch(drawn.join(), PROTECTED);
  });

  it("answers no question and opens no job", async () => {
    for (const act of ["ask", "follow", "cites"] as const) {
      const { world, talk, read, asked } = setup();
      await asked(fromReport(FIRST));
      world.refused = "not_found";
      if (act === "ask") assert.ok(talk.ask("show P1 jobs"));
      else assert.equal(await talk[act](JOB), false);
      await settled();
      assert.deepEqual(read(), GONE, act);
    }
  });

  it("still checks a new conversation about the same chart", async () => {
    const { world, opened, talk, read, asked } = setup();
    await asked(fromReport(FIRST));
    const before = opened.length;
    talk.startOver();
    await settled();
    const state = read();
    assert.ok(state.kind === "ready");
    assert.deepEqual(state.turns, []);
    assert.equal(opened.length, before + 1);
    world.refused = "not_found";
    talk.synced();
    await settled();
    assert.deepEqual(read(), GONE);
  });

  it("signs out when the report read finds the session ended", async () => {
    const { world, talk, lost, asked } = setup();
    await asked(fromReport(FIRST));
    world.refused = "session_ended";
    talk.synced();
    await settled();
    assert.deepEqual(lost, ["session_ended"]);
  });
});

describe("a chart's conversation while its report stands", () => {
  it("stays up through a sync that changes nothing", async () => {
    const { talk, sent, shown, asked } = setup();
    await asked(fromReport(FIRST));
    const before = shown();
    const requests = sent.length;
    let drawn = 0;
    talk.subscribe(() => drawn++);
    talk.synced();
    await settled();
    assert.equal(sent.length, requests + 1);
    assert.equal(drawn, 0);
    assert.equal(shown(), before);
  });

  it("hides while the report can't be checked, then recovers", async () => {
    const { world, talk, read, shown, asked } = setup();
    await asked(fromReport(FIRST));
    world.down = true;
    talk.synced();
    await settled();
    assert.deepEqual(read(), { kind: "unverified", view: "open" });
    world.down = false;
    talk.synced();
    await settled();
    assert.match(shown(), /WO-1/);
  });

  it("is put away for a cited job and comes back to its answer", async () => {
    const { talk, read, shown, place, asked } = setup();
    await asked(fromReport(FIRST));
    assert.equal(await talk.cites(JOB), true);
    assert.equal(await talk.follow(JOB), true);
    talk.leave();
    assert.equal(place(), "strip");
    await settled();
    assert.match(
      askRestoreText(read()),
      /Sample weekly report · First chart · Line 3/,
    );
    talk.restore();
    await settled();
    assert.match(shown(), /WO-1/);
  });

  it("leaves the report behind when switched to a job", async () => {
    const { world, opened, talk, read, asked } = setup();
    await asked(fromReport(FIRST));
    const before = opened.length;
    world.refused = "not_found";
    const job: AskScope = { source: "work_order", id: JOB };
    talk.start(job);
    await settled();
    talk.synced();
    await settled();
    const state = read();
    assert.ok(state.kind === "ready");
    assert.deepEqual(state.scope, job);
    assert.deepEqual(state.names, ["Line 3"]);
    assert.equal(opened.length, before);
  });
});

describe("a chart's conversation after its report is published again", () => {
  it("takes the names the current revision gives it", async () => {
    const { world, talk, read, asked } = setup();
    await asked(fromReport(FIRST));
    world.report = {
      ...saved,
      name: "Sample monthly report",
      revision: 2,
      definition: { charts: [chart(FIRST, "Renamed chart")] },
    };
    talk.synced();
    await settled();
    const state = read();
    assert.ok(state.kind === "ready");
    assert.deepEqual(state.names, [
      "Sample monthly report",
      "Renamed chart",
      "Line 3",
    ]);
  });

  it("ends when the chart is gone or measures something else", async () => {
    for (const charts of [
      [chart(SECOND, "Second chart")],
      [newReportChart(FIRST, "cost_total")],
    ]) {
      const { world, talk, read, asked, minimize } = setup();
      await asked(fromReport(FIRST));
      await minimize();
      world.report = { ...saved, revision: 2, definition: { charts } };
      talk.synced();
      await settled();
      assert.deepEqual(read(), GONE);
    }
  });
});

describe("a conversation about a chart pinned to Home", () => {
  it("names its report and the title the person gave it", async () => {
    for (const [title, name] of [
      [null, "First chart"],
      ["My jobs", "My jobs"],
    ] as const) {
      const { read, asked } = setup();
      await asked(fromPin, title);
      const state = read();
      assert.ok(state.kind === "ready");
      assert.deepEqual(state.names, ["Sample weekly report", name, "Line 3"]);
    }
  });

  it("ends once the pin or its report is closed, or its chart changes", async () => {
    const readings: Record<string, MonitorRead<MonitorPin>> = {
      "the report closed": pinReading({
        id: PIN,
        report_id: REPORT,
        chart_id: FIRST,
        state: "unavailable",
      }),
      "the pin removed": { kind: "lost", loss: "access" },
      "another measure": pinOf({
        ...saved,
        definition: { charts: [newReportChart(FIRST, "cost_total")] },
      }),
    };
    for (const [change, pin] of Object.entries(readings)) {
      const { world, talk, read, asked, minimize } = setup();
      await asked(fromPin);
      await minimize();
      world.pin = pin;
      talk.synced();
      await settled();
      assert.deepEqual(read(), GONE, change);
    }
  });

  const widgetReading = (
    title: string,
    settings: ReportChart = newReportChart(PIN, "backlog_count"),
  ): MonitorRead<MonitorPin> => ({
    kind: "ok",
    value: {
      site_id: SITE,
      as_of: AT,
      filters: openingBacklogView.filters,
      data: {
        widget: {
          id: PIN,
          revision: 1,
          chart: { ...settings, title },
          home: [],
        },
        home: {},
        result: null,
      },
    },
  });
  const calculated = (
    name: string,
    expression: FormulaExpression,
  ): ReportChart => ({
    ...newReportChart(PIN, "backlog_count"),
    calculation: {
      name,
      description: null,
      formula: { expression, classes: null, formats: [] },
      comparison: { kind: "none" },
    },
  });
  const counted: FormulaExpression = { kind: "count", where: null };
  const hours: FormulaExpression = {
    kind: "sum",
    of: { kind: "field", field: "labour_hours" },
    where: null,
  };

  it("restores a standalone widget that still shows the same figure", async () => {
    const plain = newReportChart(PIN, "backlog_count");
    for (const [before, after] of [
      [plain, plain],
      [calculated("Sample count", counted), calculated("Jobs", counted)],
    ] as const) {
      const { world, talk, read, shown, asked, minimize } = setup();
      world.pin = widgetReading("Sample backlog", before);
      await asked({ ...fromWidget, calculation: before.calculation });
      await minimize();
      world.pin = widgetReading("Sample jobs", after);
      talk.restore();
      await settled();
      const state = read();
      assert.ok(state.kind === "ready");
      assert.deepEqual(state.names, ["Sample jobs", "Line 3"]);
      assert.match(shown(), /WO-1/);
    }
  });

  it("ends once the same standalone widget shows another figure", async () => {
    const plain = newReportChart(PIN, "backlog_count");
    const count = calculated("Sample count", counted);
    for (const [before, after] of [
      [plain, newReportChart(PIN, "cost_total")],
      [plain, count],
      [count, plain],
      [count, calculated("Sample count", hours)],
    ] as const)
      for (const title of [null, "My jobs"]) {
        const { world, talk, read, shown, asked, minimize } = setup();
        world.pin = widgetReading("Sample backlog", before);
        await asked({ ...fromWidget, calculation: before.calculation }, title);
        await minimize();
        world.pin = widgetReading("Maintenance costs", after);
        const drawn: string[] = [];
        talk.subscribe(() => drawn.push(shown()));
        talk.restore();
        await settled();
        assert.deepEqual(read(), GONE);
        assert.doesNotMatch(
          drawn.join(),
          /Maintenance costs|My jobs|Sample|WO-1/,
        );
      }
  });

  it("restores under the current names while the pin keeps its chart", async () => {
    const { world, talk, read, shown, asked, minimize } = setup();
    await asked(fromPin);
    await minimize();
    world.pin = pinOf({
      ...saved,
      name: "Sample monthly report",
      revision: 2,
      definition: { charts: [chart(FIRST, "Renamed chart")] },
    });
    talk.restore();
    await settled();
    const state = read();
    assert.ok(state.kind === "ready");
    assert.deepEqual(state.names, [
      "Sample monthly report",
      "Renamed chart",
      "Line 3",
    ]);
    assert.match(shown(), /WO-1/);
  });

  it("ends once the same pin shows another source of the same measure", async () => {
    const replaced = {
      "another report": pinOf({ ...saved, id: uuid(3), name: "Sample other" }),
      "another chart": pinOf(saved, SECOND),
      "a standalone widget": widgetReading("Sample copy"),
    };
    for (const [change, pin] of Object.entries(replaced))
      for (const title of [null, "My jobs"]) {
        const { world, talk, read, shown, asked, minimize } = setup();
        await asked(fromPin, title);
        await minimize();
        world.pin = pin;
        const drawn: string[] = [];
        talk.subscribe(() => drawn.push(shown()));
        talk.restore();
        await settled();
        assert.deepEqual(read(), GONE, change);
        assert.doesNotMatch(drawn.join(), PROTECTED);
        assert.doesNotMatch(drawn.join(), /My jobs/);
      }
  });

  it("ends once a standalone widget's pin shows a report's chart", async () => {
    const { world, talk, read, asked, minimize } = setup();
    world.pin = widgetReading("Sample backlog");
    await asked(fromWidget);
    await minimize();
    world.pin = pinOf(saved);
    talk.restore();
    await settled();
    assert.deepEqual(read(), GONE);
  });

  it("hides while the pin can't be read", async () => {
    const { world, talk, read, asked } = setup();
    await asked(fromPin);
    world.pin = { kind: "failed", reason: "no_connection" };
    talk.synced();
    await settled();
    assert.deepEqual(read(), { kind: "unverified", view: "open" });
  });
});
