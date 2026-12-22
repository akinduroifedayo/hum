import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import ts from "typescript";
import {
  colorOf,
  type Plot,
  type PlotSeries,
} from "../src/reports/builder/plot-model.ts";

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

const { Children } = createRequire(import.meta.url)("react");
const { default: ChartPlot } = await import(
  "../src/reports/builder/ChartPlot.tsx"
);

const series = (over: Partial<PlotSeries> = {}): PlotSeries => ({
  key: "s0",
  label: "PM compliance",
  mark: "line",
  unit: "percent",
  color: "iris",
  values: [null, 0, null, 100, null, 40, 60],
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

interface Drawn {
  props: {
    dataKey?: string;
    yAxisId?: string;
    connectNulls?: boolean;
    dot?: boolean | { fill: string; r: number; clipDot: boolean };
  };
}

// Recharts draws its lines only in a browser, so this reads what it is given.
function drawn(plot: Plot) {
  const chart = Children.only(ChartPlot({ plot, gradientId: "area" })).props
    .children;
  const rows: Record<string, number | null>[] = chart.props.data;
  const parts: Drawn[] = Children.toArray(chart.props.children);
  const valuesOf = (key = "") => rows.map((row) => row[key] ?? null);
  return {
    dots: parts.flatMap(({ props: { dot, dataKey, yAxisId } }) =>
      typeof dot === "object"
        ? [{ ...dot, axis: yAxisId, values: valuesOf(dataKey) }]
        : [],
    ),
    series: parts.filter(({ props }) => props.dataKey === "s0"),
    values: valuesOf("s0"),
  };
}

describe("readings with a gap on both sides", () => {
  for (const mark of ["line", "area"] as const)
    it(`marks them on the ${mark} view, 0 and the maximum included`, () => {
      const { dots, series: own, values } = drawn(plotOf(series({ mark })));
      assert.equal(dots.length, 1);
      const [dot] = dots;
      assert.deepEqual(dot?.values, [null, 0, null, 100, null, null, null]);
      assert.equal(dot?.fill, colorOf("iris"));
      assert.ok((dot?.r ?? 0) > 0);
      assert.equal(dot?.clipDot, false, "whole at the edge of a fixed scale");
      assert.deepEqual(values, [null, 0, null, 100, null, 40, 60]);
      assert.equal(own[0]?.props.connectNulls, false);
      assert.equal(own[0]?.props.dot, false);
    });

  it("marks the rate of a bar and line chart on the rate's own scale", () => {
    const { dots } = drawn(
      plotOf(
        series({ key: "bars", mark: "bar", unit: "cycles", color: "teal" }),
        series({ color: "rose" }),
      ),
    );
    assert.deepEqual(
      dots.map(({ fill, axis }) => [fill, axis]),
      [[colorOf("rose"), "main"]],
    );
  });

  it("marks the period before in its own colour", () => {
    const { dots } = drawn(
      plotOf(
        series({ key: "previous", color: null, values: [50, null, 70, 80] }),
        series({ values: [10, 20, 30, 40] }),
      ),
    );
    assert.deepEqual(
      dots.map(({ fill, values }) => [fill, values]),
      [[colorOf(null), [50, null, null, null]]],
    );
  });

  it("adds none to an unbroken line, an empty one, bars or a single date", () => {
    for (const plain of [
      series({ values: [0, 50, 100] }),
      series({ values: [null, null, null] }),
      series({ mark: "bar" }),
      series({ values: [100] }),
    ])
      assert.deepEqual(drawn(plotOf(plain)).dots, []);
  });
});
