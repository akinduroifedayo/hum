import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  openingPmComplianceView,
  type PmComplianceAnswer,
  type PmComplianceFilters,
  type PmComplianceTotals,
  type PmComplianceViewSettings,
} from "@hum/session";
import ts from "typescript";
import { createPmComplianceApi } from "../src/pm-compliance-api.ts";
import {
  noPmComplianceFilters,
  pmComplianceAskKey,
  pmComplianceCyclesQuery,
  pmComplianceFilterChoices,
  pmComplianceFiltered,
  pmComplianceLead,
} from "../src/pm-compliance-filters.ts";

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
const { PmComplianceReport } = await import(
  "../src/reports/PmComplianceReport.tsx"
);

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const range = { kind: "days", days: 30 } as const;
const days = { id: uuid(1), name: "Days" };
const sealer = {
  id: uuid(2),
  name: "Case sealer",
  code: "CS-3",
  location: { id: uuid(3), name: "Line 3", code: "L3" },
};
const plan = {
  id: uuid(4),
  number: "PM-0042",
  name: "Lubricate drive",
  kind: "asset",
  mode: "fixed",
} as const;
const totals: PmComplianceTotals = {
  due: 10,
  left_out: 0,
  rate: 90,
  counts: {
    on_time: 9,
    early: 0,
    late: 1,
    overdue: 0,
    skipped: 0,
    paused: 0,
    switched_off: 0,
  },
  shares: { on_time: 90, early: 0, late: 10, overdue: 0, skipped: 0 },
};
const period = { from: "2026-11-13", to: "2026-12-12", due: 10, on_time: 9 };
const whole: PmComplianceAnswer = {
  range: { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" },
  site: {
    ...totals,
    target: 95,
    state: "below_target",
    more_on_time_needed: 1,
  },
  crews: [
    { ...totals, crew: days },
    { ...totals, crew: null },
  ],
  assets: [{ ...totals, asset: sealer }],
  locations: [
    { ...totals, location: sealer.location },
    { ...totals, location: null },
  ],
  plans: [{ ...totals, plan }],
  switched_off: { pms: 0, cycles: 0, list: [] },
  assets_with_cycles: 1,
  periods: [period],
  comparison: {
    previous: {
      from: "2026-10-14",
      to: "2026-11-12",
      due: 10,
      on_time: 8,
      left_out: 0,
    },
    recorded_from: null,
    trend: { current: [], previous: [] },
  },
  definition: { metric: "Metric words.", target: null, route: "Route words." },
};
const part: PmComplianceAnswer = {
  ...whole,
  scope: "subset",
  site: {
    ...totals,
    target: null,
    state: "no_target_set",
    more_on_time_needed: null,
  },
};
const forDays: PmComplianceFilters = {
  ...noPmComplianceFilters,
  crew: days.id,
};

describe("the cycles behind a filtered number", () => {
  it("keeps every filter beside the row that was opened", () => {
    assert.equal(
      pmComplianceCyclesQuery(
        range,
        { number: "late", group: { kind: "asset", asset: sealer } },
        forDays,
      ),
      `days=30&outcome=late&asset=${sealer.id}&crew=${days.id}`,
    );
  });

  it("names a field once when the row is what the filter keeps", () => {
    assert.equal(
      pmComplianceCyclesQuery(
        range,
        { number: "due", group: { kind: "crew", crew: days } },
        forDays,
      ),
      `days=30&crew=${days.id}`,
    );
  });

  it("asks the server for the filtered cycles", async () => {
    const paths: string[] = [];
    const api = createPmComplianceApi(async (path) => {
      paths.push(String(path));
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
      });
    });
    const scope = { number: "due", group: { kind: "site" } } as const;
    await api.cycles("s1", range, scope, { ...forDays, location: "none" });
    await api.cycles("s1", range, scope);
    assert.deepEqual(paths, [
      `/api/sites/s1/pm-compliance/cycles?days=30&crew=${days.id}&location=none`,
      "/api/sites/s1/pm-compliance/cycles?days=30",
    ]);
  });
});

describe("what a filter can pick", () => {
  it("offers only what the report shows, with no crew and no location", () => {
    const choices = pmComplianceFilterChoices(whole, noPmComplianceFilters);
    assert.deepEqual(choices.crew, [days, { id: "none", name: "No crew" }]);
    assert.deepEqual(
      choices.location.map(({ id }) => id),
      [sealer.location.id, "none"],
    );
    assert.deepEqual(choices.plan, [
      { id: plan.id, name: plan.name, code: plan.number },
    ]);
  });

  it("keeps a saved choice it can't see, without naming the record", () => {
    const { asset } = pmComplianceFilterChoices(whole, {
      ...noPmComplianceFilters,
      asset: uuid(9),
    });
    assert.deepEqual(asset.at(-1), { id: uuid(9), name: "Not in these dates" });
  });

  it("knows a filtered view from the whole site", () => {
    assert.equal(pmComplianceFiltered(noPmComplianceFilters), false);
    assert.equal(pmComplianceFiltered(forDays), true);
  });
});

it("gives way to the headline when the chosen part has nothing to draw", () => {
  assert.equal(pmComplianceLead("timeline", whole), "timeline");
  assert.equal(
    pmComplianceLead("timeline", { ...whole, site: { ...whole.site, due: 0 } }),
    "headline",
  );
  const { comparison: _, ...older } = whole;
  assert.equal(pmComplianceLead("comparison", whole), "comparison");
  assert.equal(pmComplianceLead("comparison", older), "headline");
});

describe("the PM compliance report", () => {
  const nothing = () => {};
  const draw = (
    value: PmComplianceAnswer,
    settings: Partial<PmComplianceViewSettings> = {},
    over: Record<string, unknown> = {},
  ) => {
    const shown = { ...openingPmComplianceView, ...settings };
    return renderToStaticMarkup(
      createElement(PmComplianceReport, {
        pmc: {
          place: {
            current: { ask: "", tables: {}, top: null, cycle: null },
          },
          may: true,
          online: true,
          range: shown.range,
          settings: shown,
          filtered: pmComplianceFiltered(shown.filters),
          choices: pmComplianceFilterChoices(whole, shown.filters),
          filterResets: 0,
          report: {
            site: "s1",
            range: shown.range,
            filters: shown.filters,
            value,
            at: "2026-12-12T10:00:00.000Z",
          },
          recovery: {
            saved: undefined,
            failed: null,
            busy: false,
            reload: nothing,
            put: nothing,
          },
          loading: false,
          failed: null,
          askFailed: null,
          refreshFailed: null,
          announced: "",
          choose: nothing,
          filterBy: nothing,
          clearFilters: nothing,
          present: nothing,
          openView: nothing,
          retry: nothing,
          sheet: null,
          openSheet: nothing,
          openList: nothing,
          sheetBack: nothing,
          closeSheet: nothing,
          ...over,
        },
        siteName: "Example Bottling",
        timeZone: "UTC",
        layout: "wide",
        narrow: false,
        views: null,
        recoveryPlan: () => null,
        onOpenPm: nothing,
      }),
    );
  };

  it("judges the whole site against its target", () => {
    const html = draw(whole);
    assert.match(html, /Example Bottling · Whole site/);
    assert.match(html, /target at least 95%/);
    assert.match(html, /Below target/);
    assert.doesNotMatch(html, /Clear filters/);
  });

  it("shows part of the site with no target or state of its own", () => {
    const html = draw(part, { filters: forDays });
    assert.match(html, /Example Bottling · Part of the site/);
    assert.match(html, /Targets apply to the whole site/);
    assert.match(html, /Total for these filters/);
    assert.match(html, /10 due cycles, part of the site/);
    assert.match(html, /Clear filters/);
    assert.match(html, /PM work needing attention still covers the whole site/);
    assert.doesNotMatch(html, /No target set|Below target|, whole site"/);
  });

  it("opens with the part the view asks for and keeps the rest", () => {
    const at = (html: string, part: string) => {
      const index = html.indexOf(part);
      assert.notEqual(index, -1, part);
      return index;
    };
    const headline = draw(whole);
    assert.ok(at(headline, "pmc-card") < at(headline, "pmc-history"));
    assert.ok(at(headline, "pmc-overview") < at(headline, "pmcmp"));
    const timeline = draw(whole, { presentation: "timeline" });
    assert.ok(at(timeline, "pmc-history") < at(timeline, "pmc-card"));
    const compared = draw(whole, { presentation: "comparison" });
    assert.ok(at(compared, "pmcmp") < at(compared, "pmc-overview"));
  });

  it("keeps the filters in one row, usable while the first numbers load", () => {
    const row = (html: string) =>
      /<section class="pmc-filters">([\s\S]*?)<\/section>/.exec(html)?.[1] ??
      "";
    assert.match(
      row(draw(part, { filters: forDays })),
      /Show first[\s\S]*Clear filters<\/button>(<p class="pmc-note">[^<]*<\/p>)?$/,
    );
    const loading = draw(whole, {}, { report: null, loading: true });
    assert.match(loading, /hum-skeleton/);
    assert.match(row(loading), /Show first/);
    assert.doesNotMatch(loading, /90%|Below target/);
    const failed = draw(whole, {}, { report: null, failed: "server_error" });
    assert.equal(row(failed), "");
  });

  it("marks a missed target in amber and lifts no panel", () => {
    const html = draw(whole);
    assert.match(html, /is-amber/);
    assert.doesNotMatch(html, /class="[^"]*\blift\b/);
  });

  it("says a failed filter changed nothing and keeps the numbers", () => {
    const html = draw(
      whole,
      {},
      { askFailed: { range, filters: forDays }, failed: null },
    );
    assert.match(html, /The filters and dates stay as they were/);
    assert.match(html, /90%/);
  });

  it("keeps a table's search for the site it was typed at, and no other", () => {
    const at = (site: string) =>
      draw(
        whole,
        {},
        {
          place: {
            current: {
              ask: `s1/${pmComplianceAskKey(openingPmComplianceView)}`,
              tables: { asset: { sort: null, all: false, query: "zzz" } },
              top: null,
              cycle: null,
            },
          },
          report: {
            ...openingPmComplianceView,
            site,
            value: whole,
            at: "2026-12-12T10:00:00.000Z",
          },
        },
      );
    assert.match(at("s1"), /value="zzz"/);
    assert.doesNotMatch(at("s2"), /value="zzz"/);
  });

  it("shows no filters, choices or numbers once access ends", () => {
    const html = draw(whole, { filters: forDays }, { may: false });
    assert.doesNotMatch(html, /Case sealer|Filter PM compliance|90%/);
  });
});
