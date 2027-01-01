import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type Backlog,
  isReportBacklogChart,
  newReportChart,
  openingBacklogView,
  type ReportHandoverStatement,
  type ReportRun,
  type ReportSchedule,
  type Role,
  readHandoverAnswer,
  reportBacklogResult,
  reportEvidencePage,
  sampleSession,
  withRole,
} from "@hum/session";
import ts from "typescript";
import { siteVisitKey } from "../src/home/site-visit.ts";
import type { DeliveryState } from "../src/reports/delivery/delivery-session.ts";
import { createHandoverRecords } from "../src/reports/delivery/handover-records.ts";
import type { HandoverState } from "../src/reports/delivery/handover-session.ts";
import type { ScheduleState } from "../src/reports/delivery/schedule-session.ts";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { ToastCard, toastFor } = await import("../src/shell/Toast.tsx");
const { DeliveryStatus } = await import(
  "../src/reports/delivery/DeliveryStatus.tsx"
);
const {
  PdfCharts,
  HandoverRecordsSheet,
  ReportDeliverySheet,
  ReportExportAction,
  ReportFile,
} = await import("../src/reports/delivery/ReportDelivery.tsx");
const { BacklogReport } = await import("../src/reports/BacklogReport.tsx");
const { HandoverPanel } = await import(
  "../src/reports/delivery/HandoverPanel.tsx"
);
const { SchedulePanel } = await import(
  "../src/reports/delivery/SchedulePanel.tsx"
);

const id = (n: number) =>
  `40000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-22T08:00:00.000Z";
const TIME_ZONE = "America/Chicago";
const REPORT = id(2);
const source = {
  kind: "report" as const,
  report_id: REPORT,
  view_id: null,
};

const chart = newReportChart(id(3), "backlog_count");
assert.ok(isReportBacklogChart(chart));
const backlog: Backlog = {
  state: "available",
  site_id: id(1),
  as_of: AT,
  definition: "How Backlog is counted",
  limits: { count: null, hours: null },
  orders: [
    {
      id: id(100),
      code: "WO-1",
      title: "Sample work",
      status: "approved",
      priority: 3,
      scheduled_day: null,
      scheduled_shift_id: null,
      estimated_hours: 2,
      planned_headcount: 1,
      labour_hours_override: null,
      asset: { id: id(31), code: "AST-1", name: "Filler" },
      locations: [],
      assigned: [],
    },
  ],
};
const run: ReportRun = {
  id: id(10),
  report_id: REPORT,
  name: "Sample report",
  state: "ready",
  progress: { done: 1, total: 1 },
  started_at: AT,
  finished_at: AT,
  results: [reportBacklogResult({ ...chart, title: "Line work" }, backlog)],
};
const ask = {
  source,
  run,
  format: "pdf" as const,
  handoff: "download" as const,
  handover: null,
  leftOut: [],
  exact: false,
};
const ready: DeliveryState = {
  kind: "ready",
  ask,
  run,
  file: {
    id: id(11),
    run_id: run.id,
    format: "pdf",
    handoff: "download",
    state: "ready",
    record_count: 1,
    started_at: AT,
    finished_at: AT,
  },
  preview: null,
  saved: false,
  fetching: false,
  fetchProblem: null,
};

/** The words of each button a person can press now. */
const buttons = (html: string) =>
  [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)]
    .filter(([, attributes = ""]) => !/\sdisabled=/.test(attributes))
    .map(([, , inner = ""]) => inner.replace(/<[^>]+>/g, "").trim());

const status = (state: DeliveryState, over: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(DeliveryStatus, {
      state,
      session: {},
      source,
      timeZone: TIME_ZONE,
      online: true,
      onOpenPreview: () => {},
      ...over,
    }),
  );

describe("the report file's status", () => {
  it("shows progress and a way to cancel, and says the person can keep working", () => {
    const html = status({
      kind: "working",
      ask,
      step: "figures",
      progress: { done: 2, total: 5 },
      cancelling: false,
      offline: false,
    });
    assert.match(html, /<progress[^>]*max="5"[^>]*value="2"/);
    assert.match(html, /You can keep working/);
    assert.deepEqual(buttons(html), ["Cancel"]);
  });

  it("offers the download, and new figures once the filters move on", () => {
    assert.deepEqual(buttons(status(ready)), ["Download", "Dismiss"]);
    const behind = status(ready, { source: { ...source, view_id: id(7) } });
    assert.match(behind, /filters changed after this file was made/);
    assert.deepEqual(buttons(behind), ["Prepare again", "Download", "Dismiss"]);
  });

  it("names nothing of a report the person lost", () => {
    const html = status({ kind: "gone" });
    assert.match(html, /isn’t available to you now/);
    assert.deepEqual(buttons(html), ["Dismiss"]);
  });
});

const found = (state: DeliveryState, online = true, waiting = false) =>
  renderToStaticMarkup(
    createElement(ReportFile, {
      state,
      waiting,
      session: {},
      timeZone: TIME_ZONE,
      online,
    }),
  );
const again = { ...ask, source: null, exact: true };

describe("a file opened from its notification", () => {
  it("shows only the waiting message while the Inbox selection is queued", () => {
    const html = found(ready, true, true);
    assert.match(html, /role="status"/);
    assert.match(
      html,
      /Hum will look for the file you selected when it finishes/,
    );
    assert.doesNotMatch(html, /Sample report|Download/);
    assert.deepEqual(buttons(html), []);
  });

  it("shows the skeleton while Hum checks it, then a way to look again", () => {
    const finding = { kind: "finding" as const, run: run.id };
    assert.match(
      found({ ...finding, problem: null }),
      /state-skeleton" role="status" aria-busy="true"/,
    );
    const failed = found({ ...finding, problem: "server" });
    assert.match(failed, /Couldn’t find the report file/);
    assert.deepEqual(buttons(failed), ["Try again"]);
    assert.match(
      found({ ...finding, problem: "offline" }, false),
      /Connect to Hum to find the report file/,
    );
  });

  it("names its report, and downloads it", () => {
    const html = found({ ...ready, ask: again });
    assert.match(html, /From Sample report/);
    assert.deepEqual(buttons(html), ["Download", "Dismiss"]);
  });

  it("offers a failed one again, but not one whose figures expired", () => {
    const problem = (what: "failed" | "stale") =>
      buttons(found({ kind: "problem", ask: again, problem: what }));
    assert.deepEqual(problem("failed"), ["Try again", "Dismiss"]);
    assert.deepEqual(problem("stale"), ["Dismiss"]);
  });

  it("says when Hum has no file to open", () => {
    const html = found({ kind: "unknown" });
    assert.match(html, /Hum has no file to open for this report/);
    assert.deepEqual(buttons(html), ["Dismiss"]);
  });
});

describe("the charts in a PDF", () => {
  const second = newReportChart(id(4), "pm_compliance");
  const twoCharts = {
    kind: "definition" as const,
    name: "Sample report",
    definition: { charts: [{ ...chart, title: "Line work" }, second] },
  };
  const picker = (
    leftOut: readonly string[],
    file: DeliveryState = { kind: "idle" },
    over: Record<string, unknown> = {},
  ) =>
    renderToStaticMarkup(
      createElement(PdfCharts, {
        session: {
          subscribe: () => () => {},
          leftOut: () => leftOut,
          choose: () => {},
        },
        report: {
          name: "Sample report",
          source: twoCharts,
          run: null,
          saved: null,
          ...over,
        },
        file,
      }),
    );
  const boxes = (html: string) =>
    [...html.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map(([box]) =>
      /\schecked=/.test(box),
    );

  it("offers each chart by name, with the person's choice kept", () => {
    const html = picker([second.id]);
    assert.match(html, /Charts in the PDF/);
    assert.match(html, /Line work/);
    assert.deepEqual(boxes(html), [true, false]);
    assert.match(html, /1 of 2 charts/);
  });

  it("asks for at least one chart", () => {
    const html = picker([chart.id, second.id]);
    assert.deepEqual(boxes(html), [false, false]);
    assert.match(html, /Choose at least one chart\./);
  });

  it("offers no choice for a report of one chart", () => {
    assert.equal(picker([], { kind: "idle" }, { source, run }), "");
  });

  it("says when the PDF below has other charts", () => {
    const made = { ...ready, ask: { ...ask, source: twoCharts } };
    assert.doesNotMatch(picker([], made), /made with different charts/);
    assert.match(picker([second.id], made), /made with different charts/);
  });
});

describe("the report header", () => {
  it("has one export action, for a dialog", () => {
    const idle: DeliveryState = { kind: "idle" };
    const delivery = {
      files: { current: () => idle, subscribe: () => () => {} },
      open: () => {},
    };
    const html = renderToStaticMarkup(
      createElement(BacklogReport, {
        report: {
          may: true,
          online: true,
          backlog: null,
          loading: false,
          failed: null,
          retry: () => {},
          view: openingBacklogView,
          show: () => {},
        },
        siteName: "Example Bottling",
        timeZone: TIME_ZONE,
        narrow: false,
        views: null,
        exportAction: createElement(ReportExportAction, {
          delivery,
          report: { name: "Backlog", source, run: null, saved: null },
        }),
        onOpenOrder: () => {},
      }),
    );
    const [head = ""] = /<header class="pmc-head">[\s\S]*?<\/header>/.exec(
      html,
    ) ?? [""];
    assert.deepEqual(buttons(head), ["Export CSV"]);
    assert.match(head, /aria-haspopup="dialog"/);
  });

  it("hides the ready action under another role without bringing it back on return", () => {
    const keyOf = (role: Role) =>
      siteVisitKey(withRole(sampleSession, role), id(20));
    const from = keyOf("Manager");
    const elsewhere = keyOf("Viewer");
    const action = { label: "Open preview", run: () => {} };
    const scoped = { id: 1, text: "PDF ready", access: from, action };
    const global = { id: 2, text: "Settings saved" };
    const render = (
      message: Parameters<typeof toastFor>[0],
      access: string,
    ) => {
      const shown = toastFor(message, access);
      return shown
        ? renderToStaticMarkup(
            createElement(ToastCard, {
              message: shown,
              clock: { current: null },
              onDone: () => {},
            }),
          )
        : "";
    };

    const ready = render(scoped, from);
    assert.match(ready, /PDF ready/);
    assert.match(ready, /<button[^>]*>Open preview<\/button>/);
    assert.match(ready, /aria-label="Dismiss"/);
    assert.doesNotMatch(render(scoped, elsewhere), /PDF ready|Open preview/);
    const cleared = toastFor(scoped, elsewhere);
    assert.equal(cleared, null);
    assert.doesNotMatch(render(cleared, from), /PDF ready|Open preview/);
    assert.equal(toastFor(global, elsewhere), global);
  });

  it("scopes report toasts and the open sheet to the person's access in the parent shell", () => {
    const shell = readFileSync(new URL("shell/Shell.tsx", src), "utf8");
    const auth = readFileSync(new URL("auth/AuthApp.tsx", src), "utf8");
    const delivery = readFileSync(
      new URL("reports/delivery/ReportDelivery.tsx", src),
      "utf8",
    );
    assert.match(auth, /<Shell\s+session=\{session\}\s+sites=\{sites\}/);
    assert.match(delivery, /if \(latest\.current\.access !== access\) return;/);
    assert.match(
      delivery,
      /t\("web.report-delivery.ready", \{ format \}\)[\s\S]*?\n\s+access,\s+\);/,
    );
    assert.match(
      delivery,
      /const view = opened\?\.access === access \? opened\.view : null;/,
    );
    assert.match(
      shell,
      /eachToast\(line, \(each\) => toastFor\(each, visitKey\)\)\);\s+\}, \[visitKey\]\);/,
    );
    assert.match(
      shell,
      /<Toast\s+message=\{toastFor\(toasts\.now, visitKey\)\}[^/]*onDone=\{clearToast\}/,
    );
    for (const hook of ["ReportDelivery", "ReportViewer", "RunViewer"])
      assert.match(
        shell,
        new RegExp(`use${hook}\\(\\{\\s+site: site\\.id,\\s+access: visitKey,`),
      );
    assert.equal(
      shell.match(
        /t\("web\.report-viewer\.ready", \{ report \}\),\s+true,\s+\{[^}]*\},\s+visitKey,/g,
      )?.length,
      2,
    );
  });

  it("lands a report's notification on its run, and an export's on its file", () => {
    const shell = readFileSync(new URL("shell/Shell.tsx", src), "utf8");
    assert.match(
      shell,
      /case "report_export":\s*if \(target\.siteId !== site\.id\) \{\s*showNotifications\(\);\s*return;\s*\}\s*setPage\("reports"\);\s*reportDelivery\.openRun\(target\.run\);/,
    );
    assert.match(
      shell,
      /case "report_run":\s*if \(target\.siteId !== site\.id\) \{\s*showNotifications\(\);\s*return;\s*\}\s*setPage\("reports"\);\s*setReportPlace\(\{ kind: "run", siteId: site\.id \}\);\s*void runViewer\.open\(target\.run\);/,
    );
    assert.equal(shell.match(/exportAction=\{reportExport\}/g)?.length, 1);
    assert.match(
      shell,
      /onExport=\{\(\) => reportDelivery\.open\("export"\)\}/,
    );
    assert.equal(shell.match(/<ReportDeliverySheet\b/g)?.length, 1);
  });
});

const [figure] =
  readHandoverAnswer(
    { figures: ["f1"] },
    { id: run.id, report_id: REPORT, results: run.results },
  ) ?? [];
assert.ok(figure);
const line: ReportHandoverStatement = {
  ...figure,
  id: id(60),
  decision: "edited",
  note: "Parts arrive Monday.",
};
const handover: HandoverState = {
  phase: "ready",
  source,
  run,
  progress: null,
  cancelling: false,
  offline: false,
  saved: {
    id: id(50),
    revision: 1,
    report_id: REPORT,
    summary: [line],
    withheld: [],
    commentary: "Two people short.",
  },
  earlier: [],
  words: "Two people short.",
  busy: null,
  problem: null,
  noDraft: null,
};
const report = {
  name: "Sample report",
  source,
  run,
  saved: { id: REPORT, access: "owner" as const },
};
const panel = (
  over: Partial<HandoverState> = {},
  props: Record<string, unknown> = {},
) =>
  renderToStaticMarkup(
    createElement(HandoverPanel, {
      state: { ...handover, ...over },
      session: {},
      report,
      timeZone: TIME_ZONE,
      online: true,
      fileBusy: false,
      onPdf: () => {},
      ...props,
    }),
  );

describe("the handover panel", () => {
  it("keeps Hum's checked line apart from labelled words nobody checked", () => {
    const html = panel();
    assert.match(html, /hum-type-row-title">Backlog: 1 work order</);
    for (const [label, words] of [
      ["Chart title, not checked against the report", "Line work"],
      ["Note, not checked against the report", "Parts arrive Monday."],
    ])
      assert.match(
        html,
        new RegExp(
          `rdel-unchecked"><p class="hum-type-meta">${label}</p><p class="hum-type-body">${words}`,
        ),
      );
  });

  it("hides a line whose figure changed, with none of its old words", () => {
    const html = panel({
      run: {
        ...run,
        results: [reportBacklogResult(chart, { ...backlog, orders: [] })],
      },
    });
    assert.match(html, /hidden because its figure or filters changed/);
    assert.doesNotMatch(html, /1 work order|Parts arrive Monday/);
    assert.ok(buttons(html).includes("Remove line"));
  });

  it("locks decisions and the PDF until new filters are checked", () => {
    const html = panel(
      {},
      { report: { ...report, source: { ...source, view_id: id(7) } } },
    );
    const open = buttons(html);
    assert.ok(!open.includes("Preview PDF") && !open.includes("Reject"));
  });

  it("offers a line's records only where the page can show them", () => {
    assert.ok(!buttons(panel()).includes("Show records"));
    const html = panel({}, { onOpenFigure: () => {} });
    assert.ok(buttons(html).includes("Show records"));
  });

  it("lists a figure's records, each with its work order", async () => {
    const [result] = run.results ?? [];
    assert.ok(result);
    const records = createHandoverRecords({
      site: id(1),
      evidence: async (_site, _run, _chart, asked) => ({
        ok: true,
        value: reportEvidencePage(result, asked),
      }),
      refused: () => assert.fail("not expected"),
    });
    await records.open({ run: run.id, ask: { chart: chart.id, group: null } });
    const html = renderToStaticMarkup(
      createElement(HandoverRecordsSheet, {
        delivery: { records, timeZone: TIME_ZONE },
        report: { ...report, name: "Backlog" },
        onOpenOrder: () => {},
      }),
    );
    assert.match(html, /wk-sheet-subtitle">Backlog</);
    assert.match(html, /Sample work/);
    assert.ok(buttons(html).includes("WO-1"));
  });

  it("opens records from Backlog and PM compliance, and comes back to them", () => {
    const shell = readFileSync(new URL("shell/Shell.tsx", src), "utf8");
    assert.match(
      shell,
      /: standardReport\s*\? reportDelivery\.showRecords\s*: undefined/,
    );
    assert.match(
      shell,
      /<HandoverRecordsSheet\s+delivery=\{reportDelivery\}\s+report=\{reportShown\}\s+onOpenOrder=\{openHandoverOrder\}/,
    );
    assert.match(
      shell,
      /standardReport === "backlog"\s*\? \(\{ view: "backlog" \} as const\)\s*: \(\{ view: "pm-compliance", sheet: null \} as const\)/,
    );
    assert.match(
      shell,
      /if \(reportSource\.records\)\s*void reportDelivery\.records\.open\(\s*reportSource\.records,?\s*\);/,
    );
    assert.match(
      shell,
      /: reportSource\.records \|\| reportSource\.row\s*\? t\("web\.pm-compliance\.title"\)\s*: t\("web\.pm-recovery\.title"\)/,
    );
    assert.match(shell, /if \(!standardReport\) handoverRecords\.close\(\);/);
  });

  it("leaves commentary to write when drafting is off", () => {
    const html = panel({ saved: null, words: "", noDraft: "ai_off" });
    assert.match(html, /<textarea(?![^>]*\sdisabled)/);
    assert.match(html, /You can still write commentary/);
  });
});

const schedule: ReportSchedule = {
  id: id(30),
  report_id: REPORT,
  revision: 1,
  cadence: { kind: "weekly", weekday: 1 },
  time: "07:00",
  recipient_ids: [id(20)],
  ai_summary: false,
  time_zone: TIME_ZONE,
  next_run_at: "2026-12-28T13:00:00.000Z",
  paused: null,
};
const delivery = (n: number, name: string, retryable: boolean) => ({
  id: id(n),
  person_id: id(n + 100),
  name,
  run_at: AT,
  last_attempt_at: AT,
  skipped: null,
  retryable,
});
const scheduled: ScheduleState = {
  load: "ready",
  schedules: [schedule],
  people: [{ person_id: id(20), name: "Sample Owner" }],
  form: null,
  preview: null,
  busy: null,
  problem: null,
  deliveries: {},
};
const schedulePanel = (
  over: Partial<ScheduleState> = {},
  saved: unknown = report.saved,
) =>
  renderToStaticMarkup(
    createElement(SchedulePanel, {
      state: { ...scheduled, ...over },
      session: {},
      report: { ...report, saved },
      person: { person_id: id(20), name: "Sample Owner" },
      online: true,
    }),
  );

describe("the export sheet of a report with combined records", () => {
  const store = <T>(state: T) => ({
    current: () => state,
    subscribe: () => () => {},
  });
  const sheet = (view: string, combined?: number) =>
    renderToStaticMarkup(
      createElement(ReportDeliverySheet, {
        delivery: {
          files: {
            ...store<DeliveryState>({ kind: "idle" }),
            recoveryPending: () => false,
            leftOut: () => [],
          },
          handover: store(handover),
          schedules: store(scheduled),
          view,
          person: { person_id: id(20), name: "Sample Owner" },
          timeZone: TIME_ZONE,
          online: true,
          open: () => {},
          close: () => {},
        },
        report: { ...report, combined },
      }),
    );

  it("says before a file, handover or email what it leaves out", () => {
    for (const view of ["export", "handover", "schedule"]) {
      assert.match(sheet(view, 2), /2 cards under Combined records aren’t/);
      assert.doesNotMatch(sheet(view), /Combined records/);
    }
  });
});

describe("the schedule panel", () => {
  it("shows the next run on the site's clock", () => {
    const html = schedulePanel();
    assert.match(html, /Every Monday at 07:00/);
    assert.match(html, /Next: [^<]*Dec 2026 · 07:00/);
  });

  it("lists failed emails apart from delivered ones, and only those to send again", () => {
    const html = schedulePanel({
      deliveries: {
        [schedule.id]: {
          delivered: [delivery(41, "Sample Reader", false)],
          failed: [delivery(42, "Sample Planner", true)],
          waiting: [],
          skipped: [],
        },
      },
    });
    const failedAt = html.indexOf("Sample Planner");
    const deliveredAt = html.indexOf(">Delivered<");
    assert.ok(failedAt > 0 && deliveredAt > failedAt);
    assert.ok(html.indexOf("Sample Reader") > deliveredAt);
    assert.equal(html.match(/>Send again</g)?.length, 1);
  });

  it("explains who can schedule instead of offering it", () => {
    const shared = schedulePanel({}, { id: REPORT, access: "viewer" });
    assert.match(shared, /Only this report’s owner can schedule it/);
    assert.match(schedulePanel({}, null), /Publish this report first/);
    assert.deepEqual([...buttons(shared)], []);
  });

  it("says who can't open the report without naming them", () => {
    const form = {
      id: schedule.id,
      revision: 1,
      cadence: "daily" as const,
      weekday: 1 as const,
      day: "1",
      time: "07:00",
      recipients: [id(99)],
      aiSummary: false,
    };
    const html = schedulePanel({
      form,
      preview: {
        key: JSON.stringify({
          cadence: { kind: "daily" },
          time: "07:00",
          recipient_ids: [id(99)],
          ai_summary: false,
        }),
        value: {
          next_run_at: AT,
          time_zone: TIME_ZONE,
          mail_ready: true,
          recipients: [
            {
              person_id: id(99),
              name: null,
              state: "no_access",
              summary: null,
            },
          ],
        },
      },
    });
    assert.match(html, /Someone who can’t open this report now/);
    assert.match(html, /Can’t open the report/);
    assert.ok(!buttons(html).includes("Save schedule"));
  });
});
