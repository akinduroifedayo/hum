import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { it } from "node:test";
import {
  groupReportChart,
  isReportCostChart,
  newReportChart,
  reportCostResult,
  reportEvidencePage,
} from "@hum/session";
import type {
  MaintenanceCost,
  MaintenanceCostPosting,
} from "@hum/session/report-cost";
import { costSiteReading } from "@hum/session/site-performance";
import ts from "typescript";
import { headlineOf, pictureOf } from "../src/reports/builder/plot-model.ts";
import { recordRows } from "../src/reports/viewer/record-rows.ts";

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
const { Breakdown, SiteCards } = await import("../src/home/HomeDuties.tsx");
const { PinCard } = await import("../src/home/HomePins.tsx");

const CHART = "30000000-0000-4000-8000-000000000001";
const AT = "2026-12-22T08:00:00.000Z";
const LEFT = "Not included, in another currency: €900.00";

const charge = (
  id: string,
  over: Partial<MaintenanceCostPosting>,
): MaintenanceCostPosting => ({
  id,
  source: "stock",
  kind: "parts",
  at: "2026-12-10T12:00:00.000Z",
  amount: "0.0000",
  no_cost: false,
  name: `Example ${id}`,
  work_order: null,
  assets: [],
  locations: [],
  cost_centre: null,
  ...over,
});
const cost = (postings: MaintenanceCostPosting[]): MaintenanceCost => ({
  site_id: "site-1",
  as_of: AT,
  definition: "How cost is counted",
  currency: "USD",
  time_zone: "UTC",
  range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
  excludes_labour: false,
  postings,
});
const SPENT = [
  charge("dollars", { amount: "100.0000" }),
  charge("euros", { amount: "900.0000", currency: "EUR", kind: "services" }),
];
const before = charge("earlier", {
  amount: "150.0000",
  at: "2026-11-10T12:00:00.000Z",
});
const resultOf = (
  postings: MaintenanceCostPosting[],
  group: "kind" | null = null,
) => {
  const plain = newReportChart(CHART, "cost_total");
  const chart = group ? groupReportChart(plain, group) : plain;
  assert.ok(isReportCostChart(chart));
  return reportCostResult(chart, cost(postings));
};

const seen = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const times = (text: string, words: string) => text.split(words).length - 1;
const context = {
  siteId: "site-1",
  timeZone: "UTC",
  online: true,
  now: new Date(AT),
  openOrder: undefined,
};

it("shows each record in the currency it was charged in", () => {
  const page = reportEvidencePage(
    resultOf([
      ...SPENT,
      charge("yen", { amount: "1500.0000", currency: "JPY" }),
      charge("unpriced", { no_cost: true }),
    ]),
    {
      from: 0,
      limit: 10,
    },
  );
  assert.ok(page?.source === "maintenance_cost");
  const amounts = recordRows(page, "UTC", "USD").map(({ title, facts }) => [
    title.split(" ").at(-1),
    facts[0],
  ]);
  assert.deepEqual(Object.fromEntries(amounts), {
    dollars: "$100.00",
    euros: "€900.00",
    yen: "¥1,500",
    unpriced: "Unknown",
  });
});

it("says a group spent only in another currency has no figure in this one", () => {
  const plot = pictureOf(resultOf(SPENT, "kind"), "UTC");
  assert.ok(plot.kind === "plot");
  const [series] = plot.series;
  assert.ok(series);
  assert.deepEqual(
    plot.places.map((place, at) => [place, plot.text(series, at)]),
    [
      ["Parts", "$100.00"],
      ["Services", "No figure in USD"],
    ],
  );
  const table = resultOf(SPENT, "kind");
  const shown = pictureOf(
    {
      ...table,
      chart: { ...table.chart, presentation: "table" },
    } as typeof table,
    "UTC",
  );
  assert.ok(shown.kind === "table");
  const text = JSON.stringify(shown.rows);
  assert.match(text, /No figure in USD/);
  assert.doesNotMatch(text, /\$(0|900)/);
  assert.equal(headlineOf(resultOf(SPENT)).now, "$100.00");
  assert.equal(headlineOf(resultOf(SPENT.slice(1))).now, "No figure in USD");
  assert.equal(headlineOf(resultOf([])).now, "$0.00");
});

const homeCost = (
  current: MaintenanceCostPosting[],
  previous: MaintenanceCostPosting[],
) =>
  costSiteReading({
    cost: cost([...current, ...previous]),
    periods: {
      period: {
        from: "2026-11-23",
        to: "2026-12-22",
        starts_at: "2026-11-23T00:00:00.000Z",
        ends_at: AT,
        so_far: true,
      },
      previous: {
        from: "2026-10-24",
        to: "2026-11-22",
        starts_at: "2026-10-24T00:00:00.000Z",
        ends_at: "2026-11-22T08:00:00.000Z",
        so_far: true,
      },
    } as Parameters<typeof costSiteReading>[0]["periods"],
    recorded_from: "2026-01-01T00:00:00.000Z",
    monthlyTarget: "500.00",
    targetDefinition: null,
  });
const siteCards = (reading: ReturnType<typeof homeCost>) =>
  seen(
    renderToStaticMarkup(
      createElement(SiteCards, {
        view: {
          status: "ready",
          as_of: AT,
          range: { from: "2026-11-23", to: "2026-12-22" },
          comparison: { from: "2026-10-24", to: "2026-11-22" },
          sections: ["measures"],
          lead: null,
          measures: [{ measure: "cost", figures: reading.figures }],
          breakdown: null,
          exceptions: [],
          approvals: null,
          returnTo: null,
          lifts: [],
        },
        home: { open: () => {}, close: () => {}, retry: () => {} },
        context,
      } as unknown as Parameters<typeof SiteCards>[0]),
    ),
  );

it("names on Home what either period leaves out, and claims no change", () => {
  const now = siteCards(homeCost(SPENT, [before]));
  assert.match(now, /\$100\.00/);
  assert.equal(times(now, LEFT), 1);
  assert.match(now, /One of the figures to compare is missing information\./);
  assert.doesNotMatch(now, /Down |Up |No change|missing a value|\$1,000/);

  const earlier = siteCards(
    homeCost(SPENT.slice(0, 1), [
      before,
      { ...before, id: "euro-before", currency: "EUR" },
    ]),
  );
  assert.match(
    earlier,
    /Not included in the earlier period, in another currency: €150\.00/,
  );
  assert.match(earlier, /missing information/);

  const none = siteCards(homeCost(SPENT.slice(1), [before]));
  assert.match(none, /No figure in USD/);
  assert.doesNotMatch(none, /\$0\.00|No reading/);
});

it("says under a breakdown which group leaves money out", () => {
  const reading = homeCost(SPENT, [before]);
  const text = seen(
    renderToStaticMarkup(
      createElement(Breakdown, {
        view: {
          measure: "cost",
          status: "ready",
          value: { as_of: AT, ...reading, jobs: [] },
        },
        context,
        onClose: () => {},
        onRetry: () => {},
      } as unknown as Parameters<typeof Breakdown>[0]),
    ),
  );
  assert.match(text, /No figure in USD/);
  assert.match(text, /: Not included, in another currency: €900\.00/);
});

it("says on a pinned cost chart what its total leaves out", () => {
  const draw = (postings: MaintenanceCostPosting[]) => {
    const result = resultOf(postings);
    return seen(
      renderToStaticMarkup(
        createElement(PinCard, {
          widget: {
            pin: {
              id: CHART,
              slot: {
                value: {
                  site_id: "site-1",
                  as_of: AT,
                  filters: {},
                  data: {
                    widget: {
                      id: CHART,
                      revision: 1,
                      chart: result.chart,
                      home: [],
                    },
                    home: {},
                    result,
                  },
                },
                failure: null,
                refreshing: false,
                stale: false,
                expired: false,
              },
            },
            size: "medium",
            title: null,
            color: "iris",
          },
          monitor: { retry: async () => {}, retryPin: async () => {} },
          context,
        } as unknown as Parameters<typeof PinCard>[0]),
      ),
    );
  };
  assert.ok(draw(SPENT).includes(LEFT));
  const only = draw(SPENT.slice(1));
  assert.match(only, /No figure in USD/);
  assert.doesNotMatch(only, /\$0/);
  assert.doesNotMatch(draw(SPENT.slice(0, 1)), /another currency/);
});
