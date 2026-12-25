import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import {
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  type ReportCombinationAnswer,
  type ReportContent,
  reportBacklogResult,
  reportComplianceResult,
  reportFields,
  reportMeasureLabel,
  type SavedReport,
} from "@hum/session";
import ts from "typescript";
import { showChartAs } from "../src/reports/builder/builder-edits.ts";
import { newCalculation } from "../src/reports/builder/formula-edits.ts";
import { createFormulaLibrary } from "../src/reports/builder/formula-library.ts";
import {
  createReportAuthor,
  type ReportAuthorApi,
  type ReportAuthorState,
} from "../src/reports/builder/report-author.ts";
import {
  groupBy,
  newCombination,
} from "../src/reports/combined/combined-edits.ts";
import type { Loaded } from "../src/reports/combined/combined-loader.ts";
import { choices, deep, unmountAll } from "./drive-component.ts";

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
const { ReportBuilderView } = await import(
  "../src/reports/builder/ReportBuilder.tsx"
);
const { ChartPreview } = await import(
  "../src/reports/builder/ChartPreview.tsx"
);
const { FormulaEditor } = await import(
  "../src/reports/builder/FormulaEditor.tsx"
);
const { ReportInspector } = await import(
  "../src/reports/builder/ReportInspector.tsx"
);
const { CombinedResult } = await import(
  "../src/reports/combined/CombinedResult.tsx"
);
const { CombinedSettings } = await import(
  "../src/reports/combined/CombinedPanel.tsx"
);

const id = (n: number) =>
  `60000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const chart = groupReportChart(
  newReportChart(id(1), "backlog_count"),
  "priority",
);
const published: SavedReport = {
  id: id(2),
  name: "Open work",
  definition: { charts: [chart] },
  revision: 1,
  access: "owner",
};
const none = async () =>
  ({ ok: false, error: { error: "server_error" } }) as const;
const api: ReportAuthorApi & { list: typeof none } = {
  ask: none,
  open: none,
  drafts: none,
  saveDraft: none,
  discardDraft: none,
  publish: none,
  start: none,
  run: none,
  cancel: none,
  list: none,
};

type Over = Partial<Omit<ReportAuthorState, "draft">>;

function session(over: Over = {}, content: ReportContent = published) {
  const author = createReportAuthor({
    site: "s1",
    start: {
      report_id: published.id,
      published,
      draft: null,
      content: { name: content.name, definition: content.definition },
    },
    api,
    wait: () => new Promise(() => {}),
  });
  author.session.select(chart.id);
  return {
    state: "open" as const,
    author,
    now: { ...author.current(), ...over },
    edit: () => {},
  };
}
const builder = (over?: Over, content?: ReportContent) =>
  renderToStaticMarkup(
    createElement(ReportBuilderView, {
      view: session(over, content),
      api,
      site: "s1",
      timeZone: "America/Chicago",
      onClose: () => {},
    }),
  );
const inspector = (over?: Over) =>
  renderToStaticMarkup(
    createElement(ReportInspector, {
      open: session(over),
      chart: chart.id,
      onClose: () => {},
    }),
  );
const buttonNamed = (html: string, words: string) =>
  html
    .match(/<button[^>]*>.*?<\/button>/gs)
    ?.find((button) => button.replace(/<[^>]*>/g, "").trim() === words) ?? "";
const isOff = (button: string) => /<button[^>]* disabled=""/.test(button);

afterEach(unmountAll);

describe("the report builder", () => {
  it("shows the page, the chosen chart's settings and nothing to publish yet", () => {
    const html = builder();
    assert.match(html, /<h1[^>]*>Edit Open work<\/h1>/);
    assert.match(html, /Page 1/);
    assert.match(html, /Chart title/);
    assert.match(html, /Break down by/);
    const publish = buttonNamed(html, "Publish");
    assert.ok(publish);
    assert.ok(isOff(publish));
    assert.ok(isOff(buttonNamed(html, "Undo")));
  });

  it("offers a button for each move a drag can make", () => {
    const html = builder();
    assert.match(html, /aria-label="Move [^"]+ earlier"/);
    assert.match(html, /aria-label="Move [^"]+ later"/);
    assert.match(html, /Width of /);
    assert.match(html, /Height of /);
  });

  it("shows the figures it has and how they are worked out", () => {
    const headline = newReportChart(chart.id, "backlog_count");
    assert.ok(isReportBacklogChart(headline));
    const preview = {
      ...session().now.preview,
      results: [
        reportBacklogResult(headline, {
          state: "available",
          site_id: "site-1",
          as_of: "2026-12-21T15:00:00.000Z",
          definition: "Definition words.",
          orders: [
            {
              id: id(20),
              code: "WO-20",
              title: "Inspect belt",
              status: "approved",
              priority: 2,
              scheduled_day: null,
              scheduled_shift_id: null,
              estimated_hours: 1.5,
              planned_headcount: 2,
              labour_hours_override: null,
              asset: { id: id(21), code: "AST-0001", name: "Filler F-1" },
              locations: [],
              assigned: [],
            },
          ],
          limits: { count: null, hours: null },
        }),
      ],
    };
    const html = builder({ preview });
    assert.match(html, /<strong>1 /);
    assert.match(html, /How this is worked out/);
  });

  it("names both scales and both series of a bar and line chart", () => {
    const combo = showChartAs(newReportChart(id(6), "pm_compliance"), "combo");
    assert.ok(combo.measure === "pm_compliance");
    const { options } = combo;
    assert.ok(options?.view === "combo");
    const { axes } = options;
    const result = reportComplianceResult(
      {
        ...combo,
        options: {
          ...options,
          axes: {
            x: "Day due",
            y: { ...axes.y, title: "On time rate" },
            bars: { ...axes.bars, title: "Cycles due" },
          },
        },
      },
      "2026-12-22T15:00:00.000Z",
      {
        range: { from: "2026-12-21", to: "2026-12-22", today: "2026-12-22" },
        definition: {
          metric: "On time over due",
          target: null,
          route: "Per stop",
        },
        cycles: [
          {
            pm: {
              id: id(30),
              number: "PM-1",
              name: "Sample plan",
              kind: "asset",
              mode: "fixed",
            },
            asset: { id: id(21), code: "AST-0001", name: "Filler F-1" },
            crew: null,
            cycle: 1,
            due_on: "2026-12-21",
            due_reading: null,
            on: "2026-12-21",
            outcome: "on_time",
            still_open: false,
            work_order: null,
            done_on: null,
            window_closed_on: null,
            days_after_window: null,
            reason: null,
            by: null,
            at: null,
          },
        ],
      },
    );
    const html = renderToStaticMarkup(
      createElement(ChartPreview, {
        result,
        name: "On time",
        timeZone: "America/Chicago",
      }),
    );
    assert.match(
      html,
      /<span[^>]*>On time rate<\/span><span[^>]*>Cycles due<\/span>/,
    );
    assert.match(html, />Day due<\/p>/);
    for (const series of ["Due", reportMeasureLabel("pm_compliance")]) {
      assert.ok(html.includes(`${series}</li>`), `${series} in the legend`);
      assert.ok(html.includes(`${series}</th>`), `${series} in the table`);
    }
  });

  it("lets the author settle a conflict without losing either side", () => {
    const html = builder({ changed: true, problem: "published_since" });
    assert.match(html, /Someone published this report after you began/);
    assert.ok(buttonNamed(html, "Keep mine"));
    assert.ok(buttonNamed(html, "Use the published version"));
    assert.doesNotMatch(html, /It changed again/);
    assert.match(
      builder({ changed: true, problem: "changed", conflict_moved: true }),
      /It changed again before your choice was saved/,
    );
  });

  it("shows progress that can be stopped", () => {
    const { preview } = session().now;
    const html = builder({
      preview: { ...preview, running: true, progress: { done: 1, total: 4 } },
    });
    assert.match(html, /aria-label="1 of 4 charts ready"/);
    assert.ok(buttonNamed(html, "Stop updating"));
  });

  it("asks for a replacement for a chart it can't read", () => {
    const html = builder(undefined, {
      name: "Open work",
      definition: {
        charts: [
          { id: id(5), title: "Old", unresolved: { measure: "retired" } },
        ],
      },
    });
    assert.match(html, /Hum can’t read this chart’s measure, “retired”/);
    assert.match(html, /Choose a measure/);
  });

  it("lists built-in formulas apart from the person's own of the same name", async () => {
    const mine = { ...newCalculation("Count"), id: id(40), revision: 1 };
    const library = createFormulaLibrary("s1", {
      list: async () => ({ ok: true, value: [mine] }),
      save: none,
    });
    await library.load();
    const props = {
      measure: "backlog_count" as const,
      value: newCalculation("Open jobs"),
      library,
      timeZone: "America/Chicago",
      disabled: false,
      applyLabel: "Use formula",
      onApply: () => {},
    };
    const offered = choices(deep(FormulaEditor, props), "Start from a formula");
    const under = (heading: string) =>
      offered.filter((each) => each.under === heading).map((c) => c.value);
    assert.ok(under("Built in").includes("built_in:count"));
    assert.deepEqual(under("My formulas"), [`personal:${mine.id}`]);
    const html = renderToStaticMarkup(createElement(FormulaEditor, props));
    assert.match(html, /Only you see your formulas/);
    assert.ok(!isOff(buttonNamed(html, "Save to my formulas")));
  });

  it("lets the author keep a shared report's formula as their own", () => {
    const html = builder(undefined, {
      name: published.name,
      definition: {
        charts: [{ ...chart, calculation: newCalculation("Open jobs") }],
      },
    });
    assert.match(html, /Start from a formula/);
    assert.ok(!isOff(buttonNamed(html, "Save to my formulas")));
  });

  it("keeps nothing on screen once access ends", () => {
    const html = builder({ closed: true });
    assert.match(html, /isn’t available to you/);
    assert.doesNotMatch(html, /Open work/);
  });
});

describe("combined records in the builder", () => {
  const item = groupBy(newCombination(id(70)), "work_order.status");
  const answer: ReportCombinationAnswer = {
    as_of: "2026-12-22T10:00:00.000Z",
    period: { from: "2026-12-16", to: "2026-12-22" },
    words: { measures: ["Work orders"], group: "Status", filters: [] },
    figures: {
      state: "available",
      coverage: { complete: true },
      totals: [{ value: 3, unit: { kind: "count" }, missing: 0 }],
      overlaps: [false],
      groups: [
        {
          label: "Approved",
          figures: [{ value: 3, unit: { kind: "count" }, missing: 0 }],
          assets: { count: 0, rows: [] },
          work_orders: { count: 0, rows: [] },
        },
      ],
      groups_count: 1,
      assets: { count: 0, rows: [] },
      work_orders: {
        count: 3,
        rows: [{ id: id(71), code: "WO-71", name: "Inspect belt" }],
      },
      left_out: { labour: 0, parts: 0 },
    },
    credit: {
      method: "hours",
      work_orders: 3,
      credited: 2,
      uncredited: { count: 1, rows: [] },
      running: 0,
      overlaps: false,
      people: [
        {
          id: id(72),
          name: "Sample Dana",
          credit: 0.75,
          work_orders: { count: 1, rows: [] },
        },
      ],
    },
  };
  const result = (now: Loaded<ReportCombinationAnswer>, chart = item.chart) =>
    renderToStaticMarkup(
      createElement(CombinedResult, {
        item: { ...item, chart },
        name: "Work orders by Status",
        now,
        timeZone: "America/Chicago",
        onRetry: () => {},
        onOpenOrder: () => {},
      }),
    );

  it("has a button to start, and shows the ones the report holds", () => {
    assert.ok(!isOff(buttonNamed(builder(), "Combine records")));
    assert.doesNotMatch(builder(), /Combined records/);
    const html = builder(undefined, {
      name: "Open work",
      definition: { charts: [chart], combined: [item] },
    });
    assert.match(html, /<h2[^>]*>Combined records<\/h2>/);
    assert.match(html, /Working out the figures/);
    assert.ok(buttonNamed(html, "Edit"));
  });

  it("shows totals, groups, credit and the records behind them", () => {
    const now = { value: answer, loading: false, problem: null };
    for (const kind of ["bar", "table"] as const) {
      const html = result(now, kind);
      assert.match(html, /<dt>Work orders<\/dt><dd><strong>3<\/strong>/);
      assert.match(html, /<th scope="row">Approved<\/th><td[^>]*>3<\/td>/);
      assert.match(html, /<th scope="row">Sample Dana<\/th><td>0\.75<\/td>/);
      assert.match(html, /2 of 3 work orders credited/);
      assert.match(html, /No time logged: 1 work order without credit/);
      assert.match(html, /WO-71 Inspect belt<\/button>/);
      assert.match(html, /2 more can’t be listed here/);
    }
  });

  it("names the card's own dates, filters and time beside the figures", () => {
    const html = result({ value: answer, loading: false, problem: null });
    assert.match(html, /Work orders raised [^<]*2026[^<]*<\/li>/);
    assert.match(html, /<li>No filters<\/li>/);
    assert.match(html, /Records read 22 Dec 2026 · 04:00/);
    assert.match(html, /Records read 22 Dec 2026, 04:00/);
    const report = builder(undefined, {
      name: "Open work",
      definition: { charts: [chart], combined: [item] },
    });
    assert.match(report, /own dates and filters\. The report’s period/);
  });

  it("offers the rest of a long list, then says what it can't list", () => {
    assert.ok(answer.figures.state === "available");
    const rows = Array.from({ length: 25 }, (_, n) => ({
      id: id(200 + n),
      code: `WO-${200 + n}`,
      name: "Inspect belt",
    }));
    const html = result({
      value: {
        ...answer,
        figures: { ...answer.figures, work_orders: { count: 40, rows } },
      },
      loading: false,
      problem: null,
    });
    assert.ok(buttonNamed(html, "Work orders: show 10 more"));
    assert.match(html, /WO-209 /);
    assert.doesNotMatch(html, /WO-210 /);
    assert.match(html, /15 more can’t be listed here/);
  });

  it("offers another try when it helps and shows nothing once access ends", () => {
    const failed = result({
      value: null,
      loading: false,
      problem: "server_error",
    });
    assert.ok(buttonNamed(failed, "Try again"));
    const gone = result({ value: null, loading: false, problem: "gone" });
    assert.match(gone, /aren’t available to you/);
    assert.equal(buttonNamed(gone, "Try again"), "");
    assert.doesNotMatch(gone, /WO-71|Sample Dana/);
  });

  it("guides the choices and says why some don't fit", () => {
    const props = {
      item: newCombination(id(70)),
      fields: reportFields([]),
      timeZone: "America/Chicago",
      disabled: false,
      onChange: () => {},
      onRemove: () => {},
    };
    const html = renderToStaticMarkup(createElement(CombinedSettings, props));
    for (const words of [
      "Assets to include",
      "Hours worked",
      "Choose a breakdown to use bars.",
      "Give credit to",
    ])
      assert.ok(html.includes(words), words);
    const drawn = deep(CombinedSettings, props);
    for (const [list, words, off] of [
      ["Assets to include", "Without work orders", false],
      [
        "Total or average a field",
        "Only number fields can be calculated.",
        true,
      ],
      ["Break down by", "Status (work order)", false],
      ["Give credit to", "Share of hours worked", false],
    ] as const)
      assert.ok(
        choices(drawn, list).some(
          (choice) => choice.words.includes(words) && choice.off === off,
        ),
        `${list}: ${words}`,
      );
  });
});

describe("the inspector beside a report", () => {
  it("has the quick settings, Cancel and Save changes", () => {
    const html = inspector();
    assert.match(html, /<aside[^>]*aria-labelledby/);
    for (const words of [
      "Edit report",
      "Chart title",
      "Chart type",
      "Chart height",
      "Compare with previous period",
      "Restore defaults",
    ])
      assert.ok(html.includes(words), words);
    assert.ok(isOff(buttonNamed(html, "Save changes")));
    assert.ok(!isOff(buttonNamed(html, "Cancel")));
  });

  it("saves only a change", () => {
    const html = inspector({ changed: true });
    assert.ok(!isOff(buttonNamed(html, "Save changes")));
  });

  it("says when Save would also publish earlier changes", () => {
    const html = inspector({ changed: true, recovered: true });
    assert.match(html, /Saving publishes them too/);
  });
});
