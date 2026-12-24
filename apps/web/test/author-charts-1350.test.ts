import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  groupReportChart,
  newReportChart,
  newReportChartOptions,
  type PmComplianceCyclesAnswer,
  type ReportChart,
  type ReportChartOptions,
  type ReportChartView,
  type ReportHeatmap,
  reportComplianceResult,
} from "@hum/session";
import { clearSpot } from "@hum/session/chart-marks";
import ts from "typescript";
import { dateNames } from "../src/charts/marks.ts";
import {
  partWords,
  roundParts,
  shadeOf,
  shadeStep,
  sharesOf,
} from "../src/charts/parts.ts";
import {
  scaleAmounts,
  withDetail,
} from "../src/reports/builder/author-words.ts";
import {
  type PlotScales,
  plotLabels,
} from "../src/reports/builder/plot-labels.ts";
import {
  type Plot,
  type PlotSeries,
  pictureOf,
  plainDetail,
} from "../src/reports/builder/plot-model.ts";
import { compareWeight, cssRules, weight } from "./css-rules.ts";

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
    if (/\.(css|svg|png|webp)(\?.*)?$/.test(url))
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

const require = createRequire(import.meta.url);
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { ChartPreview } = await import(
  "../src/reports/builder/ChartPreview.tsx"
);
const { AuthorHeatmap } = await import(
  "../src/reports/builder/AuthorChart.tsx"
);
const { PinCard } = await import("../src/home/HomePins.tsx");

const ZONE = "America/Chicago";
const NOW = "2026-12-22T18:00:00.000Z";
const id = (n: number) =>
  `60000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** One letter per cycle due that day: on time, late or missed. */
function results(
  days: Record<string, string>,
  view: ReportChartView,
  over: Partial<ReportChartOptions> = {},
  group: "crew" | null = null,
) {
  const outcomes = { o: "on_time", l: "late", m: "overdue" } as const;
  const cycles = Object.entries(days).flatMap(([on, letters]) =>
    [...letters].map((letter, at) => ({
      pm: { id: id(5), number: "PM-20", name: "Belt check", kind: "asset" },
      asset: { id: id(3), name: "Filler", code: "M-300", location: null },
      crew: at % 2 ? { id: id(41), name: "Electrical" } : null,
      cycle: at,
      due_on: on,
      on,
      outcome: outcomes[letter as keyof typeof outcomes],
    })),
  );
  const dates = Object.keys(days);
  const plain = groupReportChart(newReportChart(id(1), "pm_compliance"), group);
  const options = { ...newReportChartOptions(plain, view), ...over };
  const chart = {
    ...plain,
    dates: { kind: "fixed", from: dates[0], to: dates.at(-1) },
    options,
  } as ReportChart & { measure: "pm_compliance" };
  return reportComplianceResult(
    chart as Parameters<typeof reportComplianceResult>[0],
    NOW,
    {
      range: { from: dates[0], to: dates.at(-1), today: "2026-12-22" },
      target: null,
      cycles,
      definition: { metric: "On time.", target: null, route: "" },
    } as unknown as PmComplianceCyclesAnswer,
  );
}
const drawnOf = (...given: Parameters<typeof results>): Plot => {
  const picture = pictureOf(results(...given), ZONE);
  assert.ok(picture.kind === "plot", JSON.stringify(picture));
  return picture;
};
const seen = (html: string) =>
  html
    .replace(/<span class="sr-only sr-spoken">.*?<\/span>/g, "")
    .replace(/<\/(td|th|li|p|strong|small)>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ");
const preview = (...given: Parameters<typeof results>): string =>
  renderToStaticMarkup(
    createElement(ChartPreview, {
      result: results(...given),
      name: "PMs on time",
      timeZone: ZONE,
    }),
  );
const cells = (html: string) =>
  (/<tbody>(.*?)<\/tbody>/s.exec(html)?.[1] ?? "")
    .split("</tr>")
    .filter(Boolean)
    .map((row) => seen(row).trim());

const WEEK = {
  "2026-12-18": "oo",
  "2026-12-19": "",
  "2026-12-20": "ol",
  "2026-12-21": "mm",
  "2026-12-22": "ooom",
};

const LONG =
  "Our own planning line for the whole maintenance crew this quarter";

describe("shares of a whole", () => {
  it("keeps whole percents that add up, else gives one decimal", () => {
    assert.deepEqual(sharesOf([1, 1, 2]), [25, 25, 50]);
    assert.deepEqual(sharesOf([1, 1, 1]), [33.3, 33.3, 33.3]);
    assert.deepEqual(sharesOf([1, null]), [100, null]);
    assert.deepEqual(sharesOf([0, 0]), [null, null]);
  });
});

describe("the shades of a heat map", () => {
  it("reaches the highest figure in four even, round steps", () => {
    for (const [most, step] of [
      [1, 0.25],
      [3.6, 1],
      [4, 1],
      [4.1, 1.25],
      [17, 5],
      [100, 25],
    ] as const)
      assert.equal(shadeStep(most), step, `${most}`);
  });

  it("puts a step's top in that step, whatever the arithmetic leaves", () => {
    assert.deepEqual(
      [0, 0.1, 0.3, 0.31, 0.9, 1.2].map((value) => shadeOf(value, 0.3)),
      [null, 0, 0, 1, 2, 3],
    );
  });
});

describe("words on a chart", () => {
  const plot = { x: 0, y: 0, width: 200, height: 100 };

  it("never leaves the plot or covers other words, and avoids marks", () => {
    const box = (x: number, y: number) => ({ x, y, width: 40, height: 16 });
    const spots = [box(-10, 0), box(20, 20), box(100, 20), box(100, 60)];
    assert.deepEqual(clearSpot(spots, plot, [], []), spots[1]);
    assert.deepEqual(clearSpot(spots, plot, [box(0, 20)], []), spots[2]);
    assert.deepEqual(
      clearSpot(spots, plot, [box(0, 20)], [box(110, 20)]),
      spots[3],
    );
    assert.equal(clearSpot(spots.slice(0, 1), plot, [], []), null);
  });

  it("numbers every part once one name doesn't fit", () => {
    const at = (name: string, y: number) => ({ name, x: 10, y });
    assert.deepEqual(partWords([at("Oven", 20), null, at("Mixer", 60)], plot), {
      numbered: false,
      words: [at("Oven", 20), null, at("Mixer", 60)],
    });
    assert.deepEqual(
      partWords([at("Oven", 20), null, at("Mixer", 30), at("Hall", 60)], plot),
      { numbered: true, words: [at("1", 20), null, null, at("4", 60)] },
    );
  });

  it("names round parts outside, turned to the side they are on", () => {
    const { radius, parts } = roundParts(
      [
        { name: "High", value: 3 },
        { name: "Low", value: 1 },
        { name: "None", value: 0 },
      ],
      300,
      200,
    );
    assert.equal(radius, 74);
    assert.deepEqual(
      parts.map(({ from, to, words }) => [from, to, words && !!words.end]),
      [
        [0, 270, false],
        [270, 360, true],
        [360, 360, null],
      ],
    );
  });

  it("thins dates evenly back from the last, which always shows", () => {
    const names = ["1 Dec", "2 Dec", "3 Dec", "4 Dec", "5 Dec"];
    const middles = [10, 40, 70, 100, 130];
    assert.deepEqual(
      dateNames(names, middles, 0, 140).map((name) => name?.text ?? null),
      ["1 Dec", null, "3 Dec", null, "5 Dec"],
    );
    const last = dateNames(names, middles, 0, 140).at(-1);
    assert.equal(last?.middle, 122.5);
  });
});

describe("the words on an author's plot", () => {
  const scales = (places: number, width = 600): PlotScales => ({
    area: { x: 0, y: 20, width, height: 200 },
    right: 16,
    middle: (place) => (width / places) * (place + 0.5),
    up: (_, value) => 220 - value * 2,
  });
  const series = (over: Partial<PlotSeries>): PlotSeries => ({
    key: "s0",
    label: "On time",
    mark: "line",
    unit: "percent",
    color: "iris",
    values: [],
    trend: null,
    ...over,
  });
  const text = () => "";
  const draw = (over: Partial<Plot>) =>
    withDetail({
      kind: "plot",
      places: ["A", "B", "C"],
      series: [],
      references: [],
      axes: { x: null, y: null, bars: null, min: null, max: null },
      stacked: false,
      donut: false,
      legend: "none",
      values: false,
      text,
      detail: { ...plainDetail("", text), dated: true },
      ...over,
    });
  const said = (plot: ReturnType<typeof draw>, width?: number) =>
    plotLabels(plot, scales(plot.places.length, width)).labels.map(
      ({ text }) => text,
    );

  it("names the author's own lines with their values", () => {
    const plot = draw({
      series: [series({ values: [50, 60, 70] })],
      references: [{ name: "Our goal", label: "", value: 90, figure: "" }],
    });
    assert.deepEqual(said(plot), ["Our goal 90%"]);
  });

  it("cuts a line's long name to the plot and keeps its value", () => {
    const plot = draw({
      series: [series({ values: [50, 60, 70] })],
      references: [{ name: LONG, label: "", value: 90, figure: "" }],
    });
    const [words = ""] = said(plot, 300);
    assert.match(words, /^Our own planning.*… 90%$/);
    assert.ok(words.length < LONG.length / 2);
  });

  it("gives a lone reading its value, and the others only when asked", () => {
    const one = series({ values: [null, 60, null] });
    assert.deepEqual(said(draw({ series: [one] })), ["60%"]);
    const three = [series({ values: [50, 60, 70] })];
    assert.deepEqual(said(draw({ series: three })), []);
    assert.deepEqual(said(draw({ series: three, values: true })), [
      "70%",
      "60%",
      "50%",
    ]);
  });

  it("says a plain column's amount once, above it", () => {
    const bars = [
      series({ mark: "bar", unit: "work_orders", values: [3, 13, 15] }),
    ];
    assert.deepEqual(said(draw({ series: bars, values: true })), [
      "15",
      "13",
      "3",
    ]);
  });

  it("puts an amount below zero under its column, or over the zero line", () => {
    const at = (value: number) => {
      const plot = draw({
        series: [series({ mark: "bar", unit: "work_orders", values: [value] })],
        places: ["A"],
        values: true,
      });
      const zero = 120;
      const { labels } = plotLabels(plot, {
        ...scales(1),
        up: (_, amount) => zero - amount * 2,
      });
      return labels.map(({ box }) => [box.y, box.y + box.height]);
    };
    // The column runs from 120 to 160, in a plot that ends at 220.
    assert.deepEqual(at(-20), [[164, 180]]);
    // To 216: no room under it.
    assert.deepEqual(at(-48), [[101, 117]]);
    assert.deepEqual(at(20), [[61, 77]]);
  });

  it("names stacked parts beside the last column once colours repeat", () => {
    const part = (label: string, at: number, value: number) =>
      series({
        key: `s${at}`,
        label,
        mark: "bar",
        unit: "cycles",
        values: [value, value, null],
      });
    const stack = (value: number) =>
      draw({
        stacked: true,
        series: ["High", "Medium", "Low", "None"].map((label, at) =>
          part(label, at, value),
        ),
      });
    const roomy = plotLabels(stack(20), scales(3));
    assert.equal(roomy.numbered, false);
    assert.deepEqual(
      roomy.labels.map(({ text }) => text),
      ["High", "Medium", "Low", "None"],
    );
    const tight = plotLabels(stack(5), scales(3));
    assert.equal(tight.numbered, true);
    assert.ok(tight.labels.every(({ text }) => /^\d$/.test(text)));
  });

  /** Three crews' twelve weeks, close together, in a Home card's room. */
  const crews = [
    [88.5, 90.1, 91.2, 87.5, 92.3, 94.4, 95.1, 93.2, 90.8, 91.7, 96.2, 97.1],
    [86.2, 89.4, 90.6, 88.8, 91.4, 93.9, 94.2, 92.6, 91.9, 90.2, 95.4, 96.8],
    [70.1, 75.3, 78.8, 80.2, 79.4, 84.6, 85.7, 83.3, 86.1, 87.9, 88.2, 89.5],
  ];

  it("keeps the amounts of several lines apart and inside the plot", () => {
    const plot = draw({
      places: crews[0]?.map((_, at) => `Week ${at + 1}`),
      values: true,
      series: crews.map((values, at) => series({ key: `s${at}`, values })),
    });
    const width = 328;
    const edge = (at: number) => (width / 11) * at;
    const { labels } = plotLabels(plot, {
      ...scales(12, width),
      middle: edge,
      up: (_, value) => 220 - (value - 60) * 4,
    });
    assert.ok(labels.length > 6, `${labels.length} amounts`);
    const near = labels.flatMap((one, at) =>
      labels.slice(at + 1).flatMap((other) => {
        const [a, b] = [one.box, other.box];
        const level = a.y < b.y + b.height && b.y < a.y + a.height;
        const gap = Math.max(b.x - a.x - a.width, a.x - b.x - b.width);
        return level && gap < 8 ? [`${one.text} ${other.text} ${gap}`] : [];
      }),
    );
    assert.deepEqual(near, []);
    for (const { text, box } of labels)
      assert.ok(box.x + box.width < width + 16, `${text} is cut`);
  });

  /** Columns with a line whose readings are inside them. */
  const both = (columns: number[], line: number[]) =>
    draw({
      places: columns.map((_, at) => `${at}`),
      values: true,
      detail: { ...plainDetail("", text), dated: false },
      series: [
        series({ key: "s0", mark: "bar", unit: "hours", values: columns }),
        series({ key: "s1", values: line }),
      ],
    });
  /** Where the line's amounts are, and the columns they must keep off. */
  const beside = (plot: ReturnType<typeof draw>, width: number) => {
    const at = scales(plot.places.length, width);
    const [bars] = plot.series;
    assert.ok(bars);
    const half =
      Math.min(38, Math.floor((width / bars.values.length) * 0.48)) / 2;
    const columns = bars.values.map((value, place) => {
      const [middle, y] = [at.middle(place), at.up(bars, value ?? 0)];
      return { left: middle - half, right: middle + half, y };
    });
    const said = plotLabels(plot, at).labels.filter(({ text }) =>
      text.endsWith("%"),
    );
    for (const { text, box } of said)
      for (const { left, right, y } of columns)
        assert.ok(
          box.x >= right ||
            box.x + box.width <= left ||
            box.y + box.height <= y,
          `${text} is over a column`,
        );
    return { said, columns };
  };

  it("puts a line's amount beside its column, never over one", () => {
    const { said, columns } = beside(both([90, 80, 70], [40, 50, 60]), 480);
    assert.deepEqual(
      said.map(({ text }) => text),
      ["40%", "50%", "60%"],
    );
    for (const [at, { text, box }] of said.entries()) {
      const next = columns[at + 1]?.left ?? 480;
      assert.ok(box.x + box.width <= next, `${text} reads as the next one's`);
    }
  });

  it("leaves a line's amount to the figures when no gap is wide enough", () => {
    const pareto = both(
      [90, 70, 50, 30, 20, 10],
      [35.4, 59.5, 75.7, 87.7, 96, 100],
    );
    assert.deepEqual(
      beside(pareto, 328).said.map(({ text }) => text),
      ["75.7%", "87.7%", "96%", "100%"],
    );
  });

  it("never says two amounts on a scale the same way", () => {
    assert.deepEqual(scaleAmounts([0, 750, 1500, 2250, 3000], "hours"), [
      "0",
      "750",
      "1.5K",
      "2.3K",
      "3K",
    ]);
    assert.deepEqual(scaleAmounts([0, 25, 50, 75, 100], "percent"), [
      "0%",
      "25%",
      "50%",
      "75%",
      "100%",
    ]);
    assert.deepEqual(scaleAmounts([1211, 1218, 1225, 1232, 1239], "hours"), [
      "1,211",
      "1,218",
      "1,225",
      "1,232",
      "1,239",
    ]);
    assert.deepEqual(
      scaleAmounts([95.02, 95.04, 95.06, 95.08, 95.1], "percent"),
      ["95.02%", "95.04%", "95.06%", "95.08%", "95.1%"],
    );
    assert.deepEqual(scaleAmounts([1250000, 1250100], "hours"), [
      "1.25M",
      "1.2501M",
    ]);
  });
});

describe("what a plot says about its figures", () => {
  it("tells nothing due from a rate of zero", () => {
    const { series, detail, places } = drawnOf(WEEK, "line", {
      interval: "day",
    } as never);
    const [rate] = series;
    assert.ok(rate && detail);
    assert.equal(detail.unfinished, true);
    assert.deepEqual(
      places.map((_, at) => detail.figure(rate, at)),
      ["100%", "None due", "50%", "0%", "75%"],
    );
  });

  it("is finished once its last day has passed", () => {
    const { "2026-12-22": _, ...past } = WEEK;
    const { detail } = drawnOf(past, "line", { interval: "day" } as never);
    assert.equal(detail?.unfinished, false);
  });

  it("gives a stack's parts their count and share of the place", () => {
    const { series, detail } = drawnOf(WEEK, "stacked_bar", {
      interval: "day",
    } as never);
    assert.ok(detail?.share);
    const { figure, share } = detail;
    assert.deepEqual(
      series.map((part) => [part.label, figure(part, 4), share(part, 4)]),
      [
        ["On time", "3 records", "75%"],
        ["Late", "0 records", "0%"],
        ["Overdue", "1 record", "25%"],
      ],
    );
  });
});

describe("an author's chart", () => {
  it("lists dates newest first, the unfinished one marked", () => {
    const html = preview(WEEK, "line", { interval: "day" } as never);
    assert.match(html, /class="author-chart"/);
    const rows = cells(html);
    assert.equal(rows.length, 5);
    assert.match(rows[0] ?? "", /so far.* 75%$/);
    assert.match(rows[3] ?? "", /None due$/);
  });

  it("keeps the saved legend and trend line", () => {
    const html = preview(WEEK, "line", {
      interval: "day",
      legend: "right",
      trendline: true,
    } as never);
    assert.match(html, /rb-plot is-legend-right/);
    assert.match(html, /author-key is-trend/);
  });

  it("lists the author's lines under the plot, whole and exact", () => {
    const html = preview(WEEK, "line", {
      interval: "day",
      references: [
        { label: LONG, value: 87.25 },
        { label: "Our goal", value: 90 },
      ],
    } as never);
    assert.ok(seen(html).includes(`Personal reference: ${LONG} 87.25%`));
    assert.ok(seen(html).includes("Personal reference: Our goal 90%"));
  });

  it("lists a pie's parts with their amount and share", () => {
    const html = preview(WEEK, "pie");
    assert.deepEqual(cells(html), [
      "On time 6 records 60%",
      "Late 1 record 10%",
      "Overdue 3 records 30%",
    ]);
  });

  it("writes a gauge's figure, ends and author's lines", () => {
    const html = preview(WEEK, "gauge", {
      references: [{ label: "Our goal", value: 87.25 }],
    } as never);
    assert.match(html, /<section class="author-gauge"/);
    assert.match(seen(html), /60% 0%\s*100% Our goal 87.25%/);
  });
});

describe("a heat map", () => {
  const cell = (day: number, key: string, shown: number | null) => ({
    day,
    shift: key,
    state: shown === null ? "ahead" : "measured",
    figure: shown === null ? null : { shown },
  });
  const html = (): string =>
    renderToStaticMarkup(
      createElement(AuthorHeatmap, {
        caption: "When equipment stops",
        heatmap: {
          days: [1],
          shifts: ["a", "b", "c", "d"].map((key) => ({ key, label: key })),
          cells: [
            cell(1, "a", 0),
            cell(1, "b", 1),
            cell(1, "c", 4),
            cell(1, "d", null),
          ],
        } as unknown as ReportHeatmap,
      }),
    );

  it("shades each figure by its step, and zero not at all", () => {
    const shades = [...html().matchAll(/<td([^>]*)>/g)].map(
      ([, own]) => /(\d+)%/.exec(own ?? "")?.[1] ?? null,
    );
    assert.deepEqual(shades, [null, "10", "40", null]);
  });

  it("says what each shade covers", () => {
    const key = [...html().matchAll(/<li>(.*?)<\/li>/g)].map(([, words]) =>
      seen(words ?? "").trim(),
    );
    assert.equal(key.length, 4);
    assert.match(key[0] ?? "", /1/);
    assert.match(key[3] ?? "", /3.*4/);
  });
});

/** The custom properties home.css sets, weakest first. */
const homeVars = cssRules(readFileSync(new URL("home/home.css", src), "utf8"))
  .flatMap(({ selectors, declarations }) =>
    selectors.map((selector) => ({
      selector,
      vars: declarations.filter(([property]) => property.startsWith("--")),
    })),
  )
  .filter(({ vars }) => vars.length > 0)
  .sort((a, b) => compareWeight(weight(a.selector), weight(b.selector)));

interface Tag {
  data: Record<string, string>;
  vars: Record<string, string>;
}

/** Whether a selector of classes and attributes finds the last of these tags. */
function finds(selector: string, tags: Tag[]): boolean {
  const steps = selector.split(" ").map((step) => {
    const parts = step.match(/\.[\w-]+|\[[\w-]+(="[^"]*")?\]/g) ?? [];
    assert.equal(parts.join(""), step, `can't read ${selector}`);
    return ({ data }: Tag) =>
      parts.every((part) => {
        const [name = "", value] = part.slice(1).split(/="|"?\]$/);
        if (part.startsWith(".")) return data.class?.split(" ").includes(name);
        return value ? data[name] === value : Object.hasOwn(data, name);
      });
  });
  let from = 0;
  for (const step of steps.slice(0, -1)) {
    const at = tags.slice(from, -1).findIndex(step);
    if (at < 0) return false;
    from += at + 1;
  }
  return tags.slice(-1).some((tag) => steps.at(-1)?.(tag));
}

/** The chart colours a page's tags name, after home.css has changed them. */
function coloursIn(html: string): string[] {
  const root = {
    "--data-series-1": "colour 1",
    "--data-series-2": "colour 2",
    "--data-series-3": "colour 3",
    "--data-last-period": "earlier",
  };
  const open: Tag[] = [];
  const colours = new Set<string>();
  for (const [, end, given = ""] of html.matchAll(
    /<(\/?)[a-z][\w-]*((?:"[^"]*"|[^">])*)>/gi,
  )) {
    if (end) {
      open.pop();
      continue;
    }
    const above = open.at(-1)?.vars ?? root;
    const vars: Tag["vars"] = { ...above };
    const data = Object.fromEntries(
      [...given.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, own]) => [
        key,
        own,
      ]),
    );
    const tag = { data, vars };
    for (const rule of homeVars)
      if (finds(rule.selector, [...open, tag]))
        for (const [property, value] of rule.vars)
          vars[property] = value.replace(
            /^var\((--[\w-]+).*\)$/,
            (_, from) => above[from as keyof typeof above] ?? "not set",
          );
    for (const [, colour = ""] of given.matchAll(/var\((--data-[\w-]+)\)/g))
      colours.add(vars[colour] ?? "not set");
    if (!given.endsWith("/")) open.push(tag);
  }
  assert.deepEqual(open, [], "every tag closes");
  return [...colours].sort();
}

describe("a chart on a coloured Home card", () => {
  const card = (color: string, ...given: Parameters<typeof results>) => {
    const result = results(...given);
    const value = {
      site_id: "site-1",
      as_of: NOW,
      filters: {},
      data: {
        widget: { id: id(1), revision: 1, chart: result.chart, home: [] },
        home: {},
        result,
      },
    };
    const slot = {
      value,
      failure: null,
      refreshing: false,
      stale: false,
      expired: false,
    };
    return `<div class="home-body">${renderToStaticMarkup(
      createElement(PinCard, {
        widget: {
          pin: { id: id(1), slot },
          size: "medium",
          title: null,
          color,
        },
        monitor: {},
        context: {
          siteId: "site-1",
          timeZone: ZONE,
          online: true,
          now: new Date(NOW),
        },
      }),
    )}</div>`;
  };
  const cards = [
    ["iris", "colour 1"],
    ["teal", "colour 2"],
    ["rose", "colour 3"],
  ] as const;

  it("takes the card's colour when it draws one", () => {
    for (const [color, shown] of cards) {
      const line = card(color, WEEK, "line", { legend: "top" } as never);
      assert.deepEqual(coloursIn(line), [shown], color);
      assert.deepEqual(coloursIn(card(color, WEEK, "gauge")), [shown], color);
    }
  });

  it("keeps its own colours when it draws two or more", () => {
    for (const [color] of cards) {
      const combo = coloursIn(card(color, WEEK, "combo"));
      assert.deepEqual(combo, ["colour 1", "colour 2"], color);
      const stack = coloursIn(card(color, WEEK, "stacked_bar"));
      assert.deepEqual(stack, ["colour 1", "colour 2", "colour 3"], color);
    }
  });
});
