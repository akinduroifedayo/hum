import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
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

const before = Object.getOwnPropertyDescriptor(globalThis, "document");
function switchOn() {
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { documentElement: { dataset: { look: "next" } } },
  });
}
afterEach(() => {
  if (before) Object.defineProperty(globalThis, "document", before);
  else Reflect.deleteProperty(globalThis, "document");
});

/** The element a component returns, hooks allowed. */
function returned(component: (props: Props) => unknown, props: Props): Part {
  let found: unknown;
  renderToStaticMarkup(
    createElement(() => {
      found = component(props);
      return null;
    }),
  );
  return found as Part;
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

const { OverviewTrendPlot, OverviewBreakdownPlot } = await import(
  "../src/reports/overview/OverviewPlots.tsx"
);
const { TrendTable } = await import(
  "../src/reports/overview/ReportsOverview.tsx"
);
const { OverviewInspector } = await import(
  "../src/reports/overview/OverviewInspector.tsx"
);
const { sameOverviewSettings } = await import(
  "../src/reports/overview/overview-model.ts"
);
const count = (n: number) => ({ kind: "count", count: n });
const points = [
  {
    ago: 2,
    current: { day: "2026-07-06", reading: count(9) },
    previous: { day: "2026-06-15", reading: count(4) },
  },
  {
    ago: 1,
    current: { day: "2026-07-13", reading: { kind: "unrecorded" } },
    previous: { day: "2026-06-22", reading: { kind: "unread" } },
  },
  {
    ago: 0,
    current: { day: "2026-07-20", reading: count(7) },
    previous: { day: "2026-06-29", reading: count(0) },
  },
];
const settings = {
  title: "",
  style: "area",
  height: "standard",
  compare: true,
  limit: true,
  by: "priority",
};

describe("the Work trend", () => {
  const props = { points, settings, limit: 8, selected: 1 };
  const plot = (over: Props = {}) =>
    returned(OverviewTrendPlot as never, {
      ...props,
      ...over,
      settings: { ...settings, ...over.settings },
    });

  it("draws today's area, thick line and rounded bars with the switch off", () => {
    const parts = all(plot());
    assert.equal(named(parts, "Area").length, 1);
    assert.equal(keyed(parts, "previous")?.strokeDasharray, "5 5");
    assert.equal(named(parts, "Line")[1]?.strokeWidth, 2.5);
    const bars = named(all(plot({ settings: { style: "bars" } })), "Bar");
    assert.deepEqual(bars[1]?.radius, [3, 3, 0, 0]);
  });

  it("hands the plain chart its counts, gaps included, with it on", () => {
    switchOn();
    for (const style of ["area", "line"]) {
      const { type, props: given } = plot({ settings: { style } });
      assert.equal(type, PlainTrend);
      assert.equal(given.columns, false);
      assert.deepEqual(given.current, [9, null, 7]);
      assert.deepEqual(given.previous, [4, null, 0]);
      assert.deepEqual(given.limit, { at: 8, name: "Limit 8" });
      assert.deepEqual(given.last, { text: "7", unfinished: false });
      assert.equal(given.selected, 1);
    }
    assert.equal(plot({ settings: { style: "bars" } }).props.columns, true);
    const bare = plot({
      settings: { compare: false },
      limit: null,
      selected: null,
    }).props;
    assert.equal(bare.previous, undefined);
    assert.equal(bare.limit, undefined);
    assert.equal(bare.selected, undefined);
  });

  it("selects the date that was clicked", () => {
    switchOn();
    const chosen: number[] = [];
    const { props: given } = plot({
      onSelect: (ago: number) => chosen.push(ago),
    });
    given.onSelect(0);
    given.onSelect(2);
    assert.deepEqual(chosen, [2, 0]);
  });

  it("lists every reading newest first, with a button on each past date", () => {
    const chosen: number[] = [];
    const table = {
      points,
      settings,
      selected: 1,
      onSelect: (ago: number) => chosen.push(ago),
    };
    const html = markup(createElement(TrendTable, table));
    assert.deepEqual(
      [...html.matchAll(/<tr>(.*?)<\/tr>/g)]
        .slice(1)
        .map(([, row = ""]) =>
          row.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|"),
        ),
      [
        "|20 Jul|7|29 Jun| 0|",
        "|13 Jul|No record|22 Jun| Not loaded|",
        "|6 Jul|9|15 Jun| 4|",
      ],
    );
    assert.equal(html.match(/<button/g)?.length, 2);
    assert.equal(html.match(/aria-pressed="true"/g)?.length, 1);
    const buttons = all(returned(TrendTable as never, table)).filter(
      ({ type }) => (type as unknown) === "button",
    );
    for (const { props: button } of buttons) button.onClick();
    assert.deepEqual(chosen, [1, 2]);
  });
});

describe("the breakdown", () => {
  const rows = ["P1", "P2"].map((name, at) => ({
    key: name,
    name,
    count: 3 + at,
    before: 2,
    dim: at === 0,
    chosen: at === 1,
    selectable: at === 1,
  }));
  const chosen: string[] = [];
  const props = {
    rows,
    compare: true,
    onSelect: (key: string) => chosen.push(key),
  };

  it("fades the other groups with the switch off", () => {
    const parts = all(returned(OverviewBreakdownPlot as never, props));
    assert.deepEqual(
      named(parts, "Cell").map(({ fillOpacity }) => fillOpacity),
      [0.3, 1],
    );
    assert.deepEqual(keyed(parts, "count")?.radius, [4, 4, 0, 0]);
  });

  it("marks the chosen name instead with it on", () => {
    switchOn();
    const { type, props: given } = returned(
      OverviewBreakdownPlot as never,
      props,
    );
    const parts = all(returned(type as never, given));
    assert.equal(named(parts, "Cell").length, 0);
    assert.deepEqual(
      named(parts, "Bar").map(({ dataKey, fill, radius }) => [
        dataKey,
        fill,
        radius,
      ]),
      [
        ["before", "var(--data-last-period)", 0],
        ["count", "var(--data-series-1)", 0],
      ],
    );
    assert.equal(named(parts, "LabelList").length, 2);
    const tick = keyed(parts, "key")?.tick;
    const name = (value: string) =>
      all(tick({ x: 40, y: 90, width: 200, payload: { value } }));
    assert.equal(named(name("P2"), "AxisName")[0]?.strong, true);
    assert.equal(
      name("P2").filter(({ type: is }) => is === ("rect" as never)).length,
      1,
    );
    assert.equal(named(name("P1"), "AxisName")[0]?.strong, false);
    assert.equal(
      name("P1").filter(({ type: is }) => is === ("rect" as never)).length,
      0,
    );
    const chart = parts.find(({ props: part }) => part.data);
    chart?.props.onClick({ activeLabel: "P1" });
    chart?.props.onClick({ activeLabel: "P2" });
    assert.deepEqual(chosen, ["P2"]);
  });
});

describe("the chart type picker", () => {
  const drafts: Props[] = [];
  const saved = { ...settings, title: "Work" };
  const picker = (style: string) => {
    drafts.length = 0;
    const inspector = returned(OverviewInspector as never, {
      draft: { ...saved, style },
      changed: false,
      saving: false,
      problem: null,
      online: true,
      siteName: "Example Bottling",
      limit: 8,
      heading: { current: null },
      onDraft: (draft: Props) => drafts.push(draft),
      onSave: () => {},
      onCancel: () => {},
    });
    const fields = all(inspector).find(
      (part) => nameOf(part) === "InspectorFields",
    );
    assert.ok(fields);
    const parts = all(returned(fields.type as never, fields.props));
    const control = parts.find(({ props }) =>
      props["aria-labelledby"]?.endsWith("-style"),
    )?.props;
    return {
      parts,
      control,
      offered: all(control?.children).flatMap(({ props }) => props.id ?? []),
    };
  };

  it("offers the area with the switch off", () => {
    const { control, offered } = picker("area");
    assert.deepEqual(offered, ["area", "line", "bars"]);
    assert.deepEqual(control?.selectedKeys, ["area"]);
  });

  it("shows a saved area as Line and keeps it until a type is picked", () => {
    switchOn();
    const { control, offered, parts } = picker("area");
    assert.deepEqual(offered, ["line", "bars"]);
    assert.deepEqual(control?.selectedKeys, ["line"]);
    assert.deepEqual(drafts, []);
    control?.onSelectionChange(new Set(["line"]));
    assert.deepEqual(drafts, []);
    const compare = parts.find(({ props }) => props.isSelected === true);
    compare?.props.onChange(false);
    assert.equal(drafts[0]?.style, "area");
    control?.onSelectionChange(new Set(["bars"]));
    assert.equal(drafts[1]?.style, "bars");
    assert.ok(!sameOverviewSettings(saved as never, drafts[1] as never));
    assert.ok(sameOverviewSettings(saved as never, { ...saved } as never));
  });
});
