import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Backlog,
  isReportBacklogChart,
  newReportChart,
  type ReportDefinition,
  type ReportRun,
  type ReportRunSource,
  reportBacklogResult,
  reportEvidencePage,
  startReportPages,
} from "@hum/session";
import {
  createRunViewer,
  type OpenRun,
  type RunViewerApi,
  runDeliverable,
} from "../src/reports/viewer/run-viewer.ts";

const uuid = (n: number) =>
  `50000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = uuid(1);
const RUN = uuid(2);
const CHART = uuid(10);
const AT = "2026-12-20T10:00:00.000Z";

const chart = newReportChart(CHART, "backlog_count");
assert.ok(isReportBacklogChart(chart));
const backlog: Backlog = {
  state: "available",
  site_id: SITE,
  as_of: AT,
  definition: "Open work orders.",
  orders: [],
  limits: { count: null, hours: null },
};
let pageIds = 500;
const definition: ReportDefinition = {
  charts: [chart],
  pages: startReportPages([chart], () => uuid(pageIds++)),
};
const results = [reportBacklogResult(chart, backlog)];

const runOf = (id: string, state: ReportRun["state"] = "ready"): ReportRun => ({
  id,
  report_id: null,
  name: "Sample weekly report",
  state,
  progress: { done: state === "ready" ? 1 : 0, total: 1 },
  started_at: AT,
  finished_at: state === "running" ? null : AT,
  results: state === "ready" ? results : null,
});

const ok = <T>(value: T) => ({ ok: true, value }) as const;
const no = (error: string) => ({ ok: false, error: { error } }) as const;
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

function setUp(state: ReportRun["state"] = "ready") {
  const runs = new Map([[RUN, runOf(RUN, state)]]);
  const started: [string, ReportRunSource][] = [];
  const cancelled: string[] = [];
  const told: string[] = [];
  /** What a started run answers with, or why everything is refused now. */
  const server: { starts: ReportRun["state"]; error: string | null } = {
    starts: "ready",
    error: null,
  };
  let clock = 0;
  let ids = 100;
  const read = (id: string) => {
    const run = runs.get(id);
    return server.error || !run ? no(server.error ?? "not_found") : ok(run);
  };
  const api: RunViewerApi = {
    opened: async (_site, id) => {
      const answer = read(id);
      return answer.ok ? ok({ run: answer.value, definition }) : answer;
    },
    start: async (_site, id, source) => {
      started.push([id, source]);
      if (!server.error && !runs.has(id))
        runs.set(id, runOf(id, server.starts));
      return read(id);
    },
    run: async (_site, id) => read(id),
    cancel: async (_site, id) => {
      cancelled.push(id);
      runs.set(id, runOf(id, "cancelled"));
      return read(id);
    },
    evidence: async (_site, id, chartId, ask) => {
      const answer = read(id);
      if (!answer.ok) return answer;
      const result = answer.value.results?.find(
        (each) => each.chart.id === chartId,
      );
      return result ? ok(reportEvidencePage(result, ask)) : no("not_found");
    },
  };
  const viewer = createRunViewer({
    site: SITE,
    api,
    onSignedOut: () => told.push("signed out"),
    announce: (report) => told.push(report),
    newId: () => uuid(ids++),
    now: () => clock,
    wait: async () => {
      clock += 5000;
      await settled();
    },
  });
  const open = (): OpenRun => {
    const now = viewer.current();
    assert.ok(now.kind === "open", now.kind);
    return now;
  };
  return { viewer, open, runs, started, cancelled, told, server };
}

describe("a report opened from its notification", () => {
  it("shows the exact run without preparing another, and offers it to export", async () => {
    const { viewer, open, started } = setUp();
    await viewer.open(RUN);
    assert.deepEqual([open().run.id, open().problem], [RUN, null]);
    assert.equal(open().tab, definition.pages?.tabs[0]?.id);
    assert.deepEqual(started, []);
    assert.deepEqual(runDeliverable(viewer.current()), {
      name: "Sample weekly report",
      source: { kind: "run", run_id: RUN },
      run: open().run,
      saved: null,
    });
  });

  it("prepares a failed one again from the same run", async () => {
    const { viewer, open, started } = setUp("failed");
    await viewer.open(RUN);
    assert.equal(open().problem, "failed");
    assert.equal(runDeliverable(viewer.current())?.run, null);
    await viewer.refresh();
    assert.deepEqual(started, [[uuid(100), { kind: "run", run_id: RUN }]]);
    assert.deepEqual([open().run.id, open().problem], [uuid(100), null]);
    assert.equal(open().run.results?.length, 1);
  });

  it("says an expired one is too old, and can prepare it again", async () => {
    const { viewer, open } = setUp("expired");
    await viewer.open(RUN);
    assert.equal(open().problem, "expired");
    await viewer.refresh();
    assert.equal(open().problem, null);
  });

  it("stays on the failed one while another report is being prepared", async () => {
    const { viewer, open, server } = setUp("failed");
    await viewer.open(RUN);
    server.error = "run_active";
    await viewer.refresh();
    assert.deepEqual([open().run.id, open().problem], [RUN, "busy"]);
    assert.equal(open().running, false);
  });
});

describe("access to a run", () => {
  it("shows nothing of one the person can't open", async () => {
    const { viewer } = setUp();
    await viewer.open(uuid(9));
    assert.deepEqual(viewer.current(), { kind: "gone" });
    assert.equal(runDeliverable(viewer.current()), null);
  });

  it("keeps nothing once access ends, on return or on Try again", async () => {
    for (const again of ["recheck", "refresh"] as const) {
      const { viewer, server } = setUp();
      await viewer.open(RUN);
      await viewer.records.open({ chart: CHART, group: null });
      server.error = "not_found";
      await viewer[again]();
      assert.deepEqual(viewer.current(), { kind: "gone" }, again);
      assert.equal(viewer.records.current(), null, again);
    }
  });

  it("shows no records it already holds once access ends", async () => {
    const { viewer, server } = setUp();
    await viewer.open(RUN);
    let shown = 0;
    viewer.records.subscribe(() => {
      shown += viewer.records.current()?.pages.length ?? 0;
    });
    server.error = "not_found";
    await viewer.records.open({ chart: CHART, group: null });
    await settled();
    assert.equal(shown, 0);
    assert.equal(viewer.records.current(), null);
    assert.deepEqual(viewer.current(), { kind: "gone" });
  });

  it("shows no records while offline, then reads them on Try again", async () => {
    const { viewer, open, server } = setUp();
    await viewer.open(RUN);
    const before = open();
    server.error = "no_connection";
    await viewer.records.open({ chart: CHART, group: null });
    assert.equal(viewer.records.current()?.problem, "offline");
    assert.deepEqual(viewer.records.current()?.pages, []);
    assert.deepEqual(open(), before);
    server.error = null;
    await viewer.records.more();
    assert.equal(viewer.records.current()?.pages.length, 1);
  });

  it("comes back to the same run, page and records", async () => {
    const { viewer, open, started } = setUp();
    await viewer.open(RUN);
    const { tab } = open();
    await viewer.records.open({ chart: CHART, group: null });
    await viewer.recheck();
    assert.deepEqual([open().run.id, open().tab], [RUN, tab]);
    assert.equal(viewer.records.current()?.ask.chart, CHART);
    assert.deepEqual(started, []);
  });

  it("offers another try after a lost connection, and signs out", async () => {
    const { viewer, open, server, told } = setUp();
    server.error = "no_connection";
    await viewer.open(RUN);
    assert.deepEqual(viewer.current(), { kind: "failed", offline: true });
    server.error = null;
    await viewer.retry();
    assert.equal(open().run.id, RUN);
    server.error = "session_ended";
    await viewer.recheck();
    assert.deepEqual(told, ["signed out"]);
  });
});

describe("a role change at the same site", () => {
  it("hides the run on show, even while it is prepared again, and reads it again", async () => {
    const { viewer, open, server, cancelled, told } = setUp();
    await viewer.open(RUN);
    server.starts = "running";
    const old = viewer.refresh();
    await settled();
    assert.equal(open().running, true);
    assert.equal(open().run.results?.length, 1);

    const reading = viewer.reauthorize();
    assert.deepEqual(viewer.current(), { kind: "opening" });
    assert.equal(runDeliverable(viewer.current()), null);
    await reading;
    await old;
    assert.deepEqual([open().run.id, open().running], [RUN, false]);
    assert.deepEqual(cancelled, [uuid(100)]);
    assert.deepEqual(told, []);
  });

  it("keeps nothing of a run the new roles can't open", async () => {
    const { viewer, server } = setUp();
    await viewer.open(RUN);
    server.error = "not_found";
    await viewer.reauthorize();
    assert.deepEqual(viewer.current(), { kind: "gone" });
  });
});

describe("a run still being prepared", () => {
  it("goes on while the person is away, then tells them", async () => {
    const { viewer, open, runs, server, told } = setUp("failed");
    await viewer.open(RUN);
    server.starts = "running";
    const going = viewer.refresh();
    await settled();
    assert.equal(open().running, true);
    runs.set(uuid(100), runOf(uuid(100)));
    await going;
    assert.equal(open().running, false);
    assert.deepEqual(told, ["Sample weekly report"]);
  });

  it("cancels on the server and says so", async () => {
    const { viewer, open, cancelled } = setUp("running");
    const going = viewer.open(RUN);
    await settled();
    assert.equal(open().running, true);
    viewer.cancel();
    await going;
    assert.deepEqual(cancelled, [RUN]);
    assert.deepEqual([open().running, open().problem], [false, "cancelled"]);
  });
});
