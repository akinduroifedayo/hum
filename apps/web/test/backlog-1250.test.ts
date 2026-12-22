import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import type { Backlog, BacklogOrder } from "@hum/session";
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
const { BacklogReport, BacklogRow } = await import(
  "../src/reports/BacklogReport.tsx"
);

const order = (id: string, title: string): BacklogOrder => ({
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
        measure: "count",
        setMeasure: () => {},
        missingOnly: false,
        setMissingOnly: () => {},
        ...over,
      },
      siteName: "Example Bottling",
      timeZone: "America/Chicago",
      narrow: false,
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
    const hours = draw({ backlog: backlog(orders), measure: "hours" });
    assert.match(hours, /<span class="pmc-number"[^>]*>3\.0 h<\/span>/);
    assert.match(hours, /<p class="sr-only">Labour hours: 3\.0 h<\/p>/);
    assert.match(hours, /2 work orders · 1 missing estimate</);
  });

  it("lists the missing estimates without changing the totals", () => {
    const orders = [
      order("1", "Inspect belt"),
      { ...order("2", "Fix guard"), planned_headcount: null },
    ];
    assert.match(draw({ backlog: backlog(orders) }), /Show missing estimates/);
    const missing = draw({ backlog: backlog(orders), missingOnly: true });
    assert.doesNotMatch(missing, /Inspect belt/);
    assert.match(missing, /Fix guard[\s\S]*Needs a crew size/);
    assert.match(missing, /<span class="pmc-number"[^>]*>2<\/span>/);
    assert.match(missing, /Show all work orders/);

    const estimated = backlog([order("1", "Inspect belt")]);
    assert.doesNotMatch(draw({ backlog: estimated }), /Show missing estimates/);
    const cleared = draw({ backlog: estimated, missingOnly: true });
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
