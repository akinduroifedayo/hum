import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, beforeEach, describe, it } from "node:test";
import { isCovered, wouldMove } from "../src/reports/would-move.ts";

// Whether an answer would move anything that shows (#1786): the page as it is,
// beside the same part laid out unseen.

const VIEW = { height: 800, width: 1000 };
const was = {
  document: globalThis.document,
  window: globalThis.window,
  SVGElement: globalThis.SVGElement,
  getComputedStyle: globalThis.getComputedStyle,
};
class Svg {}

/** A box `top` down its part, which is `at` down the screen. */
interface Box {
  top: number;
  height: number;
  width?: number;
  left?: number;
  display?: string;
  opens?: string;
  /** A button. */
  control?: boolean;
  /** In the chart. */
  mark?: boolean;
}
const rect = (top: number, left: number, width: number, height: number) => ({
  ...{ top, left, width, height },
  ...{ bottom: top + height, right: left + width },
});
const element = (at: number, { top, height, ...more }: Box) => ({
  tagName: more.control ? "BUTTON" : "DIV",
  dataset: more.opens ? { opens: more.opens } : {},
  display: more.display ?? "block",
  matches: () => more.control === true,
  closest: () => (more.mark ? {} : null),
  getBoundingClientRect: () =>
    rect(at + top, more.left ?? 0, more.width ?? 600, height),
});
const part = (at: number, height: number, boxes: Box[]) =>
  ({
    ...element(at, { top: 0, height }),
    querySelectorAll: () => boxes.map((box) => element(at, box)),
  }) as unknown as HTMLElement;

let scrolled = { top: 0, height: 3000 };
const page = {
  parentElement: null,
  get scrollTop() {
    return scrolled.top;
  },
  get scrollHeight() {
    return scrolled.height;
  },
  clientHeight: VIEW.height,
  getBoundingClientRect: () => rect(0, 0, VIEW.width, VIEW.height),
};
beforeEach(() => {
  scrolled = { top: 0, height: 3000 };
  Object.assign(globalThis, {
    document: { scrollingElement: page },
    window: { innerHeight: VIEW.height, innerWidth: VIEW.width },
    SVGElement: Svg,
    getComputedStyle: ({ display }: { display: string }) => ({
      display,
      overflowY: "auto",
    }),
  });
});
after(() => Object.assign(globalThis, was));

const ROWS: Box[] = [0, 1, 2].map((n) => ({
  ...{ top: 500 + n * 40, height: 40, control: true },
  opens: `work-2026-12-${28 - n * 7}`,
}));
/** The report, at the top of the page, with these boxes in place of its own. */
const moves = (next: Box[], height = 900, at = 0, now: Box[] = ROWS) =>
  wouldMove(
    page as unknown as HTMLElement,
    [{ now: part(at, 900, now), next: part(-5000, height, next) }],
    () => height - 900,
    ".wkr-plot",
  );

describe("What an answer would move (#1786)", () => {
  it("is nothing when each part keeps its place and size", () => {
    assert.equal(moves(ROWS), false);
    // Half a pixel can't be seen.
    assert.equal(
      moves(ROWS.map((row) => ({ ...row, top: row.top + 0.4 }))),
      false,
    );
  });
  it("is what goes lower, or gets wider or taller", () => {
    for (const change of [
      { top: 540 },
      { left: 8 },
      { width: 640 },
      { height: 60 },
    ])
      assert.equal(
        moves([{ ...(ROWS[0] as Box), ...change }, ...ROWS.slice(1)]),
        true,
      );
  });
  it("is a row that comes, goes or is another's, at the same size", () => {
    assert.equal(moves([...ROWS, { top: 620, height: 40 }]), true);
    assert.equal(moves(ROWS.slice(0, 2)), true);
    assert.equal(
      moves([
        ...ROWS.slice(0, 2),
        { ...(ROWS[2] as Box), opens: "work-2026-12-07" },
      ]),
      true,
    );
  });
  it("is nothing of what is out of view", () => {
    // All of the rows are above it, and the report keeps its height.
    assert.equal(moves(ROWS.slice(0, 2), 900, -700), false);
    const below = [...ROWS, { top: 850, height: 40 }];
    assert.equal(moves(below), false);
  });
  it("is nothing of words in a line, or of the chart's own marks", () => {
    const words = { top: 20, height: 20, display: "inline" };
    const mark = { top: 200, height: 20, mark: true };
    const now = [...ROWS, { ...words, width: 20 }, { ...mark, left: 10 }];
    const next = [...ROWS, { ...words, width: 90 }, { ...mark, left: 400 }];
    assert.equal(moves(next, 900, 0, now), false);
    // An end of the chart is a control, and it has a place.
    const end = { ...mark, control: true };
    const ends = (left: number) => [...ROWS, { ...end, left }];
    assert.equal(moves(ends(40), 900, 0, ends(10)), true);
  });
  it("is the whole page when it gets too short for where it is", () => {
    scrolled = { top: 2200, height: 3000 };
    assert.equal(moves([], 900, -2200, []), false);
    assert.equal(moves([], 860, -2200, []), true);
    scrolled = { top: 2100, height: 3000 };
    assert.equal(moves([], 860, -2100, []), false);
  });
  it("is what follows a part that grows", () => {
    const below = { now: part(700, 50, []), next: part(-4000, 50, []) };
    const both = (height: number) =>
      wouldMove(
        page as unknown as HTMLElement,
        [{ now: part(-300, 900, []), next: part(-5000, height, []) }, below],
        (of) => (of === below ? 0 : height - 900),
        ".wkr-plot",
      );
    assert.equal(both(900), false);
    assert.equal(both(940), true);
  });
  it("is nothing under a drawer that lies over all of it", () => {
    const drawer = (left: number, width: number) =>
      ({
        getBoundingClientRect: () => rect(0, left, width, VIEW.height),
      }) as unknown as Element;
    const of = page as unknown as Element;
    assert.equal(isCovered(of, drawer(0, 1000)), true);
    // One that is narrower, or still on its way in.
    assert.equal(isCovered(of, drawer(560, 440)), false);
    assert.equal(isCovered(of, drawer(65, 1000)), false);
    assert.equal(isCovered(of, null), false);
  });
});

describe("The bar with Refresh list (#1786)", () => {
  const css = readFileSync(
    new URL("../src/reports/work/work-report.css", import.meta.url),
    "utf8",
  );
  const rule = (name: string) =>
    css.split(`\n${name} {\n`)[1]?.split("}")[0] ?? "";

  it("lies on a layer that takes no room in what scrolls", () => {
    assert.match(rule(".wkr-held"), /position: absolute;/);
    assert.match(rule(".wkr-held"), /inset: 0;/);
    assert.match(rule(".wkr-held > .wkr-changed"), /position: sticky;/);
  });

  it("has its room at the foot whether it shows or not", () => {
    assert.match(rule(".wkr-page"), /padding: 16px var\(--page-side\) 52px;/);
    assert.match(rule(".wkr-drawer-body > .wkr-jobs"), /padding-bottom: 48px;/);
  });
});
