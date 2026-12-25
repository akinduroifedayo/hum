import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, before, describe, it } from "node:test";
import type { MeterHistory } from "@hum/session";
import { cssRules } from "./css-rules.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  unmountAll,
} from "./drive-component.ts";

const { MeterPage } = await import("../src/meters/MeterScreens.tsx");

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-24T15:00:00.000Z");
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const meter = {
  id: "m1",
  asset_id: "a1",
  name: "Run hours",
  kind: "hours",
  unit: "h",
  flag_multiple: 3,
  created_at: ago(90),
  flagged: 0,
  has_readings: true,
};
const point = (id: string, value: number, days: number) => ({
  id,
  value,
  at: ago(days),
  adjustment: 0,
});
const row = (
  id: string,
  value: number,
  days: number,
  flag: "high_use" | null = null,
) => ({
  id,
  value,
  source: "typed",
  actor_name: "Jo Dial",
  recorded_at: ago(days),
  flag,
  status: flag ? "flagged" : "confirmed",
  late_reason: null,
});
/** 4 h, then 8 h, then 6 h a day. */
const STEADY = [
  point("r1", 100, 28),
  point("r2", 140, 18),
  point("r3", 220, 8),
  point("r4", 250, 3),
];
/** 300 h within half a day has no rate of its own but counts in the average. */
const RUSHED = [
  point("r1", 100, 28),
  point("r2", 140, 18),
  point("r3", 440, 17.5),
  point("r4", 450, 8),
];
/** The confirmed readings, and perhaps one far too high to check. */
const past = (flagged: number | null, confirmed: typeof STEADY) => {
  return {
    meter: {
      ...meter,
      last_confirmed: confirmed.at(-1),
      recent_confirmed: confirmed,
    },
    pm_plans: [],
    decisions: [],
    last_confirmed: confirmed.at(-1),
    confirmed,
    readings: [
      ...confirmed.map(({ id, value, at }) =>
        row(id, value, (NOW - Date.parse(at)) / DAY),
      ),
      ...(flagged === null ? [] : [row("high", flagged, 1, "high_use")]),
    ],
  } as unknown as MeterHistory;
};

const noop = () => {};
const page = globalThis as { window?: unknown };
const real = page.window;
const clock = Date.now;
before(() => {
  Date.now = () => NOW;
  page.window = {
    innerWidth: 1440,
    matchMedia: () => ({ addEventListener: noop, removeEventListener: noop }),
    setInterval: () => 0,
    clearInterval: noop,
  };
});
afterEach(unmountAll);
after(() => {
  Date.now = clock;
  page.window = real;
});

const inside = (tree: unknown, name: string): Drawn => {
  const found = elements(tree).find((element) => nameOf(element) === name);
  assert.ok(found, `no ${name}`);
  return found;
};
const open = (element: Drawn) => mount(element.type, element.props);

/** The page's own chart, with the plot as it stands after each press. */
function chart(flagged: number | null, confirmed = STEADY) {
  const history = past(flagged, confirmed);
  const { tree } = mount(MeterPage as Drawn["type"], {
    asset: { id: "a1", name: "Boiler", code: "B-1" },
    meters: {
      selected: history.meter,
      detail: { saved: { value: history }, failed: false, reload: noop },
      actions: { manage: false, mayCheck: false },
      online: true,
      tab: "overview",
    },
    timeZone: "UTC",
  });
  const section = open(
    inside(open(inside(tree(), "Readings")).tree(), "DailyUse"),
  );
  const plot = () => elements(open(inside(section.tree(), "UsePlot")).tree());
  const classed = (name: string) =>
    plot().filter((element) => element.props.className === name);
  return { section, plot, classed };
}
const words = (tree: unknown): string =>
  typeof tree === "string" || typeof tree === "number"
    ? String(tree)
    : Array.isArray(tree)
      ? tree.map(words).join("")
      : tree && typeof tree === "object" && "props" in tree
        ? words((tree as Drawn).props.children)
        : "";
const styleOf = (element: Drawn | undefined) =>
  (element?.props.style ?? {}) as Record<string, string | number>;
const chosen = (days: Drawn[]) =>
  days.findIndex((day) => day.props["data-chosen"]);

describe("Use per day on a meter's page (#1354)", () => {
  it("draws a column for each reading, in the order of its days, from zero", () => {
    const { classed } = chart(null);
    const days = classed("meter-day");
    assert.equal(days.length, 3);
    const left = days.map((day) =>
      Number.parseFloat(String(styleOf(day).left)),
    );
    assert.deepEqual(
      left,
      left.toSorted((a, b) => a - b),
    );
    const heights = classed("meter-use").map((use) =>
      Number.parseFloat(String(styleOf(use).height)),
    );
    const [first = 0, second = 0, third = 0] = heights;
    assert.ok(Math.abs(second / first - 2) < 0.01, String(heights));
    assert.ok(Math.abs(third / first - 1.5) < 0.01, String(heights));
  });

  it("has a scale in whole numbers from zero, with a line at each", () => {
    const { classed } = chart(null);
    const [ticks] = classed("meter-ticks");
    const scale = elements(ticks?.props.children).map((tick) =>
      Number(words(tick)),
    );
    assert.equal(scale.at(-1), 0);
    assert.ok(scale.every(Number.isInteger), String(scale));
    assert.ok((scale[0] ?? 0) > 8, String(scale));
    const lines = classed("meter-gridline").map(
      (line) => styleOf(line)["--at"],
    );
    assert.deepEqual(
      lines,
      scale.toReversed().map((at) => at / (scale[0] ?? 1)),
    );
  });

  it("names the average, with its figure, on its own line", () => {
    const { section, classed } = chart(null);
    const [average] = classed("meter-average");
    assert.equal(words(average), "avg 6 a day");
    assert.ok(Number(styleOf(average)["--at"]) > 0);
    assert.equal(
      elements(section.tree()).filter((e) => words(e) === "avg 6 a day").length,
      0,
      "the average is said a second time outside the plot",
    );
  });

  it("keeps an average above every column inside the scale", () => {
    const { classed } = chart(null, RUSHED);
    const [average] = classed("meter-average");
    assert.equal(words(average), "avg 17.5 a day");
    const at = Number(styleOf(average)["--at"]);
    const heights = classed("meter-use").map(
      (use) => Number.parseFloat(String(styleOf(use).height)) / 100,
    );
    assert.equal(heights.length, 2);
    assert.ok(at > Math.max(...heights), `${at} over ${heights}`);
    assert.ok(at <= 1, `${at} is outside the plot`);
  });

  it("says in one sentence what it draws, and shows three dates", () => {
    const { plot, classed } = chart(null);
    const picture = plot().find((element) => element.props.role === "img");
    assert.equal(
      picture?.props["aria-label"],
      "Use per day, Last 30 days, avg 6 a day",
    );
    const [axis] = classed("meter-axis");
    assert.equal(elements(axis?.props.children).length, 3);
  });

  it("outlines a reading being checked, cuts it at the top and says so in words", () => {
    const { section, classed } = chart(2000);
    const uses = classed("meter-use");
    assert.deepEqual(
      uses.map((use) => !!use.props["data-flagged"]),
      [false, false, false, true],
    );
    assert.equal(classed("meter-break").length, 1);
    assert.equal(styleOf(uses[3]).height, "100%");
    const caption = inside(section.tree(), "figcaption");
    assert.equal(
      words(caption),
      "The flagged reading. Not counted until someone checks it.",
    );
    assert.equal(
      elements(chart(null).section.tree()).filter(
        (element) => nameOf(element) === "figcaption",
      ).length,
      0,
    );
  });

  it("starts at the latest reading and follows the pointer and the buttons", () => {
    const { section, classed } = chart(2000);
    const days = () => classed("meter-day");
    const press = (at: number, name: string, pointerType: string) =>
      days()[at]?.props[name]({ pointerType });
    assert.equal(chosen(days()), 3);
    press(0, "onPointerEnter", "touch");
    assert.equal(chosen(days()), 3, "a finger passing over chose a day");
    press(0, "onPointerEnter", "mouse");
    assert.equal(chosen(days()), 0);
    press(1, "onPointerUp", "touch");
    assert.equal(chosen(days()), 1);
    const next = elements(section.tree()).find(
      (element) => element.props["aria-label"] === "Next reading on chart",
    );
    assert.ok(next);
    next.props.onClick();
    assert.equal(chosen(days()), 2);
  });
});

describe("the look of Use per day (#1354)", () => {
  const css = readFileSync(
    new URL("../src/meters.css", import.meta.url),
    "utf8",
  );
  const rules = cssRules(css);
  const of = (selector: string) =>
    Object.fromEntries(
      rules
        .filter(
          (rule) =>
            rule.within.length === 0 && rule.selectors.includes(selector),
        )
        .flatMap((rule) => rule.declarations),
    );

  it("fills a counted column and only outlines one being checked", () => {
    assert.equal(of(".meter-use").background, "var(--data-series-1)");
    assert.equal(of(".meter-use")["border-radius"], undefined);
    const checked = of(".meter-use[data-flagged]");
    assert.equal(checked.background, "none");
    assert.equal(checked.outline, "1.5px solid var(--data-limit)");
  });

  it("keeps a narrow column being checked hollow", () => {
    const side = Number.parseFloat(
      of(".meter-use[data-flagged]").outline ?? "",
    );
    const least = Number.parseFloat(
      of(".meter-use[data-flagged]")["min-width"] ?? "0",
    );
    assert.ok(least - 2 * side >= 2, `${least}px for two ${side}px sides`);
  });

  it("edges the cut in the outline's colour, since a hollow column has no fill to cut", () => {
    const mark = of(".meter-break");
    const gap = of(".meter-break::before");
    assert.equal(mark.background, "var(--data-limit)");
    assert.equal(gap.background, "var(--ground)");
    assert.equal(gap.inset, "1.5px 0");
    for (const size of ["width", "min-width", "left", "translate"])
      assert.equal(
        mark[size],
        of(".meter-use")[size] ?? of(".meter-use[data-flagged]")[size],
        size,
      );
  });

  it("underlines the chosen day in the link colour, not by its ground alone", () => {
    const day = of(".meter-day[data-chosen]");
    assert.equal(day["box-shadow"], "0 2px var(--link-fg)");
  });

  it("keeps what a fill or shadow draws when forced colours drop them (#1363)", () => {
    const forced = (selector: string) =>
      Object.fromEntries(
        rules
          .filter(
            (rule) =>
              rule.within.join() === "@media (forced-colors: active)" &&
              rule.selectors.includes(selector),
          )
          .flatMap((rule) => rule.declarations),
      );
    for (const [drawn, colour] of [
      [".meter-use:not([data-flagged])", "Highlight"],
      [".meter-gridline", "GrayText"],
      [".meter-gridline:first-child", "CanvasText"],
      [".meter-average", "CanvasText"],
      [".meter-break", "CanvasText"],
    ] as const)
      assert.equal(forced(drawn).background, colour, drawn);
    assert.equal(
      forced(".meter-average > span")["-webkit-text-stroke"],
      "0",
      "the average's words, not a blot of their own outline",
    );
    assert.equal(
      forced(".meter-day[data-chosen]").outline,
      "1px solid CanvasText",
    );
  });

  it("draws the average as a quiet solid line, never as a limit", () => {
    const line = of(".meter-average");
    assert.equal(line.background, "var(--border-control)");
    assert.equal(of(".meter-gridline").height, "1px");
    const plot = css.slice(
      css.indexOf(".meter-plot"),
      css.indexOf(".meter-inspect {"),
    );
    assert.ok(!/dash|opacity|gradient/.test(plot));
  });
});
