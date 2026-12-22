import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  filterBacklog,
  measureBacklogBy,
  openingBacklogView,
  openingPmComplianceView,
  parseStartReportRun,
  type ReportDeliveries,
  type ReportEvidencePage,
  type ReportExport,
  type ReportExportEntry,
  type ReportHandoverDecision,
  type ReportRun,
  type ReportRunSource,
  type ReportSchedule,
  type ReportSchedulePreview,
  type SavedReportHandover,
  type SaveReportHandover,
  type StartReportExport,
} from "@hum/session";
import { observeWrites, writeSignal } from "../src/api-call.ts";
import {
  createDeliverySession,
  type DeliveryAsk,
  type ExportApi,
} from "../src/reports/delivery/delivery-session.ts";
import type { RunApi } from "../src/reports/delivery/follow.ts";
import { createHandoverRecords } from "../src/reports/delivery/handover-records.ts";
import {
  createHandoverSession,
  type HandoverApi,
  type HandoverLeft,
} from "../src/reports/delivery/handover-session.ts";
import { createReportScheduleApi } from "../src/reports/delivery/report-schedule-api.ts";
import {
  canSaveSchedule,
  createScheduleSession,
  newScheduleForm,
  readScheduleForm,
  type ScheduleLeft,
} from "../src/reports/delivery/schedule-session.ts";
import {
  backlogScreenReport,
  complianceReport,
} from "../src/reports/delivery/standard-report.ts";

const id = (n: number) =>
  `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = id(1);
const REPORT = id(2);
const CHART = id(3);
const AT = "2026-12-22T08:00:00.000Z";
const source: ReportRunSource = {
  kind: "report",
  report_id: REPORT,
  view_id: null,
};

const ok = <T>(value: T) => ({ ok: true as const, value });
const no = (error: string) => ({ ok: false as const, error: { error } });
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));
const forever = () => new Promise<void>(() => {});
const ids = () => {
  let last = 100;
  return () => {
    last += 1;
    return id(last);
  };
};

const run = (over: Partial<ReportRun> = {}): ReportRun => ({
  id: id(10),
  report_id: REPORT,
  name: "Sample report",
  state: "ready",
  progress: { done: 1, total: 1 },
  started_at: AT,
  finished_at: AT,
  results: [{ chart: { id: CHART } }] as unknown as ReportRun["results"],
  ...over,
});
const running = (name: string, done = 0) =>
  run({
    id: name,
    state: "running",
    progress: { done, total: 4 },
    finished_at: null,
    results: null,
  });
const file = (
  asked: Pick<ReportExport, "id" | "format" | "handoff">,
  runId: string,
  state: ReportExport["state"] = "ready",
): ReportExport => ({
  id: asked.id,
  format: asked.format,
  handoff: asked.handoff,
  run_id: runId,
  state,
  record_count: 12,
  started_at: AT,
  finished_at: state === "preparing" ? null : AT,
});

const unused = async (): Promise<never> => {
  throw new Error("not expected");
};

function delivery({
  runs = {},
  files = {},
  wait = async () => {},
  now,
}: {
  runs?: Partial<RunApi>;
  files?: Partial<ExportApi>;
  wait?: () => Promise<void>;
  now?: () => number;
}) {
  const saved: string[] = [];
  const told: string[] = [];
  let signedOut = 0;
  const session = createDeliverySession({
    site: SITE,
    runs: { start: unused, run: unused, cancel: unused, ...runs },
    files: {
      start: async (_site, at, asked) => ok(file(asked, at)),
      list: unused,
      read: unused,
      cancel: unused,
      file: async () => ok(new Blob(["x"])),
      ...files,
    },
    save: ({ name }) => saved.push(name),
    announce: (outcome) => told.push(outcome),
    onSignedOut: () => {
      signedOut += 1;
    },
    newId: ids(),
    wait,
    now: now ?? (() => 0),
  });
  return { session, saved, told, signedOut: () => signedOut };
}
const ask = (over: Partial<DeliveryAsk> = {}): DeliveryAsk => ({
  source,
  run: run(),
  format: "summary_csv",
  handoff: "download",
  handover: null,
  leftOut: [],
  exact: false,
  ...over,
});
const OTHER = id(8);
const LAST = id(9);
const threeCharts = (over: Partial<ReportRun> = {}) =>
  run({
    results: [CHART, OTHER, LAST].map((chart) => ({
      chart: { id: chart },
    })) as unknown as ReportRun["results"],
    ...over,
  });

describe("choosing the charts in a PDF", () => {
  const recorded = () => {
    const charts: (readonly string[])[] = [];
    const start: ExportApi["start"] = async (_site, at, body) => {
      if ("charts" in body) charts.push(body.charts);
      return ok(file(body, at));
    };
    return { charts, start };
  };

  it("previews, then downloads, only the charts chosen", async () => {
    const { charts, start } = recorded();
    const { session, saved } = delivery({ files: { start } });
    await session.start(
      ask({
        run: threeCharts(),
        format: "pdf",
        handoff: "preview",
        leftOut: [OTHER],
      }),
    );
    session.choose([CHART, OTHER, LAST], [OTHER]);
    await session.download();
    assert.deepEqual(charts, [
      [CHART, LAST],
      [CHART, LAST],
    ]);
    assert.deepEqual(saved, ["hum-report.pdf"]);
  });

  it("keeps the choice when the figures have to be prepared again", async () => {
    const { charts, start } = recorded();
    const { session } = delivery({
      runs: { start: async (_site, at) => ok(threeCharts({ id: at })) },
      files: {
        start: async (site, at, body) =>
          at === id(10) ? no("run_not_ready") : start(site, at, body),
      },
    });
    await session.start(ask({ run: threeCharts(), leftOut: [CHART] }));
    assert.deepEqual(charts, [[OTHER, LAST]]);
  });

  it("asks Hum for nothing when every chart is left out", async () => {
    const { session } = delivery({ files: { start: unused } });
    await session.start(ask({ leftOut: [CHART] }));
    const state = session.current();
    assert.ok(state.kind === "problem");
    assert.equal(state.problem, "empty");
  });

  it("remembers the choice past a dismissed file, but not a sign-out", async () => {
    const { session } = delivery({});
    let told = 0;
    session.subscribe(() => {
      told += 1;
    });
    session.choose([CHART, OTHER], [CHART]);
    assert.equal(told, 1);
    session.choose([LAST], []);
    assert.deepEqual(session.leftOut(), [OTHER, LAST]);
    session.choose([CHART, OTHER], [CHART, OTHER]);
    assert.deepEqual(session.leftOut(), [LAST]);
    await session.start(ask());
    session.dismiss();
    assert.deepEqual(session.leftOut(), [LAST]);
    session.close();
    assert.deepEqual(session.leftOut(), []);
  });
});

describe("making a report file", () => {
  it("exports the run on screen and saves a quick one at once", async () => {
    const asked: [string, StartReportExport][] = [];
    const { session, saved, told } = delivery({
      files: {
        start: async (_site, at, body) => {
          asked.push([at, body]);
          return ok(file(body, at));
        },
      },
    });
    await session.start(ask());
    assert.deepEqual(asked, [
      [
        id(10),
        {
          id: id(102),
          format: "summary_csv",
          handoff: "download",
          charts: [CHART],
        },
      ],
    ]);
    assert.deepEqual(saved, ["hum-report-summary.csv"]);
    assert.deepEqual(told, []);
  });

  it("prepares figures first, showing progress through a lost connection", async () => {
    const seen: unknown[] = [];
    const answers = [
      no("no_connection"),
      ok(running(id(101), 3)),
      ok(run({ id: id(101) })),
    ];
    const starts: string[] = [];
    const { session, saved } = delivery({
      runs: {
        start: async (_site, at) => {
          starts.push(at);
          return starts.length === 1 ? no("no_connection") : ok(running(at, 1));
        },
        run: async () => answers.shift() ?? no("server_error"),
      },
    });
    session.subscribe(() => {
      const now = session.current();
      if (now.kind === "working" && now.step === "figures")
        seen.push([now.progress?.done ?? null, now.offline]);
    });
    await session.start(ask({ run: null }));
    assert.deepEqual(starts, [id(101), id(101)]);
    assert.deepEqual(seen, [
      [null, false],
      [null, true],
      [1, false],
      [null, true],
      [3, false],
    ]);
    assert.equal(saved.length, 1);
  });

  it("tells the person about a long one and waits for their press", async () => {
    let clock = 0;
    const { session, saved, told } = delivery({
      now: () => clock,
      files: {
        start: async (_site, at, body) => {
          clock = 60_000;
          return ok(file(body, at));
        },
      },
    });
    await session.start(ask());
    assert.deepEqual([saved, told], [[], ["ready"]]);
    await session.download();
    assert.deepEqual(saved, ["hum-report-summary.csv"]);
  });

  it("cancels at once, without waiting for the next poll", async () => {
    const cancelled: string[] = [];
    const { session, saved } = delivery({
      wait: forever,
      files: {
        start: async (_site, at, body) => ok(file(body, at, "preparing")),
        cancel: async (_site, at, export_) => {
          cancelled.push(export_);
          return ok(
            file(
              { id: export_, format: "summary_csv", handoff: "download" },
              at,
              "cancelled",
            ),
          );
        },
      },
    });
    const going = session.start(ask());
    await settled();
    session.cancel();
    await going;
    assert.deepEqual(cancelled, [id(102)]);
    assert.equal(session.current().kind, "cancelled");
    assert.deepEqual(saved, []);
  });

  it("keeps a file that finished before the cancel, but doesn't save it", async () => {
    const { session, saved } = delivery({
      wait: forever,
      files: {
        start: async (_site, at, body) => ok(file(body, at, "preparing")),
        cancel: async (_site, at, export_) =>
          ok(
            file(
              { id: export_, format: "summary_csv", handoff: "download" },
              at,
            ),
          ),
      },
    });
    const going = session.start(ask());
    await settled();
    session.cancel();
    await going;
    assert.equal(session.current().kind, "ready");
    assert.deepEqual(saved, []);
  });

  it("prepares once more when the figures on screen expired", async () => {
    const from: string[] = [];
    const { session, saved } = delivery({
      runs: { start: async (_site, at) => ok(run({ id: at })) },
      files: {
        start: async (_site, at, body) => {
          from.push(at);
          return at === id(10) ? no("run_not_ready") : ok(file(body, at));
        },
      },
    });
    await session.start(ask());
    assert.deepEqual(from, [id(10), id(103)]);
    assert.equal(saved.length, 1);
  });

  it("never swaps the figures a handover was checked against", async () => {
    const { session } = delivery({
      files: { start: async () => no("run_not_ready") },
    });
    await session.start(
      ask({ format: "pdf", handoff: "preview", handover: id(50), exact: true }),
    );
    const state = session.current();
    assert.ok(state.kind === "problem");
    assert.equal(state.problem, "stale");
  });

  it("logs a download after a preview as its own export of the same figures", async () => {
    const asked: StartReportExport[] = [];
    const { session, saved } = delivery({
      files: {
        start: async (_site, at, body) => {
          asked.push(body);
          return ok(file(body, at));
        },
      },
    });
    await session.start(ask({ format: "pdf", handoff: "preview" }));
    const shown = session.current();
    assert.ok(shown.kind === "ready" && shown.preview);
    assert.deepEqual(saved, []);
    await session.download();
    assert.deepEqual(
      asked.map(({ handoff }) => handoff),
      ["preview", "download"],
    );
    assert.deepEqual(saved, ["hum-report.pdf"]);
  });

  it("repeats an unanswered attempt with the same ids", async () => {
    const tried: string[] = [];
    const { session, saved } = delivery({
      files: {
        start: async (_site, at, body) => {
          tried.push(body.id);
          return tried.length === 1 ? no("server_error") : ok(file(body, at));
        },
      },
    });
    await session.start(ask());
    await session.retry();
    assert.deepEqual(tried, [id(102), id(102)]);
    assert.equal(saved.length, 1);
  });

  it("drops the file when access is lost, and signs out when asked to", async () => {
    const lost = delivery({ files: { file: async () => no("not_found") } });
    await lost.session.start(ask());
    assert.deepEqual(lost.session.current(), { kind: "gone" });

    const out = delivery({ files: { start: async () => no("session_ended") } });
    await out.session.start(ask());
    assert.deepEqual(out.session.current(), { kind: "idle" });
    assert.equal(out.signedOut(), 1);
  });

  it("shows nothing from a site the person has left", async () => {
    let answer = () => {};
    const { session, saved } = delivery({
      files: {
        start: async (_site, at, body) => {
          await new Promise<void>((resolve) => {
            answer = resolve;
          });
          return ok(file(body, at));
        },
      },
    });
    const going = session.start(ask());
    session.close();
    answer();
    await going;
    assert.deepEqual([session.current().kind, saved.length], ["idle", 0]);
  });

  it("drops an open PDF preview at once, and one still on its way", async () => {
    let answer = () => {};
    let held = false;
    const { session, saved, told } = delivery({
      files: {
        file: async () => {
          if (held)
            await new Promise<void>((resolve) => {
              answer = resolve;
            });
          return ok(new Blob(["private"]));
        },
      },
    });
    await session.start(ask({ format: "pdf", handoff: "preview" }));
    const shown = session.current();
    assert.ok(shown.kind === "ready" && shown.preview);
    held = true;
    const late = session.show();
    session.close();
    assert.deepEqual(session.current(), { kind: "idle" });
    answer();
    await late;
    assert.deepEqual(session.current(), { kind: "idle" });
    assert.deepEqual([saved, told], [[], []]);
  });
});

describe("an export opened by its run, from any browser", () => {
  const entry = (over: Partial<ReportExportEntry> = {}): ReportExportEntry => ({
    id: id(80),
    format: "summary_csv",
    handoff: "download",
    handover: null,
    left_out: [],
    ...over,
  });
  const listed = async () => ok([entry()]);
  const kept = (state: ReportExport["state"]) =>
    ok(file(entry(), id(10), state));

  it("finishes the active download before opening the latest Inbox selection", async () => {
    let finish = () => {};
    const preparing = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const requested = id(12);
    const reads: string[] = [];
    const downloads: string[] = [];
    const steps: string[] = [];
    const { session, saved } = delivery({
      runs: {
        run: async (_site, at) => {
          reads.push(at);
          steps.push("recover");
          return ok(run({ id: at }));
        },
      },
      files: {
        start: async (_site, at, body) => {
          await preparing;
          return ok(file(body, at));
        },
        list: async () => ok([entry({ id: id(82) })]),
        read: async (_site, at) => ok(file(entry({ id: id(82) }), at)),
        file: async (_site, at) => {
          downloads.push(at);
          steps.push("download");
          return ok(new Blob(["sample"]));
        },
      },
    });

    const active = session.start(ask());
    await session.recover(id(11));
    await session.recover(requested);
    assert.equal(session.current().kind, "working");
    assert.equal(session.recoveryPending(), true);
    assert.deepEqual(reads, []);

    finish();
    await active;
    const shown = session.current();
    assert.ok(shown.kind === "ready");
    assert.equal(shown.run.id, requested);
    assert.equal(shown.file.id, id(82));
    assert.deepEqual(reads, [requested]);
    assert.deepEqual(steps, ["download", "recover"]);
    assert.deepEqual(downloads, [id(10)]);
    assert.deepEqual(saved, ["hum-report-summary.csv"]);
    assert.equal(session.recoveryPending(), false);

    await session.download();
    assert.deepEqual(downloads, [id(10), requested]);
  });

  for (const outcome of ["revoked", "dismissed", "signed out"] as const) {
    it(`handles a queued Inbox selection that is ${outcome} before recovery`, async () => {
      let finish = () => {};
      const preparing = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const reads: string[] = [];
      const { session } = delivery({
        runs: {
          run: async (_site, at) => {
            reads.push(at);
            return no("access_refused");
          },
        },
        files: {
          start: async (_site, at, body) => {
            await preparing;
            return ok(file(body, at));
          },
        },
      });
      const active = session.start(ask());
      await session.recover(id(12));
      if (outcome === "dismissed") session.dismissRecovery();
      if (outcome === "signed out") session.close();
      finish();
      await active;

      assert.equal(session.recoveryPending(), false);
      assert.deepEqual(reads, outcome === "revoked" ? [id(12)] : []);
      assert.equal(
        session.current().kind,
        outcome === "revoked"
          ? "gone"
          : outcome === "dismissed"
            ? "ready"
            : "idle",
      );
    });
  }

  it("asks Hum for the run's file and downloads it once the person asks", async () => {
    const asked: unknown[] = [];
    const { session, saved } = delivery({
      runs: { run: async () => ok(run()) },
      files: {
        list: async (...at) => {
          asked.push(["list", ...at]);
          return listed();
        },
        read: async (...at) => {
          asked.push(["read", ...at]);
          return kept("ready");
        },
        file: async (...at) => {
          asked.push(["file", ...at]);
          return ok(new Blob(["x"]));
        },
      },
    });
    await session.recover(id(10));
    assert.equal(session.current().kind, "ready");
    assert.deepEqual(saved, []);
    await session.download();
    assert.deepEqual(saved, ["hum-report-summary.csv"]);
    assert.deepEqual(asked, [
      ["list", SITE, id(10)],
      ["read", SITE, id(10), id(80)],
      ["file", SITE, id(10), id(80)],
    ]);
  });

  it("shows the newest file Hum still lets the person read", async () => {
    const read: string[] = [];
    const { session } = delivery({
      runs: { run: async () => ok(run()) },
      files: {
        list: async () =>
          ok([
            entry({ id: id(82) }),
            entry({ id: id(81), format: "pdf" }),
            entry(),
          ]),
        read: async (_site, at, which) => {
          read.push(which);
          return which === id(82)
            ? no("not_found")
            : ok(file(entry({ id: which, format: "pdf" }), at));
        },
      },
    });
    await session.recover(id(10));
    const state = session.current();
    assert.ok(state.kind === "ready");
    assert.deepEqual(
      [state.file.id, state.ask.format, read],
      [id(81), "pdf", [id(82), id(81)]],
    );
  });

  it("says so when Hum has no file of the run", async () => {
    const { session } = delivery({
      runs: { run: async () => ok(run()) },
      files: { list: async () => ok([]) },
    });
    await session.recover(id(10));
    assert.deepEqual(session.current(), { kind: "unknown" });
  });

  it("shows nothing of a report the person has lost", async () => {
    const lost = delivery({ runs: { run: async () => no("not_found") } });
    await lost.session.recover(id(10));
    assert.deepEqual(lost.session.current(), { kind: "gone" });

    const between = delivery({
      runs: { run: async () => ok(run()) },
      files: { list: async () => no("not_found") },
    });
    await between.session.recover(id(10));
    assert.deepEqual(between.session.current(), { kind: "gone" });
  });

  it("drops the file when access goes between finding and downloading it", async () => {
    const { session, saved } = delivery({
      runs: { run: async () => ok(run()) },
      files: {
        list: listed,
        read: async () => kept("ready"),
        file: async () => no("not_found"),
      },
    });
    await session.recover(id(10));
    await session.download();
    assert.deepEqual([session.current(), saved], [{ kind: "gone" }, []]);
  });

  it("makes a failed file again from the same run", async () => {
    const started: [string, StartReportExport][] = [];
    const { session } = delivery({
      runs: { run: async () => ok(run()) },
      files: {
        list: listed,
        read: async () => kept("failed"),
        start: async (_site, at, body) => {
          started.push([at, body]);
          return ok(file(body, at));
        },
      },
    });
    await session.recover(id(10));
    const failed = session.current();
    assert.ok(failed.kind === "problem");
    assert.equal(failed.problem, "failed");
    await session.retry();
    assert.equal(session.current().kind, "ready");
    assert.deepEqual(
      started.map(([at, body]) => [at, "charts" in body && body.charts]),
      [[id(10), [CHART]]],
    );
  });

  it("makes a failed file again with only the charts chosen for it", async () => {
    const charts: unknown[] = [];
    const { session } = delivery({
      runs: { run: async () => ok(threeCharts()) },
      files: {
        list: async () => ok([entry({ left_out: [OTHER] })]),
        read: async () => kept("failed"),
        start: async (_site, at, body) => {
          charts.push("charts" in body && body.charts);
          return ok(file(body, at));
        },
      },
    });
    await session.recover(id(10));
    await session.retry();
    assert.deepEqual(charts, [[CHART, LAST]]);
  });

  it("downloads a recovered preview with the same charts, whatever is chosen now", async () => {
    const charts: unknown[] = [];
    const preview = entry({
      format: "pdf",
      handoff: "preview",
      left_out: [OTHER],
    });
    const { session, saved } = delivery({
      runs: { run: async () => ok(threeCharts()) },
      files: {
        list: async () => ok([preview]),
        read: async () => ok(file(preview, id(10))),
        start: async (_site, at, body) => {
          charts.push("charts" in body && body.charts);
          return ok(file(body, at));
        },
      },
    });
    session.choose([CHART, OTHER, LAST], [OTHER]);
    await session.recover(id(10));
    await session.download();
    assert.deepEqual(charts, [[CHART, LAST]]);
    assert.deepEqual(saved, ["hum-report.pdf"]);
    assert.deepEqual(session.leftOut(), [CHART, LAST]);
  });

  it("says an expired file is out of date", async () => {
    const { session } = delivery({
      runs: {
        run: async () => ok(run({ state: "expired", results: null })),
      },
      files: { list: listed, read: async () => kept("expired") },
    });
    await session.recover(id(10));
    const state = session.current();
    assert.ok(state.kind === "problem");
    assert.equal(state.problem, "stale");
  });

  it("follows one Hum is still making", async () => {
    const answers = [kept("preparing"), kept("preparing"), kept("ready")];
    const seen: string[] = [];
    const { session, saved } = delivery({
      runs: { run: async () => ok(run()) },
      files: {
        list: listed,
        read: async () => answers.shift() ?? no("server_error"),
      },
    });
    session.subscribe(() => seen.push(session.current().kind));
    await session.recover(id(10));
    assert.equal(seen[0], "finding");
    assert.ok(seen.includes("working"));
    assert.equal(session.current().kind, "ready");
    assert.deepEqual(saved, []);
  });

  it("offers to look again after a lost connection, and signs out", async () => {
    const lines = { run: false, list: false };
    const { session } = delivery({
      runs: { run: async () => (lines.run ? ok(run()) : no("no_connection")) },
      files: {
        list: async () => (lines.list ? listed() : no("no_connection")),
        read: async () => kept("ready"),
      },
    });
    const offline = { kind: "finding", run: id(10), problem: "offline" };
    await session.recover(id(10));
    assert.deepEqual(session.current(), offline);
    lines.run = true;
    await session.recover(id(10));
    assert.deepEqual(session.current(), offline);
    lines.list = true;
    await session.recover(id(10));
    assert.equal(session.current().kind, "ready");

    const out = delivery({ runs: { run: async () => no("session_ended") } });
    await out.session.recover(id(10));
    assert.deepEqual(
      [out.session.current().kind, out.signedOut()],
      ["idle", 1],
    );
  });
});

describe("the standard report screens' export", () => {
  const { range, filters: unfiltered } = openingPmComplianceView;

  it("asks for what the screen shows, in a form Hum accepts", () => {
    const accepted = ({ source }: { source: ReportRunSource }) => {
      const read = parseStartReportRun({ id: id(10), source });
      assert.deepEqual(read.source, source);
      assert.ok(read.source.kind === "definition");
      const [chart] = read.source.definition.charts;
      assert.ok(chart);
      return chart;
    };
    assert.deepEqual(
      accepted(
        complianceReport({
          range: { kind: "days", days: 90 },
          filters: unfiltered,
        }),
      ).dates,
      { kind: "days", days: 90 },
    );
    assert.deepEqual(
      accepted(
        complianceReport({
          range: { kind: "dates", from: "2026-11-01", to: "2026-11-30" },
          filters: unfiltered,
        }),
      ).dates,
      { kind: "fixed", from: "2026-11-01", to: "2026-11-30" },
    );
    for (const crew of [id(5), "none"])
      assert.deepEqual(
        accepted(
          complianceReport({
            range,
            filters: { ...unfiltered, asset: id(4), crew },
          }),
        ).filters,
        { asset: id(4), crew },
      );
    for (const chosen of [
      { location: id(6) },
      { location: "none" },
      { plan: id(7) },
      { asset: id(4), crew: "none", location: id(6), plan: id(7) },
    ])
      assert.deepEqual(
        accepted(
          complianceReport({ range, filters: { ...unfiltered, ...chosen } }),
        ).filters,
        { asset: null, crew: null, ...chosen },
      );
    const { measure, filters } = accepted(
      backlogScreenReport(
        filterBacklog(
          measureBacklogBy(openingBacklogView, "hours"),
          "priority",
          "1",
        ),
      ),
    );
    assert.equal(measure, "backlog_hours");
    assert.deepEqual(filters, {
      asset: null,
      location: null,
      priority: "1",
      assignee: null,
    });
  });
});

const handover = (
  over: Partial<SavedReportHandover> = {},
): SavedReportHandover => ({
  id: id(50),
  revision: 1,
  report_id: REPORT,
  summary: [],
  withheld: [],
  commentary: "Two people short.",
  ...over,
});
function handovers(
  over: Partial<HandoverApi> = {},
  runs: Partial<RunApi> = {},
  left: HandoverLeft | null = null,
) {
  return createHandoverSession({
    site: SITE,
    left,
    runs: { start: unused, run: unused, cancel: unused, ...runs },
    api: {
      list: async () => ok([{ id: id(50), report_id: REPORT, updated_at: AT }]),
      open: async () => ok(handover()),
      save: unused,
      discard: unused,
      draft: unused,
      ...over,
    },
    onSignedOut: () => {},
    newId: ids(),
    wait: async () => {},
  });
}

describe("a shift handover", () => {
  it("opens the latest one for this report against the run on screen", async () => {
    const opened: unknown[] = [];
    const session = handovers({
      list: async () =>
        ok([
          { id: id(51), report_id: id(9), updated_at: AT },
          { id: id(50), report_id: REPORT, updated_at: AT },
        ]),
      open: async (_site, which, against) => {
        opened.push([which, against]);
        return ok(handover());
      },
    });
    await session.check(source, run());
    await session.check(source, run());
    assert.deepEqual(opened, [[id(50), id(10)]]);
    assert.equal(session.current().words, "Two people short.");
  });

  it("checks again when the filters change and keeps what was typed", async () => {
    const opened: (string | null)[] = [];
    const session = handovers({
      open: async (_site, _which, against) => {
        opened.push(against);
        return ok(
          against === id(10)
            ? handover()
            : handover({
                withheld: [
                  { id: id(60), chart: CHART, group: null, reason: "outdated" },
                ],
              }),
        );
      },
    });
    await session.check(source, run());
    session.type("Pump out until Friday.");
    await session.check({ ...source, view_id: id(7) }, run({ id: id(11) }));
    assert.deepEqual(opened, [id(10), id(11)]);
    const { words, saved } = session.current();
    assert.equal(words, "Pump out until Friday.");
    assert.equal(saved?.withheld[0]?.reason, "outdated");
  });

  it("stays the saved report's handover under the reader's own filters", async () => {
    const opened: unknown[] = [];
    const session = handovers({
      open: async (_site, which, against) => {
        opened.push([which, against]);
        return ok(handover());
      },
      save: async (_site, which, body) => {
        opened.push([which, body.report_id, body.run]);
        return ok(handover({ revision: 2, commentary: body.commentary }));
      },
    });
    await session.check(source, run());
    session.type("Pump out until Friday.");
    await session.check(
      {
        kind: "filtered",
        report_id: REPORT,
        filters: { view: { charts: [] }, dates: null },
      },
      run({ id: id(11) }),
    );
    assert.equal(session.current().words, "Pump out until Friday.");
    assert.equal(await session.save(), true);
    assert.deepEqual(opened, [
      [id(50), id(10)],
      [id(50), id(11)],
      [id(50), REPORT, id(11)],
    ]);
  });

  it("saves commentary with no AI, then drafts only once it is saved", async () => {
    const calls: unknown[] = [];
    const session = handovers({
      list: async () => ok([]),
      save: async (_site, which, body) => {
        calls.push(["save", which, body]);
        return ok(handover({ id: which, commentary: body.commentary }));
      },
      draft: async (_site, which, against) => {
        calls.push(["draft", which, against]);
        return ok({ handover: null, reason: "ai_off" as const });
      },
    });
    await session.check(source, run());
    session.type(" Line 2 is down. ");
    await session.draft();
    const body: SaveReportHandover = {
      report_id: REPORT,
      run: id(10),
      revision: 0,
      commentary: "Line 2 is down.",
      decisions: [],
    };
    assert.deepEqual(calls, [
      ["save", id(101), body],
      ["draft", id(101), id(10)],
    ]);
    assert.equal(session.current().noDraft, "ai_off");
    assert.equal(session.current().problem, null);
  });

  it("sends one decision with its note and takes Hum's answer", async () => {
    const sent: (readonly ReportHandoverDecision[])[] = [];
    const session = handovers({
      save: async (_site, _which, { decisions }) => {
        sent.push(decisions);
        return ok(handover({ revision: 2 }));
      },
    });
    await session.check(source, run());
    const decision: ReportHandoverDecision = {
      line: id(60),
      decision: "edited",
      note: "Parts arrive Monday.",
    };
    assert.equal(await session.decide(decision), true);
    assert.deepEqual(sent, [[decision]]);
    assert.equal(session.current().saved?.revision, 2);
  });

  it("keeps typed words when another screen saved first", async () => {
    let opens = 0;
    const session = handovers({
      open: async () => {
        opens += 1;
        return ok(
          opens === 1
            ? handover()
            : handover({ revision: 5, commentary: "Someone's edit." }),
        );
      },
      save: async () => no("changed"),
    });
    await session.check(source, run());
    session.type("My version.");
    assert.equal(await session.ready(), null);
    const { problem, saved, words } = session.current();
    assert.deepEqual(
      [problem, saved?.revision, words],
      ["changed", 5, "My version."],
    );
  });

  it("drops the figures but not the person's words when access is lost", async () => {
    const session = handovers({ save: async () => no("not_found") });
    await session.check(source, run());
    session.type("My version.");
    await session.save();
    const { run: kept, saved, words, problem } = session.current();
    assert.deepEqual(
      [kept, saved, words, problem],
      [null, null, "My version.", "gone"],
    );
  });

  it("goes on with unsaved words after a role change, with none of the old figures", async () => {
    const before = handovers();
    await before.check(source, run());
    assert.equal(before.left(), null);
    before.type("Pump out until Friday.");
    const left = before.left();
    assert.deepEqual(left, {
      source,
      words: "Pump out until Friday.",
      id: id(50),
      unsavedId: null,
    });
    before.close();

    const opened: unknown[] = [];
    const after = handovers(
      {
        open: async (_site, which, against) => {
          opened.push([which, against]);
          return ok(handover());
        },
      },
      {},
      left,
    );
    const waiting = after.current();
    assert.deepEqual([waiting.run, waiting.saved], [null, null]);
    await after.check(source, run({ id: id(11) }));
    assert.deepEqual(opened, [[id(50), id(11)]]);
    assert.equal(after.current().words, "Pump out until Friday.");
    assert.equal(after.current().saved?.id, id(50));
  });

  it("cancels preparing figures", async () => {
    const session = createHandoverSession({
      site: SITE,
      runs: {
        start: async (_site, at) => ok(running(at)),
        run: unused,
        cancel: async (_site, at) =>
          ok(run({ id: at, state: "cancelled", results: null })),
      },
      api: {
        list: unused,
        open: unused,
        save: unused,
        discard: unused,
        draft: unused,
      },
      onSignedOut: () => {},
      wait: forever,
    });
    const going = session.check(source, null);
    await settled();
    session.cancel();
    await going;
    assert.equal(session.current().phase, "cancelled");
  });
});

describe("the records behind a handover's figure", () => {
  const ask = { chart: CHART, group: { key: "1" } };
  const page = { rows: [], next: null } as unknown as ReportEvidencePage;

  it("reads them from the run the line was checked against, again on return", async () => {
    const asked: unknown[] = [];
    const records = createHandoverRecords({
      site: SITE,
      evidence: async (site, which, chart, { group }) => {
        asked.push([site, which, chart, group]);
        return ok(page);
      },
      refused: unused,
    });
    assert.equal(records.place(), null);
    await records.open({ run: id(10), ask });
    const place = records.place();
    assert.deepEqual(place, { run: id(10), ask });
    records.reader.close();
    assert.equal(records.place(), null);

    await records.open({ run: id(11), ask: { chart: CHART, group: null } });
    assert.ok(place);
    await records.open(place);
    assert.deepEqual(asked, [
      [SITE, id(10), CHART, { key: "1" }],
      [SITE, id(11), CHART, undefined],
      [SITE, id(10), CHART, { key: "1" }],
    ]);
    assert.deepEqual(records.reader.current()?.pages, [page]);
  });

  it("keeps nothing once the run has ended", async () => {
    const told: string[] = [];
    const records = createHandoverRecords({
      site: SITE,
      evidence: async () => no("not_found"),
      refused: (error) => told.push(error),
    });
    await records.open({ run: id(10), ask });
    assert.equal(records.place(), null);
    assert.deepEqual(told, ["not_found"]);
  });
});

const OWNER = id(20);
const READER = id(21);
const SCHEDULE = id(30);
const schedule = (over: Partial<ReportSchedule> = {}): ReportSchedule => ({
  id: SCHEDULE,
  report_id: REPORT,
  revision: 1,
  cadence: { kind: "weekly", weekday: 1 },
  time: "07:00",
  recipient_ids: [OWNER],
  ai_summary: false,
  time_zone: "America/Chicago",
  next_run_at: "2026-12-28T13:00:00.000Z",
  paused: null,
  ...over,
});
const preview = (
  state: "ready" | "no_access" = "ready",
): ReportSchedulePreview => ({
  next_run_at: "2026-12-28T13:00:00.000Z",
  time_zone: "America/Chicago",
  mail_ready: true,
  recipients: [
    {
      person_id: OWNER,
      name: state === "ready" ? "Sample Owner" : null,
      state,
      summary: null,
    },
  ],
});

function schedules(
  over: Partial<ReturnType<typeof createReportScheduleApi>> = {},
  left: ScheduleLeft | null = null,
) {
  return createScheduleSession({
    site: SITE,
    left,
    api: {
      list: async () => ok([schedule()]),
      preview: async () => ok(preview()),
      save: unused,
      pause: unused,
      resume: unused,
      deliveries: unused,
      retry: unused,
      ...over,
    },
    sharing: {
      read: async () =>
        ok({
          audiences: [],
          blocks: [],
          readers: [
            {
              person_id: READER,
              name: "Sample Reader",
              access: "viewer" as const,
              through: [],
            },
          ],
        }),
    },
    onSignedOut: () => {},
    newId: ids(),
  });
}
const owner = { person_id: OWNER, name: "Sample Owner" };

describe("scheduling a report", () => {
  it("offers the owner and the report's readers", async () => {
    const session = schedules();
    await session.open(REPORT, owner);
    assert.deepEqual(
      session.current().people.map(({ person_id }) => person_id),
      [OWNER, READER],
    );
  });

  it("saves only the settings that were previewed", async () => {
    const saved: unknown[] = [];
    const session = schedules({
      save: async (_site, _report, which, body) => {
        saved.push([which, body]);
        return ok(schedule({ id: which }));
      },
    });
    await session.open(REPORT, owner);
    session.add();
    assert.equal(await session.save(), false);
    await session.preview();
    assert.equal(canSaveSchedule(session.current()), true);
    session.change({ time: "18:30" });
    assert.equal(canSaveSchedule(session.current()), false);
    assert.equal(await session.save(), false);
    await session.preview();
    assert.equal(await session.save(), true);
    assert.deepEqual(saved, [
      [
        id(101),
        {
          cadence: { kind: "weekly", weekday: 1 },
          time: "18:30",
          recipient_ids: [OWNER],
          ai_summary: false,
          revision: 0,
        },
      ],
    ]);
    assert.equal(session.current().form, null);
  });

  it("won't save while someone chosen can't open the report", async () => {
    const session = schedules({
      preview: async () => ok(preview("no_access")),
    });
    await session.open(REPORT, owner);
    session.add();
    await session.preview();
    assert.equal(canSaveSchedule(session.current()), false);
  });

  it("keeps the person's settings over a newer revision", async () => {
    let lists = 0;
    const session = schedules({
      list: async () => {
        lists += 1;
        return ok([schedule({ revision: lists === 1 ? 1 : 4 })]);
      },
      save: async () => no("changed"),
    });
    await session.open(REPORT, owner);
    session.edit(SCHEDULE);
    session.change({ time: "06:15" });
    await session.preview();
    assert.equal(await session.save(), false);
    const { form, problem, preview: shown } = session.current();
    assert.deepEqual([form?.time, form?.revision], ["06:15", 4]);
    assert.deepEqual([problem?.what, shown], ["changed", null]);
  });

  it("goes on with an open form after a role change, only while the report is still theirs", async () => {
    const before = schedules();
    await before.open(REPORT, owner);
    before.edit(SCHEDULE);
    before.change({ time: "06:15" });
    await before.preview();
    const left = before.left();
    before.close();

    const after = schedules({}, left);
    assert.deepEqual(
      [after.current().form, after.current().people],
      [null, []],
    );
    await after.open(REPORT, owner);
    assert.equal(after.current().form?.time, "06:15");
    assert.equal(after.current().preview, null);

    const elsewhere = schedules({}, left);
    await elsewhere.open(id(9), owner);
    assert.equal(elsewhere.current().form, null);

    const refused = schedules({ list: async () => no("access_refused") }, left);
    await refused.open(REPORT, owner);
    assert.deepEqual(
      [refused.current().load, refused.current().form],
      ["gone", null],
    );
  });

  it("pauses, resumes and sends a failed email again", async () => {
    const failed: ReportDeliveries = {
      delivered: [],
      waiting: [],
      skipped: [],
      failed: [
        {
          id: id(40),
          person_id: READER,
          name: "Sample Reader",
          run_at: AT,
          last_attempt_at: AT,
          skipped: null,
          retryable: true,
        },
      ],
    };
    const queued = { ...failed, failed: [], waiting: failed.failed };
    const session = schedules({
      pause: async () => ok(schedule({ paused: "person", next_run_at: null })),
      resume: async () => ok(schedule()),
      deliveries: async () => ok(failed),
      retry: async () => ok(queued),
    });
    await session.open(REPORT, owner);
    await session.pause(SCHEDULE);
    assert.equal(session.current().schedules[0]?.paused, "person");
    await session.resume(SCHEDULE);
    assert.equal(session.current().schedules[0]?.paused, null);
    await session.deliveries(SCHEDULE);
    await session.retry(SCHEDULE, id(40));
    assert.deepEqual(session.current().deliveries[SCHEDULE], queued);
  });

  it("hides everything once the person no longer owns the report", async () => {
    const session = schedules({ pause: async () => no("access_refused") });
    await session.open(REPORT, owner);
    await session.pause(SCHEDULE);
    const { load, schedules: left, people } = session.current();
    assert.deepEqual([load, left, people], ["gone", [], []]);
  });

  it("names each setting that can't be saved", () => {
    const form = newScheduleForm(SCHEDULE, OWNER);
    assert.deepEqual(
      readScheduleForm({
        ...form,
        cadence: "monthly",
        day: "32",
        time: "",
        recipients: [],
      }),
      { settings: null, problems: ["day", "time", "recipients"] },
    );
    assert.deepEqual(
      readScheduleForm({ ...form, cadence: "monthly", day: "31" }).settings
        ?.cadence,
      { kind: "monthly", day: 31 },
    );
  });

  it("previews without reloading Activity, unlike a save", async () => {
    const api = createReportScheduleApi(
      observeWrites(async (_path, init) =>
        Response.json(init?.method === "PUT" ? schedule() : preview()),
      ),
    );
    const settings = {
      cadence: { kind: "daily" as const },
      time: "07:00",
      recipient_ids: [OWNER],
      ai_summary: false,
    };
    const before = writeSignal.current();
    assert.ok((await api.preview(SITE, REPORT, settings)).ok);
    assert.equal(writeSignal.current(), before);
    await api.save(SITE, REPORT, SCHEDULE, { ...settings, revision: 0 });
    assert.equal(writeSignal.current(), before + 1);
  });

  it("reaches the report's schedule addresses", async () => {
    const calls: [string | undefined, string][] = [];
    const answers: unknown[] = [
      { schedules: [schedule()] },
      preview(),
      schedule(),
      schedule(),
      schedule(),
      { delivered: [], failed: [], waiting: [], skipped: [] },
      { delivered: [], failed: [], waiting: [], skipped: [] },
    ];
    const api = createReportScheduleApi(async (path, init) => {
      calls.push([init?.method, String(path)]);
      return new Response(JSON.stringify(answers.shift()));
    });
    const settings = {
      cadence: { kind: "daily" as const },
      time: "07:00",
      recipient_ids: [OWNER],
      ai_summary: false,
    };
    const results = [
      await api.list(SITE, REPORT),
      await api.preview(SITE, REPORT, settings),
      await api.save(SITE, REPORT, SCHEDULE, { ...settings, revision: 0 }),
      await api.pause(SITE, REPORT, SCHEDULE),
      await api.resume(SITE, REPORT, SCHEDULE),
      await api.deliveries(SITE, REPORT, SCHEDULE),
      await api.retry(SITE, REPORT, SCHEDULE, id(40)),
    ];
    assert.ok(results.every((each) => each.ok));
    const at = `/api/sites/${SITE}/reports/${REPORT}/schedules`;
    assert.deepEqual(calls, [
      ["GET", at],
      ["POST", `${at}/preview`],
      ["PUT", `${at}/${SCHEDULE}`],
      ["POST", `${at}/${SCHEDULE}/pause`],
      ["POST", `${at}/${SCHEDULE}/resume`],
      ["GET", `${at}/${SCHEDULE}/deliveries`],
      ["POST", `${at}/${SCHEDULE}/deliveries/${id(40)}/retry`],
    ]);
  });
});
