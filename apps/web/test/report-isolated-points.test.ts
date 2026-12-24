import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import ts from "typescript";
import { hueOf, withDetail } from "../src/reports/builder/author-words.ts";
import type { Plot, PlotSeries } from "../src/reports/builder/plot-model.ts";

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

const require = createRequire(import.meta.url);
const { Children, createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { default: AuthorPlot } = await import(
  "../src/reports/builder/AuthorPlot.tsx"
);

/** More than eight readings, so only the ones a line can't show get a dot. */
const GAPS = [null, 0, null, 100, null, 40, 60, 50, 40, 60, 50, 40, 60];
const ALONE = GAPS.map((value, at) => (at === 1 || at === 3 ? value : null));
const SOLID = [10, 20, 30, 40, 50, 60, 70, 80, 90];

const series = (over: Partial<PlotSeries> = {}): PlotSeries => ({
  key: "s0",
  label: "PM compliance",
  mark: "line",
  unit: "percent",
  color: "iris",
  values: GAPS,
  trend: null,
  ...over,
});
const plotOf = (...all: PlotSeries[]): Plot => ({
  kind: "plot",
  places: (all[0]?.values ?? []).map((_, at) => `Day ${at + 1}`),
  series: all,
  references: [],
  axes: { x: null, y: null, bars: null, min: 0, max: 100 },
  stacked: false,
  donut: false,
  legend: "none",
  values: false,
  text: () => "",
});

interface Part {
  type: unknown;
  props: {
    children?: unknown;
    data?: Record<string, number | null>[];
    dataKey?: string;
    yAxisId?: string;
    connectNulls?: boolean;
    dot?: boolean | { fill: string; r: number; clipDot: boolean };
    allowDecimals?: boolean;
    y?: number;
    stroke?: string;
    axisLine?: false | { stroke: string };
  };
}

/** The element a component returns, hooks allowed. */
function returned({ type, props }: Part): Part {
  let found: unknown;
  renderToStaticMarkup(
    createElement(() => {
      found = (type as (given: unknown) => unknown)(props);
      return null;
    }),
  );
  return found as Part;
}
const all = (element: unknown): Part[] =>
  Children.toArray(element).flatMap((child: Part) =>
    child.props ? [child, ...all(child.props.children)] : [],
  );

// Recharts draws its lines only in a browser, so this reads what it is given.
function drawn(plot: Plot) {
  const picture = { plot: withDetail(plot), onNumbered: () => {} };
  const parts = all(returned(returned(createElement(AuthorPlot, picture))));
  const rows = parts.find(({ props }) => props.data)?.props.data ?? [];
  const valuesOf = (key = "") => rows.map((row) => row[key] ?? null);
  return {
    dots: parts.flatMap(({ props: { dot, dataKey, yAxisId } }) =>
      typeof dot === "object"
        ? [{ ...dot, axis: yAxisId, values: valuesOf(dataKey) }]
        : [],
    ),
    joined: parts.some(({ props }) => props.connectNulls),
    decimals: parts.flatMap(({ props: { allowDecimals, yAxisId } }) =>
      allowDecimals === undefined ? [] : [[yAxisId, allowDecimals]],
    ),
    zero: parts.flatMap(({ props: { y, stroke, yAxisId } }) =>
      y === 0 && stroke ? [[yAxisId, stroke]] : [],
    ),
    foot: parts.flatMap(({ props: { axisLine } }) =>
      axisLine ? [axisLine.stroke] : [],
    ),
  };
}

describe("readings with a gap on both sides", () => {
  for (const mark of ["line", "area"] as const)
    it(`marks them on the ${mark} view, 0 and the maximum included`, () => {
      const { dots, joined } = drawn(plotOf(series({ mark })));
      assert.equal(dots.length, 1);
      const [dot] = dots;
      assert.deepEqual(dot?.values, [...ALONE.slice(0, -1), 60]);
      assert.equal(dot?.fill, hueOf(series()));
      assert.ok((dot?.r ?? 0) > 0);
      assert.equal(dot?.clipDot, false, "whole at the edge of a fixed scale");
      assert.equal(joined, false);
    });

  it("marks the rate of a bar and line chart on the rate's own scale", () => {
    const rate = series({ color: "rose" });
    const { dots } = drawn(
      plotOf(
        series({ key: "bars", mark: "bar", unit: "cycles", color: "teal" }),
        rate,
      ),
    );
    assert.deepEqual(
      dots.map(({ fill, axis }) => [fill, axis]),
      [[hueOf(rate), "main"]],
    );
  });

  it("marks the period before in its own colour", () => {
    const before = series({ key: "previous", color: null });
    const { dots } = drawn(plotOf(before, series()));
    assert.deepEqual(dots[0]?.values, ALONE);
    assert.equal(dots[0]?.fill, hueOf(before));
    assert.notEqual(dots[0]?.fill, dots[1]?.fill);
  });

  it("marks only the end of an unbroken line, and no bars", () => {
    const marked = (plain: PlotSeries) =>
      drawn(plotOf(plain)).dots.flatMap(({ values }) =>
        values.filter((value) => value !== null),
      );
    assert.deepEqual(marked(series({ values: SOLID })), [90]);
    assert.deepEqual(marked(series({ values: [null, null, null] })), []);
    assert.deepEqual(marked(series({ mark: "bar" })), []);
  });
});

it("steps in whole work orders and cycles, and lets rates and hours split", () => {
  const steps = (...given: PlotSeries[]) => drawn(plotOf(...given)).decimals;
  const bar: Partial<PlotSeries> = { mark: "bar", values: [1, 2] };
  assert.deepEqual(steps(series({ ...bar, unit: "work_orders" })), [
    ["main", false],
  ]);
  assert.deepEqual(steps(series({ ...bar, unit: "hours" })), [["main", true]]);
  assert.deepEqual(
    steps(
      series({ key: "bars", ...bar, unit: "cycles" }),
      series({ values: [50, 60] }),
    ),
    [
      ["main", true],
      ["bars", false],
    ],
  );
});

describe("the line columns stand on", () => {
  const strong = "var(--border-strong)";
  const lines = (values: (number | null)[], ...beside: PlotSeries[]) => {
    const bar = series({ key: "bars", mark: "bar", unit: "cycles", values });
    const { zero, foot } = drawn(plotOf(bar, ...beside));
    return { zero, foot };
  };
  it("is the foot of the plot while no amount is below zero", () => {
    assert.deepEqual(lines([4, null, 0]), { zero: [], foot: [strong] });
  });
  it("is the zero line once one is", () => {
    assert.deepEqual(lines([4, null, -2]), {
      zero: [["main", strong]],
      foot: [],
    });
  });
  it("is their own zero beside a line on another scale", () => {
    const rate = series({ values: [50, null, 60] });
    assert.deepEqual(lines([4, null, -2], rate).zero, [["bars", strong]]);
  });
});
