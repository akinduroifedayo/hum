import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import ts from "typescript";
import {
  currentDots,
  previousDots,
  splitLine,
  wordsGoUnder,
} from "../src/charts/marks.ts";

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
    if (/\.(css|svg|png|webp)$/.test(url))
      return { format: "module", source: "", shortCircuit: true };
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
const { PlainTrend, columnShape } = await import(
  "../src/charts/plain-chart.tsx"
);

// biome-ignore lint/suspicious/noExplicitAny: reads whatever a chart is given
type Props = Record<string, any>;
interface Part {
  type: { displayName?: string; name?: string };
  props: Props;
}

/** Every element below one, itself included. */
function all(element: unknown): Part[] {
  return Children.toArray(element).flatMap((child: Part) =>
    child.props ? [child, ...all(child.props.children)] : [],
  );
}
const nameOf = ({ type }: Part) => type.displayName ?? type.name ?? type;
const named = (parts: Part[], name: string) =>
  parts.filter((part) => nameOf(part) === name).map(({ props }) => props);
const keyed = (parts: Part[], key: string) =>
  parts.find(({ props }) => props.dataKey === key)?.props;
const markup = (element: unknown): string => renderToStaticMarkup(element);

// Recharts draws only in a browser, so this reads what it is given.
const trend = (props: Props) =>
  all(
    PlainTrend({
      names: (props.current as unknown[]).map((_, at) => `Day ${at + 1}`),
      ticks: [
        { at: 0, text: "0" },
        { at: 10, text: "10" },
      ],
      tooltip: (at: number) => `at ${at}`,
      ...props,
    } as Parameters<typeof PlainTrend>[0]),
  );

describe("which readings get a dot", () => {
  const eight = [1, 2, 3, 4, 5, 6, 7, 8];
  it("marks every reading at eight or fewer, on both lines", () => {
    for (const dots of [currentDots, previousDots]) {
      assert.deepEqual(dots([4]), [true]);
      assert.deepEqual(dots(eight), Array(8).fill(true));
      assert.deepEqual(dots([1, null, 3]), [true, false, true]);
      assert.deepEqual(dots([null, null]), [false, false]);
      assert.deepEqual(dots([]), []);
    }
  });
  it("marks only the last of nine, and none on the earlier line", () => {
    assert.deepEqual(currentDots([...eight, 9]), [
      ...Array(8).fill(false),
      true,
    ]);
    assert.deepEqual(previousDots([...eight, 9]), Array(9).fill(false));
  });
  it("counts readings, not places", () => {
    assert.deepEqual(currentDots([...eight, null, null]), [
      ...Array(8).fill(true),
      false,
      false,
    ]);
  });
  it("marks a reading alone between gaps or against an edge", () => {
    const readings = [1, null, 3, 4, 5, null, 7, null, 9, 10, 11, 12, 13];
    const alone = readings.map((_, at) => at === 0 || at === 6);
    assert.deepEqual(previousDots(readings), alone);
    assert.deepEqual(
      currentDots(readings),
      alone.map((dot, at) => dot || at === 12),
    );
  });
  it("does not take zero for a gap", () => {
    assert.deepEqual(previousDots([0, 1, 0, 1, 0, 1, 0, 1, 0]), [
      ...Array(9).fill(false),
    ]);
    assert.deepEqual(currentDots([0]), [true]);
  });
});

describe("the unfinished end of a line", () => {
  it("splits off the last segment", () => {
    assert.deepEqual(splitLine([1, 0, 3], true), {
      firm: [1, 0, null],
      tail: [null, 0, 3],
    });
  });
  it("splits nothing when finished, or with no reading yet", () => {
    assert.deepEqual(splitLine([1, 2], false), { firm: [1, 2], tail: null });
    assert.deepEqual(splitLine([1, null], true), {
      firm: [1, null],
      tail: null,
    });
    assert.deepEqual(splitLine([], true), { firm: [], tail: null });
  });
  it("draws no segment across a gap or from nothing", () => {
    assert.deepEqual(splitLine([1, null, 3], true), {
      firm: [1, null, null],
      tail: [null, null, 3],
    });
    assert.deepEqual(splitLine([3], true), { firm: [null], tail: [3] });
  });
  it("keeps the words off a line that falls, when there is room", () => {
    assert.equal(wordsGoUnder([9, 5], 10), true);
    assert.equal(wordsGoUnder([9, 1], 10), false);
    assert.equal(wordsGoUnder([5, 9], 10), false);
    assert.equal(wordsGoUnder([null, 5], 10), false);
  });
});

describe("PlainTrend", () => {
  it("draws two plain lines that break at a gap", () => {
    const parts = trend({ current: [1, null, 0], previous: [2, 2, 2] });
    const line = keyed(parts, "firm");
    const earlier = keyed(parts, "previous");
    assert.equal(line?.stroke, "var(--data-series-1)");
    assert.equal(line?.strokeWidth, 1.75);
    assert.equal(line?.strokeDasharray, undefined);
    assert.equal(line?.connectNulls, false);
    assert.equal(line?.isAnimationActive, false);
    assert.equal(earlier?.stroke, "var(--data-last-period)");
    assert.ok(earlier?.strokeDasharray);
    assert.ok(line?.activeDot && earlier?.activeDot);
    assert.equal(keyed(parts, "tail"), undefined);
    assert.equal(named(parts, "Area").length, 0);
  });
  it("dashes the last segment apart from the earlier line", () => {
    const parts = trend({
      current: [1, 2, 3],
      previous: [1, 1, 1],
      last: { text: "3 yet", unfinished: true },
    });
    const tail = keyed(parts, "tail");
    assert.ok(tail?.strokeDasharray);
    assert.notEqual(
      tail?.strokeDasharray,
      keyed(parts, "previous")?.strokeDasharray,
    );
    assert.match(
      markup(tail?.dot({ cx: 90, cy: 20, index: 2 })),
      /text-anchor="end".*3 yet/,
    );
    assert.doesNotMatch(markup(tail?.dot({ cx: 50, cy: 20, index: 1 })), /yet/);
  });
  it("says nothing at a last place with no reading", () => {
    const parts = trend({
      current: [1, 2, null],
      last: { text: "yet", unfinished: true },
    });
    assert.equal(keyed(parts, "tail"), undefined);
    assert.equal(
      keyed(parts, "firm")?.dot({ cx: 90, cy: undefined, index: 2 }),
      null,
    );
  });
  it("puts earlier columns left of current ones, all square", () => {
    const parts = trend({ columns: true, current: [1, 0], previous: [2, 3] });
    assert.deepEqual(
      named(parts, "Bar").map(({ dataKey, fill, radius }) => [
        dataKey,
        fill,
        radius,
      ]),
      [
        ["previous", "var(--data-last-period)", 0],
        ["current", "var(--data-series-1)", 0],
      ],
    );
    assert.equal(named(parts, "Line").length, 0);
  });
  it("names the limit on its line and reports a chosen place", () => {
    const chosen: number[] = [];
    const parts = trend({
      current: [1, 2],
      limit: { at: 6, name: "Limit 6" },
      selected: 1,
      onSelect: (at: number) => chosen.push(at),
    });
    const lines = named(parts, "ReferenceLine");
    assert.deepEqual(
      lines.map(({ x, y, stroke }) => [x ?? null, y ?? null, stroke]),
      [
        [null, 0, "var(--border-strong)"],
        [null, 6, "var(--data-limit)"],
        [1, null, "var(--data-series-1)"],
      ],
    );
    assert.equal(lines[1]?.label.value, "Limit 6");
    assert.equal(lines[1]?.label.fill, "var(--signal-amber-text)");
    const chart = parts.find(({ props }) => props.data);
    chart?.props.onClick({ activeLabel: "0" });
    chart?.props.onClick({});
    assert.deepEqual(chosen, [0]);
  });
  it("outlines an unfinished column inside its own edges", () => {
    const shape = columnShape("teal", 1);
    const at = { x: 10, y: 20, width: 12, height: 30, fill: "teal" };
    const draw = (originalDataIndex: number, over = {}) =>
      markup(shape({ ...at, ...over, originalDataIndex } as never));
    assert.match(draw(0), /^<rect x="10" y="20" width="12".*fill="teal"/);
    assert.match(
      draw(1),
      /^<rect x="10.75" y="20.75" width="10.5" height="28.5" fill="none" stroke="teal" stroke-width="1.5" stroke-dasharray/,
    );
    assert.equal(draw(1, { height: 0 }), "");
  });
});
