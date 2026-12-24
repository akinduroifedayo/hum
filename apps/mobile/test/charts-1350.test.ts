import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import * as i18n from "@hum/i18n/mobile";
import * as session from "@hum/session";
import * as chartMarks from "@hum/session/chart-marks";
import {
  type NativePlatform,
  phoneType,
  resolvedColors,
  type Scheme,
  themeForScheme,
} from "@hum/tokens";
import { authorColor } from "../src/charts/author-color.ts";
import * as plot from "../src/charts/plot.ts";
import * as comparisonCopy from "../src/pm-compliance/comparison-copy.ts";
import * as copy from "../src/pm-compliance/copy.ts";
import * as historyCopy from "../src/pm-compliance/history-copy.ts";
import * as trendMarks from "../src/pm-compliance/trend-marks.ts";
import * as reportModel from "../src/reports/custom-report-model.ts";
import * as overviewCopy from "../src/reports/overview-copy.ts";
import type { TrendPoint } from "../src/reports/overview-model.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

const {
  chartTicks,
  columnWidths,
  figureWidth,
  heightOf,
  linePath,
  placeNames,
  placeOf,
  placeWords,
  plotHeight,
  uprightPath,
} = plot;
const { alongLine, touch } = chartMarks;

const platforms = ["ios", "android"] as const;
const LARGE = 2;

const files = [
  "charts/ChartPlot.tsx",
  "charts/scrub.ts",
  "charts/LineChart.tsx",
  "charts/FigureRows.tsx",
  "pm-compliance/PeriodFigures.tsx",
  "reports/ReportParts.tsx",
];
const viewed =
  (name: string) =>
  ({ children = [] }: { children?: unknown }) =>
    h("View", { testID: name, children });
/** An SVG mark, listed with its props and drawn as nothing. */
const mark = (name: string) =>
  ({ [name]: () => h("View", { style: { position: "absolute" } }) })[name];
const constants = {
  EARLIER: "5 4",
  SO_FAR: "2 3",
  FIRST_ROWS: 12,
  DATE: 88,
  CHEVRON: 14,
  strokes: "M0 6L6 0",
};

interface Look {
  platform?: NativePlatform;
  scheme?: Scheme;
  fontScale?: number;
  width?: number;
}

function draw(
  file: string,
  name: string,
  props: Record<string, unknown>,
  { platform = "ios", scheme = "light", fontScale = 1, width = 358 }: Look = {},
  extra: Record<string, unknown> = {},
) {
  const shell = {
    platform,
    scheme,
    fontScale,
    motion: { pressScale: 0.97 },
    colors: themeForScheme(scheme),
  };
  const mounted = mount(
    {
      platform,
      fontScale,
      width,
      sync: { kind: "synced", ago: "just-now" },
    },
    file,
    name,
    {
      ...i18n,
      ...session,
      ...chartMarks,
      ...plot,
      ...copy,
      ...comparisonCopy,
      ...historyCopy,
      ...trendMarks,
      ...overviewCopy,
      ...reportModel,
      ...constants,
      authorColor,
      useShell: () => ({ ...shell, type: phoneType[platform] }),
      HumText: ({ text, style, ...rest }: Record<string, unknown>) =>
        h("HumText", { ...rest, style: [text, style] }),
      GestureDetector: ({ gesture, children }: Record<string, unknown>) =>
        h("View", { testID: "gesture", gesture, children }),
      usePanGesture: (config: object) => config,
      useTapGesture: (config: object) => config,
      useCompetingGestures: (...gestures: object[]) => gestures,
      useSharedValue: (value: unknown) => ({
        get: () => value,
        set: (next: unknown) => {
          value = next;
        },
      }),
      scheduleOnRN: (run: (at: number) => void, at: number) => run(at),
      ChartStep: mark("ChartStep"),
      TextAction: ({ label, onPress }: Record<string, unknown>) =>
        h("Press", { label, onPress, children: [] }),
      Svg: viewed("Svg"),
      Defs: viewed("Defs"),
      G: viewed("G"),
      Pattern: viewed("Pattern"),
      Path: mark("Path"),
      Circle: mark("Circle"),
      Rect: mark("Rect"),
      ...extra,
    },
    files.filter((each) => each !== file),
  );
  return (next: Record<string, unknown> = {}) =>
    mounted.show(() => ({ ...props, ...next })).at(-1) as Drawn;
}

const partsOf = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter(({ type }) =>
      typeof type === "function" ? type.name === name : type === name,
    )
    .map(({ props }) => props);
const textOf = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(textOf).join("")
    : typeof children === "string" || typeof children === "number"
      ? String(children)
      : "";
const wordsOf = (drawn: Drawn): string[] =>
  drawn.parts
    .filter(({ type }) => type === "HumText")
    .map(({ props }) => textOf(props.children));
const styleOf = (props: Record<string, unknown> | undefined) =>
  Object.assign({}, ...[props?.style].flat(9).filter(Boolean));
const press = (props: Record<string, unknown> | undefined) =>
  (props?.onPress as (() => void) | undefined)?.();
const figureRows = (drawn: Drawn) =>
  drawn.parts
    .filter(({ type, props }) =>
      type === "Press"
        ? styleOf(props).borderTopWidth !== undefined
        : type === "View" &&
          props.accessibilityRole === "text" &&
          styleOf(props).borderTopWidth !== undefined,
    )
    .map(({ props }) => props);
const saidOf = (props: Record<string, unknown>) =>
  String(props.accessibilityLabel ?? props.label);
/** Each row of exact figures as a screen reader hears it. */
const rowsOf = (drawn: Drawn): string[] => figureRows(drawn).map(saidOf);
/** The rows a screen reader calls selected. */
const chosenRows = (drawn: Drawn): string[] =>
  figureRows(drawn)
    .filter(
      ({ state, accessibilityState }) =>
        ((state ?? accessibilityState) as { selected?: boolean })?.selected,
    )
    .map(saidOf);

describe("the phone plot's rules", () => {
  it("puts a round scale over every value, from zero", () => {
    for (const [values, ticks] of [
      [
        [3, 40, null],
        [40, 20, 0],
      ],
      [[41], [50, 25, 0]],
      [
        [0, 0],
        [2, 1, 0],
      ],
      [[], [2, 1, 0]],
      [[5], [6, 3, 0]],
      [[1234], [1600, 800, 0]],
    ] as const)
      assert.deepEqual(chartTicks(values), ticks);
    for (let value = 1; value < 3000; value++) {
      const [top, middle] = chartTicks([value]);
      assert.ok(top >= value && top === 2 * middle, `${value}: ${top}`);
      assert.ok(Number.isInteger(middle));
    }
  });

  it("breaks a line at a missing reading and never crosses it", () => {
    const at = (x: number) => ({ x, y: 10 });
    assert.equal(linePath([at(0), at(1), null, at(3)]), "M0 10L1 10M3 10");
  });

  it("keeps the first name and never lets two overlap", () => {
    for (const width of [140, 300, 358])
      for (const scale of [1, 1.5, 2, 3.1]) {
        const names = [9, 13, 0, 6].map((at) => ({
          x: placeOf(at, 14, width),
          text: `${at + 10} December`,
          weight: at === 9 ? ("chosen" as const) : ("plain" as const),
        }));
        const kept = placeNames(names, width, scale);
        assert.equal(kept[0]?.text.replace("\n", " "), "19 December");
        for (const [at, one] of kept.entries()) {
          assert.ok(one.left >= 0 && one.left + one.width <= width + 0.01);
          for (const other of kept.slice(at + 1))
            assert.ok(
              one.left + one.width <= other.left ||
                other.left + other.width <= one.left,
            );
        }
      }
  });

  it("lets a name too wide for the plot run on under the scale", () => {
    for (const x of [8, 100, 192]) {
      const [name] = placeNames(
        [{ x, text: "21 Dec so far", weight: "chosen" }],
        200,
        3.1,
      );
      assert.deepEqual(
        [name?.left, name?.width, name?.align],
        [0, 200, "flex-end"],
      );
    }
  });

  it("breaks an unfinished date in two at large text to keep the first one", () => {
    // The room in a card on a small iPhone and on the usual one.
    for (const card of [317, 344])
      for (const figures of [1, 2])
        for (const [scale, last] of [
          [1.6, "23 Dec so far"],
          [3.571, "23 Dec\nso far"],
        ] as const) {
          const before = 8 + 8 * figures * scale;
          const width = card - before;
          const placed = (chosen: number) =>
            placeNames(
              [
                ...(chosen === 6
                  ? []
                  : [
                      { at: chosen, text: "19 Dec", weight: "chosen" as const },
                    ]),
                { at: 6, text: "23 Dec so far", weight: "strong" as const },
                { at: 0, text: "17 Dec", weight: "plain" as const },
              ].map(({ at, ...name }) => ({
                ...name,
                x: ((at + 0.5) * width) / 7,
              })),
              width,
              scale,
              before,
            );
          const both = placed(6);
          assert.deepEqual(
            both.map(({ text }) => text),
            [last, "17 Dec"],
            `${card} ${figures} ${scale}`,
          );
          for (const { left, width: wide } of both)
            assert.ok(left >= -before && left + wide <= width + 0.01);
          // Its lines stay when another date is picked, so nothing below moves.
          assert.ok(
            !placed(1).some(
              ({ text }) => text.startsWith("23") && text !== last,
            ),
          );
        }
  });

  it("moves the first date under a wide scale to keep it at large text", () => {
    for (const card of [317, 334, 344])
      for (const scale of [1.6, 2, 3.1, 3.571]) {
        // `100%` beside a rate's plot.
        const before = 8 + 8 * 4 * scale;
        const width = card - before;
        const [last, first] = placeNames(
          [
            {
              x: placeOf(12, 13, width),
              text: "21 Dec so far",
              weight: "strong",
            },
            { x: placeOf(0, 13, width), text: "28 Sep", weight: "plain" },
          ],
          width,
          scale,
          before,
        );
        assert.equal(first?.text, "28 Sep", `${card} ${scale}`);
        assert.ok(first.left >= -before);
        assert.ok(last && first.left + first.width + 8 <= last.left + 0.01);
      }
  });

  it("keeps the last reading and a limit's name clear of each other", () => {
    for (const scale of [1, 2])
      for (const near of [38, 40, 42, 45]) {
        const yOf = heightOf(50, scale);
        const line = [30, 42, 35, near].map((value, at) => ({
          x: placeOf(at, 4, 300),
          y: yOf(value),
        }));
        const { last, level } = placeWords({
          lines: [line],
          grid: [],
          last: String(near),
          level: { y: yOf(40), name: "Limit 40" },
          width: 300,
          floor: yOf(0),
          scale,
        });
        assert.ok(!last || !level || !touch(last, level));
        for (const box of [last, level])
          if (box) {
            assert.ok(box.x >= 0 && box.x + box.width <= 300);
            assert.ok(box.y >= 0 && box.y + box.height <= plotHeight);
          }
      }
  });

  it("gives every column room for its widest figure", () => {
    const [narrow, wide] = columnWidths(
      ["Due", "Due"],
      [["7", "123456"]],
      1,
      2,
    );
    assert.ok((wide ?? 0) > (narrow ?? 0));
    // `Due` is wider than its letters are counted, and never breaks in two.
    assert.ok((narrow ?? 0) >= 25);
    assert.deepEqual(columnWidths(["Rate"], [["100%"]], 2, 1), [
      Math.ceil(2 * figureWidth("100%", 14)),
    ]);
    const [two] = columnWidths(["Not on time"], [["7"]], 1, 2);
    const [one] = columnWidths(["Not on time"], [["7"]], 1, 1);
    assert.ok((one ?? 0) >= 11 * 7 && (two ?? 0) < (one ?? 0));
  });

  it("breaks the picked line where words sit on it", () => {
    const words = { x: 90, y: 40, width: 20, height: 16 };
    assert.equal(uprightPath(100, 20, 170, [null]), "M100 20L100 170");
    assert.equal(
      uprightPath(100, 20, 170, [words, null]),
      "M100 20L100 40M100 56L100 170",
    );
    assert.equal(uprightPath(60, 20, 170, [words]), "M60 20L60 170");
    assert.equal(
      uprightPath(100, 20, 170, [{ ...words, y: 16 }, words]),
      "M100 32L100 40M100 56L100 170",
    );
  });

  it("finds a clear place for a limit's name between two lines", () => {
    const yOf = heightOf(60, 1);
    const lineOf = (values: readonly number[]) =>
      values.map((value, at) => ({
        x: placeOf(at, values.length, 312),
        y: yOf(value),
      }));
    const now = lineOf([51, 46, 44, 45, 41, 43, 40, 42, 38, 36, 37, 33, 31]);
    const then = lineOf([40, 41, 43, 46, 44, 47, 49, 48, 52, 50, 47, 49, 51]);
    const { level } = placeWords({
      lines: [now, then],
      grid: [yOf(60), yOf(30), yOf(0)],
      last: "31",
      level: { y: yOf(45), name: "Limit 45" },
      width: 312,
      floor: yOf(0),
      scale: 1,
    });
    assert.ok(level);
    for (const mark of [...alongLine(now), ...alongLine(then)])
      assert.ok(!touch(level, mark));
  });

  it("finds no place for a limit's name where every one is over a reading", () => {
    const yOf = heightOf(60, 1);
    // Up and down across the limit from end to end, eight readings a line.
    const lineOf = (values: readonly number[]) =>
      values.map((value, at) => ({
        x: placeOf(at, values.length, 312),
        y: yOf(value),
      }));
    const place = (lines: readonly (readonly number[])[]) =>
      placeWords({
        lines: lines.map(lineOf),
        grid: [yOf(60), yOf(30), yOf(0)],
        last: null,
        level: { y: yOf(40), name: "Limit 40" },
        width: 312,
        floor: yOf(0),
        scale: 1,
      }).level;
    assert.equal(
      place([
        [55, 25, 55, 25, 55, 25, 55, 25],
        [25, 55, 25, 55, 25, 55, 25, 55],
      ]),
      null,
    );
    assert.ok(place([[55, 25, 20, 18, 15, 14, 12, 10]]));
  });

  it("keeps a limit's name off the scale and off a reading on its own", () => {
    const yOf = heightOf(50, 1);
    const grid = [yOf(50), yOf(25), yOf(0)];
    const dot = { x: 20, y: yOf(41) };
    const { level } = placeWords({
      lines: [[dot, null, { x: 292, y: yOf(31) }]],
      grid,
      last: "31",
      level: { y: yOf(45), name: "Limit 45" },
      width: 300,
      floor: yOf(0),
      scale: 1,
    });
    assert.ok(level);
    for (const y of grid)
      assert.ok(!touch(level, { x: 0, y, width: 300, height: 0 }));
    assert.ok(
      !touch(level, { x: dot.x - 3, y: dot.y - 3, width: 6, height: 6 }),
    );
  });

  it("moves the last reading's words off a line that crosses beside it", () => {
    const yOf = heightOf(100, 1);
    const lineOf = (values: readonly (number | null)[]) =>
      values.map((value, at) =>
        value === null
          ? null
          : { x: placeOf(at, values.length, 312), y: yOf(value) },
      );
    const now = lineOf([100, 100, 80, 67, null, null, 100, 75, 100, 75]);
    const then = lineOf([67, 75, 100, 60, 100, 75, 100, 50, 80, 100]);
    const { last } = placeWords({
      lines: [now, then],
      grid: [yOf(100), yOf(50), yOf(0)],
      last: "75% so far",
      level: null,
      width: 312,
      floor: yOf(0),
      scale: 1,
    });
    assert.ok(last);
    for (const mark of [...alongLine(now), ...alongLine(then)])
      assert.ok(!touch(last, mark));
  });

  for (const scale of [2, 3.571])
    it(`keeps words at ${scale} times the size by their dot and off every line`, () => {
      const width = 334 - figureWidth("60") * scale - 8;
      const yOf = heightOf(60, scale);
      const lineOf = (values: readonly number[]) =>
        values.map((value, at) => ({
          x: placeOf(at, values.length, width),
          y: yOf(value),
        }));
      const now = lineOf([48, 46, 44, 45, 41, 43, 40, 42, 38, 36, 37, 33, 31]);
      const then = lineOf([40, 41, 43, 46, 44, 47, 49, 48, 52, 50, 47, 49, 51]);
      const place = (limit: number) =>
        placeWords({
          lines: [now, then],
          grid: [yOf(60), yOf(30), yOf(0)],
          last: "31",
          level: { y: yOf(limit), name: `Limit ${limit}` },
          width,
          floor: yOf(0),
          scale,
        });
      const { last, level } = place(45);
      assert.ok(last);
      // The letters stand inside their line, which is mostly empty this large.
      const letters = {
        ...last,
        y: last.y + last.height / 4,
        height: last.height / 2,
      };
      for (const mark of [...alongLine(now), ...alongLine(then)])
        assert.ok(!touch(letters, mark));
      assert.ok(!touch(letters, { x: 0, y: yOf(45), width, height: 1 }));
      const dot = now.at(-1);
      assert.ok(dot && Math.abs(letters.y - dot.y) < last.height);
      // Every place on this limit's line is over a reading, so it has none.
      assert.equal(level, null);
      assert.ok(place(33).level);
    });
});

const days = (count: number) =>
  Array.from({ length: count }, (_, at) => `${at + 1} Dec`);
const lines = (over: Record<string, unknown> = {}) => {
  const current = (over.current as (number | null)[]) ?? [
    10, 20, 15, 30, 25, 28, 31, 27, 36, 33,
  ];
  return {
    label: "Backlog trend",
    names: { current: "This period", previous: "Previous period" },
    days: days(current.length),
    current,
    ticks: [40, 20, 0],
    last: String(current.at(-1)),
    picked: current.length - 1,
    onPick: () => {},
    sayAt: (at: number) => [`${at + 1} Dec: ${current[at]}`],
    steps: { earlier: "Earlier", later: "Later" },
    ...over,
  };
};

describe("the phone line chart", () => {
  const show = (over: Record<string, unknown> = {}, look: Look = {}) =>
    draw("charts/LineChart.tsx", "LineChart", lines(over), look)();
  const dots = (drawn: Drawn, color: string) =>
    partsOf(drawn, "Circle").filter(({ fill }) => fill === color).length;

  for (const platform of platforms)
    for (const scheme of ["light", "dark"] as const)
      it(`draws the current line solid and the earlier one dashed, in ${scheme} on ${platform}`, () => {
        const colors = themeForScheme(scheme);
        const drawn = show(
          { previous: [9, 8, 12, 11, 14, 13, 16, 18, 17, 19] },
          { platform, scheme },
        );
        const paths = partsOf(drawn, "Path").filter(
          ({ strokeWidth }) => strokeWidth === 1.75,
        );
        const [quiet, now] = [colors.dataLastPeriod, colors.dataSeries1].map(
          (color) => paths.filter(({ stroke }) => stroke === color),
        );
        assert.ok(quiet?.length && now?.length);
        assert.ok(quiet.every(({ strokeDasharray }) => strokeDasharray));
        assert.ok(now.every(({ strokeDasharray }) => !strokeDasharray));
        assert.ok(paths.every(({ fill }) => !fill || fill === "none"));
        assert.ok(wordsOf(drawn).includes("Previous period"));
      });

  it("dots only the last and the picked reading past eight, and all of eight", () => {
    const { dataSeries1, dataLastPeriod } = themeForScheme("light");
    const previous = Array.from({ length: 10 }, () => 5);
    assert.equal(dots(show(), dataSeries1), 1);
    const drawn = show({ picked: 2, previous });
    assert.equal(dots(drawn, dataSeries1), 2);
    assert.equal(dots(drawn, dataLastPeriod), 1);
    const eight = [1, 2, 3, 4, 5, 6, 7, 8];
    assert.equal(dots(show({ current: eight }), dataSeries1), 8);
  });

  it("has no legend for one line and no line for one reading", () => {
    const drawn = show({ current: [12] });
    assert.equal(wordsOf(drawn).includes("This period"), false);
    assert.equal(dots(drawn, themeForScheme("light").dataSeries1), 1);
    assert.ok(wordsOf(drawn).includes("12"));
    for (const { d, strokeWidth } of partsOf(drawn, "Path"))
      if (strokeWidth === 1.75) assert.doesNotMatch(String(d), /L/);
  });

  it("dashes only the stretch into an unfinished period", () => {
    const dashed = (unfinished: boolean) =>
      partsOf(show({ unfinished }), "Path").filter(
        ({ strokeDasharray }) => strokeDasharray === constants.SO_FAR,
      );
    assert.equal(dashed(false).length, 0);
    assert.equal(dashed(true).length, 1);
    assert.equal(String(dashed(true)[0]?.d).match(/L/g)?.length, 1);
  });

  it("names a limit in amber words and a target in plain ones", () => {
    const colors = themeForScheme("light");
    for (const [kind, stroke, strokeWidth, words] of [
      ["limit", colors.dataLimit, 1.5, colors.amberText],
      ["target", colors.textPrimary, 1, colors.textPrimary],
    ] as const) {
      const name = kind === "limit" ? "Limit 38" : "Target 38%";
      const drawn = show({ level: { kind, at: 38, name } });
      const line = partsOf(drawn, "Path").find(
        (each) => each.stroke === stroke && each.strokeWidth === strokeWidth,
      );
      assert.ok(line && !line.strokeDasharray);
      const said = partsOf(drawn, "HumText").find(
        ({ children }) => textOf(children) === name,
      );
      assert.equal(said?.color, words);
      assert.equal(styleOf(said).fontWeight, "600");
    }
  });

  it("says a level under the plot when the plot has no room for its name", () => {
    const name = "Limit 1,200 hours of planned work";
    const drawn = show(
      { level: { kind: "limit", at: 38, name } },
      { fontScale: LARGE },
    );
    assert.equal(wordsOf(drawn).filter((words) => words === name).length, 1);
    // Beside a piece of its line, as no line runs under the name there.
    assert.equal(
      partsOf(drawn, "LineKey").filter(
        ({ color }) => color === themeForScheme("light").dataLimit,
      ).length,
      1,
    );
  });

  it("drops the middle date and tick at the largest text", () => {
    const small = wordsOf(show());
    const large = wordsOf(show({}, { fontScale: LARGE }));
    for (const word of ["1 Dec", "6 Dec", "10 Dec", "20"])
      assert.ok(small.includes(word), word);
    assert.ok(large.includes("10 Dec") && large.includes("0"));
    assert.equal(large.includes("6 Dec"), false);
    assert.equal(large.includes("20"), false);
  });

  it("puts the picked date under the buttons at the largest text", () => {
    const order = (fontScale: number) =>
      show({}, { fontScale }).parts.flatMap(({ type, props }) => {
        if (typeof type === "function" && type.name === "ChartStep")
          return ["step"];
        const words = type === "HumText" ? textOf(props.children) : "";
        return words.startsWith("10 Dec: ") ? [words] : [];
      });
    assert.deepEqual(order(1), ["10 Dec: 33", "step", "step"]);
    assert.deepEqual(order(LARGE), ["step", "step", "10 Dec: 33"]);
  });

  it("picks by a tap or a sideways drag, and leaves a scroll to the page", () => {
    const onPick = mock.fn();
    const [plotted] = partsOf(show({ onPick }), "View").filter(
      ({ testID }) => testID === "gesture",
    );
    assert.ok(plotted);
    const [pan, tap] = plotted.gesture as {
      maxDistance?: number;
      failOffsetY?: number[];
      onActivate: (e: { x: number }) => void;
      onUpdate: (e: { x: number }) => void;
    }[];
    tap?.onActivate({ x: 0 });
    pan?.onActivate({ x: 0 });
    pan?.onUpdate({ x: 1 });
    pan?.onUpdate({ x: 1000 });
    assert.deepEqual(
      onPick.mock.calls.map(({ arguments: [at] }) => at),
      [0, 0, 9],
    );
    // A finger that goes 8 down is a scroll: neither of the two may take it.
    assert.deepEqual(pan?.failOffsetY, [-8, 8]);
    assert.equal(tap?.maxDistance, 8);
  });

  for (const platform of platforms)
    it(`steps by button and by screen reader on ${platform}`, () => {
      const onPick = mock.fn();
      const drawn = show({ onPick, picked: 4 }, { platform });
      const [earlier, later] = partsOf(drawn, "ChartStep");
      assert.match(String(earlier?.label), /^Earlier · 4 Dec/);
      press({ onPress: earlier?.onStep });
      press({ onPress: later?.onStep });
      const plotted = partsOf(drawn, "View").find(
        ({ accessibilityRole }) => accessibilityRole === "adjustable",
      );
      assert.deepEqual(plotted?.accessibilityValue, {
        min: 1,
        max: 10,
        now: 5,
        text: "5 Dec: 25",
      });
      assert.ok(plotted);
      const act = plotted.onAccessibilityAction as (e: unknown) => void;
      act({ nativeEvent: { actionName: "increment" } });
      act({ nativeEvent: { actionName: "decrement" } });
      assert.deepEqual(
        onPick.mock.calls.map(({ arguments: [at] }) => at),
        [3, 5, 5, 3],
      );
      const [, end] = partsOf(show({}, { platform }), "ChartStep");
      assert.equal(end?.onStep, undefined);
    });
});

const period = (at: number, due: number, on_time: number) => {
  const day = `2026-12-${String(at).padStart(2, "0")}`;
  return { from: day, to: day, due, on_time };
};
const periods = [
  period(1, 4, 4),
  period(2, 6, 3),
  period(3, 0, 0),
  period(4, 5, 0),
  period(5, 8, 6),
  period(6, 3, 1),
];

describe("the phone PM history", () => {
  const history = (
    over: Record<string, unknown> = {},
    look: Look = {},
    open: (row: unknown) => void = () => {},
  ) =>
    draw(
      "pm-compliance/CycleTimeline.tsx",
      "CycleTimeline",
      { periods, today: "2026-12-07", open, ...over },
      look,
    )();

  for (const platform of platforms)
    it(`keeps on time and not on time for every period on ${platform}`, () => {
      const open = mock.fn();
      const drawn = history({}, { platform }, open);
      const words = wordsOf(drawn);
      for (const word of ["On time", "Not on time", "Due", "Rate"])
        assert.ok(words.includes(word), word);
      assert.deepEqual(rowsOf(drawn), [
        "6 Dec, On time 1, Not on time 2, Due 3, Rate 33%",
        "5 Dec, On time 6, Not on time 2, Due 8, Rate 75%",
        "4 Dec, On time 0, Not on time 5, Due 5, Rate 0%",
        "3 Dec, No cycles due",
        "2 Dec, On time 3, Not on time 3, Due 6, Rate 50%",
        "1 Dec, On time 4, Not on time 0, Due 4, Rate 100%",
      ]);
      const fills = partsOf(drawn, "Rect").map(({ fill }) => fill);
      const { clearText } = themeForScheme("light");
      assert.equal(fills.filter((fill) => fill === clearText).length, 4);
      assert.equal(fills.filter((fill) => fill === "url(#late)").length, 4);
      const rows = drawn.parts.filter(
        ({ type, props }) =>
          type === "Press" && styleOf(props).borderTopWidth !== undefined,
      );
      press(rows[1]?.props);
      assert.deepEqual(open.mock.calls[0]?.arguments, [periods[4]]);
      assert.deepEqual(
        rows.map(
          ({ props }) => (props.state as { selected: boolean }).selected,
        ),
        [true, false, false, false, false],
      );
    });

  it("draws an unfinished period as an outline, and says so far", () => {
    const drawn = history({ today: "2026-12-06" });
    const outlined = partsOf(drawn, "Rect").filter(({ stroke }) => stroke);
    const colors = themeForScheme("light");
    assert.deepEqual(
      outlined.map(({ stroke, strokeWidth, fill }) => [
        stroke,
        strokeWidth,
        fill,
      ]),
      [
        [colors.amberText, 1.5, "url(#late-so-far)"],
        [colors.clearText, 1.5, "none"],
      ],
    );
    assert.match(rowsOf(drawn)[0] ?? "", /^6 Dec so far, /);
    assert.ok(wordsOf(drawn).includes("6 Dec so far"));
  });

  it("stays a list with four periods or fewer, newest first", () => {
    const drawn = history({ periods: periods.slice(2) });
    assert.equal(partsOf(drawn, "Rect").length, 0);
    assert.deepEqual(
      partsOf(drawn, "PeriodResult").map(({ date }) => date),
      ["6 Dec", "5 Dec", "4 Dec"],
    );
  });

  it("puts figures under the date at the largest text", () => {
    const drawn = history({}, { fontScale: LARGE });
    const words = wordsOf(drawn);
    assert.ok(words.includes("Not on time 2"));
    assert.equal(rowsOf(drawn).length, 6);
  });
});

describe("the phone PM comparison", () => {
  const point = (at: number, due: number, on_time: number) => ({
    period: period(at, due, on_time),
    rate: session.pmComplianceShare(on_time, due),
  });
  const rows = [
    { current: point(4, 2, 2), previous: point(1, 1, 0) },
    { current: point(5, 0, 0), previous: point(2, 3, 3) },
    { current: point(6, 3, 2), previous: point(3, 0, 0) },
  ];
  const trend = (over: Record<string, unknown> = {}, look: Look = {}) =>
    draw(
      "pm-compliance/PeriodComparison.tsx",
      "TrendLines",
      { rows, today: "2026-12-07", target: 95, ...over },
      look,
    )();

  for (const platform of platforms)
    it(`draws the target only for the whole site on ${platform}`, () => {
      assert.ok(wordsOf(trend({}, { platform })).includes("Target 95%"));
      assert.equal(
        wordsOf(trend({ target: null }, { platform })).some((words) =>
          words.startsWith("Target"),
        ),
        false,
      );
    });

  it("leaves a gap where nothing was due", () => {
    for (const { d, strokeWidth } of partsOf(trend(), "Path"))
      if (strokeWidth === 1.75 && !String(d).startsWith("M0 2"))
        assert.ok((String(d).match(/L/g) ?? []).length <= 1);
  });

  it("says so far beside an unfinished rate and its date", () => {
    const words = wordsOf(trend({ today: "2026-12-06" }));
    assert.ok(words.includes("67% so far"));
    assert.ok(words.includes("6 Dec so far"));
  });
});

describe("the phone backlog trend", () => {
  const reading = (
    at: number,
    value: number | null,
    state: TrendPoint["state"] = "known",
  ): TrendPoint => ({
    day: `2026-12-${String(at).padStart(2, "0")}`,
    at: `2026-12-${String(at).padStart(2, "0")}T06:00:00Z`,
    state,
    value,
  });
  const current = [
    reading(1, 30),
    reading(8, null, "missing"),
    reading(15, null, "failed"),
    { ...reading(22, 41), at: null },
  ];

  it("draws one line with the limit named", () => {
    const drawn = draw("reports/TrendChart.tsx", "TrendChart", {
      current,
      previous: null,
      weeks: 4,
      limit: 40,
      measure: "count",
      picked: 3,
      onPick: () => {},
    })();
    assert.equal(partsOf(drawn, "LineChart").length, 1);
    assert.ok(wordsOf(drawn).includes("Limit 40"));
  });

  for (const platform of platforms)
    it(`says every reading and opens only known days on ${platform}`, () => {
      const onOpen = mock.fn();
      const drawn = draw(
        "reports/TrendChart.tsx",
        "TrendFigures",
        {
          current,
          previous: [
            reading(1, 5),
            reading(2, 6),
            reading(3, 7),
            reading(4, 8),
          ],
          measure: "count",
          picked: 1,
          onOpen,
        },
        { platform },
      )();
      const rows = rowsOf(drawn);
      assert.equal(rows.length, 4);
      assert.match(
        rows[0] ?? "",
        /^Now, This period .*41.*, Previous period .*8/,
      );
      assert.match(rows[1] ?? "", /Not loaded/);
      assert.match(rows[2] ?? "", /No record/);
      const opening = partsOf(drawn, "Press");
      assert.equal(opening.length, 1);
      assert.deepEqual(chosenRows(drawn), [rows[2]]);
      press(opening[0]);
      assert.deepEqual(onOpen.mock.calls[0]?.arguments, [current[0]]);
    });

  it("shows twelve rows first and the rest in place", () => {
    const more = Array.from({ length: 13 }, (_, at) => reading(at + 1, at));
    const show = draw("reports/TrendChart.tsx", "TrendFigures", {
      current: more,
      previous: null,
      measure: "count",
      picked: 12,
      onOpen: () => {},
    });
    const first = show();
    assert.equal(rowsOf(first).length, 12);
    press(
      partsOf(first, "Press").find(({ label }) =>
        String(label).startsWith("Show all"),
      ),
    );
    assert.equal(rowsOf(show()).length, 13);
  });
});

describe("a chart an author chose, on the phone", () => {
  const series = (
    key: string,
    color: session.ReportChartColor,
    values: (number | null)[],
    before = false,
  ): reportModel.PlotSeries => ({
    key,
    label: key,
    color,
    before,
    unit: "hours",
    values,
    texts: values.map((value) => (value === null ? "No data" : `${value} h`)),
  });
  const plotted: reportModel.PlotPicture = {
    kind: "plot",
    line: true,
    places: ["Mon", "Tue", "Wed"],
    unfinished: true,
    series: [
      series("s0", "rose", [1, 2, 3]),
      series("s1", "teal", [3, null, 1]),
      series("previous", "rose", [2, 2, 2], true),
    ],
    notes: [],
  };
  const show = (
    name: "Lines" | "Bars",
    plot: reportModel.PlotPicture,
    look: Look,
  ) =>
    draw("reports/CustomReportChart.tsx", name, { plot }, look, {
      plotHeight: 160,
    })();

  for (const scheme of ["light", "dark"] as const)
    it(`keeps the author's colours in ${scheme}, and dashes only the period before`, () => {
      const drawn = show("Lines", plotted, { scheme });
      const named = resolvedColors(scheme);
      const { dataLastPeriod } = themeForScheme(scheme);
      const paths = partsOf(drawn, "Path").filter(
        ({ strokeWidth, fill }) => strokeWidth === 1.75 && fill === "none",
      );
      const dashOf = (color: string) =>
        paths
          .filter(({ stroke }) => stroke === color)
          .map(({ strokeDasharray }) => strokeDasharray);
      assert.deepEqual(dashOf(named["data-series-3"]), [undefined, "2 3"]);
      assert.equal(dashOf(named["data-series-2"])[0], undefined);
      assert.deepEqual(dashOf(dataLastPeriod), ["5 4"]);
      assert.equal(partsOf(drawn, "Circle").length, 8);
    });

  it("draws the base line at zero, with an amount below it under the line", () => {
    const drawnAt = (values: (number | null)[]) => {
      const drawn = show(
        "Lines",
        {
          ...plotted,
          unfinished: false,
          series: [series("s0", "teal", values)],
        },
        {},
      );
      const base = partsOf(drawn, "Path").find(
        ({ strokeWidth }) => strokeWidth === 1,
      );
      return {
        base: Number(/^M0 ([\d.]+)L/.exec(String(base?.d))?.[1]),
        dots: partsOf(drawn, "Circle").map(({ cy }) => Number(cy)),
      };
    };
    const above = drawnAt([0, 10, 30]);
    assert.equal(above.base, 152);
    assert.equal(above.dots[0], above.base);
    const mixed = drawnAt([-10, 0, 30]);
    const [below = 0, zero, top = 0] = mixed.dots;
    assert.equal(mixed.base, zero);
    assert.ok(below > mixed.base && top < mixed.base);
    assert.equal(drawnAt([-10, -20, -30]).base, 8);
  });

  it("draws square bars in the author's colour, and outlines the one so far", () => {
    const bars = {
      ...plotted,
      line: false,
      series: plotted.series.slice(0, 2),
    };
    const drawn = show("Bars", bars, {});
    const named = resolvedColors("light");
    const fills = partsOf(drawn, "View")
      .map(styleOf)
      .filter(({ height }) => height === 8);
    const [rose, teal] = [named["data-series-3"], named["data-series-2"]];
    assert.deepEqual(
      fills.map(({ backgroundColor }) => backgroundColor),
      [rose, teal, rose, undefined, undefined],
    );
    assert.deepEqual(
      fills
        .slice(-2)
        .map(({ borderColor, borderStyle, borderWidth }) => [
          borderColor,
          borderStyle,
          borderWidth,
        ]),
      [
        [rose, "dashed", 1.5],
        [teal, "dashed", 1.5],
      ],
    );
    assert.ok(fills.every(({ borderRadius }) => borderRadius === undefined));
    assert.ok(wordsOf(drawn).includes("Wed so far"));
  });

  it("draws a bar below zero on the other side of the zero the rest share", () => {
    const drawn = show(
      "Bars",
      { ...plotted, line: false, series: [series("s0", "teal", [30, -10, 0])] },
      {},
    );
    const fills = partsOf(drawn, "View")
      .map(styleOf)
      .filter(({ height }) => height === 8);
    assert.deepEqual(
      fills.map(({ marginLeft, width }) => [marginLeft, width]),
      [
        ["25%", "75%"],
        ["0%", "25%"],
      ],
    );
  });

  it("works its figures out once, however often the page around it changes", () => {
    const pictureOf = mock.fn(reportModel.pictureOf);
    const headlineOf = mock.fn(reportModel.headlineOf);
    const chart = session.newReportChart("c1", "backlog_count");
    assert.ok(chart.measure === "backlog_count");
    const result = session.reportBacklogResult(chart, {
      state: "available",
      site_id: "s1",
      as_of: "2026-12-14T15:00:00.000Z",
      definition: "Open work orders.",
      orders: [],
      limits: { count: null, hours: null },
    });
    const show = draw(
      "reports/CustomReportChart.tsx",
      "CustomReportChart",
      { chart: { result, effect: "none" }, timeZone: "America/Chicago" },
      {},
      { pictureOf, headlineOf, Section: mark("Section") },
    );
    show();
    show({ insight: "Reading" });
    show({ insight: "Ready" });
    assert.equal(pictureOf.mock.callCount(), 1);
    assert.equal(headlineOf.mock.callCount(), 1);
  });

  it("keeps the names in the key inside the card at the largest text", () => {
    const names = ["PM compliance", "Previous period"];
    const Svg = ({ width, height }: { width: number; height: number }) =>
      h("View", { style: { width, height } });
    const lines = {
      ...plotted,
      series: names.map((name) => series(name, "teal", [1, 2, 3])),
    };
    for (let width = 300; width <= 380; width += 4) {
      const look = { fontScale: 3.571, width };
      const items = names.map((label) => ({
        label,
        mark: h("View", { style: { width: 20, height: 4 } }),
      }));
      for (const [file, name, props] of [
        ["charts/ChartPlot.tsx", "ChartLegend", { items }],
        ["reports/CustomReportChart.tsx", "Lines", { plot: lines }],
      ] as const) {
        const drawn = draw(file, name, props, look, { Svg, plotHeight: 160 })();
        const keys = drawn.parts.filter(
          ({ type, props }) =>
            type === "HumText" && names.includes(textOf(props.children)),
        );
        assert.equal(keys.length, names.length);
        for (const { node, props } of keys) {
          const { x, width: wide } = frame(node);
          assert.ok(
            x + wide <= width,
            `${name}: ${textOf(props.children)} at ${width}`,
          );
        }
      }
    }
  });

  it("breaks no word beside Cancel while a report loads", () => {
    const state = { running: true, progress: { done: 1, total: 6 } };
    for (const [platform, fontScale] of [
      ["ios", 1],
      ["ios", 3.571],
      ["android", 2],
    ] as const)
      for (let width = 343; width <= 398; width += 5) {
        const drawn = draw(
          "reports/CustomReportScreen.tsx",
          "RunStatus",
          { store: { cancel() {} }, state, online: true },
          { platform, fontScale, width },
          {
            usePad: () => null,
            TextAction: ({ label }: { label: string }) =>
              h("View", {
                children: h("HumText", { type: "body", children: label }),
              }),
          },
        )();
        const [title, , cancel] = drawn.parts
          .filter(({ type }) => type === "HumText")
          .map(({ node }) => frame(node));
        assert.ok(title && cancel && cancel.x + cancel.width < width + 1);
        // `Preparing`, the longest word, is about 5 letter heights wide.
        assert.ok(
          title.width >= 5 * 17 * fontScale,
          `${width}: ${title.width}`,
        );
        assert.equal(cancel.x > 0, fontScale === 1);
      }
  });
});
