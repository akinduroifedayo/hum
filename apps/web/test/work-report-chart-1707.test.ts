import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, describe, it, mock } from "node:test";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { elements, nameOf, type Props } from "./drive-component.ts";
import { TODAY, report as wire } from "./work-report-answers.ts";

// The Work report's chart under React itself, changed again and again while it
// stays mounted. A key two labels share leaves old ones on the page, which no
// fresh load shows.

// The marks are Recharts', which needs a whole browser. The chart does without.
registerHooks({
  load(url, context, next) {
    if (url.endsWith("/WorkMarks.tsx"))
      return {
        format: "module",
        source: "throw new Error()",
        shortCircuit: true,
      };
    return next(url, context);
  },
});
const { WorkChartPanel } = await import(
  "../src/reports/work/WorkChartPanel.tsx"
);
const { parseWorkReport, endDay } = await import("@hum/session/work-report");
const { workAxisText, workDaysAt, workFigure } = await import(
  "@hum/session/work-report-words"
);
const { workChart } = await import("@hum/session/work-report-chart");
const { page } = await import("./client-root.ts");
const { createRoot } = await import("react-dom/client");

/** Elements with children, as far as React and the chart ask for them. */
class El extends EventTarget {
  nodeType = 1;
  namespaceURI = "http://www.w3.org/1999/xhtml";
  ownerDocument = page;
  parentNode: El | null = null;
  childNodes: (El | Text)[] = [];
  attributes: Record<string, string> = {};
  style: Record<string, unknown> = {
    setProperty(name: string, value: string) {
      (this as Record<string, unknown>)[name] = value;
    },
  };
  className = "";
  nodeName: string;
  tagName: string;
  constructor(tag: string) {
    super();
    this.nodeName = tag.toUpperCase();
    this.tagName = this.nodeName;
  }
  get firstChild(): El | Text | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): El | Text | null {
    return this.childNodes.at(-1) ?? null;
  }
  get textContent(): string {
    return this.childNodes
      .map((each) => (each instanceof El ? each.textContent : each.nodeValue))
      .join("");
  }
  set textContent(text: string) {
    this.childNodes = text ? [new Text(text)] : [];
  }
  get clientWidth() {
    return room;
  }
  // A letter or a digit is 8 wide here, until the text is made larger.
  get offsetWidth() {
    return this.textContent.length * letter;
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.offsetWidth, height: 16 };
  }
  setAttribute(name: string, value: string) {
    if (name === "class") this.className = value;
    this.attributes[name] = value;
  }
  removeAttribute(name: string) {
    if (name === "class") this.className = "";
    delete this.attributes[name];
  }
  appendChild(node: El) {
    return this.insertBefore(node, null);
  }
  insertBefore(node: El, before: El | null) {
    node.parentNode?.removeChild(node);
    const at = before ? this.childNodes.indexOf(before) : -1;
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, node);
    node.parentNode = this;
    return node;
  }
  removeChild(node: El) {
    this.childNodes.splice(this.childNodes.indexOf(node), 1);
    node.parentNode = null;
    return node;
  }
  contains() {
    return false;
  }
}
class Text {
  nodeType = 3;
  nodeName = "#text";
  parentNode: El | null = null;
  nodeValue: string;
  constructor(text: string) {
    this.nodeValue = text;
  }
}
Object.assign(page, {
  createElement: (tag: string) => new El(tag),
  createElementNS: (_: string, tag: string) => new El(tag),
  createTextNode: (text: string) => new Text(text),
  body: new El("body"),
  documentElement: new El("html"),
  defaultView: window,
});
let room = 850;
let letter = 8;
const watching = new Set<() => void>();
Object.assign(globalThis, {
  ResizeObserver: class {
    call: () => void;
    constructor(call: () => void) {
      this.call = call;
    }
    observe() {
      watching.add(this.call);
    }
    disconnect() {
      watching.delete(this.call);
    }
  },
});

const complaints: string[] = [];
mock.method(console, "error", (...said: unknown[]) =>
  complaints.push(said.map(String).join(" ")),
);
after(() => mock.restoreAll());

/** The report for some dates, with `scale` times the work and its own line. */
function answer(from: string, to: string, scale: number, today = TODAY) {
  const query = new URLSearchParams({
    from,
    to,
    series: "day,week",
    quiet_days: "7",
  });
  const body = wire(query, `${today}T18:00:00.000Z`);
  const grown = <Bucket extends { to: string }>(each: Bucket) => ({
    ...each,
    new: 3 * scale,
    finished: 2 * scale,
    closing: 20 * scale + (Number(each.to.slice(8)) % 3),
  });
  const { series, current } = body;
  for (const size of series.sizes) size.buckets = size.buckets.map(grown);
  if (series.quiet) {
    series.quiet.opening = 20 * scale;
    series.quiet.before = series.quiet.before.map(grown);
  }
  series.opening = 20 * scale;
  current.opening = 20 * scale;
  const read = parseWorkReport(body);
  assert.ok(read.report);
  return { read, report: read.report };
}

const inTree = (el: El): El[] => [
  el,
  ...el.childNodes.flatMap((each) => (each instanceof El ? inTree(each) : [])),
];

async function chart() {
  const box = new El("div");
  const root: Root = createRoot(box as unknown as Element);
  let now = {
    ...answer("2026-11-30", TODAY, 1),
    dates: { from: "2026-11-30", to: TODAY },
    moving: false,
  };
  const draw = () =>
    act(async () =>
      root.render(
        createElement(WorkChartPanel, {
          ...now,
          row: null,
          at: workDaysAt(now.read),
          onMove() {},
          onSettle() {},
          onDates() {},
          onChoose() {},
        }),
      ),
    );
  /** Every label is there once, with what it says now, and nothing else is. */
  const holds = (what: string) => {
    const all = inTree(box);
    const said = (name: string) =>
      all
        .filter((el) => el.className.split(" ").includes(name))
        .map((el) => el.textContent)
        .sort();
    const { lineTicks, barTop } = workChart(now.read, now.report);
    assert.deepEqual(
      said("wkr-scale"),
      [...lineTicks, barTop, barTop].map((n) => workFigure(n)).sort(),
      `scale: ${what}`,
    );
    assert.deepEqual(
      said("wkr-key"),
      ["Came in", "Unfinished", "Went out"],
      `names: ${what}`,
    );
    const figures = said("wkr-word");
    assert.ok(figures.length <= 2, `figures: ${what}: ${figures}`);
    assert.equal(
      all.filter(({ attributes }) => attributes.role === "slider").length,
      2,
      what,
    );
    const labels = said("wkr-label");
    assert.equal(new Set(labels).size, labels.length, `days: ${what}`);
    return figures;
  };
  await draw();
  /** The days named under the chart, from the left, and where each begins. */
  const days = () =>
    inTree(box)
      .filter((el) => el.className.split(" ").includes("wkr-label"))
      .map((el) => ({
        text: el.textContent,
        from: Number.parseFloat(String(el.style.left)),
        wide: el.offsetWidth,
      }))
      .sort((a, b) => a.from - b.from);
  return {
    holds,
    days,
    change: async (next: Partial<typeof now>) => {
      now = { ...now, ...next };
      await draw();
    },
    resize: async (wide: number) => {
      room = wide;
      await act(async () => {
        for (const call of watching) call();
      });
    },
    end: () => act(async () => root.unmount()),
  };
}

/**
 * Days are evenly apart, so a date is as far from the next as its day is. Only
 * the last can be left of that, to end where the chart does (#1786).
 */
function standsAtItsOwn(
  days: { text: string; from: number; wide: number }[],
  width: number,
) {
  const time = (text: string) =>
    Date.parse(`${/\d{4}/.test(text) ? text : `${text} 2027`} UTC`);
  const [first, ...rest] = days;
  const [second] = rest;
  if (!first || !second || Number.isNaN(time(first.text))) return;
  const day =
    (second.from - first.from) / (time(second.text) - time(first.text));
  for (const [n, { text, from, wide }] of rest.entries())
    assert.ok(
      Math.abs(from - first.from - day * (time(text) - time(first.text))) < 1 ||
        (n === rest.length - 1 && Math.abs(from + wide - width) < 0.01),
      `${text} stands at its own day`,
    );
}

describe("One chart, changed while it stays on the page (#1707)", () => {
  it("has each label once, with today's value, after every change", async () => {
    room = 850;
    const at = await chart();
    at.holds("first");
    for (const wide of [850, 324, 1100, 258, 902]) {
      await at.resize(wide);
      at.holds(`resized to ${wide}`);
      for (const [from, to, scale] of [
        ["2026-10-06", TODAY, 4],
        ["2026-12-28", TODAY, 1],
        ["2026-12-01", "2026-12-20", 12],
        ["2026-11-30", TODAY, 1],
      ] as const) {
        await at.change({ ...answer(from, to, scale), dates: { from, to } });
        at.holds(`period ${from} to ${to} at ${wide}`);
      }
      // An end on its way, then let go.
      for (const from of ["2026-12-01", "2026-12-04", "2026-12-09"]) {
        await at.change({ dates: { from, to: TODAY }, moving: true });
        at.holds(`dragged to ${from} at ${wide}`);
      }
      await at.change({ ...answer("2026-12-09", TODAY, 2), moving: false });
      at.holds(`let go at ${wide}`);
      // A filter leaves less work, and clearing it brings it back.
      const days = { from: "2026-11-30", to: TODAY };
      await at.change({ ...answer(days.from, days.to, 3), dates: days });
      at.holds(`filter set at ${wide}`);
      await at.change({ ...answer(days.from, days.to, 30), dates: days });
      at.holds(`filter cleared at ${wide}`);
    }
    await at.end();
  });

  it("leaves out a day sooner than let it run into the next", async () => {
    const at = await chart();
    // Early in a year, most days under the chart have last year's with them.
    for (const wide of [1100, 850, 324, 258, 180])
      for (const [from, to] of [
        ["2026-12-07", "2027-01-05"],
        ["2026-12-20", "2026-12-31"],
        ["2026-10-12", "2027-01-05"],
        ["2026-07-20", "2027-01-05"],
      ] as const) {
        await at.resize(wide);
        await at.change({
          ...answer(from, to, 2, "2027-01-05"),
          dates: { from, to },
        });
        const days = at.days();
        assert.ok(days.length > 0, `${from} to ${to} at ${wide}`);
        for (const { text, from, wide: words } of days)
          assert.ok(from + words <= wide + 14, `${text} ends by ${wide}`);
        standsAtItsOwn(days, wide);
        const { read, report } = answer(from, to, 2, "2027-01-05");
        const named = workChart(read, report).labels.at(-1);
        assert.ok(named);
        assert.ok(
          days
            .at(-1)
            ?.text.startsWith(
              workAxisText(named.day, named.size, "2027-01-05"),
            ),
          `${from} to ${to} ends with its last date at ${wide}`,
        );
        for (const [n, day] of days.slice(0, -1).entries()) {
          const next = days[n + 1];
          assert.ok(
            next && day.from + day.wide < next.from,
            `${day.text} runs into ${next?.text} at ${wide}`,
          );
        }
      }
    await at.end();
  });

  it("measures its words again when only the text gets larger", async () => {
    const at = await chart();
    await at.resize(850);
    const dates = { from: "2026-12-03", to: "2027-01-01" };
    await at.change({ ...answer(dates.from, dates.to, 2, dates.to), dates });
    const before = at.days();
    try {
      letter = 16;
      await at.resize(850);
      const after = at.days();
      assert.ok(after.length < before.length, "fewer have room");
      for (const { text, from, wide } of after)
        assert.ok(from + wide <= 850 + 14, `${text} ends by the edge`);
      standsAtItsOwn(after, 850);
      const newest = ({ text }: { text: string }) => text.startsWith("31 Dec");
      assert.ok(before.some(newest));
      const last = after.at(-1);
      assert.ok(last && newest(last), "the last date always shows");
      assert.equal(last.from + last.wide, 850, "and ends where the chart does");
    } finally {
      letter = 8;
    }
    await at.resize(850);
    assert.deepEqual(at.days(), before, "and they come back");
    await at.end();
  });

  it("gives React no two labels with one key", async () => {
    await (await chart()).end();
    assert.deepEqual(complaints, []);
  });
});
