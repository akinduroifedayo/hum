import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogOrder,
  type BacklogView,
  backlogReport,
  filterBacklog,
  measureBacklogBy,
  openBacklogGroup,
  openingBacklogView,
  showBacklogAs,
} from "@hum/session";
import ts from "typescript";
import { createBacklogApi } from "../src/backlog-api.ts";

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
const { BacklogReport, BacklogRow, PriorityBar } = await import(
  "../src/reports/BacklogReport.tsx"
);

const order = (
  id: string,
  title: string,
  over: Partial<BacklogOrder> = {},
): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title,
  status: "approved",
  priority: 2,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  asset: { id: "as-1", code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Line 3" }],
  assigned: [],
  ...over,
});
const backlog = (orders: BacklogOrder[]): Backlog => ({
  state: "available",
  site_id: "site-1",
  as_of: "2026-12-21T15:00:00.000Z",
  definition: "Definition words.",
  orders,
  limits: { count: null, hours: null },
});

const draw = (over: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(BacklogReport, {
      report: {
        may: true,
        online: true,
        backlog: null,
        loading: false,
        failed: null,
        retry: () => {},
        place: { current: null },
        view: openingBacklogView,
        show: () => {},
        ...over,
      },
      siteName: "Example Bottling",
      timeZone: "America/Chicago",
      views: null,
      onOpenOrder: () => {},
    }),
  );

describe("the Backlog report", () => {
  it("shows the count, definition, last refresh and every matching order", () => {
    const html = draw({
      backlog: backlog([order("1", "Inspect belt"), order("2", "Fix guard")]),
    });
    assert.match(html, /<span class="pmc-number"[^>]*>2<\/span>/);
    assert.match(html, /2 work orders/);
    assert.match(html, /No target set/);
    assert.match(html, /Definition words\./);
    assert.match(html, /Last refreshed 21 Dec 2026, 09:00/);
    assert.match(html, /Inspect belt[\s\S]*Fix guard/);
    assert.match(html, /P2 · Approved · 3 h · AST-0001 Filler F-1 · Line 3/);
  });

  it("puts the chosen measure first and keeps the other with the missing count", () => {
    const orders = [
      order("1", "Inspect belt"),
      { ...order("2", "Fix guard"), planned_headcount: null },
    ];
    const count = draw({ backlog: backlog(orders) });
    assert.match(count, /<span class="pmc-number"[^>]*>2<\/span>/);
    assert.match(count, /Labour hours: 3\.0 h · 1 missing estimate</);
    const hours = draw({
      backlog: backlog(orders),
      view: measureBacklogBy(openingBacklogView, "hours"),
    });
    assert.match(hours, /<span class="pmc-number"[^>]*>3\.0 h<\/span>/);
    assert.match(
      hours,
      /<p class="sr-only" role="status">Labour hours: 3\.0 h<\/p>/,
    );
    assert.match(hours, /2 work orders · 1 missing estimate</);
  });

  it("lists the missing estimates without changing the totals", () => {
    const orders = [
      order("1", "Inspect belt"),
      { ...order("2", "Fix guard"), planned_headcount: null },
    ];
    assert.match(draw({ backlog: backlog(orders) }), /Show missing estimates/);
    const view: BacklogView = { ...openingBacklogView, listed: "missing" };
    const missing = draw({ backlog: backlog(orders), view });
    assert.doesNotMatch(missing, /Inspect belt/);
    assert.match(missing, /Fix guard[\s\S]*Needs a crew size/);
    assert.match(missing, /<span class="pmc-number"[^>]*>2<\/span>/);
    assert.match(missing, /Show all work orders/);

    const estimated = backlog([order("1", "Inspect belt")]);
    assert.doesNotMatch(draw({ backlog: estimated }), /Show missing estimates/);
    const cleared = draw({ backlog: estimated, view });
    assert.match(cleared, /Every work order has an estimate/);
    assert.match(cleared, /Show all work orders/);
  });

  it("shows zero only for a Backlog that loaded empty", () => {
    const clear = draw({ backlog: backlog([]) });
    assert.match(clear, /<span class="pmc-number"[^>]*>0<\/span>/);
    assert.match(clear, /Backlog is clear/);

    for (const state of [
      { failed: "server_error" },
      { online: false },
      { loading: true },
    ]) {
      const html = draw(state);
      assert.doesNotMatch(html, /pmc-number|Backlog is clear/);
    }
    assert.match(draw({ failed: "server_error" }), /Couldn’t load Backlog/);
    assert.match(draw({ failed: "server_error" }), /Try again/);
    assert.match(draw({ online: false }), /Connect to Hum to load Backlog/);
  });

  it("keeps the last numbers, dated, offline and after a failed refresh", () => {
    const kept = backlog([order("1", "Inspect belt")]);
    const offline = draw({ backlog: kept, online: false });
    assert.match(offline, /No connection · loaded/);
    assert.match(offline, /Inspect belt/);
    const failed = draw({ backlog: kept, failed: "server_error" });
    assert.match(failed, /Couldn’t load Backlog/);
    assert.match(failed, /Inspect belt/);
  });

  it("shows no count or order once access ends", () => {
    const html = draw({
      may: false,
      backlog: backlog([order("1", "Inspect belt")]),
    });
    assert.match(html, /You can’t see Backlog at this site/);
    assert.doesNotMatch(html, /pmc-number|Inspect belt/);
  });

  it("opens the row's own work order", () => {
    const opened: string[] = [];
    const row = BacklogRow({
      order: order("2", "Fix guard"),
      onOpen: (id: string) => opened.push(id),
    });
    assert.equal(row.type, "button");
    row.props.onClick();
    assert.deepEqual(opened, ["2"]);
  });

  it("returns from that work order to Backlog", () => {
    const shell = readFileSync(new URL("shell/Shell.tsx", src), "utf8");
    assert.match(
      shell,
      /openWorkOrder\(orderId\);\s*setReportSource\(\{\s*siteId: site\.id,\s*orderId,\s*view: "backlog",/,
    );
    assert.match(
      shell,
      /setPage\("reports"\);\s*setReportView\(reportSource\.view\);/,
    );
  });
});

describe("the Backlog report's filters and presentations", () => {
  const mixed = backlog([
    order("1", "Inspect belt", {
      priority: 1,
      assigned: [{ id: "p-1", name: "Dana Reyes" }],
    }),
    order("2", "Fix guard"),
  ]);
  const count = (html: string) =>
    /<span class="pmc-number"[^>]*>(\d+)<\/span>/.exec(html)?.[1];

  it("shows only matches, and never judges them against a site target", () => {
    const view = filterBacklog(openingBacklogView, "assignee", "p-1");
    const html = draw({ backlog: mixed, view });
    assert.equal(count(html), "1");
    assert.match(html, /Inspect belt/);
    assert.doesNotMatch(html, /Fix guard|No target set/);
    assert.match(html, /Targets apply to the whole site/);
    assert.match(html, /Clear filters/);
    assert.doesNotMatch(draw({ backlog: mixed }), /Clear filters/);
  });

  it("measures labour and lists missing estimates among the matches only", () => {
    const orders = backlog([
      order("1", "Inspect belt", { priority: 1 }),
      order("2", "Fix guard", { planned_headcount: null }),
      order("3", "Replace seal", { priority: 1, planned_headcount: null }),
    ]);
    const p1 = filterBacklog(openingBacklogView, "priority", "1");
    const hours = draw({
      backlog: orders,
      view: measureBacklogBy(p1, "hours"),
    });
    assert.match(hours, /<span class="pmc-number"[^>]*>3\.0 h<\/span>/);
    assert.match(hours, /2 work orders · 1 missing estimate</);
    assert.match(hours, /Targets apply to the whole site/);
    assert.doesNotMatch(hours, /No target set/);

    for (const as of ["headline", "bars", "table"] as const) {
      const view = showBacklogAs({ ...p1, listed: "missing" }, as);
      const html = draw({ backlog: orders, view });
      assert.equal(count(html), "2", as);
      assert.match(html, /Replace seal/, as);
      assert.match(html, /Needs a crew size/, as);
      assert.doesNotMatch(html, /Inspect belt|Fix guard/, as);
    }

    const none = draw({
      backlog: backlog([order("1", "Inspect belt", { priority: 1 })]),
      view: { ...p1, listed: "missing" },
    });
    assert.match(none, /Every matching work order has an estimate/);
    assert.match(none, /Show all work orders/);
  });

  it("offers a clear when nothing matches, not an all-clear", () => {
    const view = filterBacklog(openingBacklogView, "priority", "4");
    const html = draw({ backlog: mixed, view });
    assert.equal(count(html), "0");
    assert.match(html, /No work orders match these filters/);
    assert.match(html, /Clear filters/);
    assert.doesNotMatch(html, /Backlog is clear/);
  });

  it("keeps the same count as a headline, bars and a table", () => {
    for (const as of ["headline", "bars", "table"] as const) {
      const html = draw({
        backlog: mixed,
        view: showBacklogAs(openingBacklogView, as),
      });
      assert.equal(count(html), "2", as);
      assert.match(html, /Inspect belt[\s\S]*Fix guard/, as);
    }
  });

  it("lists an open bar's own records", () => {
    const bars = showBacklogAs(openingBacklogView, "bars");
    const html = draw({ backlog: mixed, view: openBacklogGroup(bars, 1) });
    assert.equal(count(html), "2");
    assert.match(
      html,
      /<h2[^>]*><span aria-hidden="true">P1 · 1 work order<\/span><span class="sr-only sr-spoken"> P1, 1 work order <\/span><\/h2>/,
    );
    assert.match(html, /Inspect belt/);
    assert.doesNotMatch(html, /Fix guard/);
    assert.match(html, /Targets apply to the whole site/);
  });

  it("opens and closes a bar from its button, and leaves an empty one plain", () => {
    const { groups } = backlogReport(mixed.orders, openingBacklogView);
    const asked: (number | null)[] = [];
    const bar = (index: number, open: boolean) => {
      const group = groups[index];
      assert.ok(group);
      return PriorityBar({
        group,
        open,
        onOpen: (priority: number | null) => asked.push(priority),
      });
    };
    bar(0, false).props.onClick();
    bar(0, true).props.onClick();
    assert.deepEqual(asked, [1, null]);
    assert.equal(bar(0, true).props["aria-pressed"], true);
    assert.equal(bar(3, false).type, "div");
  });

  it("names every column and value in the table", () => {
    const html = draw({
      backlog: mixed,
      view: showBacklogAs(openingBacklogView, "table"),
    });
    for (const column of [
      "Work order",
      "Priority",
      "Status",
      "Labour hours",
      "Asset",
      "Location",
      "Assigned to",
    ])
      assert.match(html, new RegExp(`<th scope="col"[^>]*>${column}</th>`));
    // On a phone the row carries each column's name beside its value.
    assert.match(html, /<td data-name="Labour hours">3 h<\/td>/);
    assert.match(html, /<td data-name="Assigned to">Dana Reyes<\/td>/);
    assert.match(html, /<td data-name="Assigned to">No one assigned<\/td>/);
  });

  it("holds the measure, its figure and how it is counted in one panel", () => {
    const [, overview = ""] =
      /<div class="blg-overview wash-card">([\s\S]*?)<\/details><\/div>/.exec(
        draw({ backlog: mixed }),
      ) ?? [];
    assert.match(overview, /role="radiogroup"[\s\S]*pmc-number[\s\S]*<details/);
    assert.match(overview, /How this is counted/);
    assert.doesNotMatch(overview, /wash-card/);
  });

  it("keeps the filters in one row with one clear at its end", () => {
    const row = (html: string) =>
      /<section class="pmc-filters">([\s\S]*?)<\/section>/.exec(html)?.[1] ??
      "";
    const view = filterBacklog(openingBacklogView, "priority", "1");
    const filtered = row(draw({ backlog: mixed, view }));
    assert.match(filtered, /Priority bars[\s\S]*Clear filters<\/button>$/);
    assert.doesNotMatch(row(draw({ backlog: mixed })), /Clear filters/);
  });

  it("shows its title, controls and a waiting Refresh before the first answer", () => {
    const view = filterBacklog(openingBacklogView, "asset", "as-1");
    const html = draw({ loading: true, view });
    assert.match(html, /<h1[^>]*>Backlog<\/h1>/);
    assert.match(html, /<button[^>]*disabled=""[^>]*>[\s\S]*?Refresh/);
    assert.match(
      html,
      /Filter Backlog[\s\S]*Priority bars[\s\S]*Clear filters/,
    );
    assert.match(html, /role="status" aria-busy="true"/);
    assert.doesNotMatch(
      html,
      /pmc-number|Backlog is clear|No work orders match|Not in Backlog now/,
    );
    const failed = draw({ failed: "server_error" });
    assert.doesNotMatch(failed, /Filter Backlog|pmc-number|hum-skeleton/);
  });

  it("hides the controls for an unfiltered Backlog that is clear", () => {
    for (const as of ["headline", "bars", "table"] as const) {
      const html = draw({
        backlog: backlog([]),
        view: showBacklogAs(openingBacklogView, as),
      });
      assert.match(html, /Backlog is clear/, as);
      assert.match(html, /No target set/, as);
      assert.doesNotMatch(
        html,
        /Filter Backlog|Clear filters|Priority bars/,
        as,
      );
    }
  });

  it("keeps a chosen filter and its clear when every order leaves Backlog", () => {
    for (const as of ["headline", "bars", "table"] as const) {
      const view = showBacklogAs(
        filterBacklog(openingBacklogView, "asset", "as-1"),
        as,
      );
      const html = draw({ backlog: backlog([]), view });
      assert.equal(count(html), "0", as);
      assert.match(html, /Filter Backlog/, as);
      assert.match(html, /value="Not in Backlog now"/, as);
      assert.match(html, /Targets apply to the whole site/, as);
      assert.match(html, /No work orders match these filters/, as);
      assert.equal(html.match(/Clear filters/g)?.length, 1, as);
      assert.doesNotMatch(html, /Backlog is clear|No target set/, as);
    }
  });
});

describe("the Backlog read", () => {
  const answered = (status: number, body: unknown) =>
    createBacklogApi(async (path) => {
      assert.equal(path, "/api/sites/site-1/backlog");
      return new Response(JSON.stringify(body), { status });
    }).read("site-1");

  it("tells zero, a refusal, an unavailable answer and a failure apart", async () => {
    const empty = backlog([]);
    assert.deepEqual(await answered(200, empty), { ok: true, value: empty });
    assert.deepEqual(await answered(404, { error: "not_found" }), {
      ok: false,
      error: { error: "not_found" },
    });
    for (const [status, body] of [
      [500, null],
      [200, { ...empty, state: "unavailable", reason: "before_history" }],
      [200, {}],
    ] as const)
      assert.partialDeepStrictEqual(await answered(status, body), {
        ok: false,
        error: { error: "server_error" },
      });
  });
});
