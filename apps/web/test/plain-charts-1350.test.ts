import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import { currentDots, previousDots, splitLine } from "@hum/session/chart-marks";
import ts from "typescript";
import { axisNames, nameSpot, wordsGoUnder } from "../src/charts/marks.ts";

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
    assert.equal(wordsGoUnder([9, 5], [], 10), true);
    assert.equal(wordsGoUnder([9, 1], [], 10), false);
    assert.equal(wordsGoUnder([5, 9], [], 10), false);
    assert.equal(wordsGoUnder([null, 5], [], 10), false);
  });
  it("keeps the words off the earlier line and the limit", () => {
    assert.equal(wordsGoUnder([5, 5], [[6, 6]], 10), true);
    assert.equal(wordsGoUnder([5, 5], [[4, 4]], 10), false);
  });
});

describe("where names sit", () => {
  it("names a level line where no mark crosses the name", () => {
    const spot = (readings: number[]) => nameSpot(5, [readings], 10, false);
    assert.equal(spot([1, 1, 1]), "insideBottomLeft");
    assert.equal(spot([5.5, 5.5, 1]), "insideTopLeft");
    assert.equal(spot([5.5, 4.5, 4.5, 4.5, 1, 1]), "insideBottomRight");
  });
  it("puts the name over short columns, away from tall ones", () => {
    assert.equal(nameSpot(5, [[4, 9]], 10, true), "insideBottomLeft");
    assert.equal(nameSpot(5, [[9, 1]], 10, true), "insideBottomRight");
  });
  it("shows every name that fits, at its column's middle", () => {
    assert.deepEqual(axisNames(["P1", "P2"], -1, 200), [
      { text: "P1", middle: 50 },
      { text: "P2", middle: 150 },
    ]);
  });
  it("cuts long names inside the plot and drops ones that would touch", () => {
    const shown = axisNames(Array(8).fill("Refrigeration"), -1, 320);
    assert.deepEqual(
      shown.map((name) => name?.text ?? null),
      ["Refrige…", null, "Refrige…", null, "Refrige…", null, "Refrige…", null],
    );
    assert.equal(shown[0]?.middle, 28);
  });
  it("always keeps the chosen name", () => {
    const names = Array(12).fill("Packaging");
    for (const chosen of names.keys()) {
      const shown = axisNames(names, chosen, 300);
      assert.ok(shown[chosen]);
      const middles = shown.flatMap((name) => (name ? [name.middle] : []));
      const gaps = middles.slice(1).map((at, i) => at - (middles[i] ?? 0));
      assert.ok(Math.min(...gaps) >= 56);
    }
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
  it("labels the last reading there is, at a gap or on its own", () => {
    const words = (current: unknown[], index: number) =>
      markup(
        keyed(
          trend({ current, last: { text: "2 open", unfinished: false } }),
          "firm",
        )?.dot({ cx: 9, cy: 20, index }),
      );
    assert.match(words([1, 2, 3, null], 2), /text-anchor="end".*2 open/);
    assert.match(words([2, null, null], 0), /text-anchor="start".*2 open/);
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
      level: { kind: "limit", at: 6, name: "Limit 6" },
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
  it("draws a target thinner than a limit and in the text colour", () => {
    const [, target] = named(
      trend({
        current: [1, 2],
        level: { kind: "target", at: 9, name: "Target 9" },
      }),
      "ReferenceLine",
    );
    assert.equal(target?.stroke, "var(--text-primary)");
    assert.equal(target?.strokeWidth, 1);
    assert.equal(target?.label.fill, "var(--text-primary)");
  });
  it("outlines an unfinished column inside its own edges", () => {
    const shape = columnShape("teal", 1);
    const at = { x: 10, y: 20, width: 12, height: 30, fill: "teal" };
    const draw = (originalDataIndex: number, over = {}) =>
      markup(shape({ ...at, ...over, originalDataIndex } as never));
    assert.match(draw(0), /^<g><rect x="10" y="20" width="12".*fill="teal"/);
    assert.match(
      draw(1),
      /^<g><rect x="10.75" y="20.75" width="10.5" height="28.5" fill="none" stroke="teal" stroke-width="1.5" stroke-dasharray/,
    );
    assert.equal(draw(1, { height: 0 }), "<g></g>");
  });

  it("keeps wide-spaced columns 38px and beside their neighbour", () => {
    const slot = { x: 100, y: 20, width: 90, height: 30, fill: "teal" };
    const from = (lean: "start" | "middle" | "end") =>
      markup(
        columnShape("teal", null, { lean })({
          ...slot,
          originalDataIndex: 0,
        } as never),
      ).match(/x="(\d+)" y="20" width="(\d+)"/);
    assert.deepEqual(from("end")?.slice(1), ["152", "38"]);
    assert.deepEqual(from("middle")?.slice(1), ["126", "38"]);
    assert.deepEqual(from("start")?.slice(1), ["100", "38"]);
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
      assert.deepEqual(given.level, {
        kind: "limit",
        at: 8,
        name: "Limit 8",
      });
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
    assert.equal(bare.level, undefined);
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
    const [before, now] = named(parts, "Bar").map(({ shape }) =>
      all(
        shape({ x: 0, y: 40, width: 30, height: 9, originalDataIndex: 1 }),
      ).filter((part) => nameOf(part) === "Text"),
    );
    assert.deepEqual(
      [before, now].map((words) => words?.[0]?.props.children),
      ["2", "4"],
    );
    const tick = keyed(parts, "key")?.tick;
    const name = (value: string) => {
      const drawn = tick({ x: 40, y: 90, width: 200, payload: { value } });
      return [drawn, ...all(drawn)] as Part[];
    };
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
    assert.equal(drafts.length, 0);
    control?.onSelectionChange(new Set(["line"]));
    assert.equal(drafts.length, 0);
    const compare = parts.find(({ props }) => props.isSelected === true);
    compare?.props.onChange(false);
    assert.equal(drafts[0]?.style, "area");
    control?.onSelectionChange(new Set(["bars"]));
    assert.equal(drafts[1]?.style, "bars");
    assert.ok(!sameOverviewSettings(saved as never, drafts[1] as never));
    assert.ok(sameOverviewSettings(saved as never, { ...saved } as never));
  });
});

const { default: ComparisonPlot } = await import(
  "../src/reports/TrendPlot.tsx"
);
const { PmComparison } = await import("../src/reports/PmComparison.tsx");
const step = (
  from: string,
  to: string,
  onTime: number,
  due: number,
): Props => ({ from, to, on_time: onTime, due });
const comparison = {
  previous: { ...step("2026-06-11", "2026-06-30", 4, 8), left_out: 0 },
  recorded_from: "2026-01-05",
  trend: {
    previous: [
      step("2026-06-11", "2026-06-20", 1, 4),
      step("2026-06-21", "2026-06-30", 0, 0),
    ],
    current: [
      step("2026-07-01", "2026-07-10", 4, 4),
      step("2026-07-11", "2026-07-20", 3, 6),
    ],
  },
};

describe("the PM comparison", () => {
  const rows = comparison.trend.current.map((current, at) => {
    const previous = comparison.trend.previous[at] as Props;
    const rate = ({ on_time, due }: Props) =>
      due ? (100 * on_time) / due : null;
    return {
      current: { period: current, rate: rate(current), recorded: true },
      previous: { period: previous, rate: rate(previous), recorded: true },
    };
  });
  const plot = (over: Props = {}) => {
    const { type, props } = returned(ComparisonPlot as never, {
      rows,
      unfinished: false,
      target: null,
      ...over,
    });
    return all(returned(type as never, props));
  };
  const steps = (today: string) => {
    const table = markup(
      createElement(PmComparison, {
        value: {
          range: { from: "2026-07-01", to: "2026-07-20", today },
          site: { due: 10, counts: { on_time: 7 }, left_out: 0, rate: 70 },
        },
        comparison,
        open: () => {},
      }),
    );
    return table.slice(table.indexOf("<tbody>"));
  };

  it("keeps its two thick lines with the switch off", () => {
    const parts = all(
      returned(ComparisonPlot as never, { rows, unfinished: true }),
    );
    assert.deepEqual(
      named(parts, "Line").map(({ dataKey, strokeWidth, strokeDasharray }) => [
        dataKey,
        strokeWidth,
        strokeDasharray,
      ]),
      [
        ["previous", 2, "5 4"],
        ["current", 2, undefined],
      ],
    );
    assert.equal(named(parts, "PlainTrend").length, 0);
    assert.doesNotMatch(steps("2026-07-20"), /so ?far/i);
  });

  it("hands the plain chart both periods from 0 to 100%", () => {
    switchOn();
    const [given] = named(plot(), "PlainTrend");
    assert.deepEqual(given?.names, ["1 Jul", "11 Jul"]);
    assert.deepEqual(given?.current, [100, 50]);
    assert.deepEqual(given?.previous, [25, null]);
    assert.deepEqual(
      given?.ticks.map(({ text }: Props) => text),
      ["0%", "25%", "50%", "75%", "100%"],
    );
    assert.deepEqual(given?.last, { text: "50%", unfinished: false });
    assert.equal(given?.level, undefined);
    const tip = markup(given?.tooltip(1));
    assert.match(tip, /11 Jul.*20 Jul.*50%.*21 Jun.*30 Jun.*No cycles due/);
    assert.doesNotMatch(steps("2026-07-28"), /so ?far/i);
  });

  it("marks a last step that ends today as unfinished, unless it is empty", () => {
    switchOn();
    const [given] = named(plot({ unfinished: true }), "PlainTrend");
    assert.equal(given?.last?.unfinished, true);
    const empty = rows.map((row, at) =>
      at === 1 ? { ...row, current: { ...row.current, rate: null } } : row,
    );
    const [none] = named(plot({ rows: empty, unfinished: true }), "PlainTrend");
    assert.deepEqual(none?.last, { text: "100%", unfinished: false });
  });

  it("names the target on its line", () => {
    switchOn();
    const [given] = named(plot({ target: 90 }), "PlainTrend");
    assert.deepEqual(given?.level, {
      kind: "target",
      at: 90,
      name: "Target 90%",
    });
  });

  it("takes the whole site's target and none for part of it", () => {
    switchOn();
    const target = (scope: string, set: number | null) =>
      all(
        returned(PmComparison as never, {
          value: {
            scope,
            range: { from: "2026-07-01", to: "2026-07-20", today: "" },
            site: { due: 10, counts: { on_time: 7 }, rate: 70, target: set },
          },
          comparison,
          open: () => {},
        }),
      ).find(({ props }) => "target" in props)?.props.target;
    assert.equal(target("site", 90), 90);
    assert.equal(target("subset", 90), null);
    assert.equal(target("site", null), null);
  });

  it("says so far beside the reading, in its tooltip and in the table", () => {
    switchOn();
    const [given] = named(plot({ unfinished: true }), "PlainTrend");
    assert.equal(given?.last?.text, "50% so far");
    assert.match(markup(given?.tooltip(1)), /50% · 3 of 6 on time so far/);
    assert.doesNotMatch(markup(given?.tooltip(0)), /so far/);
    const rows = steps("2026-07-20").match(/<tr>.*?<\/tr>/g) ?? [];
    assert.deepEqual(
      rows.map((row) =>
        row
          .replace(/<span class="sr-only.*?<\/span>/g, "")
          .replace(/<[^>]+>/g, "|")
          .replace(/\|+/g, "|"),
      ),
      [
        "|11 Jul to 20 Jul 2026 so far|50% · 3 of 6 on time|21 Jun to 30 Jun 2026| No cycles due|",
        "|1 Jul to 10 Jul 2026|100% · 4 of 4 on time|11 Jun to 20 Jun 2026|25% · 1 of 4 on time|".replace(
          "2026|25",
          "2026| |25",
        ),
      ],
    );
    assert.match(
      rows[0] ?? "",
      /aria-label="Open 11 Jul to 20 Jul 2026 so far, [^"]*3 of 6 on time"/,
    );
    assert.equal(rows[1]?.match(/<button/g)?.length, 2);
  });
});

const { default: CyclePlot } = await import("../src/reports/CyclePlot.tsx");
const { CycleTimeline } = await import("../src/reports/CycleTimeline.tsx");
/** One-day periods from 1 July, each `[on time, due]`. */
const daily = (counts: [number, number][]) =>
  counts.map(([onTime, due], at) => {
    const day = `2026-07-${String(at + 1).padStart(2, "0")}`;
    return step(day, day, onTime, due);
  });
const fourteen = daily(
  Array.from({ length: 14 }, (_, at): [number, number] =>
    at === 12 ? [0, 0] : [3, 4],
  ),
);

describe("the PM history", () => {
  const rows = fourteen.map((row) => ({
    ...row,
    missed: row.due - row.on_time,
  }));
  const plot = (over: Props = {}) => {
    const given = {
      rows,
      ticks: [0, 2, 4, 6],
      unfinished: false,
      ...over,
    };
    const { type, props } = returned(CyclePlot as never, given);
    return all(returned(type as never, props));
  };
  const timeline = (periods: Props[], today: string, over: Props = {}) => ({
    periods,
    today,
    open: () => {},
    ...over,
  });
  const drawn = (periods: Props[], today: string) =>
    markup(createElement(CycleTimeline, timeline(periods, today)));
  const table = (html: string) =>
    [...html.slice(html.indexOf("<tbody>")).matchAll(/<tr>(.*?)<\/tr>/g)].map(
      ([, row = ""]) => ({
        button: row.includes("<button"),
        text: row.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|"),
      }),
    );

  it("keeps today's plot, axis and page with the switch off", () => {
    const parts = all(
      returned(CyclePlot as never, {
        rows,
        ticks: [0, 4],
        unfinished: false,
      }),
    );
    assert.equal(named(parts, "CartesianGrid").length, 0);
    assert.deepEqual(
      named(parts, "Bar").map(({ shape }) => shape),
      [undefined, undefined],
    );
    const html = drawn(fourteen, "2026-07-14");
    assert.doesNotMatch(html, /<table|so ?far|is-unfinished/i);
    assert.match(html, /aria-hidden="true"><span>4<\/span><span>0<\/span>/);
  });

  it("draws gridlines, a baseline and square columns", () => {
    switchOn();
    const parts = plot();
    assert.deepEqual(
      named(parts, "CartesianGrid")[0]?.horizontalValues,
      [2, 4, 6],
    );
    assert.match(
      drawn(fourteen, "2026-07-20"),
      /<span>6<\/span><span>4<\/span><span>2<\/span><span>0<\/span>/,
    );
    assert.equal(named(parts, "ReferenceLine")[0]?.y, 0);
    assert.deepEqual(
      named(parts, "Bar").map(({ radius }) => radius),
      [0, 0],
    );
  });

  it("outlines each part of an unfinished period, the missed one hatched", () => {
    switchOn();
    const at = (originalDataIndex: number) =>
      named(plot({ unfinished: true }), "Bar").map(
        ({ shape, fill }) =>
          all(
            shape({
              x: 0,
              y: 0,
              width: 20,
              height: 30,
              fill,
              originalDataIndex,
            }),
          ).find(({ type }) => type === ("rect" as never))?.props ?? {},
      );
    const [met, missed] = at(13);
    assert.equal(met?.fill, "none");
    assert.equal(met?.stroke, "var(--pmc-series-met)");
    assert.equal(met?.strokeWidth, 1.5);
    assert.match(missed?.fill, /^url\(#.*-open\)$/);
    assert.equal(missed?.stroke, "var(--pmc-series-missed)");
    assert.equal(at(12)[0]?.stroke, undefined);
  });

  it("shows the newest 12 periods and keeps the rest a button away", () => {
    switchOn();
    const html = drawn(fourteen, "2026-07-20");
    const listed = table(html);
    assert.equal(listed.length, 14);
    assert.match(listed[0]?.text ?? "", /^\|14 Jul\|3\|1\|4\|75%\|$/);
    assert.equal(listed[1]?.text, "|13 Jul|No cycles due|");
    assert.equal(listed[1]?.button, false);
    assert.equal(listed.filter(({ button }) => button).length, 13);
    assert.match(html, /aria-expanded="false">Show all 14<\/button>/);
    assert.doesNotMatch(html, /so ?far|is-unfinished/i);
    assert.doesNotMatch(
      drawn(fourteen.slice(0, 12), "2026-07-20"),
      /aria-expanded/,
    );
  });

  it("opens a period's records from its row", () => {
    switchOn();
    const opened: string[] = [];
    const [given] = named(
      all(
        returned(
          CycleTimeline as never,
          timeline(fourteen, "2026-07-20", {
            open: (period: Props) => opened.push(period.from),
          }),
        ),
      ),
      "PeriodTable",
    );
    const figures = returned(
      all(
        returned(CycleTimeline as never, timeline(fourteen, "2026-07-20")),
      ).find((part) => nameOf(part) === "PeriodTable")?.type as never,
      given as Props,
    );
    const buttons = all(figures.props.rows).filter(
      ({ type }) => (type as unknown) === "button",
    );
    buttons[0]?.props.onClick();
    buttons[1]?.props.onClick();
    assert.deepEqual(opened, ["2026-07-14", "2026-07-12"]);
  });

  it("outlines the fallback's last period too, and no empty part", () => {
    switchOn();
    const periods = [...fourteen.slice(0, 13), { ...fourteen[13], on_time: 4 }];
    const page = all(
      returned(
        CycleTimeline as never,
        timeline(periods as Props[], "2026-07-14"),
      ),
    );
    const html = markup(
      page.find(({ props }) => props.fallback)?.props.fallback,
    );
    assert.match(html, /style="--steps:3"/);
    assert.equal(html.match(/is-unfinished/g)?.length, 1);
    assert.match(
      html,
      /is-unfinished"><span class="pmc-missed" hidden=""[^>]*><\/span><span class="pmc-met" style/,
    );
  });

  it("says so far in the readout, the range, the axis and the row", () => {
    switchOn();
    const html = drawn(fourteen, "2026-07-14");
    assert.match(html, /<strong>14 Jul so far<\/strong>/);
    assert.match(html, /aria-valuetext="14 Jul so far, 3 of 4 on time"/);
    assert.match(html, /<span>14 Jul so far<\/span><\/div>/);
    assert.equal(table(html)[0]?.text, "|14 Jul so far|3|1|4|75%|");
    assert.match(html, />Rate<\/th>/);
    const empty = drawn(
      [...fourteen.slice(0, 13), { ...fourteen[13], due: 0, on_time: 0 }],
      "2026-07-14",
    );
    assert.equal(table(empty)[0]?.text, "|14 Jul so far|No cycles due|");
  });

  it("keeps the plain list for four periods, with so far where it applies", () => {
    switchOn();
    const four = daily([
      [1, 2],
      [2, 2],
      [0, 1],
      [1, 1],
    ]);
    const html = drawn(four, "2026-07-04");
    assert.doesNotMatch(html, /<table|type="range"/);
    assert.equal(html.match(/>4 Jul so far</g)?.length, 1);
    assert.match(html, /aria-label="Open 4 Jul so far, 1 of 1 on time"/);
    assert.doesNotMatch(html, /3 Jul so far/);
  });
});
