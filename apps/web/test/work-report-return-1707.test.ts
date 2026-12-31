import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
  openingWorkPlace,
  type WorkPlace,
} from "../src/reports/work/work-place.ts";
import {
  isTraversal,
  readReturn,
  withReturn,
} from "../src/reports/work/work-return.ts";
// Before any screen, so it can hold React's hooks.
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";
import { page, report, SITE } from "./work-report-answers.ts";

const { useWorkReport } = await import("../src/reports/work/useWorkReport.ts");
const { WorkReportPage } = await import(
  "../src/reports/work/WorkReportPage.tsx"
);

/* ------------------------------------------- Hum, with its list in pages */

interface Move {
  id: string;
  index: number;
  at: string;
  kind: "new" | "finished";
  priority: number;
}
const ROW = 57;
const START = Date.parse("2026-12-20T12:00:00.000Z");
const move = (id: string, minutes: number, more: Partial<Move> = {}): Move => ({
  id,
  index: 0,
  at: new Date(START + minutes * 6e4).toISOString(),
  kind: "new",
  priority: 1,
  ...more,
});
/** `count` moves, a minute apart, the newest `from` minutes after the start. */
const run = (name: string, count: number, from = 0): Move[] =>
  Array.from({ length: count }, (_, n) =>
    move(`${name}${String(n + 1).padStart(3, "0")}`, from - n),
  );
const refusal = (status: number, error: string) => ({
  status,
  body: { error, message: "x" },
});
type Answer = { status: number; body: unknown };

let work: Move[] = [];
let version = 1;
/** Every request for a page of the list: where it starts, and what was asked. */
let pages: number[] = [];
let queries: string[] = [];
let figures = 0;
let clock = 0;
/** What Hum says instead of a page, by its number since `pages` was emptied. */
let instead: (n: number, start: number) => Answer | undefined;
/** Holds a page back until the test lets it go. */
let held: Promise<void> | null = null;

const change = (next: Move[]) => {
  work = next;
  version += 1;
};
const orderOf = (a: Move, b: Move) =>
  a.at !== b.at
    ? b.at < a.at
      ? -1
      : 1
    : a.id !== b.id
      ? a.id < b.id
        ? -1
        : 1
      : b.index - a.index;

function answer(query: URLSearchParams): Answer {
  const [of, from] = (query.get("cursor") ?? `v${version}.0`).split(".");
  const start = Number(from);
  pages.push(start);
  queries.push(query.toString());
  const said = instead(pages.length, start);
  if (said) return said;
  if (of !== `v${version}`) return refusal(409, "records_changed");
  if (!query.has("cursor") && !query.get("version")?.startsWith(`v${version}`))
    return refusal(409, "figures_changed");
  const kind = query.get("kind");
  const priority = query.get("priority");
  const all = work
    .filter(
      (each) =>
        (!kind || each.kind === kind) &&
        (!priority || each.priority === Number(priority)),
    )
    .sort(orderOf);
  const end = start + Number(query.get("limit"));
  return {
    status: 200,
    body: {
      ...page(all.length),
      total: all.length,
      moves: all.slice(start, end).map(({ id, index, at, kind }) => ({
        id,
        code: null,
        title: `Tighten chain ${id}`,
        title_by: null,
        status: "approved",
        asset: null,
        location: null,
        scheduled_day: null,
        scheduled_shift_id: null,
        unfinished_at_start: false,
        moves: [{ kind, at }],
        kind,
        at,
        index,
      })),
      next_cursor: end < all.length ? `v${version}.${end}` : null,
    },
  };
}

/* ----------------------------------- a page with rows, a scroll and a focus */

const BODY = { closest: () => null };
let focus: unknown = BODY;
let scroll = 0;
let drawnRows: string[] = [];
/** What was on screen at each step: where focus was, and if the rows were old. */
let seen: { focus: string; first: string | undefined; old: boolean }[] = [];

class Row {
  closest = () => this;
  key: string;
  constructor(key: string) {
    this.key = key;
  }
  parentElement = null;
  getBoundingClientRect = () => ({
    top: drawnRows.indexOf(this.key) * ROW - scroll + above,
  });
  focus = () => {
    focus = this;
  };
  querySelector = () => this;
  contains = (other: unknown) => other === this;
}
const rowNodes = new Map<string, Row>();
const rowNode = (key: string) => {
  const node = rowNodes.get(key) ?? new Row(key);
  rowNodes.set(key, node);
  return node;
};
const named = (name: string) => {
  const node = {
    name,
    closest: () => null,
    focus: () => {
      focus = node;
    },
  };
  return node;
};
const nodes = {
  jobs: named("jobs heading"),
  page: named("page heading"),
  refresh: named("Refresh list"),
  retry: named("Try again"),
  more: named("Show more"),
};
const focusName = () =>
  focus === BODY
    ? "nothing"
    : focus instanceof Row
      ? focus.key
      : (focus as { name: string }).name;

/** What else on the page has taken above the rows since. */
let above = 0;
/** The person may not read the report at all any more. */
let refused = false;
/** What runs once the browser has laid the page out, before it is seen. */
const laidOut = new Set<() => void>();

/** The tab's entries: the report's hold the choices their address would. */
let entries: { place: WorkPlace | null; state: unknown }[] = [];
let on = 0;
let replaced = 0;
const tab = {
  get state() {
    return entries[on]?.state ?? null;
  },
  replaceState(state: unknown) {
    replaced += 1;
    // As the browser keeps it: a copy, which survives a reload.
    entries[on] = { place: entries[on]?.place ?? null, state: copy(state) };
  },
};
const copy = (state: unknown) => JSON.parse(JSON.stringify(state));

const was = {
  fetch: globalThis.fetch,
  window: globalThis.window,
  document: globalThis.document,
};
beforeEach(() => {
  [version, figures, scroll, clock] = [1, 0, 0, 0];
  [pages, queries, drawnRows, seen, held] = [[], [], [], [], null];
  [entries, on, replaced] = [[{ place: openingWorkPlace, state: null }], 0, 0];
  instead = () => undefined;
  focus = BODY;
  rowNodes.clear();
  above = 0;
  refused = false;
  laidOut.clear();
  mock.timers.enable({
    apis: ["setTimeout", "Date"],
    now: Date.parse("2026-12-29T13:02:00.000Z"),
  });
  const page = Object.assign(new EventTarget(), {
    body: BODY,
    querySelectorAll: () => [],
    scrollingElement: {
      get scrollTop() {
        return scroll;
      },
      scrollBy: ({ top }: { top: number }) => {
        scroll += top;
      },
      scrollTo: ({ top }: { top: number }) => {
        scroll = top;
      },
    },
  });
  Object.defineProperty(page, "activeElement", { get: () => focus });
  Object.assign(globalThis, {
    document: page,
    CSS: { escape: (text: string) => text },
    requestAnimationFrame: (call: () => void) => setImmediate(call),
    cancelAnimationFrame: clearImmediate,
    Node: Object,
    window: Object.assign(new EventTarget(), {
      history: tab,
      matchMedia: () => ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }),
    }),
    ResizeObserver: class {
      call: () => void;
      constructor(call: () => void) {
        this.call = call;
      }
      observe() {
        laidOut.add(this.call);
      }
      disconnect() {
        laidOut.delete(this.call);
      }
    },
    fetch: async (input: string) => {
      const url = new URL(input, "https://hum.invalid");
      const moves = url.pathname.endsWith("/moves");
      if (!moves) figures += 1;
      if (!moves && refused)
        return new Response(JSON.stringify(refusal(404, "not_found").body), {
          status: 404,
        });
      clock += 1;
      const asOf = new Date(
        Date.parse("2026-12-29T13:02:00.000Z") + clock,
      ).toISOString();
      const said = moves
        ? answer(url.searchParams)
        : {
            status: 200,
            body: report(url.searchParams, asOf, true, `v${version}`),
          };
      if (moves && held) await held;
      return new Response(JSON.stringify(said.body), { status: said.status });
    },
  });
});
afterEach(() => {
  unmountAll();
  mock.timers.reset();
  Object.assign(globalThis, was);
});

type Control = ReturnType<typeof useWorkReport>;

function open(reader = "a") {
  let control: Control | undefined;
  let signedOut = 0;
  let given = { active: true };
  const whole = mount(
    ((at: typeof given) => {
      control = useWorkReport({
        may: true,
        siteId: SITE,
        timeZone: "America/Chicago",
        accessKey: reader,
        online: true,
        onSignedOut: () => {
          signedOut += 1;
        },
        ...at,
      });
      return WorkReportPage({
        report: control,
        timeZone: "America/Chicago",
        choices: { asset: [], location: [], priority: [], assignee: [] },
        onFilterOpen() {},
        onBack() {},
        onOpenOrder() {},
        onOpenNow: undefined,
      });
    }) as never,
    given,
    ({ type }) => (type === "h1" ? nodes.page : null),
  );
  let list: ReturnType<typeof mount> | null = null;
  const section = {
    parentElement: null,
    querySelector: (what: string) => {
      const key = /data-record="([^"]+)"/.exec(what)?.[1] ?? "";
      return drawnRows.includes(key) ? rowNode(key) : null;
    },
  };
  const nodeOf = ({ type, props }: Drawn) =>
    type === "section"
      ? section
      : type === "h2"
        ? nodes.jobs
        : String(props.className).includes("wkr-more")
          ? nodes.more
          : props.className === "wkr-list-failed"
            ? { querySelector: () => nodes.retry }
            : nodes.refresh;
  /** The jobs as drawn now. What isn't drawn any more loses focus. */
  const jobs = () => {
    const at =
      given.active &&
      elements(whole.tree()).find((each) => nameOf(each) === "WorkJobs");
    if (!at) {
      list = null;
      drawnRows = [];
      if (focus !== nodes.page) focus = BODY;
      return [];
    }
    if (list) list.update(at.props);
    else list = mount(at.type, at.props, commit);
    const drawn = elements(list.tree());
    seen.push({
      focus: focusName(),
      first: drawnRows[0],
      old: drawn.some(({ props }) => props["data-old"] === true),
    });
    return drawn;
  };
  // Rows are on the page before its effects run, as in a browser.
  const commit = (element: Drawn) => {
    if (element.type === "section") {
      const all = elements(element);
      drawnRows = all.flatMap(({ props }) => props["data-record"] ?? []);
      const there = (name: string) =>
        all.some((each) => String(each.props.className).includes(name));
      if (
        (focus instanceof Row && !drawnRows.includes(focus.key)) ||
        (focus === nodes.more && !there("wkr-more")) ||
        (focus === nodes.refresh && !there("wkr-changed")) ||
        (focus === nodes.retry && !there("wkr-list-failed"))
      )
        focus = BODY;
    }
    return nodeOf(element);
  };
  const settle = async (turns = 60) => {
    for (let n = 0; n < turns; n++) {
      await new Promise((done) => setImmediate(done));
      whole.tree();
      jobs();
    }
  };
  const press = (key: string) => {
    const row = jobs().find(({ props }) => props["data-record"] === key);
    assert.ok(row, `${key} is on the page`);
    rowNode(key).focus();
    one(row.props.children, "button").props.onClick();
  };
  const go = (active: boolean) => {
    given = { active };
    whole.update(given);
    whole.tree();
    if (active) return;
    list = null;
    focus = BODY;
  };
  const land = (by: number) => {
    [pages, queries, seen, figures] = [[], [], [], 0];
    on += by;
    const place = entries[on]?.place;
    if (!place) return go(false);
    whole.tree();
    control?.arrive(place);
    // The shell's key for the page changes with each arrival.
    list = null;
    go(true);
  };
  return {
    settle,
    jobs,
    go,
    get control() {
      whole.tree();
      return control as Control;
    },
    get signedOut() {
      return signedOut;
    },
    /** Presses Try again, which has focus. */
    tryAgain: () => {
      const again = jobs().find((each) => nameOf(each) === "TryAgain");
      assert.ok(again, "Try again is on the page");
      nodes.retry.focus();
      again.props.onClick();
    },
    more: async () => {
      jobs()
        .find(({ props }) => props.className === "wkr-more is-jobs")
        ?.props.onClick();
      await settle();
    },
    /** Opens the job on a row, a third of the way down the screen. */
    leave: (key: string) => {
      const { place } = control as Control;
      entries[on] = { place, state: entries[on]?.state ?? null };
      jobs();
      scroll = drawnRows.indexOf(key) * ROW - 300;
      press(key);
      // The job's own entry, as `openedScreens` adds it.
      entries = [...entries.slice(0, on + 1), { place: null, state: null }];
      on += 1;
      go(false);
      [pages, queries, seen, figures] = [[], [], [], 0];
    },
    /** Back and Forward to the entry `by` away, and what Hum then reads. */
    land,
    back: async () => {
      land(-1);
      await settle();
    },
    has: (name: string) =>
      jobs().some(({ props }) => props.className === name) || undefined,
  };
}

const topOf = (key: string) => rowNode(key).getBoundingClientRect().top;
/** Focus was on the row at every step, and never on nothing. */
const neverLeft = (key: string) =>
  assert.deepEqual([...new Set(seen.map((each) => each.focus))], [key]);
/** The kept rows were never shown as current. */
const oldUntilRead = (kept: string) => {
  const rest = seen.slice(1).filter(({ first }) => first === kept);
  assert.ok(
    rest.every(({ old }) => old),
    "kept rows are marked old",
  );
};

/** The jobs on the page, as many loaded as `loaded`, with every row drawn. */
async function opened(count: number, loaded = 100) {
  work = run("job", count);
  const at = open();
  await at.settle();
  await at.more();
  while (drawnRows.length < loaded) await at.more();
  assert.equal(drawnRows.length, loaded);
  return at;
}

/**
 * The page starts, asked for. The first of them goes out with the figures from
 * before, and is let go as those are read again: every visit does that.
 */
const asks = (...starts: number[]) => assert.deepEqual(pages, [0, ...starts]);
const starts = (count: number) =>
  Array.from({ length: count }, (_, n) => n * 100);

describe("Back to a row that newer work has moved down (#1707, F1)", () => {
  for (const [moved, count] of [
    [0, 1],
    [1, 2],
    [99, 2],
    [100, 2],
    [110, 3],
    [350, 5],
  ] as const)
    it(`finds row 100 after ${moved} newer moves, in ${count} pages`, async () => {
      const at = await opened(250);
      at.leave("job100:0");
      if (moved) change([...work, ...run("new", moved, 500)]);
      await at.back();
      asks(...starts(count));
      assert.ok(drawnRows.includes("job100:0"), "the row is on the page");
      assert.equal(drawnRows.indexOf("job100:0"), 99 + moved);
      assert.equal(topOf("job100:0"), 300, "it sits where it was");
      neverLeft("job100:0");
      oldUntilRead(moved ? "job001:0" : "none");
      assert.equal(seen.at(-1)?.old, false);
      assert.equal(at.control.recordPlace.current, null);
      assert.equal(figures, 1);
    });

  it("keeps the rows below it that were read before", async () => {
    const at = await opened(250, 200);
    at.leave("job100:0");
    await at.back();
    asks(...starts(2));
    assert.equal(drawnRows.length, 200);
    assert.equal(topOf("job100:0"), 300);
  });

  it("stays put while the page around it finds its size", async () => {
    const at = await opened(250);
    at.leave("job100:0");
    at.land(-1);
    at.jobs();
    assert.equal(topOf("job100:0"), 300);
    // The kinds are drawn a moment later, and the browser says it scrolled.
    above = 26;
    for (const call of laidOut) call();
    assert.equal(topOf("job100:0"), 300);
    window.dispatchEvent(new Event("scroll"));
    await at.settle();
    assert.equal(topOf("job100:0"), 300);
    assert.equal(focusName(), "job100:0");
  });

  it("goes where the person has scrolled to since", async () => {
    const at = await opened(250);
    at.leave("job100:0");
    at.land(-1);
    at.jobs();
    scroll -= 40;
    window.dispatchEvent(new Event("scroll"));
    change([...work, ...run("new", 110, 500)]);
    await at.settle();
    assert.equal(topOf("job100:0"), 340);
  });

  it("finds a row on the last page", async () => {
    const at = await opened(250, 250);
    at.leave("job250:0");
    change([...work, ...run("new", 110, 500)]);
    await at.back();
    asks(...starts(4));
    assert.equal(drawnRows.length, 360);
    neverLeft("job250:0");
  });

  it("tells two moves of the same time apart, and moves of one job", async () => {
    // Four at one moment around the end of a page: by job, then the later move.
    const same = [
      move("same1", -98.5),
      move("same2", -98.5, { index: 1 }),
      move("same2", -98.5),
      move("same3", -98.5),
    ];
    work = [...run("job", 250), ...same];
    const at = open();
    await at.settle();
    await at.more();
    await at.more();
    assert.deepEqual(drawnRows.slice(98, 104), [
      "job099:0",
      "same1:0",
      "same2:1",
      "same2:0",
      "same3:0",
      "job100:0",
    ]);
    at.leave("same2:0");
    // It goes, and what sorts after it at that time ends the search.
    change(work.filter(({ id, index }) => id !== "same2" || index !== 0));
    await at.back();
    asks(...starts(2));
    assert.ok(drawnRows.includes("same2:1"));
    assert.equal(focusName(), "page heading");
    assert.equal(topOf("job100:0") > 0, true);
  });

  it("does not stop at a move of the same time that sorts before it", async () => {
    work = [...run("job", 99), move("b", -200), ...run("old", 50, -300)];
    const at = await (async () => {
      const page = open();
      await page.settle();
      await page.more();
      return page;
    })();
    at.leave("b:0");
    // `a` is the last of page one, at the very time of the row on page two.
    change([...work, move("a", -200)]);
    await at.back();
    asks(...starts(2));
    neverLeft("b:0");
  });
});

describe("Back to a row that is no longer in the list (#1707, F1)", () => {
  const gone = (at: Awaited<ReturnType<typeof opened>>, kept: string) => {
    assert.equal(focusName(), "page heading");
    assert.equal(at.control.recordPlace.current, null);
    oldUntilRead(kept);
    assert.equal(seen.at(-1)?.old, false, "the fresh list is current");
    // Focus went from the row to the heading, and nowhere between.
    assert.deepEqual(
      [...new Set(seen.map((each) => each.focus))],
      ["job100:0", "page heading"],
    );
  };

  it("stops past its place when it was removed", async () => {
    const at = await opened(1000);
    at.leave("job100:0");
    change([
      ...work.filter(({ id }) => id !== "job100"),
      ...run("new", 110, 500),
    ]);
    await at.back();
    // Row 210 would be on the third page. The other seven are not read.
    asks(...starts(3));
    assert.ok(!drawnRows.includes("job100:0"));
    assert.equal(drawnRows[0], "new001:0");
    gone(at, "job001:0");
  });

  it("stops past its place when a filter leaves it out now", async () => {
    work = run("job", 1000);
    const at = open();
    at.control.show({
      ...openingWorkPlace,
      filters: { ...openingWorkPlace.filters, priority: "1" },
    });
    await at.settle();
    await at.more();
    at.leave("job100:0");
    change(
      work.map((each) =>
        each.id === "job100" ? { ...each, priority: 2 } : each,
      ),
    );
    await at.back();
    // The hundredth row left is older than it was.
    asks(0);
    assert.ok(queries.every((query) => query.includes("priority=1")));
    assert.ok(!drawnRows.includes("job100:0"));
    // Both lists start with the same row, so their first can't tell them apart.
    gone(at, "none");
  });

  it("ends with the list when nothing older is left", async () => {
    const at = await opened(100);
    at.leave("job100:0");
    change([...work.slice(0, 99), ...run("new", 110, 500)]);
    await at.back();
    asks(...starts(3));
    gone(at, "job001:0");
  });
});

describe("A search that can't go on (#1707, F1)", () => {
  const moved = async () => {
    const at = await opened(500);
    at.leave("job100:0");
    change([...work, ...run("new", 350, 500)]);
    return at;
  };

  for (const [status, error] of [
    [403, "role_refused"],
    [404, "not_found"],
  ] as const)
    it(`drops the kept rows on ${status} partway`, async () => {
      const at = await moved();
      instead = (n) => (n >= 3 ? refusal(status, error) : undefined);
      await at.back();
      // One new reading of both, as for any refusal, and then it stops.
      asks(0, 100, 0);
      assert.equal(figures, 2);
      assert.deepEqual(drawnRows, []);
      assert.equal(at.control.moves.list, null);
      assert.equal(at.control.moves.notice, "failed");
      assert.equal(at.control.recordPlace.current, null);
      assert.equal(focusName(), "page heading");
    });

  it("puts a person back when only one answer was refused", async () => {
    const at = await moved();
    instead = (n) => (n === 3 ? refusal(403, "role_refused") : undefined);
    await at.back();
    asks(0, 100, ...starts(5));
    assert.equal(focusName(), "job100:0");
    assert.equal(topOf("job100:0"), 300);
  });

  it("drops the kept rows and signs out on 401 partway", async () => {
    const at = await moved();
    instead = (n) => (n >= 3 ? refusal(401, "signed_out") : undefined);
    await at.back();
    asks(0, 100);
    assert.equal(at.signedOut, 1);
    assert.equal(at.control.moves.list, null);
    assert.deepEqual(drawnRows, []);
  });

  for (const error of ["figures_changed", "records_changed"]) {
    it(`starts again once on ${error} partway`, async () => {
      const at = await moved();
      instead = (n) => (n === 3 ? refusal(409, error) : undefined);
      await at.back();
      asks(0, 100, ...starts(5));
      assert.equal(figures, 2);
      assert.equal(at.control.moves.notice, null);
      neverLeft("job100:0");
      oldUntilRead("job001:0");
      assert.equal(topOf("job100:0"), 300);
    });

    it(`says so when ${error} comes again, and stops`, async () => {
      const at = await moved();
      instead = (_, start) => (start ? refusal(409, error) : undefined);
      await at.back();
      asks(0, 100, 0, 100);
      assert.equal(figures, 2);
      assert.equal(at.control.moves.notice, "changed");
      assert.equal(at.control.recordPlace.current, null);
      neverLeft("job100:0");
      oldUntilRead("job001:0");
      assert.equal(seen.at(-1)?.old, true, "the rows stay, as old ones");
      assert.equal(topOf("job100:0"), 300, "the notice moves nothing");
    });
  }

  it("goes on looking after Try again, when a page never arrived", async () => {
    const at = await moved();
    instead = (n) => (n === 3 ? refusal(500, "failed") : undefined);
    await at.back();
    asks(0, 100);
    assert.equal(at.control.moves.notice, "failed");
    assert.equal(seen.at(-1)?.old, true);
    at.tryAgain();
    await at.settle();
    asks(0, 100, ...starts(5));
    neverLeft("job100:0");
    assert.equal(topOf("job100:0"), 300);
  });

  it("stops at a cursor it has already followed", async () => {
    const at = await moved();
    const whole = instead;
    // The third page sends it back to the second.
    instead = (_, start) => {
      if (start !== 200) return undefined;
      instead = whole;
      const { status, body } = answer(
        new URLSearchParams({ cursor: `v${version}.200`, limit: "100" }),
      );
      pages.pop();
      return {
        status,
        body: { ...(body as object), next_cursor: `v${version}.100` },
      };
    };
    await at.back();
    asks(...starts(3));
    assert.equal(drawnRows.length, 300);
    assert.equal(new Set(drawnRows).size, 300);
    assert.equal(focusName(), "page heading");
    assert.equal(at.has("wkr-more is-jobs"), undefined);
  });

  it("stops at pages that bring no rows", async () => {
    const at = await moved();
    instead = (n) =>
      n < 3
        ? undefined
        : {
            status: 200,
            body: { ...page(0), total: 850, next_cursor: `v${version}.${n}` },
          };
    await at.back();
    asks(0, 100);
  });
});

describe("Another choice while the row is looked for (#1707, F1)", () => {
  const choices: [string, (at: ReturnType<typeof open>) => void][] = [
    [
      "dates",
      (at) =>
        at.control.show({
          ...openingWorkPlace,
          dates: { from: "2026-12-01", to: "2026-12-29" },
        }),
    ],
    [
      "a filter",
      (at) =>
        at.control.show({
          ...openingWorkPlace,
          filters: { ...openingWorkPlace.filters, priority: "1" },
        }),
    ],
    [
      "a kind of move",
      (at) => at.control.show({ ...openingWorkPlace, kind: "new" }),
    ],
    [
      "a row",
      (at) => {
        const row = at.control.report?.series.sizes[0]?.buckets[0]?.from;
        assert.ok(row);
        at.control.show({ ...openingWorkPlace, row });
      },
    ],
    ["leaving the page", (at) => at.go(false)],
  ];
  for (const [name, choose] of choices)
    it(`stops for ${name}`, async () => {
      const at = await opened(500);
      at.leave("job100:0");
      change([...work, ...run("new", 350, 500)]);
      at.land(-1);
      // The second page is on its way when the choice is made.
      let letGo = () => {};
      instead = (_, start) => {
        if (start === 100)
          held = new Promise((done) => {
            letGo = done;
          });
        return undefined;
      };
      await at.settle();
      asks(0, 100);
      instead = () => undefined;
      held = null;
      [pages, seen] = [[], []];
      focus = { name: "what was pressed" };
      const top = scroll;
      choose(at);
      await at.settle();
      const { list } = at.control.moves;
      letGo();
      await at.settle();
      assert.equal(at.control.moves.list, list, "a late answer is let go");
      assert.equal(scroll, top, "nothing scrolls");
      if (name === "leaving the page") return assert.deepEqual(pages, []);
      assert.equal(focusName(), "what was pressed");
      assert.ok(pages.length && pages.every((start) => start === 0));
      assert.equal(at.control.moves.list?.rows.length, 100);
      assert.equal(at.control.recordPlace.current, null);
    });
});

describe("A visit with no row to go back to (#1707)", () => {
  it("reads one page, and as many as were read when the figures are the same", async () => {
    work = run("job", 500);
    const at = open();
    await at.settle();
    assert.deepEqual(pages, [0]);
    await at.more();
    await at.more();
    await at.more();
    assert.equal(at.control.moves.list?.rows.length, 300);
    pages = [];
    at.control.reload();
    await at.settle();
    assert.deepEqual(pages, starts(3));
    // New figures start the list again.
    change([...work, ...run("new", 110, 500)]);
    pages = [];
    at.control.reload();
    await at.settle();
    assert.deepEqual(pages, [0]);
  });
});

describe("Show more that fails (#1707)", () => {
  it("leaves focus on Try again, and back on Show more once pressed", async () => {
    const at = await opened(500);
    const fail = () => refusal(500, "failed");
    pages = [];
    instead = fail;
    nodes.more.focus();
    const top = scroll;
    await at.more();
    assert.equal(at.control.moves.notice, "failed");
    assert.equal(focusName(), "Try again");

    seen = [];
    at.tryAgain();
    await at.settle();
    assert.equal(focusName(), "Try again", "it fails again");
    assert.ok(seen.every(({ focus }) => focus !== "nothing"));

    instead = () => undefined;
    at.tryAgain();
    await at.settle();
    assert.equal(focusName(), "Show more");
    assert.equal(drawnRows.length, 200);
    assert.equal(scroll, top);
    assert.deepEqual(pages, [100, 100, 100]);
  });

  it("takes focus from nothing else", async () => {
    const at = await opened(500);
    instead = () => refusal(500, "failed");
    focus = { name: "what was pressed" };
    await at.more();
    assert.equal(at.control.moves.notice, "failed");
    assert.equal(focusName(), "what was pressed");
  });
});

describe("Back, Forward and Back again (#1707, F1)", () => {
  /** Forward to the job, and Back to the report. */
  const round = async (at: ReturnType<typeof open>) => {
    at.land(1);
    await at.settle(5);
    assert.deepEqual(drawnRows, []);
    await at.back();
  };

  it("finds the row at every visit to its entry, three times over", async () => {
    const at = await opened(250);
    at.leave("job100:0");
    const writes = replaced;
    await at.back();
    for (let n = 1; n <= 3; n++) {
      scroll = 0;
      change([...work, ...run(`new${n}`, 110, 500 * n)]);
      await round(at);
      asks(...starts(Math.ceil((100 + 110 * n) / 100)));
      neverLeft("job100:0");
      assert.equal(topOf("job100:0"), 300);
    }
    // No entry was added, and none was written to on the way.
    assert.deepEqual([entries.length, on, replaced], [2, 0, writes]);
  });

  it("goes back to the job opened last from the same list", async () => {
    const at = await opened(250);
    at.leave("job100:0");
    await at.back();
    at.leave("job040:0");
    await at.back();
    neverLeft("job040:0");
    await round(at);
    neverLeft("job040:0");
    assert.equal(topOf("job040:0"), 300);
  });

  it("keeps each report entry's own row, dates and all", async () => {
    const at = await opened(250);
    at.leave("job100:0");
    // Another report after that job, with other dates and another job.
    entries.push({
      place: {
        ...openingWorkPlace,
        dates: { from: "2026-12-01", to: "2026-12-29" },
      },
      state: null,
    });
    at.land(1);
    await at.settle();
    assert.equal(at.control.recordPlace.current, null);
    assert.equal(drawnRows.length, 10);
    at.leave("job007:0");
    await at.back();
    neverLeft("job007:0");
    at.land(-2);
    await at.settle();
    assert.equal(at.control.place.dates, "days30");
    assert.equal(focusName(), "job100:0");
    assert.equal(topOf("job100:0"), 300);
    at.land(2);
    await at.settle();
    assert.equal(focusName(), "job007:0");
  });

  it("finds it after a reload on the job, with nothing kept to show", async () => {
    const first = await opened(250);
    first.leave("job100:0");
    unmountAll();
    change([...work, ...run("new", 110, 500)]);
    const at = open();
    at.go(false);
    await at.back();
    // Nothing was on screen before the figures, so nothing is asked twice.
    assert.deepEqual(pages, starts(3));
    assert.equal(focusName(), "job100:0");
    assert.equal(topOf("job100:0"), 300);
  });

  it("starts a reload of the report itself at the top, and keeps its row", async () => {
    const first = await opened(250);
    first.leave("job100:0");
    await first.back();
    unmountAll();
    focus = BODY;
    const at = open();
    at.control.arrive(openingWorkPlace, false);
    await at.settle();
    assert.equal(at.control.recordPlace.current, null);
    assert.equal(at.control.drawer, false);
    assert.equal(drawnRows.length, 10);
    // The job is still ahead of this entry, so its row can be gone back to.
    await round(at);
    assert.equal(focusName(), "job100:0");
  });

  it("leaves a person alone who has moved on before the row is there", async () => {
    const first = await opened(250);
    first.leave("job100:0");
    unmountAll();
    const at = open();
    at.go(false);
    let letGo = () => {};
    held = new Promise((done) => {
      letGo = done;
    });
    at.land(-1);
    await at.settle();
    assert.deepEqual(drawnRows, []);
    window.dispatchEvent(new Event("wheel"));
    letGo();
    await at.settle();
    assert.ok(drawnRows.length > 0);
    assert.ok(!focusName().startsWith("job"));
  });

  it("goes to the heading when the row went between two rounds", async () => {
    const at = await opened(250);
    at.leave("job100:0");
    await at.back();
    neverLeft("job100:0");
    change(work.filter(({ id }) => id !== "job100"));
    await round(at);
    assert.equal(focusName(), "page heading");
    assert.equal(drawnRows.length, 100);
    assert.equal(scroll, 0, "the page starts at the top");
  });

  it("drops the place once access has gone, here and in history", async () => {
    const at = await opened(250);
    at.leave("job100:0");
    await at.back();
    instead = () => refusal(404, "not_found");
    await round(at);
    assert.deepEqual(drawnRows, []);
    assert.doesNotMatch(JSON.stringify(entries), /job100/);
    // Access is back. The row is not looked for.
    instead = () => undefined;
    await round(at);
    asks(0);
    assert.notEqual(focusName(), "job100:0");
  });

  it("goes to the heading when the report itself is refused", async () => {
    const at = await opened(250);
    at.leave("job100:0");
    refused = true;
    await at.back();
    assert.deepEqual(drawnRows, []);
    assert.equal(focusName(), "page heading");
    assert.doesNotMatch(JSON.stringify(entries), /job100/);
  });

  it("is no one else's place, nor the same person's with other roles", async () => {
    const first = await opened(250);
    first.leave("job100:0");
    unmountAll();
    const at = open("b");
    at.go(false);
    await at.back();
    assert.equal(at.control.recordPlace.current, null);
    assert.deepEqual(pages, [0]);
    assert.notEqual(focusName(), "job100:0");
    assert.doesNotMatch(JSON.stringify(entries), /job100/);
  });

  it("holds ids and positions, and nothing a record says", async () => {
    const at = await opened(250);
    tab.replaceState({ humReturn: { token: "tok" } });
    at.leave("job100:0");
    const { humReturn, humWorkReturn, ...rest } = Object(
      entries[0]?.state,
    ) as Record<string, Record<string, unknown>>;
    assert.deepEqual(humReturn, { token: "tok" }, "Going back's stamp stays");
    assert.deepEqual(rest, {});
    assert.deepEqual(Object.keys(humWorkReturn ?? {}).sort(), [
      "all",
      "below",
      "move",
      "opener",
      "record",
      "top",
      "where",
    ]);
    assert.doesNotMatch(JSON.stringify(entries), /Tighten/);
  });

  it("is only for Back and Forward, not another load of the same address", () => {
    const loaded = (how: string | null, entry = "navigate") =>
      isTraversal(
        how ? { navigation: { activation: { navigationType: how } } } : {},
        [{ type: entry }] as unknown as PerformanceEntryList,
      );
    assert.equal(loaded("traverse"), true);
    for (const how of ["reload", "replace", "push"])
      assert.equal(loaded(how), false, how);
    // A browser without the Navigation API says it another way.
    assert.equal(loaded(null, "back_forward"), true);
    assert.equal(loaded(null, "reload"), false);
  });

  it("reads nothing from a state that isn't one of these", () => {
    const place = {
      record: "a:0",
      top: 1,
      all: true,
      where: "here",
      move: { id: "a", at: null, index: 0 },
      below: 0,
      opener: { opens: "work-new", nth: 0, top: 4 },
    };
    const state = copy(withReturn({ other: 1 }, place));
    assert.deepEqual(readReturn(state, "here"), place);
    assert.equal(readReturn(state, "there"), null);
    assert.deepEqual(withReturn(state, null), { other: 1 });
    for (const bad of [
      null,
      7,
      {},
      { humWorkReturn: { ...place, move: { id: 1, at: null, index: 0 } } },
      { humWorkReturn: { ...place, top: "1" } },
    ])
      assert.equal(readReturn(bad, "here"), null);
  });
});
