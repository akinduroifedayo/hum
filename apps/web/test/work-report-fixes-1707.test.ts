import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { openingWorkPlace } from "../src/reports/work/work-place.ts";
// Before any screen, so it can hold React's hooks.
import { type Drawn, elements, mount, nameOf, one } from "./drive-component.ts";
import { page, report, SITE, TODAY } from "./work-report-answers.ts";

const { useWorkReport } = await import("../src/reports/work/useWorkReport.ts");
const { WorkReportPage } = await import(
  "../src/reports/work/WorkReportPage.tsx"
);
const { WorkRightNow } = await import("../src/reports/work/WorkFigures.tsx");
const ASSET = "3d0c9a52-77e1-4b8c-8c39-9b1f4a6e2d10";

const was = { fetch: globalThis.fetch, window: globalThis.window };
let asked: string[] = [];
let moves: (n: number) => { status: number; body: unknown };
let recorded = true;
const reports = () => asked.filter((url) => !url.includes("/moves"));
const lists = () => asked.filter((url) => url.includes("/moves"));

beforeEach(() => {
  asked = [];
  recorded = true;
  moves = () => ({ status: 200, body: page(0) });
  mock.timers.enable({
    apis: ["setTimeout", "Date"],
    now: Date.parse("2026-12-29T13:02:00.000Z"),
  });
  Object.assign(globalThis, {
    document: {
      createElement: () => ({
        style: {},
        getBoundingClientRect: () => ({ width: 17.5 }),
      }),
    },
    window: Object.assign(new EventTarget(), {
      history: { state: null, replaceState() {} },
      matchMedia: () => ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }),
    }),
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    fetch: async (input: string) => {
      asked.push(input);
      const url = new URL(input, "https://hum.invalid");
      // Every reading of the figures has a later time than the last.
      const asOf = new Date(
        Date.parse("2026-12-29T13:02:00.000Z") + asked.length,
      ).toISOString();
      const { status, body } = url.pathname.endsWith("/moves")
        ? moves(lists().length)
        : { status: 200, body: report(url.searchParams, asOf, recorded) };
      return new Response(JSON.stringify(body), { status });
    },
  });
});
afterEach(() => {
  mock.timers.reset();
  Object.assign(globalThis, was);
});

type Control = ReturnType<typeof useWorkReport>;

/** The page and its state as the shell holds them, with a chart 850 wide. */
function open(props: { siteId?: string; active?: boolean } = {}) {
  let control: Control | undefined;
  let given = { siteId: SITE, active: true, ...props };
  const whole = mount(
    ((at: typeof given) => {
      control = useWorkReport({
        may: true,
        timeZone: "America/Chicago",
        accessKey: "a",
        online: true,
        onSignedOut() {},
        ...at,
      });
      return WorkReportPage({
        report: control,
        timeZone: "America/Chicago",
        choices: { asset: [], location: [], priority: [], assignee: [] },
        onFilterOpen() {},
        onBack() {},
        onOpenOrder: undefined,
        onOpenNow: undefined,
      });
    }) as never,
    given,
  );
  const parts = new Map<string, ReturnType<typeof mount>>();
  /** A part of the page, with its own state kept between readings. */
  const part = (name: string, of: unknown = whole.tree()) => {
    const drawn = one(of, name);
    const held = parts.get(name);
    if (held) held.update(drawn.props);
    else parts.set(name, mount(drawn.type, drawn.props));
    return (parts.get(name) as ReturnType<typeof mount>).tree();
  };
  const settle = async () => {
    for (let n = 0; n < 40; n++) {
      await new Promise((done) => setImmediate(done));
      whole.tree();
    }
  };
  const ends = () => {
    part("WorkChartPanel");
    const box = elements(part("WorkChartPanel")).find(
      ({ props }) => props.className === "wkr-plot",
    );
    // A test gives no element a ref of its own, so the chart's room is said here.
    const ref = (box as Drawn & { props: { ref: (at: unknown) => void } }).props
      .ref;
    ref({ clientWidth: 850, appendChild() {}, removeChild() {} });
    return one(part("WorkChartPanel"), "ChartEnds").props;
  };
  /** The page after a change, and the chart in it while there is one. */
  const redraw = () => {
    if (
      elements(whole.tree()).some((each) => nameOf(each) === "WorkChartPanel")
    )
      ends();
  };
  return {
    settle,
    part,
    redraw,
    ends,
    whole,
    get control() {
      whole.tree();
      return control as Control;
    },
    key: (key: string, side = "start") => {
      ends().onKey(side, { key });
      redraw();
    },
    /** From and To, as they are typed in. */
    days: () => part("WorkDays", part("WorkControls")),
    change: (next: Partial<typeof given>) => {
      given = { ...given, ...next };
      whole.update(given);
      whole.tree();
    },
  };
}
const day = (tree: unknown, label: string) =>
  elements(tree).find(
    (each) =>
      nameOf(each) === "DateField" && each.props["aria-label"] === label,
  )?.props;

describe("A moving end and a newer choice (#1707)", () => {
  const newer: [string, (at: ReturnType<typeof open>) => void][] = [
    [
      "a preset",
      (at) => one(at.whole.tree(), "WorkControls").props.onDates("year"),
    ],
    [
      "a filter",
      (at) =>
        one(at.whole.tree(), "WorkControls").props.onFilters({
          ...openingWorkPlace.filters,
          asset: ASSET,
        }),
    ],
    ["Back", (at) => at.control.show({ ...openingWorkPlace, dates: "week" })],
    ["another site", (at) => at.change({ siteId: ASSET })],
    ["leaving the page", (at) => at.change({ active: false })],
  ];
  for (const [name, choose] of newer)
    for (const how of ["a key", "a drag"])
      it(`gives way to ${name} after ${how}`, async () => {
        const at = open();
        await at.settle();
        if (how === "a key") at.key("ArrowRight");
        else {
          at.ends().onDrag("start", 400);
          at.redraw();
        }
        const { onDrop } = at.ends();
        choose(at);
        at.redraw();
        const { dates } = at.control.place;
        if (how === "a drag") onDrop("start");
        mock.timers.tick(1000);
        at.whole.tree();
        assert.deepEqual(at.control.place.dates, dates);
        assert.equal(typeof at.control.place.dates, "string");
      });

  it("asks for the dates once the keys have been still", async () => {
    const at = open();
    await at.settle();
    at.key("ArrowRight");
    mock.timers.tick(300);
    at.key("ArrowRight");
    mock.timers.tick(300);
    assert.equal(at.control.place.dates, "days30");
    mock.timers.tick(100);
    assert.deepEqual(at.control.place.dates, {
      from: "2026-12-02",
      to: TODAY,
    });
  });

  it("gives way to a typed date, which keeps what was typed", async () => {
    const at = open();
    await at.settle();
    at.key("ArrowRight");
    day(at.days(), "From")?.onChange({ target: { value: "2026-12-10" } });
    at.whole.tree();
    assert.equal(day(at.days(), "From")?.value, "2026-12-10");
    mock.timers.tick(1000);
    assert.deepEqual(at.control.place.dates, { from: "2026-12-10", to: TODAY });
  });

  it("drops a typed date for a newer filter, and keeps the filter", async () => {
    const at = open();
    await at.settle();
    day(at.days(), "From")?.onChange({ target: { value: "2026-12-10" } });
    at.days();
    one(at.whole.tree(), "WorkControls").props.onFilters({
      ...openingWorkPlace.filters,
      asset: ASSET,
    });
    at.whole.tree();
    at.days();
    mock.timers.tick(1000);
    assert.equal(at.control.place.filters.asset, ASSET);
    assert.equal(at.control.place.dates, "days30");
  });
});

describe("Figures that keep changing (#1707)", () => {
  const changed = {
    status: 409,
    body: { error: "figures_changed", message: "x" },
  };

  it("reads again once, then keeps the rows and offers Refresh list", async () => {
    const at = open();
    await at.settle();
    assert.equal(lists().length, 1);
    moves = () => changed;
    at.control.show({ ...openingWorkPlace, kind: "finished" });
    await at.settle();
    const count = asked.length;
    await at.settle();
    assert.equal(asked.length, count, "it stops asking");
    assert.equal(lists().length, 3);
    assert.equal(reports().length, 2);
    assert.equal(at.control.moves.notice, "changed");
    assert.ok(at.control.moves.list, "the rows stay");

    at.control.moves.refresh();
    await at.settle();
    assert.equal(lists().length, 5, "a press starts a new limit");
    at.control.show({ ...openingWorkPlace, kind: "new" });
    await at.settle();
    assert.equal(lists().length, 7, "so does another choice");

    moves = () => ({ status: 200, body: page(0) });
    at.control.moves.refresh();
    await at.settle();
    assert.equal(at.control.moves.notice, null);
    assert.equal(at.control.moves.current, true);
  });

  it("says so where Show more was pressed, and only there (F5)", async () => {
    const job = (n: number) => ({
      ...page(0),
      total: 200,
      moves: Array.from({ length: 100 }, (_, k) => ({
        id: `job${n + k}`,
        code: null,
        title: "Tighten chain",
        title_by: null,
        status: "approved",
        asset: null,
        location: null,
        scheduled_day: null,
        scheduled_shift_id: null,
        unfinished_at_start: false,
        moves: [{ kind: "new", at: "2026-12-28T15:00:00.000Z" }],
        kind: "new",
        at: "2026-12-28T15:00:00.000Z",
        index: 0,
      })),
      next_cursor: n === 0 ? "next" : null,
    });
    moves = (n) =>
      n === 1
        ? { status: 200, body: job(0) }
        : { status: 409, body: { error: "records_changed", message: "x" } };
    const at = open();
    await at.settle();
    const notices = () => {
      const jobs = at.part("WorkJobs");
      const all = elements(jobs).filter(
        ({ props }) => props.className === "wkr-changed",
      );
      const foot = elements(jobs).filter(
        ({ props }) => props.className === "wkr-foot",
      );
      const more = elements(jobs).filter(
        ({ props }) => props.className === "wkr-more is-jobs",
      );
      return [all.length, foot.length, more.length];
    };
    assert.deepEqual(notices(), [0, 0, 1]);
    at.control.moves.more();
    await at.settle();
    assert.equal(at.control.moves.notice, "changed");
    assert.equal(at.control.moves.list?.rows.length, 100, "the rows stay");
    assert.deepEqual(notices(), [1, 1, 0]);

    // Found by a new reading instead, it is at the top as before.
    at.control.show({ ...openingWorkPlace, kind: "new" });
    await at.settle();
    assert.equal(at.control.moves.notice, "changed");
    assert.deepEqual(notices(), [1, 0, 0]);
  });

  it("stops too when the list is refused but the figures are not", async () => {
    moves = () => ({ status: 404, body: { error: "not_found", message: "x" } });
    const at = open();
    await at.settle();
    assert.equal(lists().length, 2);
    assert.equal(at.control.moves.notice, "failed");
  });

  it("shows no endless grey rows when the first list never arrives", async () => {
    moves = () => changed;
    const at = open();
    await at.settle();
    const jobs = elements(at.part("WorkJobs")).map(nameOf);
    assert.ok(!jobs.includes("SkeletonLines"));
  });
});

// A press that began before an answer showed counts only on what means the
// same (`whole-press.ts`), and `data-of` on or around it says what that is.
describe("What a press on each control is for (#1786)", () => {
  const job = (n: number) => ({
    id: `0b8f6c1e-5a52-4d0c-9f3e-0000000000${10 + n}`,
    code: `WO-00${10 + n}`,
    title: `Check invented seal ${n}`,
    title_by: null,
    status: "approved",
    asset: null,
    location: null,
    scheduled_day: null,
    scheduled_shift_id: null,
    unfinished_at_start: false,
    moves: [{ kind: "new", at: "2026-12-28T15:00:00.000Z" }],
    kind: "new",
    at: "2026-12-28T15:00:00.000Z",
    index: 0,
  });
  /** Each button and the kinds, by its name, with what it is for. */
  const controls = (tree: unknown, around = ""): [string, string][] => {
    if (Array.isArray(tree))
      return tree.flatMap((each) => controls(each, around));
    const [element] = elements(tree);
    if (!element) return [];
    const { props } = element;
    const of = String(props["data-of"] ?? around);
    const is = nameOf(element);
    const own: [string, string][] =
      is === "button" || is === "SegmentedControl" || is === "TryAgain"
        ? [[String(props["data-opens"] ?? props.className ?? is), of]]
        : [];
    return [...own, ...controls(props.children, of)];
  };
  const forDates = async (from: string, list = [job(1), job(2)]) => {
    moves = () => ({
      status: 200,
      body: { ...page(300), total: 300, moves: list, next_cursor: "next" },
    });
    const at = open();
    await at.settle();
    at.control.chooseDates({ from, to: TODAY });
    await at.settle();
    const all = (name: string) => controls(at.part(name));
    return {
      answer: all("WorkAnswer"),
      table: all("WorkTable"),
      jobs: all("WorkJobs"),
      key: (one(at.whole.tree(), "WorkTable") as { key?: unknown }).key,
    };
  };
  const [month, weeks] = ["2026-11-30", "2026-10-12"];

  it("is a job's own record, whatever dates the list is for", async () => {
    const jobs = ({ jobs }: Awaited<ReturnType<typeof forDates>>) =>
      jobs.filter(([name]) => name === "button").map(([, of]) => of);
    const was = jobs(await forDates(month));
    assert.deepEqual(was, [job(1).id, job(2).id]);
    assert.deepEqual(jobs(await forDates(weeks)), was);
  });

  it("is the list's dates for its kinds and Show more", async () => {
    const list = ({ jobs }: Awaited<ReturnType<typeof forDates>>) =>
      jobs.filter(([name]) => name !== "button");
    const [was, now] = [
      list(await forDates(month)),
      list(await forDates(weeks)),
    ];
    assert.deepEqual(
      was.map(([name]) => name),
      ["wkr-kinds", "wkr-more is-jobs"],
    );
    for (const [n, [, of]] of was.entries()) assert.notEqual(of, now[n]?.[1]);
  });

  it("is the report's dates for its totals", async () => {
    const [was, now] = [await forDates(month), await forDates(weeks)];
    assert.equal(was.answer.length, 4);
    for (const [n, [, of]] of was.answer.entries())
      assert.notEqual(of, now.answer[n]?.[1]);
  });

  it("is a row's own days in the table", async () => {
    const [was, now] = [await forDates(month), await forDates(weeks)];
    const rows = (of: typeof was) =>
      new Map(of.table.filter(([name]) => name.startsWith("work-")));
    // Both have this week, whole.
    for (const name of ["work-2026-12-21", "work-2026-12-21-new"]) {
      assert.equal(rows(was).get(name), "2026-12-21:2026-12-27");
      assert.equal(rows(now).get(name), "2026-12-21:2026-12-27");
    }
    assert.notEqual(
      rows(was).get("work-2026-12-14"),
      rows(was).get("work-2026-12-21"),
    );
    // The row stays the same one on the page, as a press has to find it.
    assert.equal(was.key, now.key);
    // `Show all` is for the report it is in.
    const more = async (from: string) =>
      new Map((await forDates(from)).table).get("wkr-more");
    assert.equal(await more("2026-12-16"), "2026-12-16:2026-12-29");
    assert.equal(await more("2026-12-17"), "2026-12-17:2026-12-29");
  });
});

describe("Figures Hum can't know (#1707)", () => {
  const said = async (known: boolean) => {
    recorded = known;
    moves = () => ({ status: 200, body: page(known ? 0 : null) });
    const at = open();
    await at.settle();
    const answer = elements(at.part("WorkAnswer"));
    const jobs = elements(at.part("WorkJobs"));
    return {
      names: answer.flatMap(({ props }) =>
        props["data-opens"] ? [props["aria-label"]] : [],
      ),
      empty: jobs.find(({ props }) => props.className === "wkr-none")?.props
        .children,
    };
  };

  it("never says zero or no moves of them", async () => {
    const { names, empty } = await said(false);
    assert.equal(names.length, 4);
    for (const name of names) assert.match(String(name), /^Not known /);
    assert.equal(empty, "Not known");
  });

  it("says nothing moved when it knows that", async () => {
    assert.equal((await said(true)).empty, "No work moved in these dates.");
  });
});

describe("the week's plan link (#1707)", () => {
  const link = (filtered: boolean) => {
    const now = {
      as_of: "2026-12-29T13:02:00.000Z",
      unfinished: 28,
      overdue: 2,
      on_hold: 1,
      awaiting_sign_off: 1,
      backlog: 1,
      locked_plan: { planned: 14, finished: 1 },
    } as unknown as Parameters<typeof WorkRightNow>[0]["now"];
    const html = renderToStaticMarkup(
      createElement(WorkRightNow, {
        now,
        timeZone: "America/Chicago",
        filtered,
        onOpen: () => {},
      }),
    );
    const plan = html.slice(html.indexOf('data-kind="plan"'));
    return {
      name: plan
        .slice(plan.indexOf(">") + 1)
        // Hum speaks a dot between words as a comma.
        .replace(/<span aria-hidden="true">[^<]*<\/span>/g, "")
        .replace(/<[^>]+>/g, "")
        .replace(/\s+(?=,|$)/g, ""),
      hidden: plan.includes('</b> <span class="sr-only">'),
    };
  };

  it("always says in its name that it opens the whole week", () => {
    for (const filtered of [false, true])
      assert.equal(
        link(filtered).name,
        "This week’s plan: 1 of 14 finished, opens the whole week",
      );
  });

  it("says it in sight only while a filter makes the count differ", () => {
    assert.equal(link(false).hidden, true);
    assert.equal(link(true).hidden, false);
  });
});
