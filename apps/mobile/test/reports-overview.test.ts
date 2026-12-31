import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import * as overviewDates from "@hum/session/report-overview-dates";
import type { ReportPeriod } from "@hum/session/report-period";
import type { Answer } from "../src/auth/api.ts";
import type { BacklogError } from "../src/backlog/api.ts";
import { backlogStore } from "../src/backlog/store.ts";
import type { BacklogViewsApi } from "../src/backlog/views-api.ts";
import type { ComplianceApi } from "../src/pm-compliance/api.ts";
import { complianceCache } from "../src/pm-compliance/cache.ts";
import * as complianceText from "../src/pm-compliance/copy.ts";
import {
  type ComplianceStore,
  complianceStore,
} from "../src/pm-compliance/store.ts";
import { readStatus } from "../src/pms/contents.ts";
import * as exporting from "../src/reports/export-report.ts";
import * as exportStores from "../src/reports/export-store.ts";
import {
  overviewApi,
  type ReportRunsApi,
} from "../src/reports/overview-api.ts";
import * as copy from "../src/reports/overview-copy.ts";
import * as model from "../src/reports/overview-model.ts";
import * as stores from "../src/reports/overview-store.ts";
import type { ViewsSheetProps } from "../src/reports/ViewsSheet";
import * as views from "../src/reports/views-model.ts";
import { codeOf } from "../src/work-orders/model.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

const NOW = Date.parse("2026-12-22T15:00:00.000Z");
const ZONE = "America/Chicago";
const ASSET = "10000000-0000-4000-8000-000000000001";

const order = (
  id: string,
  over: Partial<session.BacklogOrder> = {},
): session.BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 2,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 2,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: null,
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Line 3" }],
  assigned: [],
  ...over,
});
const backlog = (
  orders: session.BacklogOrder[],
  limits: session.BacklogLimits = { count: null, hours: null },
): session.Backlog => ({
  state: "available",
  site_id: "s1",
  as_of: new Date(NOW).toISOString(),
  definition: "Definition words.",
  orders,
  limits,
});
const unavailable: session.BacklogAnswer = {
  state: "unavailable",
  site_id: "s1",
  as_of: new Date(NOW).toISOString(),
  definition: "Definition words.",
  reason: "before_history",
  recorded_from: null,
};
type Reply = Answer<session.BacklogAnswer, BacklogError>;
const settle = () => new Promise((done) => setImmediate(done));

const weeks12: ReportPeriod = { kind: "rolling", days: 84 };
const month: ReportPeriod = { kind: "rolling", days: 30 };
const november: ReportPeriod = {
  kind: "fixed",
  from: "2026-11-01",
  to: "2026-11-30",
};
const periodOf = (period: ReportPeriod, compare = true) =>
  model.overviewPeriod({ period, compare }, new Date(NOW), ZONE);

describe("the overview's period", () => {
  it("opens on the last 30 site days beside the 30 before", () => {
    const period = periodOf(model.openingDates.period);
    assert.deepEqual([period.from, period.to], ["2026-11-23", "2026-12-22"]);
    const { previous } = period.dates;
    assert.deepEqual(
      [previous?.from, previous?.to],
      ["2026-10-24", "2026-11-22"],
    );
    assert.equal(period.current.at(-1)?.at, null);
    assert.equal(period.earlier?.day, "2026-11-22");
  });

  it("asks for each reading once, the one now compares with first", () => {
    const period = periodOf(weeks12);
    const both = model.readingsFor(period);
    assert.equal(new Set(both).size, both.length);
    assert.ok(both.length <= session.MAX_BACKLOG_HISTORY_INSTANTS);
    assert.equal(both[0], period.earlier?.at);
    assert.ok(model.readingsFor(periodOf(weeks12, false)).length < both.length);
  });

  it("asks only for the compared reading while the trend is hidden", () => {
    const period = periodOf(weeks12);
    assert.deepEqual(model.readingsShown(period, false), [period.earlier?.at]);
    assert.deepEqual(model.readingsShown(periodOf(weeks12, false), false), []);
    assert.deepEqual(
      model.readingsShown(period, true),
      model.readingsFor(period),
    );
  });

  it("never compares now with a period that has ended", () => {
    const period = periodOf(november);
    assert.equal(period.earlier, null);
    assert.equal(period.current.at(-1)?.day, "2026-11-30");
    assert.notEqual(period.current.at(-1)?.at, null);
  });
});

describe("the overview's numbers", () => {
  it("keeps a missing reading a gap, never zero", () => {
    const reading = model.readingOf(
      { saved: { value: unavailable, savedAt: 1 }, status: "ok" },
      true,
    );
    const [missing, empty] = model.trendPoints(
      [
        { day: "2026-12-01", at: "a" },
        { day: "2026-12-08", at: "b" },
      ],
      ({ at }) => (at === "a" ? reading : { state: "known", orders: [] }),
      (orders) => model.measuredValue(orders, "count"),
    );
    assert.partialDeepStrictEqual(missing, { state: "missing", value: null });
    assert.partialDeepStrictEqual(empty, { state: "known", value: 0 });
  });

  it("doesn't call unestimated work zero hours", () => {
    const none = [order("1", { estimated_hours: null })];
    assert.equal(model.measuredValue(none, "hours"), null);
    assert.equal(model.measuredValue([], "hours"), 0);
    assert.equal(model.measuredValue([...none, order("2")], "hours"), 2);
  });

  it("says the change and its base, or why there is none", () => {
    const three = [order("1"), order("2"), order("3")];
    const change = (start: model.Reading) =>
      copy.changeText(three, start, "count");
    assert.equal(change({ state: "known", orders: [order("1")] }), "Up from 1");
    assert.equal(change({ state: "known", orders: three }), "No change");
    assert.equal(change({ state: "missing" }), "No earlier reading");
    assert.equal(change({ state: "failed" }), "Not loaded");
  });

  it("narrows records by a bar and by a trend date together", () => {
    const orders = [
      order("1", { priority: 1 }),
      order("2", { priority: 1 }),
      order("3"),
    ];
    const ids = (rows: readonly session.BacklogOrder[]) =>
      rows.map(({ id }) => id);
    assert.deepEqual(ids(model.narrowRecords(orders, 1, null)), ["1", "2"]);
    assert.deepEqual(
      ids(model.narrowRecords(orders, 1, [order("2"), order("3")])),
      ["2"],
    );
  });
});

describe("the dates kept on the phone", () => {
  const kept = (first: string | null = null) => {
    let value = first;
    return {
      value: () => value,
      open: () =>
        stores.overviewStore({
          api: { history: async () => assert.fail("asks for no readings") },
          saved: { get: () => value, set: (next) => (value = next) },
          now: () => NOW,
          onLost: () => {},
        }),
    };
  };

  it("opens again on the dates and comparison a person chose", () => {
    const phone = kept();
    phone.open().show({ period: november, compare: false });
    const { period, compare } = phone.open().view();
    assert.deepEqual({ period, compare }, { period: november, compare: false });
  });

  it("keeps the dates when the sections move or the records are dropped", () => {
    const phone = kept();
    const store = phone.open();
    store.show({ period: november, compare: false });
    store.arrange(model.toggleSection(model.openingArrangement, "trend"));
    store.forget();
    assert.deepEqual(store.view().period, november);
    const again = phone.open();
    assert.deepEqual(again.view().period, november);
    assert.deepEqual(again.arrangement().hidden, ["trend"]);
  });

  it("saves nothing for a choice that isn't dates", () => {
    const phone = kept();
    phone.open().show({ priority: 1 });
    assert.equal(phone.value(), null);
  });

  it("reads an older arrangement, and opens the default for broken dates", () => {
    const { order } = model.openingArrangement;
    const older = kept(JSON.stringify({ order, hidden: ["trend"] })).open();
    assert.deepEqual(older.arrangement().hidden, ["trend"]);
    assert.deepEqual(older.view().period, month);
    for (const period of [
      { kind: "rolling" },
      "12",
      { kind: "fixed", from: "x", to: "y" },
    ])
      assert.deepEqual(
        model.parseChosenDates(JSON.stringify({ order, hidden: [], period })),
        model.openingDates,
      );
  });
});

describe("the overview's arrangement", () => {
  it("moves and hides sections, and keeps the last one", () => {
    const moved = model.moveSection(model.openingArrangement, "trend", -1);
    assert.deepEqual(moved.order.slice(0, 2), ["trend", "measures"]);
    assert.equal(model.moveSection(moved, "trend", -1), moved);
    let next = moved;
    for (const section of model.overviewSections)
      next = model.toggleSection(next, section);
    assert.equal(next.hidden.length, model.overviewSections.length - 1);
  });

  it("reads back what it saved and ignores anything else", () => {
    const moved = model.moveSection(model.openingArrangement, "records", -1);
    assert.deepEqual(model.parseArrangement(JSON.stringify(moved)), moved);
    for (const saved of [null, "{", "[]", '{"order":1}'])
      assert.deepEqual(model.parseArrangement(saved), model.openingArrangement);
    assert.deepEqual(
      model.parseArrangement('{"order":["records","old"],"hidden":["old"]}'),
      { order: ["records", "measures", "trend", "priority"], hidden: [] },
    );
  });
});

/** Answers every instant of a request alike. */
function readings(answer: () => Reply | Promise<Reply>) {
  const asked: string[][] = [];
  const lost: string[] = [];
  const kept: string[] = [];
  const stopped: string[][] = [];
  const store = stores.overviewStore({
    api: {
      history: async (instants, signal) => {
        asked.push([...instants]);
        signal.addEventListener("abort", () => stopped.push([...instants]));
        const reply = await answer();
        return reply.kind === "ok"
          ? {
              kind: "ok",
              value: { readings: instants.map(() => reply.value) },
            }
          : reply;
      },
    },
    saved: { get: () => null, set: (value) => kept.push(value) },
    now: () => NOW,
    onLost: (error) => lost.push(error),
  });
  return { store, asked, lost, kept, stopped };
}
const known = (orders: session.BacklogOrder[]): Reply => ({
  kind: "ok",
  value: backlog(orders),
});

describe("the dated Backlog readings", () => {
  it("asks for the missing ones together and never again for one it has", async () => {
    const { store, asked } = readings(() => known([]));
    store.want(["a", "b", "a"]);
    await settle();
    assert.deepEqual(asked, [["a", "b"]]);
    store.want(["b", "a"]);
    assert.equal(asked.length, 1);
    store.want(["a", "b", "c", "d"]);
    await settle();
    assert.deepEqual(asked, [
      ["a", "b"],
      ["c", "d"],
    ]);
    assert.equal(store.reading("a").status, "ok");
    assert.equal(store.reading("d").status, "ok");
  });

  it("keeps each reading under the instant it was asked for", async () => {
    const store = stores.overviewStore({
      api: {
        history: async () => ({
          kind: "ok",
          value: { readings: [unavailable, backlog([order("1")])] },
        }),
      },
      saved: { get: () => null, set: () => {} },
      now: () => NOW,
      onLost: () => assert.fail("no session ends here"),
    });
    store.want(["a", "b"]);
    await settle();
    assert.equal(store.reading("a").saved?.value.state, "unavailable");
    assert.equal(store.reading("b").saved?.value.state, "available");
  });

  it("waits for a request that brings all it wants, and replaces any other", async () => {
    const held: ((reply: Reply) => void)[] = [];
    const { store, asked, stopped } = readings(
      () => new Promise((done) => held.push(done)),
    );
    store.want(["a", "b", "c"]);
    store.want(["b"]);
    assert.equal(asked.length, 1);
    assert.deepEqual(stopped, []);

    store.want(["b", "d"]);
    assert.deepEqual(stopped, [["a", "b", "c"]]);
    assert.deepEqual(asked[1], ["b", "d"]);
    held[0]?.(known([order("1")]));
    await settle();
    assert.equal(store.reading("a").status, "idle");
    assert.equal(store.reading("b").status, "loading");

    store.want([]);
    assert.deepEqual(stopped[1], ["b", "d"]);
    assert.equal(store.reading("b").status, "idle");
    assert.equal(asked.length, 2);
  });

  it("stops when the session's stores close, and asks nothing after", async () => {
    const held: ((reply: Reply) => void)[] = [];
    const { store, asked, stopped } = readings(
      () => new Promise((done) => held.push(done)),
    );
    store.want(["a", "b"]);
    store.close();
    assert.deepEqual(stopped, [["a", "b"]]);
    held[0]?.(known([order("1")]));
    await settle();
    assert.equal(store.reading("a").saved, null);
    store.want(["a"]);
    assert.equal(asked.length, 1);
  });

  it("marks them all failed when Hum can't be reached, and retries on request", async () => {
    let reply: Reply = { kind: "unreachable" };
    const { store, asked } = readings(() => reply);
    const ats = ["a", "b", "c", "d", "e"];
    store.want(ats);
    await settle();
    assert.equal(asked.length, 1);
    assert.ok(ats.every((at) => store.reading(at).status === "failed"));
    reply = known([]);
    store.want(ats);
    await settle();
    assert.deepEqual(asked, [ats, ats]);
    assert.ok(ats.every((at) => store.reading(at).status === "ok"));
  });

  it("forgets readings, late answers and the view, then can ask again", async () => {
    const held: ((reply: Reply) => void)[] = [];
    const { store, asked } = readings(
      () => new Promise((done) => held.push(done)),
    );
    store.want(["a"]);
    held[0]?.(known([order("1")]));
    await settle();
    assert.equal(store.reading("a").status, "ok");
    store.want(["a", "b"]);
    store.show({ since: "a", day: "b" });
    store.forget();
    held[1]?.(known([order("2")]));
    await settle();
    assert.equal(store.reading("a").saved, null);
    assert.equal(store.reading("b").saved, null);
    assert.equal(store.view().since, null);
    assert.equal(store.view().day, null);
    store.want(["a"]);
    held[2]?.(known([]));
    await settle();
    assert.deepEqual(asked, [["a"], ["b"], ["a"]]);
    assert.equal(store.reading("a").status, "ok");
  });

  it("drops every reading and the view when Hum refuses one", async () => {
    let reply = known([order("1")]);
    const { store } = readings(() => reply);
    store.want(["a"]);
    await settle();
    store.show({ since: "a" });
    reply = { kind: "refused", error: { error: "not_found" } };
    store.want(["b"]);
    await settle();
    assert.equal(store.gone(), true);
    assert.equal(store.reading("a").saved, null);
    assert.equal(store.view().since, null);
  });

  it("reports an ended session once", async () => {
    const { store, lost } = readings(() => ({
      kind: "refused",
      error: { error: "session_ended" },
    }));
    store.want(["a", "b", "c", "d"]);
    await settle();
    assert.deepEqual(lost, ["session_ended"]);
  });
});

describe("the overview's API", () => {
  const at = "2026-12-01T06:00:00.000Z";
  const site = "https://hum.example.test/api/sites/s%201";

  it("posts the instants together and reads a CSV as text", async () => {
    const sent: unknown[] = [];
    const reading = { ...unavailable, as_of: at };
    const api = overviewApi("https://hum.example.test", "token", "s 1", {
      fetch: async (url, init) => {
        sent.push([
          init.method,
          url,
          typeof init.body === "string" ? JSON.parse(init.body) : null,
        ]);
        assert.equal(
          new Headers(init.headers).get("authorization"),
          "Bearer token",
        );
        return url.endsWith("/file")
          ? new Response("a,b\r\n", {
              headers: { "content-type": "text/csv; charset=utf-8" },
            })
          : new Response(JSON.stringify({ readings: [reading] }));
      },
    });
    assert.deepEqual(await api.history([at]), {
      kind: "ok",
      value: { readings: [reading] },
    });
    assert.deepEqual(await api.runs.csv("r", "e"), {
      kind: "ok",
      value: "a,b\r\n",
    });
    assert.deepEqual(sent, [
      ["POST", `${site}/backlog/history`, { instants: [at] }],
      ["GET", `${site}/report-runs/r/exports/e/file`, null],
    ]);
  });

  it("never takes a reading of another instant for the one asked", async () => {
    const api = overviewApi("https://hum.example.test", "token", "s 1", {
      fetch: async () =>
        new Response(JSON.stringify({ readings: [unavailable] })),
    });
    assert.deepEqual(await api.history([at]), { kind: "unreachable" });
  });
});

const ids = () => {
  let next = 0;
  return () => {
    next += 1;
    return `20000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
  };
};
const noFilters = session.openingBacklogView.filters;
const reportOf = (filters: session.BacklogFilters) =>
  exporting.overviewReport({
    name: "Maintenance overview",
    filters,
    period: { from: "2026-09-30", to: "2026-12-22" },
    pms: true,
    newId: ids(),
  });
const run = (state: session.ReportRunState): session.ReportRun => ({
  id: "r",
  report_id: null,
  name: "Maintenance overview",
  state,
  progress: { done: 1, total: 3 },
  started_at: new Date(NOW).toISOString(),
  finished_at: state === "running" ? null : new Date(NOW).toISOString(),
  results: state === "ready" ? [] : null,
});
const file = (state: session.ReportExportState): session.ReportExport => ({
  id: "e",
  run_id: "r",
  format: "summary_csv",
  handoff: "download",
  state,
  record_count: 0,
  started_at: new Date(NOW).toISOString(),
  finished_at: state === "preparing" ? null : new Date(NOW).toISOString(),
});
const ok = <T>(value: T) => ({ kind: "ok" as const, value });

function runsWith(over: Partial<ReportRunsApi>) {
  const calls: string[] = [];
  const log =
    <A extends unknown[], T>(name: string, reply: (...args: A) => T) =>
    (...args: A) => {
      calls.push(name);
      return reply(...args);
    };
  const api: ReportRunsApi = {
    start: async () => ok(run("running")),
    read: async () => ok(run("ready")),
    cancel: async () => ok(run("cancelled")),
    startExport: async () => ok(file("preparing")),
    readExport: async () => ok(file("ready")),
    cancelExport: async () => ok(file("cancelled")),
    csv: async () => ok("a,b\r\n"),
    ...over,
  };
  const runs: ReportRunsApi = {
    start: log("start", api.start),
    read: log("read", api.read),
    cancel: log("cancel", api.cancel),
    startExport: log("startExport", api.startExport),
    readExport: log("readExport", api.readExport),
    cancelExport: log("cancelExport", api.cancelExport),
    csv: log("csv", api.csv),
  };
  return { runs, calls };
}

function exportWith(over: Partial<ReportRunsApi>, signal?: AbortSignal) {
  const { runs, calls } = runsWith(over);
  const steps: string[] = [];
  const end = exporting.exportReport({
    api: runs,
    report: reportOf(noFilters),
    format: "summary_csv",
    newId: ids(),
    wait: async () => {},
    signal: signal ?? new AbortController().signal,
    onStep: (step) => steps.push(copy.stepText(step)),
  });
  return { end, calls, steps };
}

describe("exporting the overview", () => {
  it("builds a report Hum accepts, and leaves out PMs its filters can't follow", () => {
    const all = reportOf(noFilters);
    const { source } = all;
    assert.ok(source.kind === "definition");
    assert.deepEqual(
      session
        .parseReportDefinition(source.definition)
        .charts.map(({ measure }) => measure),
      ["backlog_count", "backlog_hours", "pm_compliance"],
    );
    assert.equal(all.charts.length, 3);
    assert.equal(reportOf({ ...noFilters, asset: ASSET }).charts.length, 3);
    assert.equal(reportOf({ ...noFilters, priority: "1" }).charts.length, 2);
  });

  it("follows the run, then the file, then reads it", async () => {
    const { end, calls, steps } = exportWith({});
    assert.deepEqual(await end, { kind: "ready", csv: "a,b\r\n" });
    assert.deepEqual(calls, [
      "start",
      "read",
      "startExport",
      "readExport",
      "csv",
    ]);
    assert.ok(steps.includes("Preparing report: 1 of 3"));
  });

  it("repeats a lost start with the same id", async () => {
    const started: string[] = [];
    const { end } = exportWith({
      start: async ({ id }) => {
        started.push(id);
        return started.length === 1
          ? { kind: "unreachable" }
          : ok(run("running"));
      },
    });
    assert.equal((await end).kind, "ready");
    assert.equal(started.length, 2);
    assert.equal(new Set(started).size, 1);
  });

  it("cancels in Hum when the person cancels", async () => {
    const control = new AbortController();
    const { end, calls } = exportWith(
      {
        start: async () => {
          control.abort();
          return ok(run("running"));
        },
      },
      control.signal,
    );
    assert.deepEqual(await end, { kind: "cancelled" });
    assert.deepEqual(calls, ["start", "cancel"]);
  });

  it("tells busy, refused and failed apart", async () => {
    const refused = (error: string) =>
      exportWith({
        start: async () => ({ kind: "refused", error: { error } }),
      }).end;
    assert.deepEqual(await refused("run_active"), { kind: "busy" });
    assert.deepEqual(await refused("not_found"), { kind: "gone" });
    assert.deepEqual(await refused("session_ended"), {
      kind: "signed_out",
      error: "session_ended",
    });
    assert.deepEqual(
      await exportWith({ read: async () => ok(run("failed")) }).end,
      { kind: "failed" },
    );
  });
});

function exporterWith(over: Partial<ReportRunsApi> = {}) {
  const { runs, calls } = runsWith(over);
  const shared: string[] = [];
  const lost: string[] = [];
  const store = exportStores.exportStore({
    api: runs,
    newId: ids(),
    share: async (csv, name) => {
      shared.push(`${name}: ${csv}`);
    },
    onLost: (error) => lost.push(error),
    wait: async () => {},
  });
  const start = (name = "report.csv") =>
    store.start(reportOf(noFilters), "summary_csv", name);
  return { store, start, calls, shared, lost };
}

describe("an export that outlives the Reports tab", () => {
  it("keeps the finished file until someone shares it, once", async () => {
    const { store, start, shared } = exporterWith();
    await start();
    assert.equal(store.state().kind, "ready");
    assert.deepEqual(shared, []);
    await Promise.all([store.share(), store.share()]);
    assert.deepEqual(shared, ["report.csv: a,b\r\n"]);
    assert.equal(store.state().kind, "idle");
  });

  it("starts the next one only after Hum has stopped the cancelled one", async () => {
    let release = () => {};
    let starts = 0;
    const { store, start, calls } = exporterWith({
      start: async () => {
        starts += 1;
        if (starts === 1)
          await new Promise<void>((done) => {
            release = done;
          });
        return ok(run("running"));
      },
    });
    const first = start("first.csv");
    await settle();
    store.cancel();
    assert.equal(store.state().kind, "idle");
    const second = start("second.csv");
    await settle();
    assert.deepEqual(calls, ["start"]);
    release();
    await Promise.all([first, second]);
    assert.deepEqual(calls.slice(0, 3), ["start", "cancel", "start"]);
    assert.partialDeepStrictEqual(store.state(), {
      kind: "ready",
      name: "second.csv",
    });
  });

  it("tries a lost cancel again", async () => {
    let cancels = 0;
    let cancel = () => {};
    const { store, start } = exporterWith({
      read: async () => {
        cancel();
        return ok(run("running"));
      },
      cancel: async () => {
        cancels += 1;
        return cancels < 3 ? { kind: "unreachable" } : ok(run("cancelled"));
      },
    });
    cancel = store.cancel;
    await start();
    assert.equal(cancels, 3);
    assert.equal(store.state().kind, "idle");
  });

  it("shares nothing after the session closes, and reports a lost one", async () => {
    const closing = exporterWith();
    const done = closing.start();
    closing.store.close();
    await done;
    await closing.store.share();
    assert.deepEqual(closing.shared, []);

    const ended = exporterWith({
      start: async () => ({
        kind: "refused",
        error: { error: "session_ended" },
      }),
    });
    await ended.start();
    assert.deepEqual(ended.lost, ["session_ended"]);
    assert.equal(ended.store.state().kind, "idle");
  });
});

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const world: World = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced" } as never,
};
const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === name)
    .map((p) => p.props);
const call = (handler: unknown, ...given: unknown[]) => {
  assert.ok(typeof handler === "function");
  handler(...given);
};

function screen({
  live,
  past = known([order("1")]),
  fontScale = 1,
  read = () => ok(live),
  overview = readings(() => past).store,
  exporter = exporterWith().store,
  compliance = null,
}: {
  live: session.Backlog;
  past?: Reply;
  fontScale?: number;
  read?: () => Answer<session.Backlog, BacklogError>;
  overview?: stores.OverviewStore;
  exporter?: exportStores.ExportStore;
  compliance?: Partial<ComplianceStore> | null;
}) {
  const store = backlogStore({
    api: { read: async () => read() },
    now: () => NOW,
    onLost: () => assert.fail("no session ends here"),
  });
  const opened: string[] = [];
  const carried: session.PmComplianceViewSettings[] = [];
  const m = mount(
    { ...world, fontScale },
    "reports/ReportsOverview.tsx",
    "ReportsOverview",
    {
      ...session,
      ...complianceText,
      ...exporting,
      ...overviewDates,
      ...copy,
      ...model,
      ...stores,
      codeOf,
      newDeviceId: ids(),
      buttonLook: () => ({
        backgroundColor: "#000",
        borderColor: "#000",
        color: "#000",
      }),
      usePad: () => null,
      useComplianceStore: () => {},
      Fragment: "Fragment",
      ...Object.fromEntries(
        [
          "ActionButton",
          "ArrangeSheet",
          "DatesSheet",
          "RangeButton",
          "Chip",
          "InfoRow",
          "LoadFailed",
          "Note",
          "OfflineLines",
          "OptionSheet",
          "Panel",
          "ReportLibrarySection",
          "SecondaryAction",
          "Section",
          "Segments",
          "SkeletonRows",
          "TextAction",
          "TrendChart",
          "TrendFigures",
          "ViewsSheet",
        ].map((name) => [name, stub(name)]),
      ),
    },
    ["reports/ReportParts.tsx"],
  );
  const props = {
    overview,
    backlog: store,
    compliance,
    views: {},
    exporter,
    timeZone: ZONE,
    online: true,
    covered: false,
    openable: new Set(["2"]),
    onOpenOrder: (id: string) => opened.push(id),
    onOpenBacklog: () => opened.push("backlog"),
    onOpenCompliance: () => {},
    onOpenComplianceView: (settings: session.PmComplianceViewSettings) =>
      carried.push(settings),
    onOpenPm: null,
    onLost: () => {},
  };
  return {
    overview,
    store,
    opened,
    carried,
    async show(
      change: {
        online?: boolean;
        covered?: boolean;
        onOpenPm?: (id: string) => void;
        library?: object;
        pins?: ViewsSheetProps["pins"];
        onOpenReport?: (report: string) => void;
      } = {},
    ) {
      Object.assign(props, change);
      m.show(() => props);
      await settle();
      await settle();
      const drawn = m.show(() => props).at(-1);
      assert.ok(drawn);
      return drawn;
    },
  };
}
const rowTitles = (drawn: Drawn) =>
  named(drawn, "InfoRow")
    .filter((row) => row.spoken !== undefined)
    .map((row) => row.label);
const measure = (drawn: Drawn, label: string) =>
  named(drawn, "Measure").find((each) => each.label === label);

describe("the overview on the phone", () => {
  const live = backlog([order("1", { priority: 1 }), order("2"), order("3")], {
    count: 2,
    hours: 5,
  });

  it("shows real measures, their change and one amber emphasis", async () => {
    const page = screen({ live });
    await page.show();
    const drawn = await page.show();
    const open = measure(drawn, "Open backlog");
    assert.equal(open?.value, "3");
    assert.equal(open?.note, "Up from 1");
    const amber = named(drawn, "Measure").filter(
      (each) => (each.state as { amber: boolean } | undefined)?.amber,
    );
    assert.equal(amber.length, 1);
    assert.equal(measure(drawn, "PM compliance"), undefined);
    call(open?.onPress);
    assert.deepEqual(page.opened, ["backlog"]);
  });

  it("drops the site's targets and limit from a filtered view", async () => {
    const page = screen({ live });
    page.store.show(
      session.filterBacklog(session.openingBacklogView, "priority", "2"),
    );
    const drawn = await page.show();
    assert.deepEqual(measure(drawn, "Open backlog")?.state, {
      text: "Targets apply to the whole site",
      amber: false,
    });
    assert.equal(named(drawn, "TrendChart")[0]?.limit, null);
  });

  const pmRead = (
    rate: number | null,
    target: number | null,
    scope?: "subset",
  ): Partial<ComplianceStore> => {
    const value = {
      ...(scope ? { scope } : {}),
      site: {
        due: rate === null ? 0 : 20,
        left_out: 0,
        rate,
        counts: { on_time: (rate ?? 0) / 5 },
        target,
        state:
          target === null
            ? "no_target_set"
            : rate === null
              ? "no_data"
              : rate < target
                ? "below_target"
                : "on_target",
      },
      assets: [],
      definition: { metric: "Metric words.", target: null, route: "Route." },
    } as unknown as session.PmComplianceAnswer;
    return {
      summary: () => ({ saved: { value, savedAt: NOW }, status: "ok" }),
      loadSummary: async () => "ok",
    };
  };
  const stateOf = (drawn: Drawn, label: string) =>
    measure(drawn, label)?.state as { text: string; amber: boolean };

  it("says each target state, with a missing target before missing data", async () => {
    const bare = [order("1"), order("2", { estimated_hours: null })];
    const unset = await screen({
      live: backlog(bare),
      compliance: pmRead(null, null),
    }).show();
    for (const label of ["Open backlog", "PM compliance", "Labour to clear"])
      assert.deepEqual(stateOf(unset, label), {
        text: "No target set",
        amber: false,
      });
    const lines = measure(unset, "Labour to clear")?.lines as string[];
    assert.ok(lines.includes("1 missing estimate"));

    const set = await screen({
      live: backlog(bare, { count: 2, hours: 5 }),
      compliance: pmRead(null, 90),
    }).show();
    assert.equal(
      stateOf(set, "Labour to clear").text,
      "target at most 5.0 h · No data",
    );
    assert.equal(stateOf(set, "PM compliance").text, "target at least 90%");
  });

  it("gives amber to the largest miss for its target, PM first on a tie", async () => {
    const leads = async (
      limits: session.BacklogLimits,
      compliance: Partial<ComplianceStore>,
    ) => {
      const drawn = await screen({
        live: backlog(live.orders, limits),
        compliance,
      }).show();
      return named(drawn, "Measure")
        .filter((each) => (each.state as { amber: boolean } | undefined)?.amber)
        .map((each) => each.label);
    };
    const pm = ["PM compliance"];
    const count = { count: 2, hours: null };
    assert.deepEqual(await leads(count, pmRead(20, 90)), pm);
    assert.deepEqual(await leads(count, pmRead(50, 100)), pm);
    assert.deepEqual(await leads(count, pmRead(80, 90)), ["Open backlog"]);
    assert.deepEqual(await leads({ count: 2, hours: 4 }, pmRead(95, 90)), [
      "Open backlog",
    ]);
    assert.deepEqual(await leads(count, pmRead(20, 90, "subset")), [
      "Open backlog",
    ]);
  });

  it("keeps labour with no estimates to row-size words, scaled with the text", async () => {
    const none = [order("1", { estimated_hours: null })];
    for (const fontScale of [1, 2.5]) {
      const page = screen({ live: backlog(none), fontScale });
      await page.show();
      const drawn = await page.show();
      const labour = measure(drawn, "Labour to clear");
      assert.equal(labour?.note, undefined);
      assert.deepEqual(labour?.lines, ["1 missing estimate"]);
      const value = drawn.parts.find(
        ({ type, props }) =>
          type === "HumText" && props.children === "No estimates",
      );
      assert.equal(value?.props.type, "row-title");
      assert.equal(value?.props.maxScale, undefined);
    }
  });

  it("opens with the date alone, as the tab's title names the site", async () => {
    const drawn = await screen({ live }).show();
    const first = drawn.parts.find(({ type }) => type === "HumText");
    assert.equal(first?.props.children, complianceText.dayText("2026-12-22"));
  });

  it("opens PM compliance on the dates and place its number covers", async () => {
    const page = screen({
      live,
      compliance: {
        summary: () => ({ saved: null, status: "ok" }),
        loadSummary: async () => "ok",
      },
    });
    const { from, to } = periodOf(weeks12);
    page.overview.show({ period: weeks12 });
    const range = { kind: "dates", from, to };
    call(measure(await page.show(), "PM compliance")?.onPress);
    page.store.show(
      session.filterBacklog(session.openingBacklogView, "asset", ASSET),
    );
    call(measure(await page.show(), "PM compliance")?.onPress);
    const whole = { ...session.openingPmComplianceView, range };
    assert.deepEqual(page.carried, [
      whole,
      { ...whole, filters: { ...whole.filters, asset: ASSET } },
    ]);
  });

  it("moves PM compliance out of a report it can't follow, and says why", async () => {
    const page = screen({ live, compliance: pmRead(20, 90) });
    const inside = await page.show();
    assert.ok(measure(inside, "PM compliance"));
    assert.equal(
      named(inside, "Section").some(({ title }) =>
        String(title).startsWith("Not filtered"),
      ),
      false,
    );
    page.store.show(
      session.filterBacklog(session.openingBacklogView, "priority", "2"),
    );
    const drawn = await page.show();
    assert.ok(
      named(drawn, "Section").some(
        ({ title }) => title === "Not filtered by priority",
      ),
    );
    assert.equal(
      named(drawn, "Measure").filter((m) => m.label === "PM compliance").length,
      1,
    );
    assert.equal(stateOf(drawn, "PM compliance").amber, false);
    assert.equal(
      named(drawn, "Segments").some((each) => each.label === "Records"),
      false,
    );
  });

  it("never shows one period's PM figure under another's dates", async () => {
    const answers = new Map<string, Partial<ComplianceStore>>();
    const key = (range: unknown) => JSON.stringify(range);
    let asked = "";
    const page = screen({
      live,
      compliance: {
        summary: (range, filters) => {
          asked = key(range);
          return (
            answers.get(asked)?.summary?.(range, filters) ?? {
              saved: null,
              status: "loading",
            }
          );
        },
        loadSummary: async () => "ok",
      },
    });
    const shown = async () =>
      measure(await page.show(), "PM compliance")?.value ?? null;
    page.overview.show({
      period: { kind: "rolling", days: 84 },
      compare: true,
    });
    await page.show();
    const weeks = asked;
    answers.set(weeks, pmRead(50, null));
    assert.equal(await shown(), "50%");
    page.overview.show({ period: { kind: "rolling", days: 1 }, compare: true });
    assert.notEqual(await shown(), "50%");
    assert.notEqual(asked, weeks);
    page.overview.show({
      period: { kind: "rolling", days: 84 },
      compare: true,
    });
    assert.equal(await shown(), "50%");
  });

  it("names the dates it covers and what it compares with", async () => {
    const page = screen({ live });
    const range = named(await page.show(), "RangeButton")[0];
    assert.equal(range?.label, "Last 30 days");
    page.overview.show({ period: november, compare: false });
    const fixed = await page.show();
    assert.equal(named(fixed, "RangeButton")[0]?.label, "1 Nov to 30 Nov 2026");
    assert.equal(measure(fixed, "Open backlog")?.note, undefined);
  });

  for (const platform of ["ios", "android"] as const)
    it(`says the chosen dates once on the period button: ${platform}`, async () => {
      const page = screen({ live });
      const button = async (period: ReportPeriod) => {
        page.overview.show({ period, compare: false });
        const given = named(await page.show(), "RangeButton")[0];
        assert.ok(given);
        const drawn = mount(
          { ...world, platform },
          "pm-compliance/PmComplianceScreens.tsx",
          "RangeButton",
          { ...session, ...complianceText, usePad: () => null },
        )
          .show(() => given)
          .at(-1);
        assert.ok(drawn);
        const of = (type: string) =>
          drawn.parts.filter((p) => p.type === type).map((p) => p.props);
        return {
          name: of("Press")[0]?.label,
          lines: of("HumText").map(({ children }) => children),
        };
      };
      const said = (...lines: string[]) => ({
        name: complianceText.complianceCopy.rangeLabel(lines.join(", ")),
        lines,
      });
      const day = session.siteToday(new Date(NOW), "America/Chicago");
      const today = complianceText.datesText(day, day);
      assert.deepEqual(await button(november), said("1 Nov to 30 Nov 2026"));
      assert.deepEqual(
        await button({ kind: "fixed", from: day, to: day }),
        said(`${today}, today so far`),
      );
      assert.deepEqual(
        await button({ kind: "rolling", days: 1 }),
        said("Today", `${today}, today so far`),
      );
    });

  it("names and marks the period its figures cover before saved dates start", async () => {
    const coming: ReportPeriod = {
      kind: "fixed",
      from: "2027-01-05",
      to: "2027-01-09",
    };
    const said = async (period: ReportPeriod, compare = true) => {
      const page = screen({ live });
      page.overview.show({ period, compare });
      const button = named(await page.show(), "RangeButton")[0];
      call(button?.onPress);
      const sheet = named(await page.show(), "OptionSheet")[0];
      assert.ok(sheet);
      const options = sheet.options as { id: string; label: string }[];
      return {
        page,
        sheet,
        words: [
          button?.label,
          options.find(({ id }) => id === sheet.selected)?.label,
        ],
      };
    };
    for (const compare of [true, false]) {
      const { page, sheet, words } = await said(coming, compare);
      assert.deepEqual(words, ["Last 30 days", "Last 30 days"]);
      assert.deepEqual(page.overview.view().period, coming);
      call(sheet.onPick, "weeks");
      assert.deepEqual(page.overview.view().period, {
        kind: "rolling",
        days: 84,
      });
    }
    // Picking the period already marked chooses it for good.
    const { page, sheet } = await said(coming);
    call(sheet.onPick, "days");
    assert.deepEqual(page.overview.view().period, {
      kind: "rolling",
      days: 30,
    });
    assert.deepEqual(
      (await said({ kind: "fixed", from: "2026-12-20", to: "2027-01-05" }))
        .words,
      ["20 Dec 2026 to 5 Jan 2027", "Choose dates"],
    );
    // Once the site's day is in them, the saved dates are the ones shown.
    assert.deepEqual(
      (await said({ kind: "fixed", from: "2026-12-22", to: "2027-01-05" }))
        .words,
      ["22 Dec 2026 to 5 Jan 2027", "Choose dates"],
    );
  });

  it("narrows only the records from a bar and a trend date", async () => {
    const page = screen({ live, past: known([order("1"), order("2")]) });
    await page.show();
    const bar = named(await page.show(), "PriorityRow").find(
      (row) => (row.pair as model.PriorityPair).priority === 2,
    );
    call(bar?.onToggle);
    assert.deepEqual(rowTitles(await page.show()), ["Job 2", "Job 3"]);

    call(named(await page.show(), "TrendChart")[0]?.onPick, 0);
    const then = named(await page.show(), "TextAction").find(
      (action) => action.label === "Show those still open",
    );
    call(then?.onPress);
    const both = await page.show();
    assert.deepEqual(rowTitles(both), ["Job 2"]);
    assert.equal(measure(both, "Open backlog")?.value, "3");
    call(named(both, "InfoRow").find((r) => r.label === "Job 2")?.onPress);
    assert.deepEqual(page.opened, ["2"]);
  });

  it("follows the saved arrangement", async () => {
    const page = screen({ live });
    page.overview.arrange(
      model.toggleSection(model.openingArrangement, "trend"),
    );
    assert.equal(named(await page.show(), "TrendChart").length, 0);
  });

  it("gives each measure a full row at large text", async () => {
    const drawn = await screen({ live, fontScale: 2.5 }).show();
    const cells = drawn.parts.filter(
      (part) => typeof part.type === "function" && part.type.name === "Measure",
    );
    assert.equal(cells.length, 3);
    for (const { node } of cells)
      assert.ok(node.getComputedLayout().width > 300);
  });

  it("reads the trend once an earlier Backlog refusal lifts", async () => {
    let reply: Answer<session.Backlog, BacklogError> = {
      kind: "refused",
      error: { error: "not_found" },
    };
    const page = screen({ live, read: () => reply });
    await page.store.load();
    assert.equal(page.store.read().status, "gone");
    reply = ok(live);
    await page.show();
    const drawn = await page.show();
    assert.equal(measure(drawn, "Open backlog")?.note, "Up from 1");
  });

  it("says how long work has been open, when Hum knows", async () => {
    const drawn = await screen({
      live: backlog([
        order("1", { opened_at: "2026-12-12T03:00:00.000Z" }),
        order("2", { opened_at: new Date(NOW).toISOString() }),
        order("3", { opened_at: null }),
        order("4"),
      ]),
    }).show();
    const facts = named(drawn, "InfoRow")
      .filter((row) => row.spoken !== undefined)
      .map((row) => String(row.detail).split(" · ")[1]);
    assert.deepEqual(facts, ["Open 11 days", "Opened today", "P2", "P2"]);
  });

  it("reads all 24 dates in one request, which stops under another page", async () => {
    const asked: { url: string; instants: string[] }[] = [];
    let stopped = 0;
    const api = overviewApi("https://hum.example.test", "token", "s1", {
      fetch: (url, init) => {
        const { instants } = JSON.parse(String(init.body)) as {
          instants: string[];
        };
        asked.push({ url, instants });
        if (asked.length > 1)
          return Promise.resolve(
            new Response(
              JSON.stringify({
                readings: instants.map((as_of) => ({
                  ...backlog([order("1")]),
                  as_of,
                })),
              }),
            ),
          );
        return new Promise((_, fail) => {
          init.signal?.addEventListener("abort", () => {
            stopped += 1;
            fail(new Error("aborted"));
          });
        });
      },
    });
    const overview = stores.overviewStore({
      api,
      saved: { get: () => null, set: () => {} },
      now: () => NOW,
      onLost: () => assert.fail("no session ends here"),
    });
    const page = screen({ live, overview });
    await page.show();
    const waiting = await page.show();
    assert.equal(measure(waiting, "Open backlog")?.note, "Loading");
    const period = periodOf(month);
    const request = {
      url: "https://hum.example.test/api/sites/s1/backlog/history",
      instants: model.readingsFor(period),
    };
    assert.deepEqual(asked, [request]);

    await page.show({ covered: true });
    assert.equal(stopped, 1);
    assert.equal(asked.length, 1);

    await page.show({ covered: false });
    const drawn = await page.show();
    assert.deepEqual(asked, [request, request]);
    assert.equal(measure(drawn, "Open backlog")?.note, "Up from 1");
  });

  it("shares a watched export by itself, once the page is on top", async () => {
    const { store: exporter, start, shared } = exporterWith();
    const page = screen({ live, exporter });
    await page.show();
    const done = start();
    await page.show({ covered: true });
    await done;
    await page.show();
    assert.deepEqual(shared, []);
    await page.show({ covered: false });
    assert.equal(shared.length, 1);
    assert.equal(exporter.state().kind, "idle");
  });

  it("offers the file of an export that ended on another tab", async () => {
    const { store: exporter, start, shared } = exporterWith();
    await start();
    const page = screen({ live, exporter });
    await page.show();
    const share = named(await page.show(), "TextAction").find(
      (action) => action.label === "Share CSV",
    );
    assert.deepEqual(shared, []);
    call(share?.onPress);
    await settle();
    assert.equal(shared.length, 1);
  });

  it("leaves PMs out when Hum refuses them, and server actions out offline", async () => {
    const page = screen({
      live,
      compliance: {
        summary: () => ({ saved: null, status: "gone" }),
        loadSummary: async () => "gone",
      },
    });
    await page.show();
    const drawn = await page.show();
    const actions = (from: Drawn) =>
      named(from, "ActionButton").map((action) => action.label);
    assert.equal(named(drawn, "Measure").length, 3);
    assert.ok(!named(drawn, "Segments").some((s) => s.label === "Records"));
    assert.deepEqual(actions(drawn), ["Views", "Export CSV", "Edit report"]);
    assert.deepEqual(actions(await page.show({ online: false })), [
      "Edit report",
    ]);
  });

  const openSheet = async (page: ReturnType<typeof screen>, label: string) => {
    await page.show();
    const action = named(await page.show(), "ActionButton").find(
      (each) => each.label === label,
    );
    call(action?.onPress);
    return { drawn: await page.show(), press: action?.onPress };
  };

  it("closes the export sheet offline, and a late choice sends nothing", async () => {
    const { store: exporter, calls } = exporterWith();
    const page = screen({ live, exporter });
    const { drawn } = await openSheet(page, "Export CSV");
    const pick = named(drawn, "OptionSheet")[0]?.onPick;
    const offline = await page.show({ online: false });
    assert.equal(named(offline, "OptionSheet").length, 0);
    call(pick, "summary_csv");
    await settle();
    assert.deepEqual(calls, []);
    assert.equal(exporter.state().kind, "idle");

    const back = await page.show({ online: true });
    assert.equal(named(back, "OptionSheet").length, 0);
    const again = await openSheet(page, "Export CSV");
    call(named(again.drawn, "OptionSheet")[0]?.onPick, "summary_csv");
    await settle();
    assert.equal(calls[0], "start");
  });

  it("closes Views offline, and a late press opens no sheet on reconnect", async () => {
    const page = screen({ live });
    const { drawn, press } = await openSheet(page, "Views");
    const exportPress = named(drawn, "ActionButton").find(
      (each) => each.label === "Export CSV",
    )?.onPress;
    assert.equal(named(drawn, "ViewsSheet").length, 1);
    const offline = await page.show({ online: false });
    assert.equal(named(offline, "ViewsSheet").length, 0);
    for (const late of [press, exportPress]) {
      call(late);
      await page.show();
      const back = await page.show({ online: true });
      assert.equal(named(back, "ViewsSheet").length, 0);
      assert.equal(named(back, "OptionSheet").length, 0);
      await page.show({ online: false });
    }
  });

  it("offers custom reports beside saved views, and closes Views to open one", async () => {
    const page = screen({ live });
    await page.show({
      library: {},
      pins: noPins,
      onOpenReport: (report) => page.opened.push(report),
    });
    const { drawn } = await openSheet(page, "Views");
    const [sheet] = named(drawn, "ViewsSheet");
    assert.equal(sheet?.pins, noPins);
    const library = sheet?.library as { props: Record<string, unknown> };
    call(library.props.onOpen, "report-1");
    assert.deepEqual(page.opened, ["report-1"]);
    assert.equal(named(await page.show(), "ViewsSheet").length, 0);
  });

  it("sends no export once Hum refuses Backlog under the open sheet", async () => {
    let reply: Answer<session.Backlog, BacklogError> = ok(live);
    const { store: exporter, calls } = exporterWith();
    const page = screen({ live, exporter, read: () => reply });
    const { drawn } = await openSheet(page, "Export CSV");
    const pick = named(drawn, "OptionSheet")[0]?.onPick;
    reply = { kind: "refused", error: { error: "not_found" } };
    await page.store.load(true);
    call(pick, "summary_csv");
    const refused = await page.show();
    assert.equal(named(refused, "OptionSheet").length, 0);
    call(pick, "detail_csv");
    await settle();
    assert.deepEqual(calls, []);
  });

  it("leaves PMs out of a late choice once Hum refuses them", async () => {
    let status: "loading" | "gone" = "loading";
    const measures: string[][] = [];
    const { store: exporter } = exporterWith({
      start: async ({ source }) => {
        assert.ok(source.kind === "definition");
        measures.push(
          session
            .parseReportDefinition(source.definition)
            .charts.map((chart) => chart.measure),
        );
        return ok(run("failed"));
      },
    });
    const page = screen({
      live,
      exporter,
      compliance: {
        summary: () => ({ saved: null, status }),
        loadSummary: async () => status,
      },
    });
    const { drawn } = await openSheet(page, "Export CSV");
    const pick = named(drawn, "OptionSheet")[0]?.onPick;
    status = "gone";
    await page.show();
    call(pick, "summary_csv");
    await settle();
    assert.deepEqual(measures, [["backlog_count", "backlog_hours"]]);
  });

  const savedView = (id: string, name: string): session.SavedBacklogView => ({
    id,
    revision: 1,
    name,
    settings: session.backlogViewSettings(session.openingBacklogView),
  });
  type Menu = { onPress: () => void };
  const noPins: ViewsSheetProps["pins"] = {
    list: async () => ok([]),
    reportPins: async () => ok([]),
    add: async () => assert.fail("nothing is pinned here"),
    remove: async () => assert.fail("nothing is unpinned here"),
  };
  const viewsSheet = (
    api: BacklogViewsApi,
    more: Partial<ViewsSheetProps> = {},
  ) => {
    const confirms: (() => void)[] = [];
    const asked: string[] = [];
    const m = mount(world, "reports/ViewsSheet.tsx", "ViewsSheet", {
      ...session,
      ...copy,
      ...views,
      t,
      readStatus,
      newDeviceId: ids(),
      Alert: {
        alert: (
          _title: string,
          body: string,
          buttons: { style: string; onPress?: () => void }[],
        ) => {
          asked.push(body);
          const confirm = buttons.find((b) => b.style === "destructive");
          if (confirm?.onPress) confirms.push(confirm.onPress);
        },
      },
      ...Object.fromEntries(
        [
          "Field",
          "FieldGroup",
          "FormSheet",
          "InfoRow",
          "LoadFailed",
          "Note",
          "OptionSheet",
          "Section",
          "SkeletonRows",
          "ActionButton",
        ].map((name) => [name, stub(name)]),
      ),
    });
    const props: ViewsSheetProps = {
      api,
      pmViews: null,
      pins: noPins,
      view: session.openingBacklogView,
      onOpen: () => {},
      onOpenCompliance: () => {},
      onHomeChanged: () => {},
      onClose: () => {},
      onLost: () => {},
      ...more,
    };
    const draw = () => {
      const drawn = m.show(() => ({ ...props })).at(-1);
      assert.ok(drawn);
      return drawn;
    };
    const row = (label: string) =>
      named(draw(), "InfoRow").find((r) => r.label === label) as
        | { detail?: string; onPress: () => void; menu: Menu }
        | undefined;
    /** Opens a row's actions and picks one. */
    const pick = async (label: string, option: string) => {
      const found = row(label);
      assert.ok(found, label);
      found.menu.onPress();
      call(named(draw(), "OptionSheet")[0]?.onPick, option);
      await settle();
    };
    const offered = (label: string) => {
      row(label)?.menu.onPress();
      const sheet = named(draw(), "OptionSheet")[0];
      call(sheet?.onClose);
      assert.ok(sheet);
      return (sheet.options as { id: string }[]).map(({ id }) => id);
    };
    const confirm = async () => {
      confirms.pop()?.();
      await settle();
    };
    return {
      draw,
      confirms,
      asked,
      row,
      pick,
      offered,
      confirm,
      unmount: m.unmount,
    };
  };

  it("shows a view once when its save is retried after a lost answer", async () => {
    let stored = [
      savedView(ASSET, "Line 3"),
      savedView("10000000-0000-4000-8000-000000000002", "Weekend"),
    ];
    const sent: string[] = [];
    const { draw } = viewsSheet({
      list: async () => ok(stored),
      save: async (id, { name }) => {
        sent.push(id);
        const had = stored.find((each) => each.id === id);
        if (had) return ok(had);
        const made = savedView(id, name);
        stored = [...stored, made].sort((a, b) => a.name.localeCompare(b.name));
        return sent.length === 1 ? { kind: "unreachable" } : ok(made);
      },
      remove: async () => assert.fail("nothing is deleted here"),
    });
    const labels = () => named(draw(), "InfoRow").map(({ label }) => label);
    const save = async () => {
      call(named(draw(), "ActionButton")[0]?.onPress);
      await settle();
    };
    draw();
    await settle();
    call(named(draw(), "Field")[0]?.onChangeText, "Night shift");
    await save();
    const reloaded = ["Line 3", "Night shift", "Weekend"];
    assert.deepEqual(labels(), reloaded);
    assert.equal(named(draw(), "Note").length, 1);

    await save();
    assert.equal(sent.length, 2);
    assert.equal(sent[1], sent[0]);
    assert.deepEqual(labels(), reloaded);
    assert.equal(named(draw(), "Note").length, 0);
    assert.equal(named(draw(), "Field")[0]?.value, "");

    call(named(draw(), "Field")[0]?.onChangeText, "Day shift");
    await save();
    assert.notEqual(sent[2], sent[0]);
    assert.deepEqual(labels(), [...reloaded, "Day shift"]);
  });

  it("sends no saved view change confirmed after Views closes", async () => {
    const calls: string[] = [];
    const saved = savedView(ASSET, "Line 3");
    const { draw, confirms, pick, unmount } = viewsSheet({
      list: async () => {
        calls.push("list");
        return ok([saved]);
      },
      save: async () => {
        calls.push("save");
        return ok(saved);
      },
      remove: async () => {
        calls.push("remove");
        return ok(undefined);
      },
    });
    draw();
    await settle();
    call(named(draw(), "Field")[0]?.onChangeText, "Night shift");
    const drawn = draw();
    const save = named(drawn, "ActionButton")[0]?.onPress;
    await pick("Line 3", "delete");
    assert.equal(confirms.length, 1);
    unmount();
    confirms[0]?.();
    call(save);
    await settle();
    assert.deepEqual(calls, ["list"]);
  });

  const PM_VIEW = "10000000-0000-4000-8000-000000000003";
  const pmSaved: session.SavedPmComplianceView = {
    id: PM_VIEW,
    revision: 1,
    name: "Day crew",
    settings: {
      range: { kind: "days", days: 90 },
      filters: {
        ...session.openingPmComplianceView.filters,
        crew: "10000000-0000-4000-8000-000000000004",
      },
      presentation: "headline",
    },
  };
  /** Hum as it holds one person's views and pins. */
  function hum(
    pinned: session.HomePin[] = [],
    charts: session.HomeReportPin[] = [],
  ) {
    const kept = {
      backlog: [savedView(ASSET, "Line 3")],
      pms: [pmSaved],
      pins: pinned,
      charts,
    };
    const added: [string, session.AddHomePin][] = [];
    const events: string[] = [];
    let lose = 0;
    const api: BacklogViewsApi = {
      list: async () => ok(kept.backlog),
      save: async () => assert.fail("nothing is saved here"),
      remove: async (id) => {
        kept.backlog = kept.backlog.filter((view) => view.id !== id);
        kept.pins = kept.pins.map((pin) =>
          pin.view_id === id && pin.link === "linked"
            ? {
                id: pin.id,
                kind: pin.kind,
                view_id: id,
                link: "linked",
                state: "source_removed",
              }
            : pin,
        );
        events.push("view removed");
        return ok(undefined);
      },
    };
    const more = {
      pmViews: {
        list: async () => ok(kept.pms),
        save: async () => assert.fail("nothing is saved here"),
        remove: async () => assert.fail("no PM view is deleted here"),
      },
      pins: {
        list: async () => ok(kept.pins),
        reportPins: async () => ok(kept.charts),
        add: async (id: string, pin: session.AddHomePin) => {
          added.push([id, pin]);
          const had = kept.pins.find((each) => each.id === id);
          const made = had ?? pinOf(id, pin.kind, pin.link);
          if (!had) kept.pins = [...kept.pins, made];
          if (lose > 0) {
            lose -= 1;
            return { kind: "unreachable" as const };
          }
          return ok(made);
        },
        remove: async (id: string) => {
          kept.pins = kept.pins.filter((pin) => pin.id !== id);
          kept.charts = kept.charts.filter((pin) => pin.id !== id);
          events.push("pin removed");
          return ok(undefined);
        },
      },
      onHomeChanged: () => events.push("home"),
      onOpen: () => events.push("backlog opened"),
      onOpenCompliance: (settings: session.PmComplianceViewSettings) => {
        assert.deepEqual(settings, pmSaved.settings);
        events.push("pms opened");
      },
      onClose: () => events.push("closed"),
    } satisfies Partial<ViewsSheetProps>;
    return {
      api,
      more,
      kept,
      added,
      events,
      loseNext: () => {
        lose = 1;
      },
    };
  }
  const pinOf = (
    id: string,
    kind: session.HomePinKind,
    link: session.HomePinLink,
  ): session.HomePin => {
    const placed = { id, link, state: "available" } as const;
    if (kind === "backlog") {
      const { name, settings } = savedView(ASSET, "Line 3");
      return { ...placed, kind, view_id: ASSET, name, settings };
    }
    const { name, settings } = pmSaved;
    return { ...placed, kind, view_id: PM_VIEW, name, settings };
  };

  it("reopens a saved Backlog or PM compliance view and closes", async () => {
    const { api, more, events } = hum();
    const { draw, row } = viewsSheet(api, more);
    draw();
    await settle();
    assert.equal(row("Day crew")?.detail, "Last 90 days · 1 filter");
    row("Line 3")?.onPress();
    row("Day crew")?.onPress();
    assert.deepEqual(events, [
      "backlog opened",
      "closed",
      "pms opened",
      "closed",
    ]);
  });

  it("lists custom reports above the saved Backlog and PM compliance views", async () => {
    const { api, more } = hum([pinOf("pin-1", "backlog", "copy")]);
    const { draw } = viewsSheet(api, {
      ...more,
      library: h(stub("InfoRow"), {
        label: "Sample report",
      }) as unknown as ViewsSheetProps["library"],
    });
    draw();
    await settle();
    const drawn = draw();
    assert.equal(named(drawn, "FormSheet")[0]?.title, "Views and reports");
    assert.deepEqual(
      named(drawn, "InfoRow").map(({ label }) => label),
      ["Sample report", "Line 3", "Day crew", "Line 3"],
    );
  });

  it("pins a view linked or as a copy, and refreshes Home", async () => {
    const { api, more, added, events } = hum();
    const { draw, row, pick, offered } = viewsSheet(api, more);
    draw();
    await settle();
    await pick("Day crew", "pin");
    assert.equal(row("Day crew")?.detail, "Last 90 days · 1 filter · On Home");
    assert.deepEqual(offered("Day crew"), ["unpin", "copy", "delete"]);
    await pick("Line 3", "copy");
    assert.deepEqual(offered("Line 3"), ["pin", "copy", "delete"]);
    assert.deepEqual(
      added.map(([, pin]) => pin),
      [
        { kind: "pm_compliance", view_id: PM_VIEW, link: "linked" },
        { kind: "backlog", view_id: ASSET, link: "copy" },
      ],
    );
    assert.deepEqual(events, ["home", "home"]);
  });

  it("adds one copy when its lost answer is tried again, and a second after", async () => {
    const { api, more, kept, added, loseNext } = hum();
    const { draw, pick } = viewsSheet(api, more);
    draw();
    await settle();
    loseNext();
    await pick("Line 3", "copy");
    assert.equal(named(draw(), "Note")[0]?.tone, "redline");
    await pick("Line 3", "copy");
    assert.equal(added[1]?.[0], added[0]?.[0]);
    assert.equal(kept.pins.length, 1);
    await pick("Line 3", "copy");
    assert.notEqual(added[2]?.[0], added[0]?.[0]);
    assert.equal(kept.pins.length, 2);
  });

  it("takes a pin off Home only once confirmed, and keeps its view", async () => {
    const { api, more, kept, events } = hum([
      pinOf("pin-1", "backlog", "linked"),
    ]);
    const { draw, row, pick, confirm } = viewsSheet(api, more);
    draw();
    await settle();
    await pick("Line 3", "unpin");
    assert.deepEqual(events, []);
    await confirm();
    assert.deepEqual(events, ["pin removed", "home"]);
    assert.equal(kept.backlog.length, 1);
    assert.equal(row("Line 3")?.detail, undefined);
  });

  const CHART_ID = "10000000-0000-4000-8000-000000000005";
  const chartPin: session.HomeReportPin = {
    id: "chart-pin-1",
    report_id: "10000000-0000-4000-8000-000000000006",
    chart_id: CHART_ID,
    state: "available",
    report_name: "Sample weekly report",
    chart: {
      ...session.newReportChart(CHART_ID, "backlog_count"),
      title: "Open work by line",
    },
    filters: {},
  };

  it("takes a report chart off Home once confirmed, and keeps every view", async () => {
    const { api, more, kept, events } = hum(
      [pinOf("pin-1", "backlog", "copy")],
      [chartPin],
    );
    const { draw, row, pick, confirm, asked } = viewsSheet(api, more);
    draw();
    await settle();
    assert.equal(
      row("Open work by line")?.detail,
      "Chart from Sample weekly report",
    );
    await pick("Open work by line", "unpin");
    assert.match(String(asked[0]), /report and your saved views stay/);
    assert.deepEqual(events, []);
    await confirm();
    assert.deepEqual(events, ["pin removed", "home"]);
    assert.equal(row("Open work by line"), undefined);
    assert.deepEqual(
      [kept.charts, kept.pins, kept.backlog, kept.pms].map(
        ({ length }) => length,
      ),
      [0, 1, 1, 1],
    );
  });

  it("removes a chart the person can no longer open, without naming its report", async () => {
    const { id, report_id, chart_id } = chartPin;
    const { api, more, kept } = hum(
      [],
      [{ id, report_id, chart_id, state: "unavailable" }],
    );
    const { draw, pick, confirm } = viewsSheet(api, more);
    draw();
    await settle();
    await pick("Unavailable chart", "unpin");
    await confirm();
    assert.deepEqual(kept.charts, []);
  });

  it("keeps a chart pin listed when its removal isn't confirmed", async () => {
    const { api, more, events } = hum([], [chartPin]);
    const { draw, row, pick, confirm } = viewsSheet(api, {
      ...more,
      pins: { ...more.pins, remove: async () => ({ kind: "unreachable" }) },
    });
    draw();
    await settle();
    await pick("Open work by line", "unpin");
    await confirm();
    assert.ok(row("Open work by line"));
    assert.equal(named(draw(), "Note")[0]?.tone, "redline");
    assert.deepEqual(events, ["home"]);
  });

  it("lists view pins while chart pins don't load, and offers another try", async () => {
    const { api, more } = hum([pinOf("pin-1", "backlog", "copy")]);
    const { draw, row } = viewsSheet(api, {
      ...more,
      pins: { ...more.pins, reportPins: async () => ({ kind: "unreachable" }) },
    });
    draw();
    await settle();
    assert.equal(
      named(draw(), "InfoRow").filter(({ label }) => label === "Line 3").length,
      2,
    );
    assert.equal(row("Your Home pins didn’t load")?.detail, "Try again");
  });

  it("warns that a linked pin loses its numbers, then lets the leftover pins go", async () => {
    const { api, more, kept, events } = hum([
      pinOf("pin-1", "backlog", "linked"),
      pinOf("pin-2", "backlog", "copy"),
    ]);
    const { draw, asked, row, pick, confirm } = viewsSheet(api, more);
    draw();
    await settle();
    await pick("Line 3", "delete");
    assert.match(String(asked[0]), /linked pin on Home stops showing numbers/);
    await confirm();
    assert.deepEqual(events, ["view removed", "home"]);
    assert.match(String(row("Line 3")?.detail), /Copy$/);
    await pick("Deleted view", "unpin");
    await confirm();
    await pick("Line 3", "unpin");
    await confirm();
    assert.deepEqual(kept.pins, []);
  });

  it("drops views and pins that Hum now refuses", async () => {
    const { api, more } = hum([pinOf("pin-1", "pm_compliance", "linked")]);
    let refused = false;
    const gone = { kind: "refused", error: { error: "not_found" } } as const;
    const { draw, pick } = viewsSheet(
      { ...api, list: async () => (refused ? gone : api.list()) },
      {
        ...more,
        pmViews: {
          ...more.pmViews,
          list: async () => (refused ? gone : more.pmViews.list()),
        },
        pins: {
          ...more.pins,
          list: async () => (refused ? gone : more.pins.list()),
          add: async () => gone,
        },
      },
    );
    draw();
    await settle();
    refused = true;
    await pick("Line 3", "copy");
    const drawn = draw();
    assert.equal(named(drawn, "InfoRow").length, 0);
    assert.equal(named(drawn, "OptionSheet").length, 0);
    assert.equal(named(drawn, "LoadFailed").length, 1);
  });

  it("keeps views usable while pins don't load, without offering to pin", async () => {
    const { api, more } = hum();
    const { draw, row, offered } = viewsSheet(api, {
      ...more,
      pins: { ...more.pins, list: async () => ({ kind: "unreachable" }) },
    });
    draw();
    await settle();
    assert.deepEqual(offered("Line 3"), ["delete"]);
    assert.equal(row("Your Home pins didn’t load")?.detail, "Try again");
  });

  it("refreshes Home for a pin whose answer comes after Views closes", async () => {
    const { api, more, events } = hum();
    let answer = () => {};
    const waits = new Promise<void>((done) => {
      answer = done;
    });
    const { draw, pick, unmount } = viewsSheet(api, {
      ...more,
      pins: {
        ...more.pins,
        add: async (id, pin) => {
          await waits;
          return more.pins.add(id, pin);
        },
      },
    });
    draw();
    await settle();
    await pick("Line 3", "pin");
    unmount();
    answer();
    await settle();
    assert.deepEqual(events, ["home"]);
  });

  it("clears the report when Hum refuses a reading", async () => {
    const page = screen({
      live,
      past: { kind: "refused", error: { error: "not_found" } },
    });
    // The earlier readings wait for the live one, so their refusal comes after it.
    await page.show();
    const drawn = await page.show();
    assert.equal(named(drawn, "Measure").length, 0);
    assert.equal(
      named(drawn, "Note")[0]?.title,
      "You can’t see Backlog at this site",
    );
  });
});

/** The earlier days a summary asks to compare with. */
const comparedIn = (period: ReportPeriod) => {
  const { previous } = periodOf(period).dates;
  assert.ok(previous);
  return `compare_from=${previous.from}&compare_to=${previous.to}`;
};

const pmCycle = (
  n: number,
  over: Partial<session.PmComplianceCycle> = {},
): session.PmComplianceCycle => ({
  pm: {
    id: `pm-${n}`,
    number: `PM-${n}`,
    name: `Service ${n}`,
    kind: "asset",
    mode: "fixed",
  },
  asset: {
    id: ASSET,
    name: "Filler",
    code: null,
    location: { id: "loc-1", name: "Line 3" },
  },
  crew: null,
  cycle: n,
  due_on: "2026-12-10",
  due_reading: null,
  on: "2026-12-10",
  outcome: "on_time",
  still_open: false,
  work_order: null,
  done_on: "2026-12-10",
  window_closed_on: null,
  days_after_window: null,
  reason: null,
  by: null,
  at: null,
  ...over,
});

/** Answers the summary and the cycles from one set, as Hum does. */
function pmSite(all: session.PmComplianceCycle[]) {
  const asked: string[] = [];
  const definition = { metric: "Metric words.", target: null, route: "Route." };
  const answered = (range: session.PmComplianceRange) => {
    assert.ok(range.kind === "dates");
    const { from, to } = range;
    return { range: { from, to, today: to }, definition };
  };
  const kept = (query: string) => {
    const only = new URLSearchParams(query);
    const matches = (field: string, id: string | undefined) =>
      !only.has(field) || only.get(field) === id;
    return all.filter(
      ({ asset }) =>
        matches("asset", asset.id) && matches("location", asset.location?.id),
    );
  };
  const api: ComplianceApi = {
    summary: async (range, filters) => {
      const query = session.pmComplianceSummaryQuery(range, filters);
      asked.push(`summary ${query}`);
      return ok({
        ...answered(range),
        site: {
          ...session.pmComplianceTotals(kept(query)),
          target: null,
          state: "no_target_set" as const,
          more_on_time_needed: null,
        },
        crews: [],
        assets: [],
        assets_with_cycles: 0,
        switched_off: { pms: 0, cycles: 0, list: [] },
      });
    },
    cycles: async (range, scope) => {
      const query = session.pmComplianceQuery(range, scope);
      asked.push(`cycles ${query}`);
      return ok({ ...answered(range), cycles: kept(query) });
    },
    recovery: () => assert.fail("the overview lists cycles, not open work"),
  };
  const files = new Map<string, string>();
  const compliance = complianceStore({
    api,
    cache: complianceCache(
      {
        get: (key) => files.get(key) ?? null,
        set: (key, value) => {
          files.set(key, value);
        },
        clear: () => files.clear(),
      },
      { server: "https://hum.example.test", personId: "p1", siteId: "s1" },
    ),
    now: () => NOW,
    onLost: () => assert.fail("no session ends here"),
  });
  return { api, asked, compliance, files };
}

describe("the overview's due PM cycles", () => {
  const live = backlog([order("1")]);
  const elsewhere = {
    id: "10000000-0000-4000-8000-000000000002",
    name: "Capper",
    code: null,
    location: { id: "loc-2", name: "Line 4" },
  };
  const all = [
    pmCycle(1),
    pmCycle(2, { outcome: "late", done_on: null, still_open: true }),
    pmCycle(3, { asset: elsewhere }),
    pmCycle(4, { outcome: "paused", done_on: null }),
  ];
  const services = (drawn: Drawn) =>
    named(drawn, "InfoRow")
      .map(({ label }) => String(label))
      .filter((label) => label.startsWith("Service"));
  const labels = (drawn: Drawn) =>
    named(drawn, "InfoRow").map(({ label }) => label);
  const open = async (site: ReturnType<typeof pmSite>) => {
    const page = screen({ live, compliance: site.compliance });
    page.overview.show({ tab: "pms" });
    await page.show();
    return { page, drawn: await page.show() };
  };
  const filter = (
    page: ReturnType<typeof screen>,
    over: Partial<session.BacklogFilters>,
  ) =>
    page.store.show({
      ...session.openingBacklogView,
      filters: { ...noFilters, ...over },
    });

  it("lists exactly the cycles the PM measure counts, under the same filters", async () => {
    const site = pmSite(all);
    const { page, drawn } = await open(site);
    assert.deepEqual(services(drawn), ["Service 1", "Service 2", "Service 3"]);
    assert.ok(labels(drawn).includes("3 cycles"));
    assert.equal(measure(drawn, "PM compliance")?.note, "2 of 3 on time");

    const { from, to } = periodOf(month);
    const dates = `from=${from}&to=${to}`;
    assert.deepEqual([...new Set(site.asked)].sort(), [
      `cycles ${dates}`,
      `summary ${dates}&${comparedIn(month)}`,
    ]);

    for (const [filters, rows, note] of [
      [{ asset: ASSET }, ["Service 1", "Service 2"], "1 of 2 on time"],
      [{ location: "loc-2" }, ["Service 3"], "1 of 1 on time"],
      [
        { asset: ASSET, location: "loc-1" },
        ["Service 1", "Service 2"],
        "1 of 2 on time",
      ],
    ] as const) {
      filter(page, filters);
      await page.show();
      const next = await page.show();
      assert.deepEqual(services(next), rows);
      assert.equal(measure(next, "PM compliance")?.note, note);
    }
  });

  it("asks again for another period", async () => {
    const site = pmSite(all);
    const { page } = await open(site);
    page.overview.show({ period: weeks12 });
    await page.show();
    const { from, to } = periodOf(weeks12);
    assert.ok(
      site.asked.includes(
        `summary from=${from}&to=${to}&${comparedIn(weeks12)}`,
      ),
    );
    assert.ok(site.asked.includes(`cycles from=${from}&to=${to}`));
  });

  it("says nothing was due when an asset is at another location", async () => {
    const { page } = await open(pmSite(all));
    filter(page, { asset: ASSET, location: "loc-2" });
    await page.show();
    const drawn = await page.show();
    assert.deepEqual(services(drawn), []);
    assert.ok(labels(drawn).includes(complianceText.complianceCopy.nothingDue));
    assert.equal(named(drawn, "LoadFailed").length, 0);
  });

  it("shows no list that disagrees with the measure, until a retry agrees", async () => {
    const site = pmSite(all);
    const { cycles } = site.api;
    site.api.cycles = async (range, scope) => {
      const answer = await cycles(range, scope);
      return answer.kind === "ok"
        ? ok({ ...answer.value, cycles: answer.value.cycles.slice(1) })
        : answer;
    };
    const { page, drawn } = await open(site);
    assert.deepEqual(services(drawn), []);
    const [failed] = named(drawn, "LoadFailed");
    assert.equal(failed?.title, complianceText.complianceCopy.cyclesFailed);

    site.api.cycles = cycles;
    call(failed?.onRetry);
    await page.show();
    const again = await page.show();
    assert.equal(named(again, "LoadFailed").length, 0);
    assert.equal(services(again).length, 3);
  });

  it("drops the rows, the measure and the saved copies once Hum refuses the cycles", async () => {
    const site = pmSite(all);
    const { page, drawn } = await open(site);
    assert.equal(services(drawn).length, 3);
    site.api.cycles = async () => ({
      kind: "refused",
      error: { error: "role_refused" },
    });
    await page.show({ covered: true });
    await page.show({ covered: false });
    const refused = await page.show();
    assert.deepEqual(services(refused), []);
    assert.equal(measure(refused, "PM compliance"), undefined);
    assert.ok(!named(refused, "Segments").some((s) => s.label === "Records"));
    assert.equal(site.files.size, 0);
  });

  it("withholds the last rows while Hum checks again, until it answers", async () => {
    const site = pmSite(all);
    const { page, drawn } = await open(site);
    assert.equal(services(drawn).length, 3);
    const { cycles } = site.api;
    const held: (() => void)[] = [];
    let refuse = false;
    site.api.cycles = async (range, scope) => {
      await new Promise<void>((done) => held.push(done));
      return refuse
        ? { kind: "refused", error: { error: "role_refused" } }
        : cycles(range, scope);
    };
    const checking = async () => {
      await page.show({ covered: true });
      await page.show({ covered: false });
      const waiting = await page.show();
      assert.deepEqual(services(waiting), []);
      assert.equal(named(waiting, "SkeletonRows").length, 1);
      assert.equal(named(waiting, "LoadFailed").length, 0);
    };

    await checking();
    assert.equal(services(await page.show({ online: false })).length, 3);
    assert.deepEqual(services(await page.show({ online: true })), []);
    held.shift()?.();
    await page.show();
    assert.equal(services(await page.show()).length, 3);

    refuse = true;
    await checking();
    held.shift()?.();
    await page.show();
    assert.deepEqual(services(await page.show()), []);
    assert.deepEqual(services(await page.show({ online: false })), []);
    assert.equal(site.files.size, 0);
  });

  it("withholds a filter's saved rows when it is chosen again, until Hum answers", async () => {
    const site = pmSite(all);
    const { page } = await open(site);
    filter(page, { asset: ASSET });
    await page.show();
    assert.equal(services(await page.show()).length, 2);
    const { cycles } = site.api;
    let answer = () => {};
    const waits = new Promise<void>((done) => {
      answer = done;
    });
    site.api.cycles = async (range, scope) => {
      await waits;
      return cycles(range, scope);
    };
    filter(page, {});
    assert.deepEqual(services(await page.show()), []);
    answer();
    await page.show();
    assert.equal(services(await page.show()).length, 3);
  });

  it("keeps the last rows after a failed refresh, and says it failed", async () => {
    const site = pmSite(all);
    const { page } = await open(site);
    site.api.cycles = async () => ({ kind: "unreachable" });
    await page.show({ covered: true });
    await page.show({ covered: false });
    const drawn = await page.show();
    assert.equal(services(drawn).length, 3);
    assert.equal(named(drawn, "LoadFailed").length, 1);
  });

  it("dates the saved rows offline, and never lists them under a filter it has no copy for", async () => {
    const { page } = await open(pmSite(all));
    const offline = await page.show({ online: false });
    assert.equal(services(offline).length, 3);
    assert.ok(
      named(offline, "OfflineLines").every(({ savedAt }) => savedAt === NOW),
    );
    filter(page, { asset: ASSET });
    const drawn = await page.show();
    assert.deepEqual(services(drawn), []);
    const [failed] = named(drawn, "LoadFailed");
    assert.equal(failed?.body, complianceText.complianceCopy.cyclesOffline);
    assert.equal(failed?.onRetry, undefined);
  });

  it("opens the cycle's PM only for someone who may read PMs", async () => {
    const { page, drawn } = await open(pmSite(all));
    const first = (from: Drawn) =>
      named(from, "InfoRow").find(({ label }) => label === "Service 1");
    assert.equal(first(drawn)?.onPress, undefined);
    assert.equal(first(drawn)?.plain, true);
    const opened: string[] = [];
    const may = await page.show({ onOpenPm: (id) => opened.push(id) });
    call(first(may)?.onPress);
    assert.deepEqual(opened, ["pm-1"]);
  });
});

describe("the overview in the signed-in app", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

  it("is the Reports tab, and rests while Backlog covers it", () => {
    const shell = source("shell/PhoneShell.tsx");
    assert.match(
      shell,
      /tab === "reports" \? \(\s*backlogView && reportsOverview \? \([\s\S]{0,200}<ReportsOverview\s/,
    );
    assert.match(
      shell,
      /covered=\{\s*backlogView\.covered \|\| backlogOpen \|\| workReportOpen\s*\}/,
    );
    assert.match(
      shell,
      /<ReportsOverview\s[\s\S]*?setPmTrailIn\(\{[\s\S]*?back: tabLabels\.reports,/,
    );
  });

  it("belongs to one person, site and access, and stops with them", () => {
    const signedIn = source("SignedIn.tsx");
    assert.match(
      signedIn,
      /const reportsOverview = useMemo\(\(\) => \{\s*if \(!siteId \|\| !backlogFor\) return null;[\s\S]*?\}, \[server, token, personId, siteId, backlogFor\]\);/,
    );
    assert.match(signedIn, /reportsOverview\?\.overview\.close\(\);/);
    assert.match(signedIn, /reportsOverview\?\.exporter\.close\(\);/);
    assert.match(signedIn, /reportsOverview=\{reportsOverview\}/);
  });

  it("opens a saved PM compliance view as saved, then forgets it", () => {
    const shell = source("shell/PhoneShell.tsx");
    assert.match(
      shell,
      /onOpenComplianceView=\{\(settings\) => \{\s*setComplianceView\(settings\);\s*setComplianceSite\(site\.id\);/,
    );
    assert.match(
      shell,
      /<PmComplianceReport[\s\S]*?opening=\{complianceView\}/,
    );
    assert.match(
      shell,
      /<PmComplianceReport[\s\S]*?api: reportsOverview\.pmViews,/,
    );
    assert.match(shell, /if \(!complianceOpen\) setComplianceView\(null\);/);
    assert.match(
      shell,
      /onHomeChanged=\{\(\) => void phoneHome\?\.layoutChanged\(\)\}/,
    );
  });
});

describe("the moment the phone's figures follow (#1731)", () => {
  const zone = "America/Chicago";
  const morning = Date.parse("2026-12-30T14:00:00.000Z");
  const evening = Date.parse("2026-12-30T23:00:00.000Z");
  it("moves with the live reading, so now and the earlier moment agree", () => {
    const at = model.overviewClock(
      new Date(evening).toISOString(),
      morning,
      morning,
      zone,
    );
    const period = model.overviewPeriod(model.openingDates, at, zone);
    assert.equal(period.earlier?.at, "2026-11-30T23:00:00.000Z");
  });

  it("holds the phone's clock within a site day before a reading", () => {
    const held = (now: number) =>
      model.overviewClock(null, morning, now, zone).getTime();
    assert.equal(held(evening), morning);
    const midnight = Date.parse("2026-12-31T06:00:00.000Z");
    assert.equal(held(midnight - 1), morning);
    assert.equal(held(midnight), midnight);
  });
});
