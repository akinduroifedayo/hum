import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import {
  keepStill,
  plannedScroll,
  whatTheyAreOn,
} from "../src/reports/stay-put.ts";

/*
 * Hum decides whether a new list may come in by itself from how far it will
 * scroll to keep what the person is on still. Here the same list is laid out
 * before and after, so that plan is held to what Hum then does.
 */

const ROW = 57;
const LINE = 20;
/** As tall as `Show more`. */
const MORE = 44;
const WINDOW = 600;

const anchors = [
  "Close",
  "All dates",
  "the jobs' heading",
  "the kind control",
  "a row",
  "Show more",
  "something outside the jobs",
  "nothing",
] as const;
type Anchor = (typeof anchors)[number];

const was = {
  document: globalThis.document,
  window: globalThis.window,
  Node: globalThis.Node,
  CSS: globalThis.CSS,
  getComputedStyle: globalThis.getComputedStyle,
};
after(() => Object.assign(globalThis, was));

interface Laid {
  /** How many lines the counts take, and the titles of the jobs. */
  lines: number;
  jobs: string[];
}

/** The jobs' part of the page, in the drawer or beside a part `left` tall. */
function lay(first: Laid, { left = 0, drawer = false }) {
  let at = first;
  let scroll = 0;
  const from = drawer ? 60 : 0;
  /** New jobs, laid out unseen before they are in. */
  let coming: string[] = [];
  const body = {};
  const rowsFrom = () => 56 + LINE * at.lines + 14 + 34 + 14;
  const moreFrom = () => rowsFrom() + at.jobs.length * ROW;
  const tall = () => Math.max(left, moreFrom() + MORE + 48);
  const node = (top: () => number, height: () => number) => ({
    isConnected: true,
    getBoundingClientRect: () => ({
      top: from + top() - scroll,
      bottom: from + top() + height() - scroll,
    }),
  });
  const counts = node(
    () => 56,
    () => LINE * at.lines,
  );
  const more = node(moreFrom, () => MORE);
  const inside = {
    Close: node(
      () => 12,
      () => 44,
    ),
    "All dates": node(
      () => 20,
      () => 32,
    ),
    "the jobs' heading": node(
      () => 20,
      () => 26,
    ),
    "the kind control": node(
      () => 56 + LINE * at.lines + 14,
      () => 34,
    ),
    "Show more": more,
  };
  const outside = node(
    () => 250,
    () => 30,
  );
  const made = new Map<string, ReturnType<typeof row>>();
  const row = (record: string) => ({
    ...node(
      () => rowsFrom() + at.jobs.indexOf(record) * ROW,
      () => ROW,
    ),
    dataset: { record },
    contains: (el: unknown) => el === made.get(record),
    compareDocumentPosition: (el: unknown) => (el === more ? 4 : 2),
  });
  const rowOf = (record: string) => {
    const there = made.get(record) ?? row(record);
    made.set(record, there);
    return there;
  };
  const area = {
    get clientHeight() {
      return WINDOW - from;
    },
    get scrollHeight() {
      return Math.max(this.clientHeight, tall());
    },
    get scrollTop() {
      return scroll;
    },
    set scrollTop(to: number) {
      scroll = Math.max(0, Math.min(this.scrollHeight - this.clientHeight, to));
    },
    scrollBy({ top }: { top: number }) {
      this.scrollTop += top;
    },
    contains: () => true,
    getBoundingClientRect: () => ({ top: from, bottom: WINDOW }),
  };
  const section = {
    parentElement: drawer ? area : null,
    lastElementChild: more,
    contains: (el: unknown) =>
      Object.values(inside).includes(el as typeof more) ||
      [...made.values()].includes(el as ReturnType<typeof row>),
    querySelectorAll: (what: string) =>
      what === "[data-record]"
        ? at.jobs.map(rowOf)
        : coming.map((name) => ({
            dataset: { coming: name },
            getBoundingClientRect: () => ({ top: 0, bottom: ROW }),
          })),
    querySelector: (what: string) => {
      const record = /data-record="([^"]+)"/.exec(what)?.[1] ?? "";
      return at.jobs.includes(record) ? rowOf(record) : null;
    },
    getBoundingClientRect: () => ({
      top: from - scroll,
      bottom: from + tall() - scroll,
    }),
  } as unknown as HTMLElement;
  const still = {
    scrollTop: 0,
    clientHeight: WINDOW,
    scrollHeight: WINDOW,
    scrollBy() {},
    contains: () => true,
  };
  let focus: unknown = body;
  Object.assign(globalThis, {
    document: {
      body,
      // The window has nothing of its own to scroll around the drawer.
      scrollingElement: drawer ? still : area,
      get activeElement() {
        return focus;
      },
    },
    window: { innerWidth: 1440, innerHeight: WINDOW },
    Node: { DOCUMENT_POSITION_FOLLOWING: 4 },
    CSS: { escape: (text: string) => text },
    getComputedStyle: (el: unknown) => ({
      paddingBottom: "48px",
      overflowY: el === area ? "auto" : "visible",
    }),
  });
  const showing = () =>
    at.jobs.flatMap((name) => {
      const { top, bottom } = rowOf(name).getBoundingClientRect();
      return bottom > from && top < WINDOW
        ? [{ name, top, height: bottom - top }]
        : [];
    });
  return {
    area,
    section,
    showing,
    counts: counts as unknown as Element,
    focusOn(anchor: Anchor) {
      focus =
        anchor === "nothing"
          ? body
          : anchor === "something outside the jobs"
            ? outside
            : anchor === "a row"
              ? rowOf(showing()[1]?.name ?? at.jobs[0] ?? "")
              : inside[anchor];
    },
    layOutUnseen(next: Laid) {
      coming = next.jobs.filter((name) => !at.jobs.includes(name));
    },
    /** The next list takes its place, and the page ends sooner if it must. */
    swap(next: Laid) {
      at = next;
      area.scrollTop = scroll;
    },
  };
}

const jobs = (name: string, count: number) =>
  Array.from({ length: count }, (_, n) => `${name}${n + 1}`);

/** What Hum plans and does. Throws where the two aren't the same. */
function check(
  first: Laid,
  next: Laid,
  how: { left?: number; drawer?: boolean },
  scroll: number,
  anchor: Anchor,
) {
  const page = lay(first, how);
  page.area.scrollTop = scroll;
  page.focusOn(anchor);
  const stay = whatTheyAreOn(page.section);
  const before = page.showing();
  page.layOutUnseen(next);
  const plan = plannedScroll(page.section, stay, next.jobs, {
    over: LINE * (next.lines - first.lines),
    from: page.counts,
    under: 0,
  });
  if (plan === null) return { updates: false, before };
  const from = page.area.scrollTop;
  page.swap(next);
  keepStill(page.section, stay);
  assert.equal(page.area.scrollTop - from, plan, "the scroll it planned");
  const names = new Set(before.map(({ name }) => name));
  if (before.length > 0)
    assert.deepEqual(
      page.showing().filter(({ name }) => names.has(name)),
      before,
      "every row that showed",
    );
  return { updates: true, before };
}

const places = {
  "at the top": 0,
  "scrolled a little": 30,
  "past the header": 260,
};
const layouts = {
  beside: { left: 900 },
  "beside, as tall as the jobs": {},
  drawer: { drawer: true },
};
const start = jobs("job", 40);

describe("The scroll Hum plans before it lets new jobs in (#1786)", () => {
  for (const [where, how] of Object.entries(layouts))
    for (const [place, scroll] of Object.entries(places))
      for (const anchor of anchors)
        for (const [what, lines] of [
          ["wrap", [1, 2]],
          ["unwrap", [2, 1]],
          ["keep their lines", [1, 1]],
        ] as const)
          it(`counts ${what}, ${place}, on ${anchor}, ${where}`, () => {
            const [now, next] = lines;
            const { updates, before } = check(
              { lines: now, jobs: start },
              { lines: next, jobs: start },
              how,
              scroll,
              anchor,
            );
            assert.ok(before.length > 0);
            // What is over the counts doesn't go with the rows. Once it's out
            // of view, the first row that shows is what Hum keeps still.
            const over =
              anchor === "something outside the jobs" ||
              (place === "scrolled a little" &&
                ["Close", "All dates", "the jobs' heading"].includes(anchor));
            const stuck = place === "at the top" || over;
            assert.equal(updates, now === next || !stuck);
          });

  it("is what Hum then does, whatever else has changed", () => {
    let [held, let_in] = [0, 0];
    for (const how of Object.values(layouts))
      for (const scroll of [0, 1, 10, 90, 130, 260, 900, 1700, 5000])
        for (const anchor of anchors)
          for (const now of [1, 2, 3])
            for (const next of [1, 2, 3])
              for (const above of [0, 1, 3])
                for (const gone of [[], ["job1"], ["job2", "job39"], ["job40"]])
                  for (const count of [3, 12, 40]) {
                    const first = jobs("job", count);
                    const { updates } = check(
                      { lines: now, jobs: first },
                      {
                        lines: next,
                        jobs: [...jobs("new", above), ...first].filter(
                          (name) => !gone.includes(name as never),
                        ),
                      },
                      how,
                      scroll,
                      anchor,
                    );
                    if (updates) let_in += 1;
                    else held += 1;
                  }
    assert.ok(let_in > 1000 && held > 1000, `${let_in} in, ${held} held`);
  });
});
