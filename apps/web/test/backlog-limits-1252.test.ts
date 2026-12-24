import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogLimits,
  type BacklogOrder,
  type BacklogView,
  backlogPresentations,
  clearBacklogFilters,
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
const { BacklogReport } = await import("../src/reports/BacklogReport.tsx");
const { LimitField } = await import("../src/sites/SiteBacklogLimits.tsx");

const order = (id: string, hours: number | null): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 2,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: hours,
  asset: { id: "as-1", code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Line 3" }],
  assigned: [],
});
const backlog = (hours: (number | null)[], limits: BacklogLimits): Backlog => ({
  state: "available",
  site_id: "site-1",
  as_of: "2026-12-21T15:00:00.000Z",
  definition: "Definition words.",
  orders: hours.map((h, i) => order(String(i + 1), h)),
  limits,
});

const draw = (value: Backlog, over: Record<string, unknown> = {}): string =>
  renderToStaticMarkup(
    createElement(BacklogReport, {
      report: {
        may: true,
        online: true,
        backlog: value,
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
const targets = (html: string) => {
  const list = /<ul class="pmc-limits">([\s\S]*?)<\/ul>/.exec(html)?.[1];
  assert.ok(list);
  return [...list.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, row = ""]) =>
    row
      .replace(/<svg[\s\S]*?<\/svg>/g, "")
      .split(/<[^>]*>/)
      .filter(Boolean),
  );
};
/** A missed target is said in words and amber; no panel rises above another. */
const lifted = (html: string) => /class="[^"]*\blift\b/.test(html);

describe("both Backlog limits on the web report", () => {
  const over = backlog([30, 1], { count: 1, hours: 10 });
  const both = [
    ["Labour hours", "target at most 10.0 h", "Over target"],
    ["Work orders", "target at most 1", "Over target"],
  ];

  it("keeps both states when the measure changes, the larger overrun first", () => {
    for (const measure of ["count", "hours"] as const) {
      const html = draw(over, {
        view: measureBacklogBy(openingBacklogView, measure),
      });
      assert.deepEqual(targets(html), both, measure);
      assert.equal(html.match(/pmc-state is-amber/g)?.length, 2, measure);
      assert.equal(lifted(html), false, measure);
    }
  });

  it("puts the count first when both overruns are equal, whichever measure leads", () => {
    const tied = backlog([10, 10], { count: 1, hours: 10 });
    for (const measure of ["count", "hours"] as const) {
      const html = draw(tied, {
        view: measureBacklogBy(openingBacklogView, measure),
      });
      assert.deepEqual(
        targets(html),
        [
          ["Work orders", "target at most 1", "Over target"],
          ["Labour hours", "target at most 10.0 h", "Over target"],
        ],
        measure,
      );
    }
  });

  it("measures filtered orders without a target, state or defined limit", () => {
    const mixed: Backlog = {
      ...over,
      orders: [
        order("1", 30),
        { ...order("2", 12), priority: 1 },
        { ...order("3", null), priority: 1 },
      ],
    };
    const p1 = filterBacklog(openingBacklogView, "priority", "1");
    for (const as of backlogPresentations) {
      const view: BacklogView = showBacklogAs(p1, as);
      const count = draw(mixed, { view });
      assert.match(count, /<span class="pmc-number"[^>]*>2<\/span>/, as);
      assert.match(count, /Labour hours: 12\.0 h · 1 missing estimate</, as);
      const hours = draw(mixed, { view: measureBacklogBy(view, "hours") });
      assert.match(hours, /<span class="pmc-number"[^>]*>12\.0 h<\/span>/, as);
      assert.match(hours, /2 work orders · 1 missing estimate</, as);
      for (const html of [count, hours]) {
        assert.match(html, /Targets apply to the whole site/, as);
        assert.doesNotMatch(
          html,
          /pmc-limits|target at most|Target: at most|Over target|On target|No data|No target set/,
          as,
        );
        assert.equal(lifted(html), false, as);
      }
    }
  });

  it("never judges an empty filtered view, and judges the empty site once cleared", () => {
    const empty = backlog([], { count: 1, hours: 10 });
    const filtered = filterBacklog(openingBacklogView, "asset", "as-1");
    for (const as of backlogPresentations)
      for (const measure of ["count", "hours"] as const) {
        const view = measureBacklogBy(showBacklogAs(filtered, as), measure);
        const html = draw(empty, { view });
        assert.match(html, /Targets apply to the whole site/, as);
        assert.match(html, /value="Not in Backlog now"/, as);
        assert.match(html, /No work orders match these filters/, as);
        assert.equal(html.match(/Clear filters/g)?.length, 1, as);
        assert.doesNotMatch(
          html,
          /pmc-limits|target at most|Target: at most|Over target|On target|No data|No target set|Backlog is clear/,
          as,
        );
        assert.equal(lifted(html), false, as);

        const cleared = draw(empty, { view: clearBacklogFilters(view) });
        assert.deepEqual(
          targets(cleared),
          [
            ["Work orders", "target at most 1", "On target"],
            ["Labour hours", "target at most 10.0 h", "On target"],
          ],
          as,
        );
        assert.match(cleared, /Backlog is clear/, as);
        assert.match(cleared, /Target: at most 1 work order\./, as);
        assert.doesNotMatch(
          cleared,
          /Targets apply to the whole site|Clear filters/,
          as,
        );
      }
  });

  it("judges the whole site, never the open priority group", () => {
    const value: Backlog = {
      ...over,
      orders: [order("1", 30), { ...order("2", 1), priority: 1 }],
    };
    const bars = showBacklogAs(openingBacklogView, "bars");
    const html = draw(value, { view: openBacklogGroup(bars, 1) });
    assert.deepEqual(targets(html), both);
    const [, plates = ""] = html.split("By priority");
    assert.match(plates, /Targets apply to the whole site/);
    assert.match(plates, /Job 2/);
    assert.doesNotMatch(plates, /Job 1|target at most|Over target/);
  });

  it("judges the whole site while the list shows only missing estimates", () => {
    const value = backlog([30, null], { count: 1, hours: 10 });
    const view: BacklogView = { ...openingBacklogView, listed: "missing" };
    const missing = draw(value, { view });
    assert.doesNotMatch(missing, /Job 1/);
    assert.deepEqual(targets(missing), targets(draw(value)));
  });

  it("judges the count, not incomplete hours, and still shows what is known", () => {
    const html = draw(backlog([4, null], { count: 2, hours: 10 }));
    assert.deepEqual(targets(html), [
      ["Work orders", "target at most 2", "On target"],
      ["Labour hours", "target at most 10.0 h", "No data"],
    ]);
    assert.match(html, /Labour hours: 4\.0 h · 1 missing estimate</);
    assert.equal(lifted(html), false);
  });

  it("says No target set for a cleared limit, over No data", () => {
    assert.deepEqual(
      targets(draw(backlog([null], { count: null, hours: null }))),
      [
        ["Work orders", "No target set"],
        ["Labour hours", "No target set"],
      ],
    );
  });

  it("states each limit in the definition", () => {
    assert.match(
      draw(over),
      /Definition words\. Target: at most 1 work order\. Target: at most 10\.0 labour hours\./,
    );
  });

  it("keeps old targets and states on an old copy", () => {
    for (const old of [{ online: false }, { failed: "server_error" }]) {
      const html = draw(over, old);
      assert.deepEqual(targets(html), both);
      assert.equal(lifted(html), false);
    }
  });
});

describe("the web's Backlog limit settings", () => {
  it("shows each saved limit in its own form, with nothing to save yet", () => {
    const field = (measure: string, saved: number | null): string =>
      renderToStaticMarkup(
        createElement(LimitField, {
          measure,
          saved,
          online: true,
          save: async () => null,
        }),
      );
    const count = field("count", 20);
    assert.match(count, /Backlog limit \(work orders\)/);
    assert.match(count, /value="20"/);
    assert.match(count, /<button[^>]*disabled/);
    assert.match(field("hours", null), /value=""/);
  });

  it("reads the limits, and saves only the one named", async () => {
    const asked: unknown[] = [];
    const value = { count: null, hours: 150 };
    const api = createBacklogApi(async (path, init) => {
      asked.push([init?.method, path, init?.body]);
      return new Response(JSON.stringify(value), { status: 200 });
    });
    assert.deepEqual(await api.limits("site-1"), { ok: true, value });
    assert.deepEqual(await api.saveLimits("site-1", { count: null }), {
      ok: true,
      value,
    });
    const path = "/api/sites/site-1/backlog-limits";
    assert.deepEqual(asked, [
      ["GET", path, undefined],
      ["PATCH", path, '{"count":null}'],
    ]);
  });

  it("passes on a refused save", async () => {
    const api = createBacklogApi(
      async () =>
        new Response(JSON.stringify({ error: "role_refused" }), {
          status: 403,
        }),
    );
    assert.deepEqual(await api.saveLimits("site-1", { hours: 10 }), {
      ok: false,
      error: { error: "role_refused" },
    });
  });
});
