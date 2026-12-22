import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AskAnswer,
  type AskOutcome,
  type AskRequest,
  type AskScope,
  askConversation,
  askScopeText,
  type HomeReportPin,
  homeReportPinFrom,
  type MonitorPin,
  type MonitorRead,
  newReportChart,
  openingBacklogView,
  type ReportChart,
  type ReportRun,
  type SavedReport,
} from "@hum/session";
import {
  type AskedChart,
  type AskStart,
  type ChartOrigin,
  openAsk,
  pinOrigin,
} from "../src/ask/ask-model.ts";
import { type ChartSourceApi, chartSource } from "../src/ask/chart-source.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = uuid(1);
const REPORT = uuid(2);
const RUN = uuid(3);
const PIN = uuid(4);
const FIRST = uuid(10);
const SECOND = uuid(11);
const FROM = "2026-12-14T15:00:00.000Z";
const TO = "2026-12-21T15:00:00.000Z";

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
const run: ReportRun = {
  id: RUN,
  report_id: REPORT,
  name: "Sample prepared report",
  state: "ready",
  progress: { done: 2, total: 2 },
  started_at: TO,
  finished_at: TO,
  results: null,
};
const scope: AskScope = {
  source: "reports",
  filters: openingBacklogView.filters,
  from: FROM,
  to: TO,
};
const fromReport = (id: string): AskedChart => ({
  origin: { kind: "report", report: REPORT, chart: id },
  scope: structuredClone(scope),
});
const answer: AskAnswer = {
  kind: "jobs",
  levels: null,
  orders: [
    {
      id: "job-1",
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
  before: { as_of: FROM, count: 2 },
};
const no = (error: string) => ({ ok: false, error: { error } }) as const;
const settled = () => new Promise<void>((done) => setImmediate(done));

function setup() {
  const pinned: HomeReportPin = homeReportPinFrom(
    { id: PIN, report_id: REPORT, chart_id: FIRST },
    saved,
    {},
  );
  const reading = (report_pin: HomeReportPin): MonitorRead<MonitorPin> => ({
    kind: "ok",
    value: {
      site_id: SITE,
      as_of: TO,
      filters: openingBacklogView.filters,
      data: { report_pin, home: {}, result: null },
    },
  });
  const world = {
    report: saved,
    refused: null as string | null,
    pin: reading(pinned),
    hold: null as Promise<void> | null,
  };
  const reads: string[] = [];
  const api: ChartSourceApi = {
    open: async (_site, id) => {
      reads.push(id);
      await world.hold;
      return world.refused
        ? no(world.refused)
        : { ok: true, value: world.report };
    },
    opened: async (_site, id) => {
      reads.push(id);
      return world.refused
        ? no(world.refused)
        : { ok: true, value: { run, definition: world.report.definition } };
    },
    pin: async (id) => {
      reads.push(id);
      return world.pin;
    },
  };
  const sent: AskRequest[] = [];
  const talk = askConversation({
    ask: async (_site, request): Promise<AskOutcome> => {
      sent.push(structuredClone(request));
      return {
        state: "ready",
        access: "stamp",
        names: ["Line 3"],
        as_of: TO,
        answers: request.questions.map(() => answer),
      };
    },
    onSignedOut: () => {},
  });
  talk.setReader({ key: "reader", siteId: SITE });
  let about: AskStart | null = null;
  const press = async (next: AskStart) => {
    openAsk(talk, about, next, (fresh) => {
      about = fresh;
      talk.start(
        fresh.scope,
        fresh.origin && chartSource(api, SITE, fresh.origin),
      );
    });
    await settled();
  };
  const ask = async () => {
    assert.equal(talk.ask("show jobs"), true);
    await settled();
  };
  const label = () => {
    const state = talk.read();
    return state.kind === "ready"
      ? askScopeText(state.scope, state.names)
      : null;
  };
  const shown = () => JSON.stringify(talk.read());
  return { world, reading, reads, sent, talk, press, ask, label, shown };
}

const PROTECTED = /Sample|First chart|Second chart|Line 3|WO-1/;

describe("two charts with the same filters and dates", () => {
  it("starts the second one over, under its own name", async () => {
    const { sent, press, ask, label, shown } = setup();
    await press(fromReport(FIRST));
    await ask();
    assert.equal(
      label(),
      "Sample weekly report · First chart · Line 3 · Reports",
    );
    assert.match(shown(), /WO-1/);

    await press(fromReport(SECOND));
    assert.equal(
      label(),
      "Sample weekly report · Second chart · Line 3 · Reports",
    );
    assert.doesNotMatch(shown(), /WO-1|First chart/);
    assert.deepEqual(sent.at(-1), { scope, access: null, questions: [] });
  });

  it("starts over when another group of the same chart is chosen", async () => {
    const { sent, press, ask, shown } = setup();
    await press(fromReport(FIRST));
    await ask();
    const { origin } = fromReport(FIRST);
    const urgent: AskScope = {
      ...scope,
      filters: { ...openingBacklogView.filters, priority: "1" },
    };
    await press({ origin, scope: urgent });
    assert.doesNotMatch(shown(), /WO-1/);
    assert.deepEqual(sent.at(-1), {
      scope: urgent,
      access: null,
      questions: [],
    });
  });

  it("starts over between a chart, its page, its run and its pin", async () => {
    const { sent, press, ask } = setup();
    const origins: (ChartOrigin | null)[] = [
      { kind: "report", report: REPORT, chart: FIRST },
      null,
      { kind: "run", run: RUN, chart: FIRST },
      {
        kind: "pin",
        pin: PIN,
        title: null,
        source: { report: REPORT, chart: FIRST },
      },
    ];
    for (const origin of origins) {
      await press({ origin, scope });
      assert.deepEqual(sent.at(-1)?.questions, [], JSON.stringify(origin));
      await ask();
    }
  });

  it("brings the same chart's thread back, on both its dates", async () => {
    const { sent, talk, press, ask, shown } = setup();
    await press(fromReport(FIRST));
    await ask();
    talk.minimize();
    await settled();
    await press(fromReport(FIRST));
    assert.deepEqual(sent.at(-1), {
      scope,
      access: "stamp",
      questions: ["show jobs"],
    });
    assert.match(shown(), /WO-1/);
  });

  it("never lets the first chart's late check reach the second", async () => {
    const { world, talk, press, label, shown } = setup();
    let finish = () => {};
    world.hold = new Promise((done) => {
      finish = done;
    });
    await press(fromReport(FIRST));
    assert.deepEqual(talk.read(), { kind: "checking", view: "open" });
    world.hold = null;
    await press(fromReport(SECOND));
    finish();
    await settled();
    assert.match(label() ?? "", /Second chart/);
    assert.doesNotMatch(shown(), /First chart/);
  });
});

describe("a chart whose report closes to the person", () => {
  for (const error of ["not_found", "access_refused", "role_refused"])
    it(`clears a minimized thread instead of restoring it: ${error}`, async () => {
      const { world, talk, press, ask, shown } = setup();
      await press(fromReport(FIRST));
      await ask();
      talk.minimize();
      await settled();
      world.refused = error;
      const drawn: string[] = [];
      talk.subscribe(() => drawn.push(shown()));
      talk.restore();
      await settled();
      assert.deepEqual(talk.read(), { kind: "closed", ended: "no_access" });
      assert.doesNotMatch(drawn.join(), PROTECTED);
    });

  it("answers no follow-up and opens no citation once access has gone", async () => {
    for (const act of ["ask", "follow", "confirm"] as const) {
      const { world, talk, press, ask } = setup();
      await press(fromReport(FIRST));
      await ask();
      world.refused = "not_found";
      if (act === "ask") await ask();
      else if (act === "follow")
        assert.equal(await talk.followCitation("job-1"), false);
      else assert.equal(await talk.confirm(() => true), false);
      assert.deepEqual(talk.read(), { kind: "closed", ended: "no_access" });
    }
  });

  it("hides everything while the report can't be checked, then recovers", async () => {
    const { world, talk, press, ask, shown } = setup();
    await press(fromReport(FIRST));
    await ask();
    for (const error of ["no_connection", "server_error"]) {
      world.refused = error;
      talk.recheck();
      await settled();
      assert.deepEqual(talk.read(), { kind: "unverified", view: "open" });
    }
    world.refused = null;
    talk.recheck();
    await settled();
    assert.match(shown(), /WO-1/);
  });

  it("ends when the chart leaves the report or stops counting jobs", async () => {
    for (const charts of [
      [chart(SECOND, "Second chart")],
      [newReportChart(FIRST, "cost_total")],
    ]) {
      const { world, talk, press, ask } = setup();
      await press(fromReport(FIRST));
      await ask();
      world.report = { ...saved, definition: { charts } };
      talk.recheck();
      await settled();
      assert.deepEqual(talk.read(), { kind: "closed", ended: "no_access" });
    }
  });

  it("clears a chart opened from a prepared run too", async () => {
    const { world, reads, talk, press, label } = setup();
    await press({ origin: { kind: "run", run: RUN, chart: FIRST }, scope });
    assert.match(label() ?? "", /^Sample prepared report · First chart/);
    assert.deepEqual(reads, [RUN]);
    world.refused = "not_found";
    talk.restore();
    await settled();
    assert.deepEqual(talk.read(), { kind: "closed", ended: "no_access" });
  });
});

describe("a chart pinned to Home", () => {
  const origin = (title: string | null = null): ChartOrigin => ({
    kind: "pin",
    pin: PIN,
    title,
    source: { report: REPORT, chart: FIRST },
  });
  const home: AskScope = { ...scope, source: "home" };
  const showing = (report: SavedReport, chart_id: string): MonitorPin => ({
    report_pin: homeReportPinFrom(
      { id: PIN, report_id: report.id, chart_id },
      report,
      {},
    ),
    home: {},
    result: null,
  });
  const readingOf = (data: MonitorPin): MonitorRead<MonitorPin> => ({
    kind: "ok",
    value: {
      site_id: SITE,
      as_of: TO,
      filters: openingBacklogView.filters,
      data,
    },
  });
  const other: SavedReport = { ...saved, id: uuid(5), name: "Sample other" };
  const copy: MonitorPin = {
    widget: {
      id: PIN,
      revision: 1,
      chart: chart(PIN, "Sample copy"),
      home: [],
    },
    home: {},
    result: null,
  };

  it("remembers which report and chart the pin showed", () => {
    assert.deepEqual(
      pinOrigin(PIN, showing(saved, FIRST), "My jobs"),
      origin("My jobs"),
    );
    assert.deepEqual(pinOrigin(PIN, copy, null), {
      kind: "pin",
      pin: PIN,
      title: null,
      source: null,
    });
  });

  it("restores under the current names while the pin keeps its chart", async () => {
    const { world, talk, press, ask, label, shown } = setup();
    await press({ origin: origin(), scope: home });
    await ask();
    talk.minimize();
    await settled();
    const renamed: SavedReport = {
      ...saved,
      name: "Sample monthly report",
      definition: { charts: [chart(FIRST, "Renamed chart")] },
    };
    world.pin = readingOf(showing(renamed, FIRST));
    talk.restore();
    await settled();
    assert.equal(
      label(),
      "Sample monthly report · Renamed chart · Line 3 · Home",
    );
    assert.match(shown(), /WO-1/);
  });

  it("clears once the same pin shows another source of the same measure", async () => {
    const replaced = {
      "another report": showing(other, FIRST),
      "another chart": showing(saved, SECOND),
      "a standalone widget": copy,
    };
    for (const [change, data] of Object.entries(replaced))
      for (const title of [null, "My jobs"]) {
        const { world, talk, press, ask, shown } = setup();
        await press({ origin: origin(title), scope: home });
        await ask();
        talk.minimize();
        await settled();
        world.pin = readingOf(data);
        const drawn: string[] = [];
        talk.subscribe(() => drawn.push(shown()));
        talk.restore();
        await settled();
        assert.deepEqual(
          talk.read(),
          { kind: "closed", ended: "no_access" },
          change,
        );
        assert.doesNotMatch(drawn.join(), PROTECTED);
        assert.doesNotMatch(drawn.join(), /My jobs/);
      }
  });

  it("starts over when asked from the pin's new chart", async () => {
    const { world, press, ask, label, shown } = setup();
    await press({ origin: origin(), scope: home });
    await ask();
    const data = showing(saved, SECOND);
    world.pin = readingOf(data);
    await press({ origin: pinOrigin(PIN, data, null), scope: home });
    assert.equal(
      label(),
      "Sample weekly report · Second chart · Line 3 · Home",
    );
    assert.doesNotMatch(shown(), /WO-1/);
  });

  it("names its report and the title the person gave it", async () => {
    const { press, label } = setup();
    await press({ origin: origin(), scope: home });
    assert.equal(label(), "Sample weekly report · First chart · Line 3 · Home");
    await press({ origin: origin("My jobs"), scope: home });
    assert.equal(label(), "Sample weekly report · My jobs · Line 3 · Home");
  });

  it("clears once the linked report is closed or the pin is gone", async () => {
    const closed: HomeReportPin = {
      id: PIN,
      report_id: REPORT,
      chart_id: FIRST,
      state: "unavailable",
    };
    for (const gone of ["closed", "removed"]) {
      const { world, reading, talk, press, ask } = setup();
      await press({ origin: origin("My jobs"), scope: home });
      await ask();
      talk.minimize();
      await settled();
      world.pin =
        gone === "closed" ? reading(closed) : { kind: "lost", loss: "access" };
      talk.restore();
      await settled();
      assert.deepEqual(talk.read(), { kind: "closed", ended: "no_access" });
    }
  });

  it("clears once the linked chart stops counting jobs", async () => {
    const { world, reading, talk, press, ask } = setup();
    await press({ origin: origin("My jobs"), scope: home });
    await ask();
    world.pin = reading(
      homeReportPinFrom(
        { id: PIN, report_id: REPORT, chart_id: FIRST },
        {
          ...saved,
          definition: { charts: [newReportChart(FIRST, "cost_total")] },
        },
        {},
      ),
    );
    talk.recheck();
    await settled();
    assert.deepEqual(talk.read(), { kind: "closed", ended: "no_access" });
  });

  it("hides it while the pin can't be read", async () => {
    const { world, talk, press } = setup();
    await press({ origin: origin(), scope: home });
    world.pin = { kind: "failed", reason: "no_connection" };
    talk.recheck();
    await settled();
    assert.deepEqual(talk.read(), { kind: "unverified", view: "open" });
  });
});

describe("a widget made on Home", () => {
  const widgetReading = (
    title: string,
    settings: ReportChart = newReportChart(PIN, "backlog_count"),
  ): MonitorRead<MonitorPin> => ({
    kind: "ok",
    value: {
      site_id: SITE,
      as_of: TO,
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
  const minimized = async (title: string | null = null) => {
    const made = setup();
    made.world.pin = widgetReading("Sample backlog");
    await made.press({
      origin: { kind: "pin", pin: PIN, title, source: null },
      scope: { ...scope, source: "home" },
    });
    await made.ask();
    made.talk.minimize();
    await settled();
    return made;
  };

  it("restores its answer under its current name", async () => {
    const { world, talk, label, shown } = await minimized();
    world.pin = widgetReading("Sample jobs");
    talk.restore();
    await settled();
    assert.equal(label(), "Sample jobs · Line 3 · Home");
    assert.match(shown(), /WO-1/);
  });

  it("clears once the same widget stops counting jobs", async () => {
    const calculated: ReportChart = {
      ...newReportChart(PIN, "backlog_count"),
      calculation: {
        name: "Sample count",
        description: null,
        formula: {
          expression: { kind: "count", where: null },
          classes: null,
          formats: [],
        },
        comparison: { kind: "none" },
      },
    };
    for (const settings of [newReportChart(PIN, "cost_total"), calculated])
      for (const title of [null, "My jobs"]) {
        const { world, talk, shown } = await minimized(title);
        world.pin = widgetReading("Maintenance costs", settings);
        const drawn: string[] = [];
        talk.subscribe(() => drawn.push(shown()));
        talk.restore();
        await settled();
        assert.deepEqual(talk.read(), { kind: "closed", ended: "no_access" });
        assert.doesNotMatch(
          drawn.join(),
          /Maintenance costs|My jobs|Sample|WO-1/,
        );
      }
  });
});

describe("following a chart's citation", () => {
  it("minimizes under the chart's name and restores its answer", async () => {
    const { talk, press, ask, label, shown } = setup();
    await press(fromReport(FIRST));
    await ask();
    assert.equal(await talk.followCitation("job-1"), true);
    assert.match(label() ?? "", /First chart/);
    assert.doesNotMatch(shown(), /WO-1/);
    talk.restore();
    await settled();
    assert.match(shown(), /WO-1/);
  });
});
