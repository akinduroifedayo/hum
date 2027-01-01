import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { rowsOf } from "@hum/session/work-report";
import {
  openingWorkPlace,
  type WorkPlace,
  workReportAddress,
  workReportLink,
} from "../src/reports/work/work-place.ts";
import {
  isReturning,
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
const { useWorkOrders } = await import("../src/work-orders/useWorkOrders.ts");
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
  /** How many lines its title takes. */
  lines?: number;
}
const ROW = 57;
/** What a line more adds to a row, and the mark of one in its title here. */
const LINE = 20;
const MORE = " /";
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

/** What the counts say was unfinished before, when a test sets it. */
let before: number | null = null;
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
  const first = page(all.length);
  return {
    status: 200,
    body: {
      ...first,
      totals: {
        ...first.totals,
        unfinished_before: before ?? first.totals.unfinished_before,
      },
      total: all.length,
      moves: all
        .slice(start, end)
        .map(({ id, index, at, kind, lines = 1 }) => ({
          id,
          code: null,
          title: `Tighten chain ${id}${MORE.repeat(lines - 1)}`,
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
/** The title, Close and the kinds of move, above the rows. */
const HEAD = 120;
const VIEW = 844;
/** The window's height, and what sticks over its foot. */
let view = VIEW;
let foot = 0;
/** Where the kinds of move are: lower once the counts take another line. */
let kindsAt = 80;
/** The room under the last row. */
let under = VIEW;
/** Each time focus or the page moved, whoever moved it. */
let shifts: string[] = [];
/** Focus moves with its event, whoever moves it. */
const focusOn = (on: unknown) => {
  if (on !== focus) shifts.push("focus");
  focus = on;
  window.dispatchEvent(new Event("focusin"));
};
let focus: unknown = BODY;
/** What the browser takes focus from once it has gone, before any effect. */
let goneWithFocus: { isConnected: boolean } | null = null;
let scroll = 0;
let drawnRows: string[] = [];
/** How tall each row is that isn't of one line. */
let tall = new Map<string, number>();
const heightOf = (key: string) => tall.get(key) ?? ROW;
/** Rows laid out unseen, each with the height it will have. */
let coming: { key: string; height: number }[] = [];
/** Where each row starts, from the first. Worked out once for each drawing. */
let laid = { rows: drawnRows, tall, tops: new Map<string, number>(), end: 0 };
const layOut = () => {
  if (laid.rows === drawnRows && laid.tall === tall) return laid;
  const tops = new Map<string, number>();
  let end = 0;
  for (const key of drawnRows) {
    tops.set(key, end);
    end += heightOf(key);
  }
  laid = { rows: drawnRows, tall, tops, end };
  return laid;
};
/** What was on screen at each step: where focus was, and if the rows were old. */
let seen: { focus: string; first: string | undefined; old: boolean }[] = [];

/** How many lines the counts over the rows take, for what they say. */
let linesOf: (counts: string) => number = () => 1;
/** That of those on the page, and of those to come. */
let countLines = { now: 1, next: 1 };
/** How far down the rows start. */
const headNow = () => HEAD + LINE * (countLines.now - 1);

class Row {
  closest = () => this;
  key: string;
  dataset: { record: string };
  constructor(key: string) {
    this.key = key;
    this.dataset = { record: key };
  }
  parentElement = null;
  get isConnected() {
    return drawnRows.includes(this.key);
  }
  getBoundingClientRect = () => {
    const top =
      headNow() + (layOut().tops.get(this.key) ?? -ROW) - scroll + above;
    return { top, bottom: top + heightOf(this.key) };
  };
  focus = () => focusOn(this);
  querySelector = () => this;
  matches = () => false;
  contains = (other: unknown) => other === this;
  // Every control but Show more is above the rows.
  compareDocumentPosition = (other: unknown) => (other === nodes.more ? 4 : 2);
}
const rowNodes = new Map<string, Row>();
const rowNode = (key: string) => {
  const node = rowNodes.get(key) ?? new Row(key);
  rowNodes.set(key, node);
  return node;
};
/** A control, `y` down the page. */
const named = (name: string, at: number | (() => number) = 0) => {
  const yOf = () => (typeof at === "number" ? at : at()) - scroll;
  const node = {
    name,
    isConnected: true,
    /** Set for a heading that shows Hum's ring. */
    ring: false,
    closest: () => null,
    getBoundingClientRect: () => ({ top: yOf(), bottom: yOf() + 30 }),
    focus: () => focusOn(node),
    addEventListener() {},
    toggleAttribute: (attribute: string) => {
      node.ring ||= attribute === "data-ring";
    },
  };
  return node;
};
/** A control of the page beside the jobs. */
const elsewhere = named("a figure", 200);
/** What is around the part that scrolls, as the drawer is. It never moves. */
const around = {
  name: "around",
  isConnected: true,
  closest: () => null,
  getBoundingClientRect: () => ({ top: 0, bottom: view }),
};
const nodes = {
  jobs: named("jobs heading", 30),
  page: named("page heading"),
  refresh: named("Refresh list"),
  retry: named("Try again"),
  more: named("Show more", () => headNow() + layOut().end),
  allDates: named("All dates", 24),
  close: named("Close", 20),
  kinds: named("All", () => kindsAt + headNow() - HEAD),
};
/** The counts, under the jobs' heading, and those to come, laid out unseen. */
const countsNode = Object.assign(named("counts", 56), {
  getBoundingClientRect: () => ({
    top: 56 - scroll,
    bottom: 56 + LINE * countLines.now - scroll,
  }),
});
Object.defineProperty(countsNode, "offsetHeight", {
  get: () => LINE * countLines.now,
});
const countsToCome = named("counts to come");
Object.defineProperty(countsToCome, "offsetHeight", {
  get: () => LINE * countLines.next,
});
/** What goes with the jobs when the report itself is refused. */
const ofTheJobs = [
  nodes.allDates,
  nodes.jobs,
  nodes.more,
  nodes.close,
  nodes.kinds,
];
/** Controls of the report beside the jobs, as a test names them. */
const ofTheReport = ["Export CSV", "a filter menu", "a date dialog"].map(
  (name) => named(name),
);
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
/** What the figures say instead, and every job pressed. */
let figuresSay: Answer | null = null;
let openedJobs: string[] = [];
/** What runs once the browser has laid the page out, before it is seen. */
const laidOut = new Set<() => void>();

/** The tab's entries, each at the address Shell gives it. */
const JOB = "/?work-order=job";
let entries: { address: string; state: unknown }[] = [];
/** Every address an entry was given while the report was up. */
let written: string[] = [];
let on = 0;
let replaced = 0;
const tab = {
  get state() {
    return entries[on]?.state ?? null;
  },
  replaceState(state: unknown, _: string, address = entries[on]?.address) {
    replaced += 1;
    // As the browser keeps it: a copy, which survives a reload.
    entries[on] = { address: address ?? JOB, state: copy(state) };
  },
};
const OPENING = workReportAddress(SITE, openingWorkPlace);
/** The jobs show beside the report, or in a drawer over it. */
let beside = true;
/** Holds the figures back until the test lets them go. */
let figuresHeld: Promise<void> | null = null;
const copy = (state: unknown) => JSON.parse(JSON.stringify(state));

const was = {
  fetch: globalThis.fetch,
  window: globalThis.window,
  document: globalThis.document,
};
/** What this computer says the time is. Hum's own is always the 29th. */
const setClock = (day: string) => {
  mock.timers.reset();
  mock.timers.enable({
    apis: ["setTimeout", "Date"],
    now: Date.parse(`${day}T13:02:00.000Z`),
  });
};
beforeEach(() => {
  [version, figures, scroll, clock] = [1, 0, 0, 0];
  [pages, queries, drawnRows, seen, held] = [[], [], [], [], null];
  [entries, on, replaced] = [[{ address: OPENING, state: null }], 0, 0];
  kindsAt = 80;
  linesOf = () => 1;
  before = null;
  countLines = { now: 1, next: 1 };
  for (const node of [...Object.values(nodes), ...ofTheReport])
    Object.assign(node, { isConnected: true, ring: false });
  under = VIEW;
  [view, foot] = [VIEW, 0];
  [written, beside, figuresHeld] = [[], true, null];
  instead = () => undefined;
  focus = BODY;
  rowNodes.clear();
  above = 0;
  refused = false;
  [figuresSay, openedJobs] = [null, []];
  laidOut.clear();
  setClock("2026-12-29");
  const page = Object.assign(new EventTarget(), {
    body: BODY,
    querySelectorAll: () => [],
    // Something stuck over the foot of the page, when a test puts it there.
    elementFromPoint: (_: number, y: number) =>
      foot && y >= view - foot && y < view
        ? {
            contains: () => false,
            getBoundingClientRect: () => ({ top: view - foot, bottom: view }),
            sticks: true,
          }
        : null,
    scrollingElement: {
      get clientHeight() {
        return view;
      },
      get scrollHeight() {
        return Math.max(view, headNow() + layOut().end + under);
      },
      contains: (node: unknown) => node !== BODY && node !== around,
      get scrollTop() {
        return scroll;
      },
      scrollBy({ top }: { top: number }) {
        this.scrollTo({ top: scroll + top });
      },
      scrollTo({ top }: { top: number }) {
        const end = this.scrollHeight - view;
        const to = Math.max(0, Math.min(end, top));
        if (to !== scroll) shifts.push("scroll");
        scroll = to;
      },
    },
  });
  goneWithFocus = null;
  Object.defineProperty(page, "activeElement", {
    get: () =>
      focus === goneWithFocus && !goneWithFocus?.isConnected ? BODY : focus,
  });
  Object.assign(globalThis, {
    document: page,
    CSS: { escape: (text: string) => text },
    requestAnimationFrame: (call: (at: number) => void) =>
      setImmediate(() => call(performance.now())),
    Element: Object,
    cancelAnimationFrame: clearImmediate,
    Node: Object.assign(Object, { DOCUMENT_POSITION_FOLLOWING: 4 }),
    HTMLElement: class {},
    getComputedStyle: (el: { sticks?: boolean }) => ({
      position: el.sticks ? "sticky" : "static",
      // The ring Hum's headings show.
      outlineStyle: "solid",
      outlineWidth: "2px",
      outlineOffset: "3px",
    }),
    window: Object.assign(new EventTarget(), {
      onscrollend: null,
      innerWidth: 1440,
      history: tab,
      matchMedia: () => ({
        matches: beside,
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
      if (!moves && figuresHeld) await figuresHeld;
      if (!moves && figuresSay)
        return new Response(JSON.stringify(figuresSay.body), {
          status: figuresSay.status,
        });
      return new Response(JSON.stringify(said.body), { status: said.status });
    },
  });
  // The window's height as it is when it is asked for.
  Object.defineProperty(window, "innerHeight", { get: () => view });
});
afterEach(() => {
  unmountAll();
  mock.timers.reset();
  Object.assign(globalThis, was);
});

type Control = ReturnType<typeof useWorkReport>;

/** The figure a drawer is opened from. */
const figure = Object.assign(named("figure"), {
  getClientRects: () => [1],
  getBoundingClientRect: () => ({ top: 90, bottom: 120 }),
});
const reportNode = {
  parentElement: null,
  querySelector: (): unknown => null,
  querySelectorAll: (): unknown[] => [figure],
  contains: () => false,
};

function open(reader = "a", siteId = SITE) {
  let control: Control | undefined;
  let signedOut = 0;
  let given: {
    active: boolean;
    siteId?: string;
    accessKey?: string;
    may?: boolean;
  } = { active: true };
  const whole = mount(
    ((at: typeof given) => {
      control = useWorkReport({
        may: true,
        siteId,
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
        onOpenOrder: (id: string) => openedJobs.push(id),
        onOpenNow: undefined,
      });
    }) as never,
    given,
    (element) => {
      if (element.type !== "main")
        return element.type === "h1" ? nodes.page : null;
      // Jobs that went with the figures are off the page before its effects run.
      const names = elements(element).map(nameOf);
      const there = names.includes("WorkJobs") || names.includes("Drawer");
      for (const node of [...ofTheJobs, figure]) node.isConnected = there;
      // Only the page's heading is left once the figures are refused.
      for (const node of ofTheReport) node.isConnected = control?.may === true;
      if (!there) {
        drawnRows = [];
        if (!Object(focus).isConnected) focus = BODY;
      }
      return reportNode;
    },
  );
  let list: ReturnType<typeof mount> | null = null;
  const section = {
    parentElement: null,
    contains: (node: unknown) =>
      node instanceof Row || Object.values(nodes).includes(node as never),
    querySelectorAll: (what: string) =>
      what === "[data-coming]"
        ? coming.map(({ key, height }) => ({
            dataset: { coming: key },
            getBoundingClientRect: () => ({ top: 0, bottom: height }),
          }))
        : drawnRows.map(rowNode),
    getBoundingClientRect: () => ({
      top: above - scroll,
      bottom: headNow() + layOut().end - scroll + above,
    }),
    lastElementChild: null,
    querySelector: (what: string) => {
      if (what === ".wkr-close") return nodes.close;
      const key = /data-record="([^"]+)"/.exec(what)?.[1] ?? "";
      return drawnRows.includes(key) ? rowNode(key) : null;
    },
  };
  const nodeOf = ({ type, props }: Drawn) =>
    type === "section"
      ? section
      : type === "h2"
        ? nodes.jobs
        : props.className === "wkr-plain"
          ? nodes.allDates
          : String(props.className).includes("wkr-more")
            ? nodes.more
            : type === "p" && props.role === "status"
              ? countsNode
              : type === "p" && props["data-unseen"]
                ? countsToCome
                : props.className === "wkr-list-failed"
                  ? {
                      querySelector: () => nodes.retry,
                      contains: () => focus === nodes.retry,
                    }
                  : nodes.refresh;
  /** The jobs as drawn now. What isn't drawn any more loses focus. */
  const jobs = () => {
    const drawnPage = given.active ? elements(whole.tree()) : [];
    const drawer = drawnPage.find((each) => nameOf(each) === "Drawer");
    const at = [
      ...drawnPage,
      ...(drawer?.props.isOpen
        ? elements(drawer.props.children({ close() {} }))
        : []),
    ].find((each) => nameOf(each) === "WorkJobs");
    if (!at) {
      list = null;
      drawnRows = [];
      if (!Object(focus).isConnected) focus = BODY;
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
  let hadAllDates = false;
  // Rows are on the page before its effects run, as in a browser.
  const commit = (element: Drawn) => {
    if (element.type === "section") {
      const all = elements(element);
      drawnRows = all.flatMap(({ props }) => props["data-record"] ?? []);
      const heightOf = (row: Drawn) =>
        ROW + LINE * (JSON.stringify(row).split(MORE).length - 1);
      const rows = all.filter(({ type }) => type === "li");
      tall = new Map(
        rows.flatMap((row) =>
          row.props["data-record"] && heightOf(row) !== ROW
            ? [[row.props["data-record"], heightOf(row)]]
            : [],
        ),
      );
      coming = rows
        .filter(({ props }) => props["data-coming"])
        .map((row) => ({
          key: row.props["data-coming"],
          height: heightOf(row),
        }));
      for (const { type, props } of all)
        if (type === "p" && (props.role === "status" || props["data-unseen"]))
          countLines[props["data-unseen"] ? "next" : "now"] = linesOf(
            elements(props.children)
              .flatMap((span) => span.props.children)
              .join("; "),
          );
      const there = (name: string) =>
        all.some((each) => String(each.props.className).includes(name));
      nodes.more.isConnected = there("wkr-more");
      // A test can put focus on it in a list of all dates too.
      const went = hadAllDates && !there("wkr-plain");
      hadAllDates = there("wkr-plain");
      nodes.allDates.isConnected = !went;
      nodes.refresh.isConnected = there("wkr-changed");
      nodes.retry.isConnected = there("wkr-list-failed");
      if (
        (focus instanceof Row && !drawnRows.includes(focus.key)) ||
        (focus === nodes.more && !there("wkr-more")) ||
        (focus === nodes.allDates && went) ||
        (focus === nodes.refresh && !there("wkr-changed")) ||
        (focus === nodes.retry && !there("wkr-list-failed"))
      )
        focus = BODY;
    }
    return nodeOf(element);
  };
  /** As Shell does: while the report is up, its choices are the tab's address. */
  const keepAddress = () => {
    const address = control?.address;
    if (!given.active || !address || entries[on]?.address === address) return;
    written.push(address);
    tab.replaceState(tab.state, "", address);
  };
  const settle = async (turns = 60) => {
    // Nothing here waits longer than a few turns, so ten the same is the end.
    let was = "";
    let same = 0;
    for (let n = 0; n < turns && same < 10; n++) {
      await new Promise((done) => setImmediate(done));
      whole.tree();
      keepAddress();
      jobs();
      const { busy, moves } = control as Control;
      const now = [
        pages.length,
        figures,
        busy,
        moves.busy,
        scroll,
        focusName(),
      ];
      const is = `${now} ${moves.ended} ${drawnRows.length} ${drawnRows[0]}`;
      same = is === was ? same + 1 : 0;
      was = is;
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
    const link = workReportLink((entries[on]?.address ?? "").slice(1));
    if (!link) return go(false);
    whole.tree();
    control?.arrive(link.place);
    // The shell's key for the page changes with each arrival.
    list = null;
    go(true);
  };
  return {
    settle,
    jobs,
    go,
    /** What the drawer holds. */
    drawer: () =>
      elements(whole.tree())
        .find((each) => nameOf(each) === "Drawer")
        ?.props.children({ close() {} }),
    /** The same page for another site, reader or role. */
    asFor: (who: Omit<typeof given, "active">) => {
      given = { ...given, ...who };
      whole.update(given);
    },
    press,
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
      keepAddress();
      jobs();
      scroll = Math.max(0, HEAD + drawnRows.indexOf(key) * ROW - 300);
      press(key);
      // The job's own entry, as `openedScreens` adds it.
      entries = [...entries.slice(0, on + 1), { address: JOB, state: null }];
      on += 1;
      go(false);
      [pages, queries, seen, figures] = [[], [], [], 0];
    },
    /** Follows a link to the report. */
    follow: async (address: string) => {
      entries[on] = { address, state: null };
      land(0);
      await settle();
    },
    /** Opens the drawer from a figure. */
    openFigure: async () => {
      const answer = elements(whole.tree()).find(
        (each) => nameOf(each) === "WorkAnswer",
      );
      assert.ok(answer);
      answer.props.onOpen({ kind: "new", row: null });
      await settle();
    },
    /** Hum's own Back, in a browser whose history can't be gone back in. */
    comeBack: async () => {
      [pages, queries, seen, figures] = [[], [], [], 0];
      control?.comeBack();
      list = null;
      go(true);
      await settle();
    },
    /** Back and Forward to the entry `by` away, and what Hum then reads. */
    land,
    back: async () => {
      land(-1);
      await settle();
    },
    page: () => elements(whole.tree()),
    has: (name: string) =>
      jobs().some(({ props }) => props.className === name) || undefined,
  };
}

const topOf = (key: string) => rowNode(key).getBoundingClientRect().top;
/** The job Enter would open. A person has to be able to see it. */
const opensOnEnter = () => {
  if (!(focus instanceof Row)) return null;
  const { top, bottom } = focus.getBoundingClientRect();
  const shown = Math.min(bottom, view - foot) - Math.max(top, 0);
  assert.ok(shown >= ROW / 2, `Enter opens ${focus.key}, which is out of view`);
  return focus.key;
};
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

  for (const [kind, lines] of [
    [null, 2],
    ["new", 1],
  ] as const)
    it(`keeps the room of the counts of ${kind ?? "all"} moves, unseen, from the first drawing`, async () => {
      const at = await opened(250);
      at.control.show({ ...at.control.place, kind });
      await at.settle();
      const counts = () => {
        const status = at
          .jobs()
          .find(({ type, props }) => type === "p" && props.role === "status");
        assert.ok(status);
        return elements(status.props.children).map(({ props }) => ({
          unseen: props["data-old"] === true,
          words: props.children,
        }));
      };
      const were = counts();
      assert.equal(were.length, lines);
      assert.ok(were.every(({ unseen }) => !unseen));
      if (!drawnRows.includes("job100:0")) await at.more();
      at.leave("job100:0");
      change([...work, ...run("new", 3, 500)]);
      at.land(-1);
      // Fewer lines here put every row of an unscrolled page too high.
      assert.deepEqual(
        counts(),
        were.map((line) => ({ ...line, unseen: true })),
      );
      await at.settle();
      assert.equal(counts().length, lines);
      assert.ok(counts().every(({ unseen }) => !unseen));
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
    assert.equal(at.control.moves.differs, true);
    assert.equal(topOf("same2:0"), 300);
    neverLeft("same2:0");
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
  /** The list from before stays, with its row and focus where they were. */
  const stays = (at: Awaited<ReturnType<typeof opened>>, last: string) => {
    assert.equal(at.control.moves.differs, true);
    assert.equal(drawnRows[0], "job001:0");
    assert.equal(drawnRows.at(-1), last);
    assert.equal(topOf("job100:0"), 300);
    assert.equal(at.control.recordPlace.current, null);
    neverLeft("job100:0");
    assert.ok(seen.slice(1).every(({ old }) => old));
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
    stays(at, "job100:0");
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
    stays(at, "job100:0");
  });

  it("ends with the list when nothing older is left", async () => {
    const at = await opened(100);
    at.leave("job100:0");
    change([...work.slice(0, 99), ...run("new", 110, 500)]);
    await at.back();
    asks(...starts(3));
    stays(at, "job100:0");
  });

  it("goes to the heading when no list from before is there to keep", async () => {
    const first = await opened(250);
    first.leave("job100:0");
    unmountAll();
    change(work.filter(({ id }) => id !== "job100"));
    const at = open();
    at.go(false);
    // A new page is at its top, and the report starts with focus on `Work`.
    scroll = 0;
    nodes.page.focus();
    await at.back();
    assert.equal(focusName(), "page heading");
    assert.equal(scroll, 0);
    assert.equal(at.control.recordPlace.current, null);
    assert.equal(at.control.moves.differs, false);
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
      assert.equal(focusName(), "jobs heading");
    });

  it("stays at the heading when one answer was refused and the next was not", async () => {
    const at = await moved();
    instead = (n) => (n === 3 ? refusal(403, "role_refused") : undefined);
    await at.back();
    // A refusal takes the place with it, so the row isn't looked for.
    asks(0, 100, 0);
    assert.equal(drawnRows[0], "new001:0");
    assert.equal(focusName(), "jobs heading");
    assert.doesNotMatch(JSON.stringify(entries), /job100/);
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
    assert.ok(drawnRows.includes("job100:0"));
    assert.equal(topOf("job100:0"), 300);
    // The browser shows the heading then, which no test page does by itself.
    assert.equal(focusName(), "jobs heading");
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
    // Their job isn't in what was read, so the rows from before stay.
    assert.equal(drawnRows.length, 100);
    assert.equal(at.control.moves.differs, true);
    neverLeft("job100:0");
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
      focus = named("what was pressed", 100);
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
  it("leaves focus on Try again, and on the jobs' heading once it has gone", async () => {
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
    assert.equal(focusName(), "jobs heading");
    assert.equal(drawnRows.length, 200);
    assert.equal(scroll, top);
    assert.deepEqual(pages, [100, 100, 100]);
  });

  it("takes focus from nothing else", async () => {
    const at = await opened(500);
    instead = () => refusal(500, "failed");
    nodes.more.focus();
    at.control.moves.more();
    // They go on to something else while it is read.
    focusOn(named("what was pressed", 100));
    await at.settle();
    assert.equal(at.control.moves.notice, "failed");
    assert.equal(focusName(), "what was pressed");
  });
});

describe("A button that goes once it is pressed (#1786)", () => {
  const fail = () => refusal(500, "failed");
  /** The report's own Try again, over the old figures or in place of them. */
  const ofReport = (
    at: ReturnType<typeof open>,
  ):
    | { press: () => void; busy?: boolean; keepsFocus?: boolean }
    | undefined => {
    const own = at.page().find((each) => nameOf(each) === "TryAgain");
    const whole = at.page().find((each) => nameOf(each) === "LoadFailed");
    return own
      ? { ...own.props, press: own.props.onClick }
      : whole && { ...whole.props, press: whole.props.onRetry };
  };
  const ofJobs = (at: ReturnType<typeof open>) =>
    at.jobs().find((each) => nameOf(each) === "TryAgain")?.props;
  /** The report, with figures on screen or none, that failed to load. */
  const failedReport = async (figures: boolean) => {
    work = run("job", 30);
    if (!figures) figuresSay = fail();
    const at = open();
    await at.settle();
    if (figures) {
      figuresSay = fail();
      at.control.reload();
      await at.settle();
    }
    assert.ok(ofReport(at));
    return at;
  };
  /** Its Try again has focus, and is off the page once nothing failed. */
  const again = named("the report's Try again");
  const query = reportNode.querySelector;
  afterEach(() => {
    reportNode.querySelector = query;
  });
  const press = async (at: ReturnType<typeof open>, then?: () => void) => {
    again.isConnected = true;
    reportNode.querySelector = () => (again.isConnected ? again : null);
    focusOn(again);
    let letGo = () => {};
    figuresHeld = new Promise((done) => {
      letGo = done;
    });
    ofReport(at)?.press();
    await at.settle();
    const reads = ofReport(at);
    assert.ok(reads?.keepsFocus && reads.busy, "it is there while it reads");
    goneWithFocus = again;
    then?.();
    figuresHeld = null;
    // It goes as the page is drawn, before any effect.
    Object.defineProperty(again, "isConnected", {
      configurable: true,
      get: () => at.control.failed !== null,
      set() {},
    });
    letGo();
    await at.settle();
    const on = document.activeElement;
    goneWithFocus = null;
    Object.defineProperty(again, "isConnected", {
      configurable: true,
      writable: true,
      value: false,
    });
    return on;
  };
  for (const figures of [true, false]) {
    const where = figures ? "over old figures" : "in place of the figures";
    it(`goes to Work from the report's own, ${where}`, async () => {
      const at = await failedReport(figures);
      const on = await press(at, () => {
        figuresSay = null;
      });
      assert.equal(ofReport(at), undefined);
      assert.equal(on, nodes.page);
    });
    it(`keeps focus there when it fails again, ${where}`, async () => {
      const at = await failedReport(figures);
      assert.equal(await press(at), again);
      assert.equal(ofReport(at)?.busy, false);
    });
    it(`is not what something else did that took focus, ${where}`, async () => {
      const at = await failedReport(figures);
      // A choice in a menu goes with focus on it, and the failure with it.
      const choice = named("a choice");
      const on = await press(at, () => {
        figuresSay = null;
        focusOn(choice);
        choice.isConnected = false;
        goneWithFocus = choice;
      });
      assert.equal(on, BODY);
    });
    it(`leaves focus they moved or let go meanwhile, ${where}`, async () => {
      for (const act of ["moved", "let go"]) {
        const at = await failedReport(figures);
        const menu = named("a menu");
        const on = await press(at, () => {
          figuresSay = null;
          if (act === "moved") focusOn(menu);
          else pressNothing();
        });
        assert.equal(on, act === "moved" ? menu : BODY);
        unmountAll();
      }
    });
  }

  for (const by of ["the list", "Show more"] as const) {
    /** The list's Try again, at the top or at its foot. */
    const failedJobs = async () => {
      work = run("job", 250);
      if (by === "the list") instead = fail;
      const at = open();
      await at.settle();
      if (by === "Show more") {
        await at.more();
        instead = fail;
        nodes.more.focus();
        await at.more();
      }
      assert.ok(ofJobs(at));
      return at;
    };
    const reading = async (at: ReturnType<typeof open>) => {
      let letGo = () => {};
      held = new Promise((done) => {
        letGo = done;
      });
      at.tryAgain();
      await at.settle();
      assert.ok(ofJobs(at)?.keepsFocus && ofJobs(at)?.busy, "while it reads");
      assert.equal(focusName(), "Try again");
      return async () => {
        held = null;
        letGo();
        await at.settle();
      };
    };
    it(`goes to the jobs' heading once ${by} has loaded`, async () => {
      const at = await failedJobs();
      instead = () => undefined;
      await (await reading(at))();
      assert.equal(ofJobs(at), undefined);
      assert.equal(focusName(), "jobs heading");
    });
    it(`keeps it when ${by} fails again, and says so`, async () => {
      const at = await failedJobs();
      const said = at.control.moves.failures;
      await (await reading(at))();
      assert.equal(ofJobs(at)?.busy, false);
      assert.equal(focusName(), "Try again");
      assert.equal(at.control.moves.failures, said + 1);
    });
    it(`leaves focus they moved or let go while ${by} loads`, async () => {
      for (const act of ["moved", "let go"]) {
        const at = await failedJobs();
        instead = () => undefined;
        const answer = await reading(at);
        if (act === "moved") focusOn(nodes.kinds);
        else pressNothing();
        await answer();
        assert.equal(ofJobs(at), undefined);
        assert.equal(focusName(), act === "moved" ? "All" : "nothing");
        unmountAll();
      }
    });
  }

  it("goes from the last Show more to the first new job", async () => {
    work = run("job", 130);
    const at = open();
    await at.settle();
    for (const first of [null, "job101:0"]) {
      nodes.more.focus();
      await at.more();
      assert.equal(at.has("wkr-more is-jobs"), first ? undefined : true);
      assert.equal(focusName(), first ?? "Show more");
    }
    assert.equal(drawnRows.length, 130);
  });
  it("goes to the first new job where all were read before", async () => {
    work = run("job", 30);
    const at = open();
    await at.settle();
    const next = `job${String(drawnRows.length + 1).padStart(3, "0")}:0`;
    nodes.more.focus();
    await at.more();
    assert.equal(drawnRows.length, 30);
    assert.equal(focusName(), next);
  });
  it("goes from All dates to the jobs' heading, with its new words", async () => {
    const at = await opened(250);
    const title = () =>
      at.jobs().find(({ type }) => type === "h2")?.props.children;
    const week = at.control.report && rowsOf(at.control.report)[1]?.from;
    assert.ok(week);
    at.control.show({ ...at.control.place, row: week });
    await at.settle();
    const was = title();
    const press = at
      .jobs()
      .find(({ props }) => props.className === "wkr-plain");
    press?.props.onClick();
    at.jobs();
    assert.notEqual(title(), was);
    assert.equal(focusName(), "jobs heading");
    await at.settle();
    assert.equal(focusName(), "jobs heading");
  });
  it("leaves focus they moved or let go while the last ones load", async () => {
    for (const act of ["moved", "let go"]) {
      work = run("job", 130);
      const at = open();
      await at.settle();
      await at.more();
      nodes.more.focus();
      let letGo = () => {};
      held = new Promise((done) => {
        letGo = done;
      });
      at.control.moves.more();
      await at.settle();
      if (act === "moved") focusOn(nodes.kinds);
      else pressNothing();
      held = null;
      letGo();
      await at.settle();
      assert.equal(drawnRows.length, 130);
      assert.equal(focusName(), act === "moved" ? "All" : "nothing");
      unmountAll();
    }
  });
});

describe("A return with nothing read before (#1786)", () => {
  /** A reload, on the job or on the report, and the return to the row. */
  const reloaded = async (
    from: "the job" | "the report",
    row: string,
    then: () => void = () => {},
  ) => {
    const first = await opened(250, 200);
    first.leave(row);
    if (from === "the report") await first.back();
    unmountAll();
    [focus, scroll, seen, pages] = [BODY, 0, [], []];
    then();
    const at = open();
    if (from === "the job") {
      at.go(false);
      at.land(-1);
    } else at.control.arrive(openingWorkPlace);
    return at;
  };
  const waits = (at: ReturnType<typeof open>) =>
    at.page().some((each) => nameOf(each) === "Waiting");
  const shows = (at: ReturnType<typeof open>) =>
    at.page().some((each) => nameOf(each) === "WorkAnswer");
  const until = () => {
    let letGo = () => {};
    held = new Promise((done) => {
      letGo = done;
    });
    return () => {
      held = null;
      letGo();
    };
  };
  for (const from of ["the job", "the report"] as const)
    for (const row of ["job010:0", "job150:0"]) {
      const what = `a reload of ${from}, back to ${row}`;
      it(`shows the figures, the rows and the place at once: ${what}`, async () => {
        let answer = () => {};
        const at = await reloaded(from, row, () => {
          answer = until();
        });
        await at.settle();
        assert.ok(at.control.read, "the figures are in");
        assert.ok(waits(at) && !shows(at));
        assert.deepEqual(drawnRows, []);
        answer();
        await at.settle();
        assert.ok(shows(at) && !waits(at));
        assert.equal(focusName(), row);
        assert.equal(topOf(row), 300);
        // Never the rows somewhere else first.
        assert.deepEqual(
          seen.filter(({ first, focus }) => first && focus !== row),
          [],
        );
        // It ends there, and the rows aren't old ones.
        assert.equal(at.control.recordPlace.current, null);
        assert.equal(seen.at(-1)?.old, false);
      });
    }
  const act: [string, () => void][] = [
    ["a wheel", () => window.dispatchEvent(new Event("wheel"))],
    ["a scroll", () => window.dispatchEvent(new Event("scroll"))],
    ["a key", () => window.dispatchEvent(new Event("keydown"))],
  ];
  for (const [what, does] of act)
    it(`shows the page where they are after ${what}`, async () => {
      let answer = () => {};
      const at = await reloaded("the job", "job150:0", () => {
        answer = until();
      });
      await at.settle();
      assert.ok(waits(at));
      does();
      await at.settle();
      assert.ok(shows(at) && !waits(at), "at once");
      scroll = 40;
      answer();
      await at.settle();
      assert.equal(scroll, 40);
      assert.ok(!focusName().startsWith("job"));
      assert.equal(drawnRows[0], "job001:0");
    });
  it("starts at the top when the job has gone", async () => {
    const at = await reloaded("the job", "job150:0", () =>
      change(work.filter(({ id }) => id !== "job150")),
    );
    await at.settle();
    assert.ok(shows(at) && !waits(at));
    assert.equal(scroll, 0);
    assert.equal(focusName(), "page heading");
    assert.equal(seen.at(-1)?.old, false);
    assert.equal(drawnRows[0], "job001:0");
  });
  for (const page of [1, 2])
    it(`shows what it has when page ${page} of the jobs fails`, async () => {
      const at = await reloaded("the job", "job150:0", () => {
        instead = () =>
          pages.length === page ? refusal(500, "failed") : undefined;
      });
      await at.settle();
      assert.ok(shows(at) && !waits(at));
      assert.equal(at.control.moves.notice, "failed");
      assert.equal(focusName(), "page heading");
      instead = () => undefined;
      at.tryAgain();
      await at.settle();
      assert.equal(focusName(), "jobs heading");
      assert.equal(at.control.recordPlace.current, null);
    });
  it("says when the jobs or the report are refused or fail", async () => {
    for (const error of ["not_found", "failed"]) {
      const status = error === "failed" ? 500 : 404;
      for (const read of ["jobs", "report"]) {
        const at = await reloaded("the job", "job150:0", () => {
          if (read === "jobs") instead = () => refusal(status, error);
          else figuresSay = refusal(status, error);
        });
        await at.settle();
        assert.equal(waits(at), false, `${error}, ${read}`);
        assert.equal(focusName(), "page heading");
        unmountAll();
        instead = () => undefined;
        figuresSay = null;
      }
    }
  });
  it("ends the return at the report's own Try again", async () => {
    const at = await reloaded("the job", "job150:0", () => {
      figuresSay = refusal(500, "failed");
    });
    await at.settle();
    figuresSay = null;
    at.control.tryAgain();
    await at.settle();
    assert.ok(shows(at));
    assert.equal(drawnRows[0], "job001:0");
    assert.equal(focusName(), "page heading");
  });
  it("doesn't wait where no jobs show", async () => {
    let answer = () => {};
    const at = await reloaded("the job", "job012:0", () => {
      answer = until();
      beside = false;
    });
    await at.settle();
    assert.equal(waits(at), false, "no drawer was open");
    assert.ok(shows(at));
    assert.equal(at.control.drawer, false);
    answer();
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
      address: workReportAddress(SITE, {
        ...openingWorkPlace,
        dates: { from: "2026-12-01", to: "2026-12-29" },
      }),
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

  it("starts a link to the report itself at the top, and keeps its row", async () => {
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

  it("keeps the rows when theirs went between two rounds", async () => {
    const at = await opened(250);
    at.leave("job100:0");
    await at.back();
    neverLeft("job100:0");
    change(work.filter(({ id }) => id !== "job100"));
    await round(at);
    neverLeft("job100:0");
    assert.equal(drawnRows.at(-1), "job100:0");
    assert.equal(topOf("job100:0"), 300);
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
    figuresSay = refusal(403, "role_refused");
    // The rows from before show first, with focus on theirs.
    let answer = () => {};
    figuresHeld = new Promise((done) => {
      answer = done;
    });
    at.land(-1);
    await at.settle();
    assert.equal(focusName(), "job100:0");
    answer();
    await at.settle();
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
    tab.replaceState({ humReturn: { token: "tok" } }, "");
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

  it("is for Back, Forward and a reload, not a link to the same address", () => {
    const loaded = (how: string | null, entry = "navigate") =>
      isReturning(
        how ? { navigation: { activation: { navigationType: how } } } : {},
        [{ type: entry }] as unknown as PerformanceEntryList,
      );
    for (const how of ["traverse", "reload"])
      assert.equal(loaded(how), true, how);
    for (const how of ["replace", "push"])
      assert.equal(loaded(how), false, how);
    // A browser without the Navigation API says it another way.
    assert.equal(loaded(null, "back_forward"), true);
    assert.equal(loaded(null, "reload"), true);
    assert.equal(loaded(null, "navigate"), false);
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

const scrollTo = (to: number) => {
  scroll = to;
  window.dispatchEvent(new Event("scroll"));
};
/** Tab, or the like: the browser moves the page to show what has focus now. */
const showsStop = (to: number, stop: { focus: () => void }) => {
  scroll = to;
  stop.focus();
  window.dispatchEvent(new Event("scroll"));
};
/** As far up, by a stop there, and then a press beside it. */
const goesTo = (to: number) => {
  scroll = to;
  rowNode(drawnRows.find((key) => topOf(key) >= 0) ?? "").focus();
  window.dispatchEvent(new Event("scroll"));
  pressNothing();
};
const pressNothing = () => {
  window.dispatchEvent(new Event("pointerdown"));
  focus = BODY;
  window.dispatchEvent(new Event("focusout"));
};
const firstShown = () =>
  drawnRows.find((key) => rowNode(key).getBoundingClientRect().bottom > 1);
/** Back to row 100, held before the figures or after the first new page. */
const reading = async (
  when: "before" | "after",
  newer: Move[],
  wide = true,
) => {
  beside = wide;
  work = run("job", 250);
  const at = open();
  await at.settle();
  if (!wide) await at.openFigure();
  await at.more();
  if (wide) await at.more();
  at.leave("job100:0");
  change([...work, ...newer]);
  let letGo = () => {};
  const gate = new Promise<void>((done) => {
    letGo = done;
  });
  if (when === "before") figuresHeld = gate;
  else
    instead = (_, start) => {
      if (start === 100) held = gate;
      return undefined;
    };
  at.land(-1);
  await at.settle();
  assert.equal(focusName(), "job100:0");
  assert.equal(drawnRows[0], "job001:0", "the old list still shows");
  return {
    at,
    finish: async () => {
      [figuresHeld, held] = [null, null];
      letGo();
      await at.settle();
      assert.equal(at.control.moves.busy, false);
    },
  };
};

describe("What a person is on while the list is read again (#1707)", () => {
  // Nothing says what moved the page in most of these, so the rows stay.
  const moves: [string, () => void][] = [
    ["scrolled to the top", () => scrollTo(0)],
    ["scrolled part way", () => scrollTo(scroll - 1500)],
    ["scrolled a little", () => scrollTo(scroll - 90)],
    [
      "on Close",
      () => {
        scrollTo(0);
        nodes.close.focus();
      },
    ],
    [
      "on Close, before the scroll to it is heard of",
      () => {
        scroll = 0;
        nodes.close.focus();
      },
    ],
    [
      "on a control above the list",
      () => {
        scrollTo(40);
        nodes.kinds.focus();
      },
    ],
    [
      "on a control above the list, at the top",
      () => {
        scrollTo(0);
        nodes.kinds.focus();
        // The counts over it take a second line.
        kindsAt += 20;
      },
    ],
    ["pressed on nothing", pressNothing],
    [
      "scrolled, and it isn't heard of yet",
      () => {
        scroll -= 700;
      },
    ],
    [
      "at the top, and it isn't heard of yet",
      () => {
        scroll = 0;
      },
    ],
  ];
  for (const wide of [true, false])
    for (const count of [3, 110])
      for (const when of ["before", "after"] as const)
        for (const [name, move] of moves)
          it(`stays: ${name}, ${when} the first page, ${count} newer, ${wide ? "beside" : "drawer"}`, async () => {
            const { at, finish } = await reading(
              when,
              run("new", count, 500),
              wide,
            );
            move();
            const shown = scroll === 0 ? undefined : firstShown();
            const was = {
              focus: focusName(),
              scroll,
              close: nodes.close.getBoundingClientRect().top,
              kinds: nodes.kinds.getBoundingClientRect().top,
              row: shown && topOf(shown),
            };
            seen = [];
            await finish();
            // Hum's own scroll is heard of late.
            window.dispatchEvent(new Event("scroll"));
            await at.settle(5);
            // At the top the first job shows, and new ones would push it down.
            const fresh = name === "pressed on nothing" && scroll > 0;
            assert.equal(at.control.moves.differs, !fresh);
            assert.equal(drawnRows[0], fresh ? "new001:0" : "job001:0");
            assert.equal(focusName(), was.focus);
            assert.ok(seen.every(({ focus }) => focus === was.focus));
            if (was.focus === "Close" || was.focus === "All" || !shown)
              assert.equal(scroll, was.scroll);
            else assert.equal(topOf(shown), was.row);
          });

  // What has focus marks their place only below the top. At the top the page's
  // own position does, whatever has focus and however Hum hears of it.
  const heard: [string, (focus: () => void) => void][] = [
    [
      "once the scroll is heard of",
      (focus) => {
        scrollTo(0);
        focus();
      },
    ],
    [
      "before the scroll is heard of",
      (focus) => {
        scroll = 0;
        focus();
        window.dispatchEvent(new Event("scroll"));
      },
    ],
    [
      "with the scroll never heard of",
      (focus) => {
        scroll = 0;
        focus();
      },
    ],
  ];
  for (const wide of [true, false])
    for (const count of [3, 110])
      for (const when of ["before", "after"] as const)
        for (const [how, act] of heard)
          it(`acts on nothing unseen from the first job at the top, ${how}, ${when} the first page, ${count} newer, ${wide ? "beside" : "drawer"}`, async () => {
            const { at, finish } = await reading(
              when,
              run("new", count, 500),
              wide,
            );
            act(() => rowNode("job001:0").focus());
            for (const call of laidOut) call();
            assert.equal(scroll, 0);
            seen = [];
            await finish();
            window.dispatchEvent(new Event("scroll"));
            await at.settle(5);
            assert.equal(scroll, 0, "the page stays at the top");
            assert.equal(at.control.moves.differs, true);
            assert.equal(topOf("job001:0"), HEAD);
            assert.equal(opensOnEnter(), "job001:0");
            assert.ok(seen.every(({ focus }) => focus === "job001:0"));
          });

  for (const [from, holds] of [
    [0, "the page"],
    [2, "the row"],
  ] as const)
    it(`holds ${holds} with focus on the first job, ${from}px down`, async () => {
      const { finish } = await reading("before", run("new", 3, 500));
      showsStop(from, rowNode("job001:0"));
      const top = topOf("job001:0");
      await finish();
      if (from === 0) assert.equal(scroll, 0);
      else assert.equal(topOf("job001:0"), top);
      assert.equal(focusName(), "job001:0");
    });

  /** Back to row `key` of the first ten, with none of the rest drawn. */
  const shortReading = async (key: string, next: () => Move[]) => {
    work = run("job", 250);
    const at = open();
    await at.settle();
    assert.equal(drawnRows.length, 10);
    at.leave(key);
    scroll = 0;
    change(next());
    let letGo = () => {};
    figuresHeld = new Promise((done) => {
      letGo = done;
    });
    at.land(-1);
    await at.settle();
    assert.equal(focusName(), key);
    return async () => {
      figuresHeld = null;
      letGo();
      await at.settle();
      assert.equal(at.control.moves.busy, false);
    };
  };

  for (const count of [3, 110])
    it(`leaves a first row at the top where it is, untouched, ${count} newer`, async () => {
      work = run("job", 250);
      const at = open();
      await at.settle();
      rowNode("job001:0").focus();
      at.leave("job001:0");
      const top = topOf("job001:0");
      change([...work, ...run("new", count, 500)]);
      await at.back();
      assert.equal(drawnRows[0], "job001:0");
      assert.equal(at.control.moves.differs, true);
      assert.equal(topOf("job001:0"), top);
      neverLeft("job001:0");
    });

  for (const retry of [false, true])
    it(`draws on when ten rows are too few to put it back${retry ? ", after Try again" : ""}`, async () => {
      under = 40;
      work = run("job", 250);
      const at = open();
      await at.settle();
      at.leave("job001:0");
      assert.equal(topOf("job001:0"), HEAD);
      change([...work, ...run("new", 3, 500)]);
      if (retry) instead = () => refusal(500, "failed");
      await at.back();
      if (retry) {
        instead = () => undefined;
        at.tryAgain();
        await at.settle();
      }
      assert.equal(topOf("job001:0"), HEAD);
      if (retry) assert.equal(focusName(), "jobs heading");
      else neverLeft("job001:0");
    });

  for (const count of [3, 110])
    it(`keeps a focused row below the opened one, at the top, ${count} newer`, async () => {
      const finish = await shortReading("job001:0", () => [
        ...work,
        ...run("new", count, 500),
      ]);
      scrollTo(0);
      rowNode("job009:0").focus();
      seen = [];
      await finish();
      assert.equal(scroll, 0);
      neverLeft("job009:0");
      assert.equal(opensOnEnter(), "job009:0");
    });

  it("keeps the rows when the opened one has gone, wherever they went", async () => {
    const { finish } = await reading("before", run("new", 110, 500));
    change(work.filter(({ id }) => id !== "job100"));
    showsStop(HEAD + 90 * ROW, rowNode("job099:0"));
    const top = topOf("job099:0");
    await finish();
    assert.equal(focusName(), "job099:0");
    assert.equal(topOf("job099:0"), top);
    assert.ok(drawnRows.includes("job100:0"));
  });

  it("still puts an untouched row back at the top after Try again", async () => {
    work = run("job", 250);
    const at = open();
    await at.settle();
    at.leave("job001:0");
    const top = topOf("job001:0");
    change([...work, ...run("new", 3, 500)]);
    instead = () => refusal(500, "failed");
    await at.back();
    assert.equal(at.control.moves.notice, "failed");
    scroll = 0;
    instead = () => undefined;
    at.tryAgain();
    await at.settle();
    assert.equal(focusName(), "jobs heading");
    assert.equal(topOf("job001:0"), top);
  });

  it("keeps the top after Try again once they went there", async () => {
    const { finish, at } = await reading("before", run("new", 3, 500));
    instead = () => refusal(500, "failed");
    await finish();
    assert.equal(at.control.moves.notice, "failed");
    scrollTo(0);
    instead = () => undefined;
    at.tryAgain();
    await at.settle();
    assert.equal(drawnRows[0], "job001:0", "nothing says why it moved");
    assert.equal(scroll, 0);
    assert.equal(focusName(), "jobs heading", "not a job out of view");
  });

  it("keeps the one looked at when it has gone", async () => {
    const { finish } = await reading("before", run("new", 110, 500));
    goesTo(scroll - 1500);
    const shown = firstShown() ?? "";
    const top = topOf(shown);
    change(work.filter(({ id }) => `${id}:0` !== shown));
    await finish();
    assert.ok(drawnRows.includes(shown));
    assert.equal(topOf(shown), top);
  });

  it("does not jump to the top for a row that has gone once they scrolled", async () => {
    const { finish } = await reading("before", run("new", 110, 500));
    scrollTo(scroll - 1500);
    const shown = firstShown() ?? "";
    const top = topOf(shown);
    change(work.filter(({ id }) => id !== "job100"));
    await finish();
    assert.equal(topOf(shown), top);
    assert.equal(focusName(), "job100:0", "its row stays, and focus with it");
  });

  it("nor when that scroll isn't heard of yet", async () => {
    for (const to of [1500, 0]) {
      const { finish } = await reading("before", run("new", 110, 500));
      scroll = to;
      const shown = firstShown() ?? "";
      const top = topOf(shown);
      change(work.filter(({ id }) => id !== "job100"));
      await finish();
      if (to) assert.equal(topOf(shown), top);
      else assert.equal(scroll, 0);
      assert.equal(focusName(), "job100:0");
      unmountAll();
      pages = [];
    }
  });

  it("moves no focus for a row that has gone once they pressed elsewhere", async () => {
    const { finish } = await reading("before", run("new", 110, 500));
    pressNothing();
    const shown = firstShown() ?? "";
    const top = topOf(shown);
    change(work.filter(({ id }) => id !== "job100"));
    await finish();
    assert.equal(topOf(shown), top);
    assert.equal(focusName(), "nothing");
  });

  it("keeps it still too while the page finds its size", async () => {
    const { finish } = await reading("before", run("new", 3, 500));
    goesTo(scroll - 1500);
    const shown = firstShown() ?? "";
    const top = topOf(shown);
    above = 26;
    for (const call of laidOut) call();
    assert.equal(topOf(shown), top);
    goesTo(0);
    above = 60;
    for (const call of laidOut) call();
    assert.equal(scroll, 0, "nothing is held at the top");
    await finish();
    assert.equal(scroll, 0);
  });
});

describe("Focus that Hum's own update puts out of view (#1707)", () => {
  /** Back to row 100, then at the top with focus on `on`, and `count` land. */
  const landOn = async (
    on: { focus: () => void },
    count: number,
    {
      wide = true,
      height = VIEW,
      next,
    }: { wide?: boolean; height?: number; next?: Move[] } = {},
  ) => {
    view = height;
    const { at, finish } = await reading(
      "before",
      run("new", count, 500),
      wide,
    );
    if (next) change(next);
    // The browser takes them there to show what has focus.
    scroll = 0;
    on.focus();
    await finish();
    assert.equal(scroll, 0);
    return at;
  };
  const first = () => rowNode("job001:0");
  /** At the top on the first job, which the page then pushes 171 down. */
  const pushed = async (wide = true, height = 200) => {
    view = height;
    const { at, finish } = await reading("before", run("new", 3, 500), wide);
    showsStop(0, first());
    above = 171;
    for (const call of laidOut) call();
    await finish();
    return at;
  };

  for (const wide of [true, false])
    for (const height of [844, 320, 200])
      it(`leaves the first job where it is in a window ${height} high, 3 newer, ${wide ? "beside" : "drawer"}`, async () => {
        await landOn(first(), 3, { wide, height });
        assert.equal(topOf("job001:0"), HEAD);
        assert.equal(focusName(), "job001:0");
      });

  it("goes to Close on Shift+Tab from the heading in the drawer, and nowhere else by itself", async () => {
    const press = async (wide: boolean, more: object) => {
      unmountAll();
      pages = [];
      above = 0;
      const at = await pushed(wide);
      nodes.jobs.getBoundingClientRect = () => ({ top: 30, bottom: 60 });
      for (const call of laidOut) call();
      assert.equal(focusName(), "jobs heading");
      const heading = at.jobs().find(({ type }) => type === "h2");
      const did: string[] = [];
      heading?.props.onKeyDown?.({
        key: "Tab",
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        preventDefault: () => did.push("prevented"),
        stopPropagation: () => did.push("stopped"),
        ...more,
      });
      assert.equal(scroll, 0);
      return [focusName(), ...did];
    };
    const shiftKey = true;
    assert.deepEqual(await press(false, { shiftKey }), [
      "Close",
      "prevented",
      "stopped",
    ]);
    // The browser and the drawer do the rest as they always have.
    const left = ["jobs heading"];
    assert.deepEqual(await press(false, {}), left);
    assert.deepEqual(await press(false, { shiftKey, ctrlKey: true }), left);
    assert.deepEqual(await press(false, { shiftKey, key: "Enter" }), left);
    assert.deepEqual(await press(true, { shiftKey }), left);
  });

  it("counts what sticks over the page as out of view", async () => {
    foot = 60;
    await pushed(true, 380);
    assert.equal(opensOnEnter(), "job001:0", "just half of it shows");
    unmountAll();
    [pages, above] = [[], 0];
    await pushed(true, 379);
    assert.equal(opensOnEnter(), null);
  });

  it("holds a job that only just shows below the top, and leaves it focus", async () => {
    const { finish } = await reading("before", run("new", 110, 500));
    showsStop(HEAD + 20 * ROW + 40, rowNode("job021:0"));
    const top = topOf("job021:0");
    await finish();
    assert.equal(topOf("job021:0"), top);
    assert.equal(focusName(), "job021:0");
  });

  for (const wide of [true, false])
    it(`leaves a kind of move only once it is pushed out, ${wide ? "beside" : "drawer"}`, async () => {
      const kinds = {
        focus: () => {
          nodes.kinds.focus();
          kindsAt = 100;
        },
      };
      await landOn(kinds, 3, { wide, height: 200 });
      assert.equal(focusName(), "All");
      unmountAll();
      [pages, kindsAt] = [[], 80];
      await landOn(kinds, 3, { wide, height: 112 });
      assert.equal(focusName(), "jobs heading");
    });

  it("leaves focus alone when the heading isn't on screen either", async () => {
    // The heading is from 30 to 60 down.
    await landOn(rowNode("job001:0"), 0, { height: 200 });
    unmountAll();
    pages = [];
    nodes.jobs.getBoundingClientRect = () => ({ top: 210, bottom: 240 });
    try {
      await pushed();
      assert.equal(focusName(), "job001:0");
    } finally {
      nodes.jobs.getBoundingClientRect = () => ({
        top: 30 - scroll,
        bottom: 60 - scroll,
      });
    }
  });

  it("leaves focus on a job that has gone from the list", async () => {
    await landOn(first(), 0, {
      next: run("job", 250).filter(({ id }) => id !== "job001"),
    });
    assert.equal(opensOnEnter(), "job001:0");
  });

  it("moves focus once, and never from where they go next", async () => {
    const at = await pushed();
    assert.equal(focusName(), "jobs heading");
    rowNode("job002:0").focus();
    for (const call of laidOut) call();
    await at.settle();
    assert.equal(focusName(), "job002:0");
    nodes.close.focus();
    for (const call of laidOut) call();
    await at.settle();
    assert.equal(focusName(), "Close");
  });

  it("minds what the page around it does, and not the person's own window", async () => {
    const { finish } = await reading("before", run("new", 3, 500));
    showsStop(0, first());
    view = 150;
    for (const call of laidOut) call();
    assert.equal(focusName(), "job001:0", "they made the window smaller");
    view = VIEW;
    for (const call of laidOut) call();
    above = 800;
    for (const call of laidOut) call();
    assert.equal(focusName(), "jobs heading");
    above = 0;
    await finish();
    assert.equal(focusName(), "jobs heading");
  });

  it("holds when the list is read again with no job to go back to", async () => {
    const at = await opened(250);
    change([...work, ...run("new", 110, 500)]);
    let letGo = () => {};
    figuresHeld = new Promise((done) => {
      letGo = done;
    });
    // The kind chosen no longer fits the figures, so Hum reads both again.
    at.control.show({ ...at.control.place, kind: "new" });
    await at.settle();
    assert.equal(drawnRows[0], "job001:0");
    scrollTo(0);
    first().focus();
    figuresHeld = null;
    letGo();
    await at.settle();
    assert.equal(drawnRows[0], "new001:0");
    assert.equal(opensOnEnter(), null);
    assert.equal(focusName(), "jobs heading");
  });

  it("leaves focus on Show more, which a person pressed to push it down", async () => {
    work = run("job", 250);
    const at = open();
    await at.settle();
    nodes.more.focus();
    await at.more();
    await at.more();
    assert.equal(focusName(), "Show more");
  });
});

describe("Rows that stay once a person scrolls them (#1786)", () => {
  // The browser takes the input and scrolls on its own. The page hears of both
  // a frame later, so a test can put the new rows before, between or after.
  const frames = async (n = 4) => {
    for (let at = 0; at < n; at++) await new Promise((ok) => setImmediate(ok));
  };
  const input = (type: string, more: object = {}, on?: unknown) => {
    const event = Object.assign(new Event(type), { deltaX: 0, ...more });
    // Over the list, with nothing between it and what scrolls the page.
    const target = on ?? {
      closest: () => null,
      parentElement: document.scrollingElement,
    };
    Object.defineProperty(event, "target", { value: target });
    window.dispatchEvent(event);
  };
  const heard = () => input("scroll", {}, document.scrollingElement);
  const key = (name: string) => input("keydown", { key: name });
  /** Back to a row part way down, with the last page of the list still to come. */
  const loading = async (
    count: number,
    { wide = true, row = "job012:0", next = [] as Move[] | null } = {},
  ) => {
    beside = wide;
    work = run("job", 250);
    const at = open();
    await at.settle();
    if (!wide) await at.openFigure();
    await at.more();
    for (let n = 0; n < 4 && !drawnRows.includes(row); n++) await at.more();
    at.leave(row);
    if (next?.length) change(next);
    else if (next) change([...work, ...run("new", count, 500)]);
    let letGo = () => {};
    const shut = () => {
      figuresHeld = new Promise((done) => {
        letGo = done;
      });
    };
    shut();
    at.land(-1);
    await at.settle();
    /** Lets the answers in, as far as they come. */
    const letIn = async () => {
      const was = inView().map((row) => [row, topOf(row), heightOf(row)]);
      figuresHeld = null;
      letGo();
      await at.settle();
      // Whatever else a test is of: rows let in leave those that showed alone.
      const { moves, keepsRows } = at.control;
      if (!moves.list || moves.busy || moves.notice || keepsRows.current)
        return;
      for (const [row, top, tall] of was as [string, number, number][])
        assert.deepEqual([row, topOf(row), heightOf(row)], [row, top, tall]);
    };
    const finish = async () => {
      await letIn();
      assert.equal(at.control.moves.busy, false);
    };
    return { at, from: scroll, top: topOf(row), finish, letIn, shut };
  };
  const pressRefresh = async (at: ReturnType<typeof open>) => {
    const button = at
      .jobs()
      .filter(({ props }) => props.className === "wkr-changed")
      .flatMap(elements)
      .find(({ type }) => type === "button");
    assert.ok(button, "Refresh list is on the page");
    nodes.refresh.focus();
    button.props.onClick({ detail: 0 });
  };
  const list = (at: ReturnType<typeof open>) => {
    const ul = at.jobs().find(({ type }) => type === "ul");
    assert.ok(ul);
    return ul;
  };
  /** The rows and the notice, in the order Tab meets them. */
  const stops = (at: ReturnType<typeof open>) =>
    elements(list(at).props.children).flatMap(({ props }) =>
      props.className === "wkr-held" ? "notice" : (props["data-record"] ?? []),
    );
  const said = (at: ReturnType<typeof open>) =>
    at.jobs().filter(({ props }) => props.className === "sr-only").length;
  /** Nothing they see has moved, and the rows say that they are old. */
  const stays = (
    at: ReturnType<typeof open>,
    was: { rows: string[]; scroll: number },
  ) => {
    assert.deepEqual(drawnRows, was.rows, "the same rows");
    assert.equal(scroll, was.scroll, "Hum writes no scroll position");
    assert.equal(list(at).props["data-old"], true);
    assert.equal(at.control.moves.differs, true);
    assert.equal(stops(at).filter((each) => each === "notice").length, 1);
    assert.equal(said(at), 1);
  };
  const presses = (
    at: ReturnType<typeof open>,
    row: string,
    more: object = {},
    composing = false,
  ) => {
    const button = elements(list(at).props.children).find(
      ({ props }) => props["data-record"] === row,
    )?.props.children;
    assert.ok(button, `${row} is drawn`);
    let stopped = false;
    button.props.onKeyDown({
      key: "r",
      repeat: false,
      nativeEvent: { isComposing: composing },
      preventDefault: () => {
        stopped = true;
      },
      ...more,
    });
    return stopped;
  };
  const now = () => ({ rows: [...drawnRows], scroll });

  const touch = (from: number, to: number) => {
    input("touchstart", { touches: [{ clientX: 9, clientY: from }] });
    input("touchmove", { touches: [{ clientX: 9, clientY: to }] });
  };
  /** What they do, and where the browser has the page after it. */
  const acts: [string, (from: number) => void][] = [
    [
      "Page Up, all of it",
      (from) => {
        key("PageUp");
        scroll = Math.max(0, from - 738);
        heard();
      },
    ],
    [
      "Page Up, part of the way",
      (from) => {
        key("PageUp");
        scroll = from - 200;
        heard();
      },
    ],
    ["Page Up, not moving yet", () => key("PageUp")],
    [
      "Page Up, turned round by Arrow Down",
      (from) => {
        key("PageUp");
        scroll = from - 300;
        heard();
        key("ArrowDown");
        scroll += 40;
        heard();
      },
    ],
    [
      "Home",
      () => {
        key("Home");
        scroll = 0;
        heard();
      },
    ],
    [
      "End",
      () => {
        key("End");
        scroll = (document.scrollingElement?.scrollHeight ?? 0) - view;
        heard();
      },
    ],
    [
      "a wheel",
      (from) => {
        input("wheel", { deltaY: -120 });
        scroll = from - 120;
        heard();
      },
    ],
    [
      "a wheel to the top as the rows land",
      () => {
        input("wheel", { deltaY: -9000 });
        scroll = 0;
      },
    ],
    [
      "a wheel heard once the page is at the top",
      () => {
        scroll = 0;
        input("wheel", { deltaY: -9000 });
        heard();
      },
    ],
    [
      "End heard once the page is at its end",
      () => {
        scroll = (document.scrollingElement?.scrollHeight ?? 0) - view;
        key("End");
        heard();
      },
    ],
    [
      "a finger",
      (from) => {
        touch(90, 190);
        scroll = from - 100;
        heard();
      },
    ],
    [
      "a held scrollbar",
      (from) => {
        input("pointerdown", {}, document.scrollingElement);
        scroll = from - 60;
        heard();
      },
    ],
  ];
  for (const wide of [true, false])
    for (const count of [3, 110])
      for (const [name, act] of acts)
        it(`keeps them still after ${name}, ${count} newer, ${wide ? "beside" : "drawer"}`, async () => {
          const { at, from, finish } = await loading(count, { wide });
          act(from);
          const was = now();
          const focus = focusName();
          assert.equal(at.control.moves.differs, false);
          assert.equal(said(at), 0, "nothing is said until it is known");
          await finish();
          stays(at, was);
          assert.equal(focusName(), focus, "the notice takes no focus");
          heard();
          for (const call of laidOut) call();
          await at.settle(5);
          stays(at, was);
        });

  /** Moves the page in the frame that draws the new rows, before they are. */
  const movesInTheFrame = (act: () => void) => {
    const real = globalThis.requestAnimationFrame;
    let done = false;
    globalThis.requestAnimationFrame = (call) =>
      real((time) => {
        if (!done) act();
        done = true;
        call(time);
      });
    return () => assert.ok(done, "a frame was asked for");
  };
  const wheelUp = () => input("wheel", { deltaY: -12 });
  const topsOf = (rows: string[]) => rows.map((row) => [row, topOf(row)]);
  const inView = () =>
    drawnRows.filter((row) => topOf(row) > -ROW && topOf(row) < view);
  // job012 is where they come back to, so these are all in view.
  const changes: [string, (count: number) => Move[]][] = [
    ["all above", (count) => [...run("job", 250), ...run("new", count, 500)]],
    [
      "one between two that show",
      (count) => [
        ...run("job", 250),
        ...run("new", count - 1, 500),
        move("between", -12.5),
      ],
    ],
    [
      "one gone from between them",
      (count) => [
        ...run("job", 250).filter(({ id }) => id !== "job014"),
        ...run("new", count, 500),
      ],
    ],
  ];
  for (const wide of [true, false])
    for (const count of [3, 35, 110, 160])
      for (const [shape, next] of changes)
        for (const order of ["nothing heard", "its scroll heard"] as const)
          it(`stays when the page has moved 12px and the wheel comes last, ${order}, ${count} newer, ${shape}, ${wide ? "beside" : "drawer"}`, async () => {
            const { at, from, finish } = await loading(count, {
              wide,
              next: next(count),
            });
            const ran = movesInTheFrame(() => {
              scroll = from - 12;
              if (order === "its scroll heard") heard();
            });
            scroll = from - 12;
            const rows = [...drawnRows];
            const still = topsOf(inView());
            scroll = from;
            await finish();
            ran();
            wheelUp();
            heard();
            await at.settle(5);
            stays(at, { rows, scroll: from - 12 });
            assert.deepEqual(topsOf(still.map(([row]) => String(row))), still);
          });

  for (const wide of [true, false])
    for (const [shape, next] of changes)
      it(`builds the new rows unseen before the frame that lets them in, ${shape}, ${wide ? "beside" : "drawer"}`, async () => {
        const count = 3;
        const { at, finish } = await loading(count, {
          wide,
          next: next(count),
        });
        const was = [...drawnRows];
        const rows = () =>
          elements(list(at).props.children).filter(({ type }) => type === "li");
        const keyOf = (each: unknown) => String((each as { key: string }).key);
        const keys: string[] = [];
        const ran = movesInTheFrame(() => {
          const unseen = rows().filter(({ props }) => props["data-unseen"]);
          const gone = shape.startsWith("one gone") ? 1 : 0;
          assert.ok(unseen.length >= count, "they are there already");
          assert.deepEqual(drawnRows, was, "and every row they had");
          assert.equal(list(at).props["data-old"], true);
          for (const { props } of unseen) {
            assert.equal(props["aria-hidden"], true);
            assert.equal(props["data-record"], undefined);
            assert.equal(one(props.children, "button").props.tabIndex, -1);
          }
          keys.push(...rows().map(keyOf));
          assert.equal(new Set(keys).size, keys.length, "each is there once");
          assert.ok(keys.length >= was.length + count - gone);
        });
        await finish();
        ran();
        const after = rows();
        assert.ok(after.every(({ props }) => !props["data-unseen"]));
        assert.equal(drawnRows.includes("new001:0"), shape === "all above");
        const left = after.map(keyOf);
        assert.deepEqual(
          keys.filter((each) => left.includes(each)),
          left.filter((each) => keys.includes(each)),
          "none of them changed places",
        );
      });

  it("waits for a frame that began after the new rows were built", async () => {
    const { at, from, finish } = await loading(3);
    const was = now();
    const real = globalThis.requestAnimationFrame;
    let frames = 0;
    globalThis.requestAnimationFrame = (call) =>
      real((time) => {
        frames += 1;
        // The wheel turned while they were built, and the next frame tells it.
        if (frames === 2) {
          wheelUp();
          scroll = from - 12;
          heard();
        }
        call(frames === 1 ? 0 : time);
      });
    await finish();
    assert.ok(frames >= 2);
    stays(at, { ...was, scroll: from - 12 });
  });

  it("has the browser ask before it scrolls, only while the rows are awaited", async () => {
    const asks = new Set<string>();
    const { addEventListener: add, removeEventListener: remove } = window;
    const blocks = (type: string, how: unknown) =>
      (how as { passive?: boolean } | undefined)?.passive === false &&
      /^(wheel|touch)/.test(type);
    window.addEventListener = ((type: string, call: never, how: never) => {
      if (blocks(type, how)) asks.add(type);
      add.call(window, type, call, how);
    }) as never;
    window.removeEventListener = ((type: string, call: never, how: never) => {
      if (blocks(type, how)) asks.delete(type);
      remove.call(window, type, call, how);
    }) as never;
    for (const scrolls of [false, true]) {
      const { at, finish } = await loading(3);
      assert.deepEqual([...asks].sort(), ["touchmove", "touchstart", "wheel"]);
      let refused = false;
      const preventDefault = () => {
        refused = true;
      };
      if (scrolls) {
        input("wheel", { deltaY: -12, preventDefault });
        await at.settle(3);
        assert.equal(asks.size, 0, "they have been heard");
      }
      await finish();
      assert.equal(asks.size, 0, "the return has ended");
      assert.equal(at.control.moves.differs, scrolls);
      assert.equal(refused, false, "the scroll is never stopped");
      unmountAll();
      pages = [];
    }
  });

  // At the draw a script's scroll and a wheel that is still to be told of are
  // the same: the page moved, and it was heard. So the rows stay for both.
  it("stays for a page that a script scrolled before the draw, and never goes to the top", async () => {
    for (const first of [true, false]) {
      const { at, finish } = await loading(110);
      const script = () => {
        scroll = 2000;
        heard();
      };
      if (first) script();
      const was = now();
      await finish();
      if (!first) script();
      await at.settle(5);
      assert.equal(scroll, 2000);
      if (first) stays(at, was);
      else assert.equal(drawnRows[0], "new001:0", "the new rows show");
      unmountAll();
      pages = [];
    }
  });

  it("does not take Tab for a scroll, though the page moves to show its stop", async () => {
    const { at, finish } = await loading(3);
    key("Tab");
    assert.ok(topOf("job030:0") > view, "it is out of view");
    showsStop(scroll + topOf("job030:0") + ROW - view, rowNode("job030:0"));
    const top = topOf("job030:0");
    await finish();
    assert.equal(drawnRows[0], "new001:0");
    assert.equal(at.control.moves.differs, false);
    assert.equal(topOf("job030:0"), top);
    assert.equal(focusName(), "job030:0");
  });

  describe("Tab to a job, whatever its height", () => {
    const AT = "job030:0";
    /** Makes that job `height` high, with its top `from` down the view. */
    const sized = (height: number) => {
      const row = rowNode(AT);
      row.getBoundingClientRect = () => {
        const y = HEAD + drawnRows.indexOf(row.key) * ROW - scroll + above;
        return { top: y, bottom: y + height };
      };
      return row;
    };
    /** What a browser does: a job out of view goes to the middle of it, one
     *  that shows in part has an edge put at the view's, or isn't moved. */
    const ways = (height: number) => ({
      middle: (view - height) / 2,
      "its top at the top": 0,
      "its foot at the foot": view - height,
    });
    const heights = { "taller than the view": VIEW + 60, "as tall": VIEW };
    const sides = { Tab: 200, "Shift+Tab": -1400 } as const;
    const places = ["middle", "its top at the top", "its foot at the foot"];
    const ready = async (height: number, from: number) => {
      const on = await loading(3);
      const row = sized(height);
      // The page is part way down by now, and Hum knows where.
      byBrowser(scroll + topOf(AT) - from);
      assert.equal(topOf(AT), from);
      return { ...on, row };
    };
    /** As the browser shows a stop, which is how Hum knows the page is there. */
    const byBrowser = (to: number) => {
      view += 1;
      scroll = to;
      input("resize");
      view -= 1;
      input("resize");
    };
    const tabTo = (row: Row, top: number, { first = false } = {}) => {
      key("Tab");
      const to = scroll + topOf(AT) - top;
      // WebKit gives focus first and then moves the page; the others after.
      if (first) row.focus();
      scroll = to;
      if (!first) row.focus();
      input("keyup", { key: "Tab" });
      heard();
    };
    const updates = (at: ReturnType<typeof open>) => {
      assert.equal(at.control.moves.differs, false);
      assert.equal(drawnRows[0], "new001:0");
    };

    it("Tab alone does not hold a taller-than-viewport job", async () => {
      const { at, finish } = await loading(3);
      const row = rowNode("job030:0");
      const top = topOf("job030:0");
      assert.ok(top > view);
      row.getBoundingClientRect = () => ({
        top: HEAD + drawnRows.indexOf(row.key) * ROW - scroll + above,
        bottom:
          HEAD + drawnRows.indexOf(row.key) * ROW - scroll + above + view + 60,
      });
      key("Tab");
      showsStop(scroll + top + 30, row);
      await finish();
      assert.equal(at.control.moves.differs, false);
      assert.equal(drawnRows[0], "new001:0");
    });

    for (const [name, height] of Object.entries(heights))
      for (const [way, from] of Object.entries(sides))
        for (const place of places)
          for (const first of [false, true])
            it(`updates after ${way} to a job ${name}, ${place}, ${first ? "focus first" : "moved first"}`, async () => {
              const { at, row, finish } = await ready(height, from);
              tabTo(row, ways(height)[place as "middle"], { first });
              assert.equal(focusName(), AT);
              await finish();
              updates(at);
            });
    for (const [way, from] of Object.entries({ Tab: 900, "Shift+Tab": -90 }))
      it(`updates after ${way} to a job that fits`, async () => {
        const { at, row, finish } = await ready(ROW, from);
        tabTo(row, (view - ROW) / 2);
        await finish();
        updates(at);
      });
    it("updates when a tall job already filled the view and nothing moved", async () => {
      const { at, row, finish } = await ready(VIEW + 60, -30);
      tabTo(row, -30);
      await finish();
      updates(at);
    });

    const all = { ...heights, "that fits": ROW };
    const moves: [string, () => void, number][] = [
      ["a wheel", wheelUp, -12],
      ["a finger", () => touch(300, 340), -40],
      ["a key", () => key("PageUp"), -300],
      ["the scrollbar", () => {}, -25],
    ];
    for (const [name, height] of Object.entries(all))
      for (const [what, act, by] of moves)
        for (const told of ["heard", "not heard"])
          for (const first of [false, true])
            it(`stays for ${what} after Tab to a job ${name}, ${told}, ${first ? "focus first" : "moved first"}`, async () => {
              const { at, row, finish } = await ready(height, 900);
              tabTo(row, (view - height) / 2, { first });
              if (told === "heard") act();
              scroll += by;
              if (told === "heard") heard();
              const was = now();
              await finish();
              stays(at, was);
            });
    for (const [name, height] of Object.entries(all))
      it(`stays for a scroll first, unheard, and Tab to a job ${name} after`, async () => {
        const { at, row, finish } = await ready(height, 900);
        scroll -= 40;
        tabTo(row, (view - height) / 2);
        const was = now();
        await finish();
        stays(at, was);
      });
    for (const [name, height] of Object.entries(all))
      it(`stays when the page moves away from the focused job, ${name}`, async () => {
        const { at, row, finish } = await ready(height, 900);
        key("Tab");
        row.focus();
        scroll -= 200;
        const was = now();
        await finish();
        stays(at, was);
      });
    for (const by of [-12, 12])
      it(`stays for ${by}px unheard once the tall job fills the view`, async () => {
        const { at, row, finish } = await ready(VIEW + 60, -30);
        tabTo(row, -30);
        scroll += by;
        const was = now();
        await finish();
        stays(at, was);
      });
    it("stays when a tall job that filled the view is scrolled to its top, unheard", async () => {
      // No browser moves one that fills the view, wherever the page ends up.
      const { at, row, finish } = await ready(VIEW + 60, -30);
      tabTo(row, -30);
      scroll -= 30;
      assert.equal(topOf(AT), 0);
      const was = now();
      await finish();
      stays(at, was);
    });
    it("stays when a tall job that showed in part is scrolled in later, unheard", async () => {
      // Firefox leaves it where it is, so its focus explains no move yet.
      const { at, row, finish } = await ready(VIEW + 60, view - 20);
      tabTo(row, view - 20);
      scroll += view - 32;
      const was = now();
      await finish();
      stays(at, was);
    });
    for (const off of [-12, 12])
      it(`stays when focus and ${off}px more are first seen together, for a tall job`, async () => {
        // WebKit gives focus first, so a scroll can come before Hum looks.
        const { at, row, finish } = await ready(VIEW + 60, 900);
        key("Tab");
        row.focus();
        scroll += topOf(AT) + 30 + off;
        const was = now();
        await finish();
        stays(at, was);
      });
  });

  describe("Focus once a known loss of access has cleared the jobs", () => {
    const lost: [string, Answer][] = [
      ["refused", refusal(403, "role_refused")],
      ["not found", refusal(404, "not_found")],
      ["signed out", refusal(401, "signed_out")],
    ];
    const moves: [string, (from: number) => void][] = [
      ["Tab", (from) => showsStop(from + 200, rowNode("job024:0"))],
      [
        "a scroll",
        (from) => {
          wheelUp();
          scroll = from - 12;
          heard();
        },
      ],
    ];
    const real = new Map(
      [nodes.page, nodes.jobs].map((node) => [
        node,
        node.getBoundingClientRect,
      ]),
    );
    afterEach(() => {
      for (const [node, rect] of real) node.getBoundingClientRect = rect;
    });
    /**
     * Where the two headings are once the jobs are cleared, from the top of
     * what shows. The figures beside them keep the page as long as they are,
     * so it can stay far down. Measured in Chromium.
     */
    const headings = (page: number, jobs: number) => {
      const y = scroll;
      under = Math.max(under, y + view);
      const at = (top: number, height: number) => () => ({
        top: top - (scroll - y),
        bottom: top + height - (scroll - y),
      });
      nodes.page.getBoundingClientRect = at(page, 32);
      nodes.jobs.getBoundingClientRect = at(jobs, 26);
      return y;
    };
    for (const [what, said] of lost)
      for (const [how, move] of moves) {
        it(`goes to the jobs' heading when only that shows, ${what}, after ${how}`, async () => {
          const { from, letIn } = await loading(3);
          move(from);
          const y = headings(-160, 13);
          instead = () => said;
          await letIn();
          assert.deepEqual(drawnRows, []);
          assert.equal(focusName(), "jobs heading");
          assert.equal(scroll, y, "the page stays where it is");
        });
        it(`goes to the page's heading when only that shows, ${what}, after ${how}`, async () => {
          const { from, letIn } = await loading(3);
          move(from);
          const y = headings(20, 900);
          instead = () => said;
          await letIn();
          assert.equal(focusName(), "page heading");
          assert.equal(scroll, y, "the page stays where it is");
        });
        // What shows is the window less the bar over it.
        for (const [size, tall, page, jobs] of [
          ["1440 by 800, 30 days", 748, -138, -17],
          ["1440 by 780, 30 days", 728, -158, -37],
          ["1440 by 600, 30 days", 570, -316, -195],
          ["1440 by 900, this year", 848, -299, -178],
        ] as const)
          for (const holds of [false, true])
            it(`brings the jobs' heading just into view at ${size}, ${what}, after ${how}${holds ? ", rows held" : ""}`, async () => {
              const { from, letIn } = await loading(3);
              if (holds) {
                wheelUp();
                scroll = from - 60;
                heard();
              }
              move(from);
              view = tall;
              const y = headings(page, jobs);
              instead = () => said;
              globalThis.requestAnimationFrame = () => 0;
              await letIn();
              assert.deepEqual(drawnRows, []);
              assert.equal(focusName(), "jobs heading");
              assert.equal(nodes.jobs.getBoundingClientRect().top, 5);
              assert.equal(scroll, y + jobs - 5, "by the least that shows it");
            });
        for (const [size, tall] of [
          ["200% zoom", 450],
          ["1024", 743],
          ["390", 743],
        ] as const)
          it(`stays on the jobs' heading in the drawer at ${size}, ${what}, after ${how}`, async () => {
            const { from, letIn } = await loading(3, { wide: false });
            move(from);
            view = tall;
            const y = headings(-400, 20);
            instead = () => said;
            await letIn();
            assert.equal(focusName(), "jobs heading");
            assert.equal(scroll, y);
          });
        it(`goes to the page's heading when the figures are ${what}, after ${how}`, async () => {
          const { from, letIn } = await loading(3);
          move(from);
          figuresSay = said;
          await letIn();
          assert.deepEqual(drawnRows, []);
          assert.equal(focusName(), "page heading");
        });
      }
    for (const [what, said] of lost) {
      for (const on of [
        "a figure",
        "Export CSV",
        "a filter",
        "the dates",
        "an end of the chart",
        "Back",
        "a menu",
        "a dialog",
        "something outside the report",
        "the sign-in form",
      ])
        it(`leaves focus on ${on}, and the page where it is, ${what}`, async () => {
          const { from, letIn } = await loading(3);
          wheelUp();
          scroll = from - 12;
          heard();
          named(on).focus();
          const y = headings(-299, -178);
          instead = () => said;
          await letIn();
          assert.deepEqual(drawnRows, []);
          assert.equal(focusName(), on);
          assert.equal(scroll, y);
        });
      it(`brings the heading into view for a scroll not heard of, ${what}`, async () => {
        const { from, letIn } = await loading(3, { row: "job024:0" });
        scroll = from - 300;
        const y = headings(-299, -178);
        instead = () => said;
        await letIn();
        assert.equal(focusName(), "jobs heading");
        assert.equal(scroll, y - 183);
      });
      it(`does so for Show more outside a return, ${what}`, async () => {
        work = run("job", 250);
        const at = open();
        await at.settle();
        await at.more();
        scroll = 2000;
        nodes.more.focus();
        const y = headings(-299, -178);
        instead = () => said;
        await at.more();
        assert.deepEqual(drawnRows, []);
        assert.equal(focusName(), "jobs heading");
        assert.equal(scroll, y - 183);
      });
      for (const first of ["jobs", "figures"])
        it(`never takes focus from what replaced the page, ${what}, the ${first} first`, async () => {
          const { at, from, letIn } = await loading(3);
          wheelUp();
          scroll = from - 12;
          heard();
          headings(-299, -178);
          let letGo = () => {};
          if (first === "jobs") instead = () => said;
          else figuresSay = said;
          await letIn();
          figuresHeld = new Promise((done) => {
            letGo = done;
          });
          at.control.reload();
          await at.settle();
          unmountAll();
          named("Email").focus();
          const y = scroll;
          figuresSay = said;
          letGo();
          for (let n = 0; n < 20; n++)
            await new Promise((done) => setImmediate(done));
          assert.equal(focusName(), "Email");
          assert.equal(scroll, y);
        });
    }
    it("moves nothing for a read that only failed", async () => {
      const { from, letIn } = await loading(3);
      wheelUp();
      scroll = from - 12;
      heard();
      const y = headings(-299, -178);
      instead = () => refusal(500, "server");
      await letIn();
      assert.ok(drawnRows.length > 0);
      assert.equal(focusName(), "job012:0");
      assert.equal(scroll, y);
    });
    it("does the same for someone who hasn't moved", async () => {
      for (const [, said] of lost) {
        const { letIn } = await loading(3);
        const y = headings(-60, 61);
        instead = () => said;
        await letIn();
        assert.equal(focusName(), "jobs heading");
        assert.equal(scroll, y);
        unmountAll();
        pages = [];
        instead = () => undefined;
      }
    });
  });

  it("keeps focus where it is when the drawer's own scrollbar is pressed", async () => {
    const { at } = await loading(3, { wide: false });
    const body = elements(at.drawer()).find(
      ({ props }) => props.className === "wkr-drawer-body",
    );
    /** Whether the press still gives focus to what is under it. */
    const gives = (scrolls: boolean, on: "itself" | "a row") => {
      let gives = true;
      const currentTarget = {
        clientHeight: 800,
        scrollHeight: scrolls ? 5000 : 800,
      };
      body?.props.onMouseDown?.({
        currentTarget,
        target: on === "itself" ? currentTarget : {},
        preventDefault: () => {
          gives = false;
        },
      });
      return gives;
    };
    assert.equal(gives(true, "itself"), false, "its scrollbar");
    assert.equal(gives(true, "a row"), true);
    assert.equal(gives(false, "itself"), true, "what is under a short list");
  });

  describe("A known loss of access counts, whatever else is being read", () => {
    interface Read {
      moves: boolean;
      start: number;
      /** Answers it with this. */
      say: (said: Answer) => void;
      /** Answers it as Hum would now. */
      ok: () => Promise<void>;
    }
    /** From here each read waits for its own answer, in any order. */
    const byHand = () => {
      const hum = globalThis.fetch;
      const asked: Read[] = [];
      globalThis.fetch = (input) =>
        new Promise((done) => {
          const url = new URL(String(input), "https://hum.invalid");
          const cursor = url.searchParams.get("cursor") ?? "v.0";
          asked.push({
            moves: url.pathname.endsWith("/moves"),
            start: Number(cursor.split(".")[1]),
            say: ({ status, body }) =>
              done(new Response(JSON.stringify(body), { status })),
            ok: async () => done(await hum(input)),
          });
        });
      return asked;
    };
    const lost: [string, Answer][] = [
      ["role_refused", refusal(403, "role_refused")],
      ["not_found", refusal(404, "not_found")],
      ["signed_out", refusal(401, "signed_out")],
    ];
    /** No frame comes, as in a hidden tab. */
    const noFrames = () => {
      globalThis.requestAnimationFrame = () => 0;
      globalThis.cancelAnimationFrame = () => {};
    };
    const taken = (asked: Read[], moves: boolean) => {
      const at = asked.findIndex((each) => each.moves === moves);
      const [read] = at < 0 ? [] : asked.splice(at, 1);
      assert.ok(read, `${moves ? "jobs" : "figures"} are being read`);
      return read;
    };
    const jobsRead = (asked: Read[]) => taken(asked, true);
    const figuresRead = (asked: Read[]) => taken(asked, false);
    /** The report with its jobs, and a read of each not answered yet. */
    const shown = async (wide = true, count = 250) => {
      beside = wide;
      work = run("job", count);
      const at = open();
      await at.settle();
      if (!wide) await at.openFigure();
      await at.more();
      return at;
    };
    /** Back from a job: both are asked for, and the figures wait. */
    const returning = async (wide: boolean, holds: boolean, row = 12) => {
      const at = await shown(wide);
      const key = `job${String(row).padStart(3, "0")}:0`;
      while (!drawnRows.includes(key)) await at.more();
      at.leave(key);
      // Rows that stay are read past only as far as nothing has changed.
      change([...work, ...run("new", 3, holds && row > 100 ? -120 : 500)]);
      const asked = byHand();
      at.land(-1);
      await at.settle();
      if (holds) {
        input("wheel", { deltaY: -60 });
        scroll -= 60;
        heard();
      }
      assert.ok(drawnRows.length > 0, "the rows from before show");
      return { at, asked };
    };
    const gone = (at: ReturnType<typeof open>, error: string) => {
      const left = at
        .jobs()
        .filter(({ props }) => props["data-record"] || props["data-unseen"]);
      assert.equal(left.length, 0, "no job is on the page");
      assert.equal(at.control.moves.list, null);
      assert.equal(at.control.recordPlace.current, null);
      assert.equal(at.control.keepsRows.current, false);
      assert.doesNotMatch(JSON.stringify(entries), /job\d/);
      assert.equal(at.signedOut, error === "signed_out" ? 1 : 0);
    };
    /** What a late answer may not touch. */
    const all = (at: ReturnType<typeof open>) => ({
      rows: [...drawnRows],
      list: at.control.moves.list?.rows.length,
      focus: focusName(),
      scroll,
      signedOut: at.signedOut,
      entries: copy(entries),
      may: at.control.may,
      keeps: at.control.keepsRows.current,
      place: at.control.recordPlace.current,
    });

    for (const [error, said] of lost)
      for (const wide of [true, false]) {
        const where = wide ? "beside" : "drawer";
        for (const holds of [false, true]) {
          const how = `${where}, rows ${holds ? "held" : "not held"}`;
          it(`${error} on the first page of a return, figures pending, ${how}`, async () => {
            const { at, asked } = await returning(wide, holds);
            noFrames();
            jobsRead(asked).say(said);
            await at.settle();
            assert.deepEqual(
              asked.map(({ moves }) => moves),
              [false],
              "the figures are still on their way",
            );
            gone(at, error);
            // Figures asked for before that bring no old row back.
            await figuresRead(asked).ok();
            await at.settle();
            gone(at, error);
          });
          it(`${error} on a later page of a return, figures pending, ${how}`, async () => {
            const { at, asked } = await returning(wide, holds, 150);
            await figuresRead(asked).ok();
            await at.settle();
            jobsRead(asked);
            await jobsRead(asked).ok();
            await at.settle();
            const late = jobsRead(asked);
            assert.equal(late.start, 100);
            at.control.reload();
            await at.settle();
            noFrames();
            late.say(said);
            await at.settle();
            gone(at, error);
          });
        }
        it(`${error} on Show more, figures pending, ${where}`, async () => {
          const at = await shown(wide);
          const asked = byHand();
          at.control.moves.more();
          at.control.reload();
          await at.settle();
          noFrames();
          jobsRead(asked).say(said);
          await at.settle();
          gone(at, error);
        });
        it(`${error} on a read of these jobs outside a return, figures pending, ${where}`, async () => {
          const at = await shown(wide);
          const asked = byHand();
          at.control.reload();
          await at.settle();
          await figuresRead(asked).ok();
          await at.settle();
          const late = jobsRead(asked);
          at.control.reload();
          await at.settle();
          late.say(said);
          await at.settle();
          gone(at, error);
        });
      }

    for (const [error, said] of lost) {
      it(`${error} on figures no longer waited for clears the jobs too`, async () => {
        const at = await shown();
        const asked = byHand();
        at.control.reload();
        await at.settle();
        const late = figuresRead(asked);
        at.control.reload();
        await at.settle();
        late.say(said);
        await at.settle();
        gone(at, error);
        // A later read that succeeds shows its own rows.
        await figuresRead(asked).ok();
        await at.settle();
        assert.deepEqual(drawnRows, [], "no row from before");
        await jobsRead(asked).ok();
        await at.settle();
        assert.ok(drawnRows.length > 0);
      });
      it(`${error} on the figures, and Show more answers after that`, async () => {
        const at = await shown();
        const asked = byHand();
        at.control.reload();
        await at.settle();
        at.control.moves.more();
        await at.settle();
        const jobs = jobsRead(asked);
        figuresRead(asked).say(said);
        await at.settle();
        gone(at, error);
        await jobs.ok();
        await at.settle();
        assert.equal(at.control.moves.list, null, "no row from before");
      });
      it(`${error} for other dates counts, as access is not by date`, async () => {
        const at = await shown();
        const asked = byHand();
        at.control.moves.more();
        await at.settle();
        at.control.show({ ...at.control.place, dates: "week" });
        await at.settle();
        jobsRead(asked).say(said);
        await at.settle();
        gone(at, error);
      });
      it(`${error} counts while a job is open, and the rows are gone on return`, async () => {
        const at = await shown();
        const asked = byHand();
        at.control.moves.more();
        at.leave("job012:0");
        await at.settle();
        jobsRead(asked).say(said);
        await at.settle();
        assert.equal(at.control.moves.list, null);
        assert.equal(at.signedOut, error === "signed_out" ? 1 : 0);
        at.land(-1);
        await at.settle();
        assert.deepEqual(drawnRows, []);
      });

      const people: [
        string,
        Parameters<ReturnType<typeof open>["asFor"]>[0],
      ][] = [
        ["another site", { siteId: "22222222-2222-4222-8222-222222222222" }],
        ["another reader", { accessKey: "b" }],
        ["an earlier role", { accessKey: "a:x" }],
      ];
      for (const [who, next] of people)
        for (const back of [false, true])
          it(`${error} from ${who} touches nothing${back ? ", the first one's again" : ""}`, async () => {
            const at = await shown();
            const asked = byHand();
            at.control.moves.more();
            at.control.reload();
            await at.settle();
            const late = asked.splice(0);
            assert.deepEqual(late.map(({ moves }) => moves).sort(), [
              false,
              true,
            ]);
            at.asFor(next);
            await at.settle();
            if (back) {
              at.asFor({ siteId: SITE, accessKey: "a" });
              await at.settle();
              asked.splice(0, asked.length - 1);
            }
            await figuresRead(asked).ok();
            await at.settle();
            for (const read of asked.splice(0)) await read.ok();
            await at.settle();
            assert.ok(drawnRows.length > 0);
            rowNode(drawnRows[3] ?? "").focus();
            entries[on] = {
              address: entries[on]?.address ?? "",
              state: { kept: 1 },
            };
            const was = all(at);
            for (const read of late) read.say(said);
            await at.settle();
            assert.deepEqual(all(at), was);
          });
      it(`${error} from before they signed in again touches nothing`, async () => {
        const at = await shown();
        const asked = byHand();
        at.control.moves.more();
        at.control.reload();
        await at.settle();
        unmountAll();
        const was = copy(entries);
        for (const read of asked) read.say(said);
        for (let n = 0; n < 10; n++)
          await new Promise((done) => setImmediate(done));
        assert.equal(at.signedOut, 0);
        assert.deepEqual(entries, was);
      });
      it(`${error} on a read older than one that succeeded touches nothing`, async () => {
        const { at, asked } = await returning(true, false);
        const [first, figures] = [jobsRead(asked), figuresRead(asked)];
        at.control.reload();
        await at.settle();
        await figuresRead(asked).ok();
        await at.settle();
        while (asked.length > 0) {
          await jobsRead(asked).ok();
          await at.settle();
        }
        assert.equal(drawnRows[0], "new001:0");
        const was = all(at);
        first.say(said);
        figures.say(said);
        await at.settle();
        assert.deepEqual(all(at), was);
      });
      it(`${error} on the figures, after Show more asked later has succeeded, is asked again`, async () => {
        const at = await shown();
        const asked = byHand();
        at.control.reload();
        await at.settle();
        at.control.moves.more();
        await at.settle();
        await jobsRead(asked).ok();
        await at.settle();
        const was = all(at);
        figuresRead(asked).say(said);
        await at.settle();
        assert.deepEqual(all(at), was);
        // What Hum says to that one is newer than both.
        figuresRead(asked).say(said);
        await at.settle();
        gone(at, error);
      });
    }

    /** Where both headings are once the jobs are cleared, and how tall. */
    const rects = new Map(
      [nodes.page, nodes.jobs].map((node) => [
        node,
        node.getBoundingClientRect,
      ]),
    );
    afterEach(() => {
      for (const [node, rect] of rects) node.getBoundingClientRect = rect;
    });
    const headingsAt = (page: number, jobs: number) => {
      const from = scroll;
      under = Math.max(under, from + view);
      for (const [node, top, tall] of [
        [nodes.page, page, 32],
        [nodes.jobs, jobs, 26],
      ] as const)
        node.getBoundingClientRect = () => ({
          top: top - (scroll - from),
          bottom: top + tall - (scroll - from),
        });
      return from;
    };
    const navigation = named("the app's menu");
    /** What had focus, and whether a refusal of the jobs takes it away. */
    const had: [string, (wide: boolean) => unknown, boolean][] = [
      ["nothing", () => BODY, false],
      ...ofTheReport.map((node): [string, () => unknown, boolean] => [
        node.name,
        () => node,
        false,
      ]),
      [navigation.name, () => navigation, false],
      ["the kind control", () => nodes.kinds, false],
      ["Close", (wide) => (wide ? null : nodes.close), false],
      ["a row", () => rowNode("job012:0"), true],
      ["Show more", () => nodes.more, true],
    ];
    for (const [error, said] of lost)
      for (const wide of [true, false])
        for (const holds of [false, true])
          for (const read of ["jobs", "figures"] as const)
            for (const [what, of, goes] of had) {
              const on = of(wide);
              if (on === null) continue;
              const inJobs = ofTheJobs.some((node) => node === on);
              // With the figures refused, the page's heading alone is left.
              // Signed out, its controls are there until sign-in shows.
              const taken =
                goes ||
                (read === "figures" &&
                  on !== BODY &&
                  on !== navigation &&
                  (inJobs || error !== "signed_out"));
              it(`${taken ? "recovers" : "leaves"} focus: ${what}, ${error} on the ${read}, ${wide ? "beside" : "drawer"}, rows ${holds ? "held" : "not held"}`, async () => {
                const { at, asked } = await returning(wide, holds);
                if (holds) {
                  await figuresRead(asked).ok();
                  await at.settle();
                  while (asked.some(({ moves }) => moves)) {
                    await jobsRead(asked).ok();
                    await at.settle();
                  }
                  assert.ok(at.control.keepsRows.current, "the rows are held");
                  at.control.reload();
                  await at.settle();
                  if (read === "jobs") {
                    await figuresRead(asked).ok();
                    await at.settle();
                  }
                }
                if (on === BODY) pressNothing();
                else focusOn(on);
                const from = headingsAt(-299, -178);
                (read === "jobs" ? jobsRead : figuresRead)(asked).say(said);
                await at.settle();
                assert.deepEqual(drawnRows, []);
                if (!taken) {
                  assert.equal(focus, on);
                  assert.equal(scroll, from, "the page stays");
                  return;
                }
                const to = read === "jobs" ? nodes.jobs : nodes.page;
                assert.equal(focus, to);
                assert.ok(to.ring, "it shows its ring");
                const { top, bottom } = to.getBoundingClientRect();
                if (read === "jobs") {
                  // Where nothing was pressed or scrolled it's the page's top.
                  assert.ok(top >= 5 && bottom <= view - 5, "all of it shows");
                }
              });
            }

    // With the browser's Find bar open the page isn't told when a match lets go
    // of what had focus.
    for (const [error, said] of lost)
      for (const wide of [true, false])
        for (const read of ["jobs", "figures"] as const)
          it(`leaves focus: on nothing since Find let go of a row, ${error} on the ${read}, ${wide ? "beside" : "drawer"}`, async () => {
            const { at, asked } = await returning(wide, false);
            rowNode("job012:0").focus();
            focus = BODY;
            const from = headingsAt(-299, -178);
            (read === "jobs" ? jobsRead : figuresRead)(asked).say(said);
            await at.settle();
            assert.deepEqual(drawnRows, []);
            assert.equal(focus, BODY);
            assert.equal(scroll, from, "the page stays");
          });

    it("tells a press of every change to the page and to its jobs", async () => {
      const { at } = await returning(true, false);
      const around = one(at.page(), "Changing");
      const jobs = at.jobs().find((each) => nameOf(each) === "PartChanging");
      assert.ok(jobs);
      assert.equal(around.props.of, jobs.props.of);
    });
    describe("The drawer goes because the window got wider", () => {
      const { querySelector, querySelectorAll } = reportNode;
      const realFrame = globalThis.requestAnimationFrame;
      afterEach(() => {
        Object.assign(reportNode, { querySelector, querySelectorAll });
        globalThis.requestAnimationFrame = realFrame;
      });
      /** The drawer and all in it leave the page, and focus with them. */
      const resize = async (
        at: ReturnType<typeof open>,
        wide: boolean,
        had: unknown,
      ) => {
        beside = wide;
        drawnRows = [];
        nodes.close.isConnected = !wide;
        const reads = Object.getOwnPropertyDescriptor(
          nodes.close,
          "isConnected",
        );
        // The page says so itself as it draws, for all that the jobs hold.
        Object.defineProperty(nodes.close, "isConnected", {
          configurable: true,
          get: () => !wide,
          set() {},
        });
        if (focus === had && !Object(had).isConnected) focus = BODY;
        at.asFor({});
        at.page();
        Object.defineProperty(nodes.close, "isConnected", reads ?? {});
      };
      const opened = async (frames?: (() => void)[]) => {
        const back = await returning(false, false);
        if (frames)
          globalThis.requestAnimationFrame = (call) =>
            frames.push(() => call(performance.now()));
        assert.ok(back.at.control.drawer);
        return back;
      };
      for (const [what, had] of [
        ["a job", () => rowNode("job012:0")],
        ["Close", () => nodes.close],
      ] as const) {
        it(`goes to the figure that opened it, from ${what}`, async () => {
          const { at } = await opened();
          focusOn(had());
          const from = scroll;
          await resize(at, true, had());
          assert.equal(focusName(), "figure");
          assert.equal(scroll, from, "the page stays");
          assert.equal(at.control.drawer, false);
          // Narrower again, the drawer stays closed and focus where it is.
          await resize(at, false, null);
          assert.equal(focusName(), "figure");
          assert.equal(at.control.drawer, false);
        });
        it(`goes to the title over the figures with that one gone, from ${what}`, async () => {
          const { at } = await opened();
          const title = named("the answer");
          reportNode.querySelectorAll = () => [];
          reportNode.querySelector = () => title;
          focusOn(had());
          await resize(at, true, had());
          assert.equal(focus, title);
          assert.ok(title.ring);
          await resize(at, false, null);
          assert.equal(focus, title);
        });
        it(`goes to the page's heading with no other, from ${what}`, async () => {
          const { at } = await opened();
          reportNode.querySelectorAll = () => [];
          focusOn(had());
          await resize(at, true, had());
          assert.equal(focus, nodes.page);
        });
      }
      it("leaves focus that was let go of", async () => {
        const { at } = await opened();
        focusOn(nodes.close);
        pressNothing();
        // The window gets wider some time after the press.
        await at.settle();
        await resize(at, true, null);
        assert.equal(at.control.drawer, false);
        assert.equal(focus, BODY);
      });
      for (const [what, before] of [
        ["Enter on the figure", figure],
        ["a press that gives no focus", BODY],
      ] as const) {
        /** Behind the drawer nothing keeps focus, and it has yet to take it. */
        const opening = async () => {
          beside = false;
          work = run("job", 30);
          const at = open();
          await at.settle();
          focusOn(before);
          await at.openFigure();
          assert.ok(at.control.drawer);
          focus = BODY;
          window.dispatchEvent(new Event("focusout"));
          await at.settle();
          return at;
        };
        it(`goes to the figure before the drawer has taken it, by ${what}`, async () => {
          const at = await opening();
          const from = scroll;
          await resize(at, true, null);
          assert.equal(at.control.drawer, false);
          assert.equal(focusName(), "figure");
          assert.equal(scroll, from, "the page stays");
        });
        it(`leaves it once they press something else, by ${what}`, async () => {
          const at = await opening();
          pressNothing();
          await at.settle();
          await resize(at, true, null);
          assert.equal(at.control.drawer, false);
          assert.equal(focus, BODY);
        });
      }
      const boxed = figure.getBoundingClientRect;
      afterEach(() => {
        figure.getBoundingClientRect = boxed;
      });
      /** Where the figure is on the page, and how far it has to go to show. */
      for (const [where, top, by] of [
        ["in view", 300, 0],
        ["with its ring at the edge", 5, 0],
        ["with only its ring cut off", 3, -2],
        ["half hidden over the view", -15, -20],
        ["far over the view", -700, -705],
        ["half hidden under it", VIEW - 15, 20],
        ["far under it", VIEW + 500, 535],
      ] as const)
        it(`shows the figure by the least, ${where}`, async () => {
          const { at } = await opened();
          [scroll, under] = [1000, 5000];
          const from = 1000 + top;
          figure.getBoundingClientRect = () => ({
            top: from - scroll,
            bottom: from - scroll + 30,
          });
          focusOn(rowNode("job012:0"));
          await resize(at, true, rowNode("job012:0"));
          for (const call of [...laidOut]) call();
          assert.equal(focusName(), "figure");
          assert.equal(scroll, 1000 + by);
          // Someone who scrolls it away after that keeps their place.
          scroll = 0;
          for (const call of [...laidOut]) call();
          assert.equal(scroll, 0);
        });
      it("shows the figure when the drawer gives focus back a frame later", async () => {
        const { at } = await opened();
        [scroll, under] = [1000, 5000];
        figure.getBoundingClientRect = () => ({
          top: VIEW + 1500 - scroll,
          bottom: VIEW + 1530 - scroll,
        });
        focusOn(nodes.close);
        pressNothing();
        await at.settle();
        await resize(at, true, null);
        assert.equal(focus, BODY);
        for (const call of [...laidOut]) call();
        assert.equal(scroll, 1000, "nothing to show yet");
        focusOn(figure);
        await at.settle();
        assert.equal(scroll, 1535);
      });
      it("shows a figure that something at the foot lies over", async () => {
        const { at } = await opened();
        [scroll, under, foot] = [1000, 5000, 60];
        figure.getBoundingClientRect = () => ({
          top: VIEW + 950 - scroll,
          bottom: VIEW + 980 - scroll,
        });
        focusOn(nodes.close);
        await resize(at, true, nodes.close);
        for (const call of [...laidOut]) call();
        assert.equal(scroll, 1045);
      });
      it("leaves focus that is elsewhere", async () => {
        const { at } = await opened();
        const menu = named("the app's menu");
        focusOn(menu);
        await resize(at, true, null);
        assert.equal(at.control.drawer, false);
        assert.equal(focus, menu);
      });
      for (const [error, said] of lost)
        for (const first of ["refusal", "window", "neither"] as const)
          it(`settles with ${error} on the figures, ${first} first`, async () => {
            const { at, asked } = await opened();
            focusOn(rowNode("job012:0"));
            if (first === "window") {
              await resize(at, true, rowNode("job012:0"));
              assert.equal(focusName(), "figure");
              figuresRead(asked).say(said);
              await at.settle();
            } else {
              figuresRead(asked).say(said);
              if (first === "refusal") await at.settle();
              // Otherwise the page hears of both before it draws again.
              else for (let n = 0; n < 5; n++) await Promise.resolve();
              await resize(at, true, rowNode("job012:0"));
              await at.settle();
            }
            assert.equal(focus, nodes.page);
          });
      it("moves no page behind it in a frame that comes late", async () => {
        const frames: (() => void)[] = [];
        const { at } = await opened(frames);
        let moved = 0;
        at.control.restore.current = () => {
          moved += 1;
        };
        focusOn(nodes.close);
        await resize(at, true, nodes.close);
        assert.equal(at.control.restore.current, null);
        for (const frame of frames.splice(0)) frame();
        assert.equal(moved, 0);
        assert.equal(focusName(), "figure");
      });
    });

    /** What they did since they came back, what has focus, and if it goes. */
    const since: [string, () => void, () => unknown, boolean][] = [
      ["nothing", () => {}, () => rowNode("job012:0"), true],
      [
        "a scroll",
        () => {
          input("wheel", { deltaY: -60 });
          scroll -= 60;
          heard();
        },
        () => rowNode("job012:0"),
        true,
      ],
      [
        "Tab",
        () => rowNode("job013:0").focus(),
        () => rowNode("job013:0"),
        true,
      ],
      [
        "a press on a control of theirs",
        () => {
          window.dispatchEvent(new Event("pointerdown"));
          nodes.kinds.focus();
          window.dispatchEvent(new Event("pointerup"));
        },
        () => nodes.kinds,
        false,
      ],
      ["Close", () => nodes.close.focus(), () => nodes.close, false],
      [
        "something beside the jobs",
        () => navigation.focus(),
        () => navigation,
        false,
      ],
      ["a press on nothing", pressNothing, () => BODY, false],
      [
        "focus let go without a press",
        () => {
          focus = BODY;
          window.dispatchEvent(new Event("focusout"));
        },
        () => BODY,
        false,
      ],
      [
        "a scroll, then a press on nothing",
        () => {
          input("wheel", { deltaY: -60 });
          scroll -= 60;
          heard();
          pressNothing();
        },
        () => BODY,
        false,
      ],
    ];
    const views: [string, number, number][] = [
      ["both headings whole", 20, 141],
      ["only the jobs' whole", -60, 61],
      ["only Work whole", 300, 830],
      ["neither whole", -299, -178],
    ];
    let turn = 0;
    for (const [error, said] of lost)
      for (const wide of [true, false])
        for (const read of ["jobs", "figures"] as const)
          for (const retry of [
            null,
            refusal(409, "figures_changed"),
            refusal(409, "records_changed"),
            refusal(500, "server"),
          ])
            for (const [what, act, of, row] of since) {
              if (wide && what === "Close") continue;
              turn += 1;
              // Each comes up with each of the rest over the whole of these.
              const [view, page, jobs] = views[
                (turn + (turn >> 2)) % views.length
              ] as (typeof views)[number];
              const paused = turn % 3 === 0;
              const first = retry
                ? `${(retry.body as { error: string }).error}, then `
                : "";
              it(`settles focus once: after ${what}, ${first}${error} on the ${read}, ${view}, ${wide ? "beside" : "drawer"}${paused ? ", no frames" : ""}`, async () => {
                const { at, asked } = await returning(wide, false);
                act();
                /** The read that counts: an older one is let go. */
                const newest = (moves: boolean) => {
                  const last = asked.findLastIndex(
                    (each) => each.moves === moves,
                  );
                  assert.ok(last >= 0);
                  return asked.splice(0).splice(last, 1)[0] as Read;
                };
                const figuresIn = async () => {
                  await newest(false).ok();
                  await at.settle();
                };
                if (retry) {
                  await figuresIn();
                  newest(true).say(retry);
                  await at.settle();
                  if (retry.status === 500) {
                    at.control.moves.retry();
                    if (read === "figures") at.control.reload();
                    await at.settle();
                  }
                  if (read === "jobs" && retry.status === 409)
                    await figuresIn();
                  assert.equal(focus, of(), "still there before the refusal");
                }
                if (paused) noFrames();
                const from = headingsAt(page, jobs);
                under = Math.max(under, from + view.length + 900);
                shifts = [];
                newest(read === "jobs").say(said);
                await at.settle();
                assert.deepEqual(drawnRows, []);
                const taken =
                  row ||
                  (read === "figures" &&
                    (of() === nodes.kinds || of() === nodes.close));
                const moved = scroll - from;
                if (!taken) {
                  assert.deepEqual(shifts, [], "the refusal took no focus");
                  assert.equal(focus, of());
                } else if (read === "figures") {
                  assert.equal(focus, nodes.page);
                  assert.ok(shifts.length <= 2);
                } else {
                  const whole =
                    view.startsWith("both") || view.includes("jobs'");
                  const toPage = wide && view === "only Work whole";
                  assert.equal(focus, toPage ? nodes.page : nodes.jobs);
                  if (whole || toPage) assert.deepEqual(shifts, ["focus"]);
                  else assert.deepEqual(shifts, ["focus", "scroll"]);
                  if (view === "neither whole") assert.equal(moved, -183);
                }
                // Nor does anything that is read after it.
                const end = [focus, scroll];
                shifts = [];
                for (let n = 0; n < 6 && asked.length > 0; n++) {
                  for (const each of asked.splice(0)) await each.ok();
                  await at.settle();
                }
                assert.deepEqual(shifts, [], "a later read moves nothing");
                assert.deepEqual([focus, scroll], end);
              });
            }

    /**
     * Back into a drawer that was open, on a page of its own. What is behind
     * it scrolls by itself, and its frame waits until the test runs it.
     */
    const overPage = async () => {
      const { at, asked } = await returning(false, false);
      const frames: (() => void)[] = [];
      globalThis.requestAnimationFrame = (call) =>
        frames.push(() => call(performance.now()));
      globalThis.cancelAnimationFrame = (id) => {
        frames[id - 1] = () => {};
      };
      const behind = {
        y: 0,
        /** Each time it moved. */
        moves: 0,
        room: 2000,
        opener: true,
        parentElement: null,
        clientHeight: 800,
        get scrollHeight() {
          return 800 + behind.room;
        },
        get scrollTop() {
          return behind.y;
        },
        scrollBy({ top }: { top: number }) {
          const to = Math.max(0, Math.min(behind.room, behind.y + top));
          if (to !== behind.y) behind.moves += 1;
          behind.y = to;
        },
        querySelector: () => null,
        querySelectorAll: () => (behind.opener ? [opener] : []),
      };
      // It was at 90 on screen, so the page goes back to 500.
      const opener = Object.assign(named("the opener"), {
        getClientRects: () => [1],
        getBoundingClientRect: () => ({
          top: 590 - behind.y,
          bottom: 620 - behind.y,
        }),
      });
      const styleOf = globalThis.getComputedStyle;
      globalThis.getComputedStyle = ((el: Element) => ({
        ...styleOf(el),
        overflowY: (el as unknown) === behind ? "auto" : "visible",
      })) as never;
      const props = () => ({
        report: at.control,
        timeZone: "America/Chicago",
        choices: { asset: [], location: [], priority: [], assignee: [] },
        onFilterOpen() {},
        onBack() {},
      });
      const fresh = mount(WorkReportPage as never, props(), ({ type }) =>
        type === "h1" ? nodes.page : type === "main" ? behind : null,
      );
      fresh.tree();
      assert.equal(frames.length, 1, "its frame is waiting");
      assert.equal(behind.y, 0);
      const run = () => {
        for (const frame of frames.splice(0)) frame();
      };
      const close = () => {
        const drawer = elements(fresh.tree()).find(
          (each) => nameOf(each) === "Drawer",
        );
        assert.ok(drawer, "the drawer is on the page");
        drawer.props.onOpenChange(false);
      };
      /** Closing it ends with the page at its place and focus on the opener. */
      const closes = (jumps: number) => {
        const { moves } = behind;
        close();
        run();
        assert.equal(behind.y, 500);
        assert.equal(behind.moves, moves + jumps);
        assert.equal(focus, opener);
      };
      return { at, asked, behind, run, close, closes, fresh, props, opener };
    };
    for (const [error, said] of lost)
      for (const frame of ["before", "after"] as const)
        for (const [what, act, of] of [
          ["focus on a row", () => {}, () => nodes.jobs],
          ["nothing in focus", pressNothing, () => BODY],
          ["focus on Close", () => nodes.close.focus(), () => nodes.close],
        ] as const)
          it(`puts the page behind the drawer back once: ${error}, its frame ${frame}, ${what}`, async () => {
            const { at, asked, behind, run, closes } = await overPage();
            act();
            const from = headingsAt(20, 30);
            if (frame === "before") run();
            jobsRead(asked).say(said);
            await at.settle();
            assert.deepEqual(drawnRows, []);
            const settled = [behind.y, behind.moves, focus, scroll];
            assert.deepEqual(settled, [500, 1, of(), from]);
            run();
            assert.deepEqual(
              [behind.y, behind.moves, focus, scroll],
              settled,
              "nothing moves after the refusal",
            );
            closes(0);
          });

    for (const frame of ["early", "late"] as const)
      it(`puts the page behind the drawer back as ever when Back succeeds, its frame ${frame}`, async () => {
        const { at, asked, behind, run, closes } = await overPage();
        if (frame === "early") run();
        for (let n = 0; n < 6 && asked.length > 0; n++) {
          for (const each of asked.splice(0)) await each.ok();
          await at.settle();
        }
        const was = [focus, scroll];
        if (frame === "late") {
          assert.equal(behind.y, 0);
          run();
        }
        assert.deepEqual([behind.y, behind.moves], [500, 1]);
        assert.deepEqual([focus, scroll], was);
        assert.equal(focus, rowNode("job012:0"));
        closes(0);
      });

    it("gets as near as a page not yet at its height can, and closing the drawer does the rest", async () => {
      const { at, asked, behind, run, closes } = await overPage();
      behind.room = 200;
      jobsRead(asked).say(refusal(403, "role_refused"));
      await at.settle();
      assert.deepEqual([behind.y, behind.moves], [200, 1]);
      behind.room = 2000;
      run();
      assert.deepEqual([behind.y, behind.moves], [200, 1]);
      closes(1);
    });

    type Over = Awaited<ReturnType<typeof overPage>>;
    const ends: [string, (over: Over) => Promise<void> | void][] = [
      ["the page has gone", ({ at }) => at.land(1)],
      ["it is for another site", ({ at }) => at.asFor({ siteId: "other" })],
      ["it is for another reader", ({ at }) => at.asFor({ accessKey: "b" })],
      [
        "a newer Back comes, by the job",
        ({ at }) => {
          at.land(1);
          at.land(-1);
        },
      ],
      ["a newer Back comes, straight to it", ({ at }) => at.land(0)],
      [
        "the figures are refused",
        ({ at, asked, behind, fresh, props }) => {
          figuresRead(asked).say(refusal(403, "role_refused"));
          return at.settle().then(() => {
            behind.opener = false;
            fresh.update(props());
            fresh.tree();
          });
        },
      ],
      [
        "the figures are refused, and the page still shows them",
        ({ at, asked }) => {
          figuresRead(asked).say(refusal(401, "signed_out"));
          return at.settle();
        },
      ],
    ];
    for (const [when, end] of ends)
      it(`leaves the page behind the drawer alone once ${when}`, async () => {
        const over = await overPage();
        await end(over);
        await over.at.settle();
        const was = [focus, scroll];
        over.run();
        assert.deepEqual([over.behind.y, over.behind.moves], [0, 0]);
        assert.deepEqual([focus, scroll], was);
      });

    it("leaves the page behind to the drawer's own way out once it is closed", async () => {
      const { at, behind, run, close, opener } = await overPage();
      close();
      await at.settle();
      run();
      assert.deepEqual([behind.y, behind.moves], [500, 1]);
      assert.equal(focus, opener);
    });

    for (const [error, said] of lost)
      it(`keeps the page still when the drawer's Back frame runs after a jobs refusal (${error})`, async () => {
        const { at, asked } = await returning(false, true);
        const frames: FrameRequestCallback[] = [];
        globalThis.requestAnimationFrame = (cb) => frames.push(cb);
        const fresh = mount(
          WorkReportPage as never,
          {
            report: at.control,
            timeZone: "America/Chicago",
            choices: { asset: [], location: [], priority: [], assignee: [] },
            onFilterOpen() {},
            onBack() {},
          },
          ({ type }) =>
            type === "h1"
              ? nodes.page
              : type === "main"
                ? {
                    ...reportNode,
                    querySelectorAll: () => [
                      {
                        ...figure,
                        getBoundingClientRect: () => ({
                          top: 140,
                          bottom: 170,
                        }),
                      },
                    ],
                  }
                : null,
        );
        fresh.tree();
        assert.ok(frames.length);
        assert.ok(at.control.opener.current);
        pressNothing();
        jobsRead(asked).say(said);
        await at.settle();
        assert.deepEqual(drawnRows, []);
        assert.equal(focus, BODY);
        const from = scroll;
        under = from + view + 500;
        for (const cb of frames.splice(0)) cb(performance.now());
        assert.equal(scroll, from);
      });

    for (const error of [refusal(403, "role_refused"), refusal(500, "server")])
      it(`leaves someone who pressed nothing after Show more there, ${error.status}`, async () => {
        const at = await shown();
        const asked = byHand();
        nodes.more.focus();
        at.control.moves.more();
        await at.settle();
        pressNothing();
        const from = headingsAt(-299, -178);
        jobsRead(asked).say(error);
        await at.settle();
        assert.equal(focus, BODY);
        assert.equal(scroll, from);
      });

    for (const [what, of] of [
      ["nothing", () => BODY],
      ["a row", () => rowNode("job012:0")],
    ] as const)
      for (const wide of [true, false])
        it(`clears a list drawn unseen and not in yet, with focus on ${what}, ${wide ? "beside" : "drawer"}`, async () => {
          const { at, asked } = await returning(wide, false);
          noFrames();
          await figuresRead(asked).ok();
          await at.settle();
          while (asked.some(({ moves }) => moves)) {
            await jobsRead(asked).ok();
            await at.settle();
          }
          assert.ok(at.control.moves.busy, "it waits for a frame");
          if (of() === BODY) pressNothing();
          else focusOn(of());
          at.control.reload();
          await at.settle();
          const from = headingsAt(-299, -178);
          figuresRead(asked).say(refusal(403, "role_refused"));
          await at.settle();
          gone(at, "role_refused");
          assert.equal(focus, of() === BODY ? BODY : nodes.page);
          if (of() === BODY) assert.equal(scroll, from);
        });

    // All of a heading and its ring has to show. Each is where its top is.
    for (const [what, page, jobs, to, by] of [
      ["both show whole", 20, 141, "jobs", 0],
      ["the jobs' is cut off at the top", -126, -5, "jobs", -10],
      ["the jobs' ring is cut off at the top", -118, 3, "jobs", -2],
      ["the jobs' is cut off at the foot", 700, 830, "jobs", 861 - VIEW],
      ["the jobs' is cut off at the foot, Work shows", 300, 830, "page", 0],
      ["the jobs' ring is cut off at the foot", 300, VIEW - 29, "page", 0],
      ["Work is cut off as well", -4, -20, "jobs", -25],
    ] as const)
      it(`goes to ${to === "page" ? "Work" : "the jobs' heading"} by ${by}px when ${what}`, async () => {
        const { at, asked } = await returning(true, true);
        rowNode("job012:0").focus();
        const at700 = page === 700;
        const from = headingsAt(at700 ? -900 : page, jobs);
        under = Math.max(under, from + view + 100);
        jobsRead(asked).say(refusal(403, "role_refused"));
        await at.settle();
        assert.equal(focus, nodes[to]);
        assert.equal(scroll - from, by);
      });

    it("Export CSV keeps focus while the figures are read, and saves nothing", async () => {
      const real = URL.createObjectURL;
      const { createElement } = document;
      let saved = 0;
      URL.createObjectURL = () => {
        saved += 1;
        return "blob:x";
      };
      URL.revokeObjectURL ??= () => {};
      Object.assign(document, {
        createElement: () => ({ click() {}, remove() {} }),
      });
      Object.assign(BODY, { append() {} });
      try {
        const at = await shown();
        const button = () => {
          const found = at
            .page()
            .find(
              ({ type, props }) =>
                type === "button" &&
                JSON.stringify(props.children ?? "").includes("Export CSV"),
            );
          assert.ok(found, "Export CSV is on the page");
          assert.equal(found.props.disabled, undefined, "it keeps focus");
          return found.props;
        };
        const waits = (why: string) => {
          const { onClick, className, ...rest } = button();
          assert.equal(rest["aria-disabled"], true, why);
          assert.match(className, / is-locked$/, why);
          const was = saved;
          onClick();
          assert.equal(saved, was, why);
        };
        assert.equal(button()["aria-disabled"], undefined);
        assert.doesNotMatch(button().className, /is-locked/);
        button().onClick();
        assert.equal(saved, 1, "settled figures are saved");
        const asked = byHand();
        at.control.reload();
        await at.settle();
        waits("the figures are being read again");
        await figuresRead(asked).ok();
        await at.settle();
        button().onClick();
        assert.equal(saved, 2);
        at.control.reload();
        await at.settle();
        figuresRead(asked).say(refusal(403, "role_refused"));
        const { onClick } = button();
        await at.settle();
        // With access gone it has nothing to save, whoever holds its press.
        onClick();
        assert.equal(saved, 2);
        if (at.control.may) waits("access has gone");
      } finally {
        URL.createObjectURL = real;
        Object.assign(document, { createElement });
      }
    });

    for (const said of [
      refusal(409, "records_changed"),
      refusal(409, "figures_changed"),
      refusal(500, "server"),
    ])
      it(`a late ${(said.body as { error: string }).error} is still let go`, async () => {
        const { at, asked } = await returning(true, false);
        const was = all(at);
        jobsRead(asked).say(said);
        await at.settle();
        assert.deepEqual(all(at), was);
        assert.equal(at.control.moves.notice, null);
      });
  });

  describe("A known loss of access waits for no frame", () => {
    /** As in a hidden tab: a frame is asked for, and none comes. */
    const pausedFrames = () => {
      const real = globalThis.requestAnimationFrame;
      const queue: ((at: number) => void)[] = [];
      globalThis.requestAnimationFrame = (call) => queue.push(call);
      globalThis.cancelAnimationFrame = () => {};
      return {
        queue,
        async run() {
          globalThis.requestAnimationFrame = real;
          for (const call of queue.splice(0)) call(performance.now());
        },
      };
    };
    /** Every job on the page, those not shown yet included. */
    const pressable = (at: ReturnType<typeof open>) =>
      at
        .jobs()
        .filter(({ props }) => props["data-record"] || props["data-unseen"])
        .length;
    const none = (at: ReturnType<typeof open>, when: string) => {
      assert.equal(pressable(at), 0, `no job is on the page ${when}`);
      assert.deepEqual(drawnRows, [], when);
    };
    const endsFor = async (
      at: ReturnType<typeof open>,
      frames: ReturnType<typeof pausedFrames>,
    ) => {
      none(at, "with no frame");
      await frames.run();
      await at.settle();
      none(at, "once the frames have run");
    };
    const lost: [string, Answer][] = [
      ["refused", refusal(403, "role_refused")],
      ["not found", refusal(404, "not_found")],
      ["signed out", refusal(401, "signed_out")],
    ];
    const begin = async (
      holds: boolean,
      row = "job012:0",
      count = 3,
      from = 500,
    ) => {
      const next = [...run("job", 250), ...run("new", count, from)];
      const on = await loading(count, { row, next });
      if (holds) {
        input("wheel", { deltaY: -60 });
        scroll = on.from - 60;
        heard();
      }
      assert.ok(pressable(on.at) > 0);
      return { ...on, frames: pausedFrames() };
    };
    /** The jobs have been read, and wait for a frame. */
    const waiting = async (holds: boolean) => {
      const on = await begin(holds);
      await on.letIn();
      assert.ok(pages.length > 0);
      assert.equal(on.frames.queue.length, 1, "a frame is waited for");
      assert.equal(drawnRows[0], "job001:0");
      return on;
    };
    for (const holds of [false, true]) {
      const how = holds ? "rows held" : "rows not held";
      for (const [what, said] of lost) {
        it(`the jobs are ${what} on the first page, ${how}`, async () => {
          const { at, frames, letIn } = await begin(holds);
          instead = () => said;
          await letIn();
          assert.equal(at.signedOut, what === "signed out" ? 1 : 0);
          await endsFor(at, frames);
        });
        it(`the jobs are ${what} on a later page, ${how}`, async () => {
          const { at, frames, letIn } = holds
            ? await begin(holds, "job150:0", 3, -120)
            : await begin(holds, "job100:0", 110);
          // Hum reads it all once more after a refusal, and is refused again.
          let refuses = false;
          instead = (_, start) => {
            refuses ||= start > 0;
            return refuses ? said : undefined;
          };
          await letIn();
          assert.ok(pages.includes(100), "a later page was asked for");
          await endsFor(at, frames);
        });
        it(`the figures are ${what} while the jobs wait for a frame, ${how}`, async () => {
          const { at, frames } = await waiting(holds);
          figuresSay = said;
          at.control.reload();
          await at.settle();
          assert.equal(at.signedOut, what === "signed out" ? 1 : 0);
          await endsFor(at, frames);
        });
      }
      const people: [
        string,
        Parameters<Awaited<ReturnType<typeof waiting>>["at"]["asFor"]>[0],
      ][] = [
        ["another site", { siteId: "22222222-2222-4222-8222-222222222222" }],
        ["another reader", { accessKey: "b" }],
        ["a role that may not read", { accessKey: "a:x", may: false }],
      ];
      for (const [who, next] of people)
        it(`${who} while the jobs wait for a frame, ${how}`, async () => {
          const { at, frames } = await waiting(holds);
          // Their own figures come, and their jobs are still on their way.
          held = new Promise(() => {});
          at.asFor(next);
          none(at, "the first time it is drawn for them");
          await at.settle();
          await endsFor(at, frames);
        });
    }

    it("a job that is only missing still opens by what Hum says then", async () => {
      const { at, frames, letIn } = await loading(3, {
        next: run("job", 250).filter(({ id }) => id !== "job014"),
      }).then((on) => ({ ...on, frames: pausedFrames() }));
      await letIn();
      assert.equal(frames.queue.length, 1);
      assert.ok(drawnRows.includes("job014:0"), "it may still be there");
      openedJobs = [];
      at.press("job014:0");
      assert.deepEqual(openedJobs, ["job014"]);
      // The page it opens asks about that job again, and says what it is told.
      const asked: string[] = [];
      let orders: ReturnType<typeof useWorkOrders> | undefined;
      const page = mount(() => {
        orders = useWorkOrders({
          api: {
            list: () => new Promise(() => {}),
            detail: async (id: string) => {
              asked.push(id);
              return { ok: false, error: { error: "not_found" } };
            },
          } as never,
          siteId: SITE,
          online: true,
          active: true,
          refreshProjection: false,
          watchQueue: false,
        });
        return null;
      }, {});
      page.tree();
      await orders?.loadDetail("job014");
      page.tree();
      assert.deepEqual(asked, ["job014"]);
      const shown = orders?.details.job014;
      assert.ok(shown?.kind === "failed", "it opens to the refusal");
      assert.equal(shown.failure.error, "not_found");
      assert.equal(frames.queue.length, 1, "and still no frame has run");
    });
  });

  const others: [string, () => void][] = [
    ["a finger moving across", () => touch(90, 90)],
    ["a sideways wheel", () => input("wheel", { deltaY: 0, deltaX: 90 })],
    ["a pinch", () => input("wheel", { deltaY: -90, ctrlKey: true })],
    ["another key", () => key("a")],
    [
      "a scrollbar that was let go",
      () => {
        input("pointerdown", {}, document.scrollingElement);
        input("pointermove", { buttons: 0 });
        heard();
      },
    ],
    [
      "an arrow key in a field of its own",
      () =>
        input(
          "keydown",
          { key: "ArrowUp" },
          { closest: () => ({}), parentElement: null },
        ),
    ],
  ];
  for (const [name, act] of others)
    it(`is an untouched return after ${name}`, async () => {
      const { at, top, finish } = await loading(3);
      act();
      await finish();
      assert.equal(at.control.moves.differs, false);
      assert.equal(drawnRows[0], "new001:0");
      assert.equal(topOf("job012:0"), top);
      assert.equal(focusName(), "job012:0");
    });

  it("is an untouched return after a wheel up at the top already", async () => {
    const { at, finish } = await loading(3, {
      row: "job001:0",
      next: [...run("job", 250), move("between", -90.5)],
    });
    assert.equal(scroll, 0);
    input("wheel", { deltaY: -90 });
    await finish();
    assert.equal(at.control.moves.differs, false);
    assert.ok(drawnRows.includes("between:0"));
    assert.equal(topOf("job001:0"), HEAD);
  });

  for (const row of ["job010:0", "job100:0", "job210:0"])
    for (const count of [3, 110])
      it(`updates by itself when nobody scrolls, at ${row}, ${count} newer`, async () => {
        work = run("job", 250);
        const at = open();
        await at.settle();
        await at.more();
        await at.more();
        await at.more();
        at.leave(row);
        const top = topOf(row);
        change([...work, ...run("new", count, 500)]);
        await at.back();
        for (let n = 0; n < 5; n++) heard();
        await at.settle();
        assert.equal(drawnRows[0], "new001:0");
        assert.equal(topOf(row), top);
        neverLeft(row);
        assert.equal(said(at), 0);
      });

  for (const wide of [true, false])
    for (const count of [3, 35, 110, 160])
      for (const [shape, next] of changes)
        it(`${shape === "all above" ? "updates" : "holds"} by itself, untouched, ${count} newer, ${shape}, ${wide ? "beside" : "drawer"}`, async () => {
          const { at, finish } = await loading(count, {
            wide,
            next: next(count),
          });
          const was = now();
          const still = topsOf(inView());
          await finish();
          heard();
          await at.settle(5);
          if (shape === "all above") {
            assert.equal(drawnRows[0], "new001:0");
            assert.equal(at.control.moves.differs, false);
          } else stays(at, was);
          assert.deepEqual(topsOf(inView()), still);
          assert.equal(focusName(), "job012:0");
        });

  describe("Jobs that show keep their place (#1786)", () => {
    // job012 is at 300 in a window 844 high, so a part of job006 and of
    // job021 shows, and all that is between them.
    const FIRST = 6;
    const LAST = 21;
    const base = () => run("job", 250);
    const less = (...ids: string[]) =>
      base().filter(({ id }) => !ids.includes(id));
    const taller = (id: string) =>
      base().map((each) => (each.id === id ? { ...each, lines: 2 } : each));
    /** The job goes, and comes back `to` minutes from the start. */
    const put = (id: string, to: number) => [...less(id), move(id, to)];
    const above = (...more: Move[]) => [...more, ...run("new", 3, 500)];
    const cases: [string, "holds" | "updates", () => Move[]][] = [
      ["a job added between two", "holds", () => [...base(), move("x", -12.5)]],
      ["a job gone from between", "holds", () => less("job014")],
      ["the first that shows gone", "holds", () => less(named(FIRST))],
      ["the last that shows gone", "holds", () => less(named(LAST))],
      ["two that show in another order", "holds", () => put("job014", -14.5)],
      ["one that shows moved far down", "holds", () => put("job014", -60.5)],
      ["one from far down put between", "holds", () => put("job060", -13.5)],
      ["a job that shows made taller", "holds", () => taller("job014")],
      ["the opened job made taller", "holds", () => taller("job012")],
      ["the opened job gone", "holds", () => less("job012")],
      [
        "a job added out of view, directly above the first that shows",
        "updates",
        () => [...base(), move("x", -FIRST + 1.5)],
      ],
      [
        "a job added out of view, directly below the last that shows",
        "updates",
        () => [...base(), move("x", -LAST + 0.5)],
      ],
      ["jobs added above", "updates", () => above(...base())],
      ["a job gone from above", "updates", () => less("job003")],
      ["a job above made taller", "updates", () => taller("job003")],
      ["a job added below", "updates", () => [...base(), move("x", -60.5)]],
      ["a job gone from below", "updates", () => less("job060")],
      ["a job below made taller", "updates", () => taller("job060")],
      [
        "changes above and below",
        "updates",
        () => above(...less("job003", "job060"), move("x", -70.5)),
      ],
    ];
    const named = (n: number) => `job${String(n).padStart(3, "0")}`;
    const place = () => inView().map((row) => [row, topOf(row), heightOf(row)]);
    for (const wide of [true, false])
      for (const count of [0, 3, 110])
        for (const [what, does, next] of cases)
          it(`${does}: ${what}, ${count} newer, ${wide ? "beside" : "drawer"}`, async () => {
            const { at, finish } = await loading(3, {
              wide,
              next: [...next(), ...run("top", count, 900)],
            });
            const was = now();
            const still = place();
            assert.deepEqual(
              [still[0]?.[0], still.at(-1)?.[0]],
              [`${named(FIRST)}:0`, `${named(LAST)}:0`],
            );
            await finish();
            heard();
            await at.settle(5);
            assert.deepEqual(place(), still);
            assert.equal(focusName(), "job012:0");
            neverLeft("job012:0");
            if (does === "holds") stays(at, was);
            else {
              assert.equal(at.control.moves.differs, false);
              assert.equal(said(at), 0);
              if (count) assert.equal(drawnRows[0], "top001:0");
            }
          });

    // The counts are over the kinds and the rows, and under or beside the rest.
    const stops: [string, () => unknown, boolean][] = [
      ["Close", () => nodes.close, true],
      ["All dates", () => nodes.allDates, true],
      ["the jobs' heading", () => nodes.jobs, true],
      ["something outside the jobs", () => elsewhere, true],
      ["the kind control", () => nodes.kinds, false],
      ["a row", () => rowNode("job003:0"), false],
      ["Show more", () => nodes.more, false],
      ["nothing", () => BODY, false],
    ];
    for (const wide of [true, false])
      for (const [what, lines] of [
        ["wrap", [1, 2]],
        ["unwrap", [2, 1]],
        ["change and keep their lines", [1, 1]],
      ] as const)
        for (const [where, y] of [
          ["at the top", 0],
          ["scrolled a little", 15],
          // As the page is on return, with no scroll since.
          ["past the header", null],
        ] as const)
          for (const [anchor, of, over] of stops) {
            // That far up, `Show more` is out of view.
            if (anchor === "Show more" && y !== null) continue;
            const wraps = lines[0] !== lines[1];
            // Above the counts it can't be kept still with the jobs as well,
            // and at the top, or to go up past it, there is nothing to scroll.
            const holds =
              wraps && (y === 0 || (y === 15 && (over || what === "unwrap")));
            it(`${holds ? "holds" : "updates"} when the counts ${what}, ${where}, on ${anchor}, ${wide ? "beside" : "drawer"}`, async () => {
              linesOf = (counts) => (/250/.test(counts) ? lines[0] : lines[1]);
              const { at, finish } = await loading(1, {
                wide,
                next: [...base(), move("x", -60.5)],
              });
              const on = of() as { focus: () => void };
              if (of() === BODY) {
                if (y !== null) showsStop(y, nodes.close);
                pressNothing();
              } else if (y !== null) showsStop(y, on);
              else on.focus();
              const still = place();
              assert.ok(still.length > 0);
              const from = scroll;
              await finish();
              assert.deepEqual(place(), still);
              assert.equal(focus, on);
              assert.equal(at.control.moves.differs, holds);
              if (holds) assert.equal(scroll, from);
            });
          }

    // The drawer, opened from a figure, has one short count.
    for (const [what, from, to] of [
      ["wrap", 7, 77777],
      ["unwrap", 77777, 7],
      ["change and keep their lines", 7, 8],
    ] as const)
      for (const how of ["at the top", "on Close", "on a row", "held"]) {
        const wraps = what !== "change and keep their lines";
        const holds = wraps && how !== "on a row";
        it(`${holds ? "holds" : "updates"} when only the counts ${what}, ${how}`, async () => {
          linesOf = (counts) => (/77,777/.test(counts) ? 2 : 1);
          before = from;
          const { at, finish } = await loading(1, { next: base() });
          assert.equal(countLines.now, from === 77777 ? 2 : 1);
          if (how === "at the top") showsStop(0, nodes.close);
          if (how === "on Close") showsStop(15, nodes.close);
          if (how === "held") {
            input("wheel", { deltaY: -60 });
            scroll -= 60;
            heard();
          }
          const still = place();
          before = to;
          await finish();
          assert.deepEqual(place(), still);
          assert.equal(at.control.moves.differs, holds);
          assert.equal(said(at), holds ? 1 : 0);
        });
      }

    it("lets a job that shows say something else at the same size", async () => {
      const { at, finish } = await loading(3, {
        next: base().map((each) =>
          each.id === "job014" ? { ...each, kind: "finished" as const } : each,
        ),
      });
      const still = place();
      await finish();
      assert.equal(at.control.moves.differs, false);
      assert.match(JSON.stringify(list(at)), /finished/i);
      assert.deepEqual(place(), still);
    });

    // Row 100 is the last drawn, over `Show more`, at the very end of the page.
    for (const [what, gone, does] of [
      ["a job from above and all that were to come", 50, "holds"],
      ["only those that were to come", 0, "updates"],
    ] as const)
      it(`${does} at the end of the page when what goes is ${what}`, async () => {
        under = 487;
        Object.assign(nodes.more, { offsetHeight: gone ? 44 : 0 });
        try {
          const { at, finish } = await loading(0, {
            row: "job100:0",
            next: run("job", 100).filter(({ id }) => id !== `job0${gone}`),
          });
          const still = place();
          await finish();
          assert.deepEqual(place(), still);
          assert.equal(at.control.moves.differs, does === "holds");
        } finally {
          Object.assign(nodes.more, { offsetHeight: undefined });
        }
      });

    it("updates at the last row drawn, and draws no further", async () => {
      const { at, finish } = await loading(3, { row: "job100:0" });
      const still = place();
      await finish();
      assert.deepEqual(place(), still);
      assert.equal(at.control.moves.differs, false);
      assert.equal(drawnRows.at(-1), "job100:0");
      assert.equal(drawnRows.length, 103);
      await at.more();
      assert.equal(drawnRows.length, 200);
      assert.deepEqual(place().slice(0, still.length), still);
    });

    for (const gone of [false, true])
      it(`${gone ? "holds, as the opened job has gone," : "updates"} with no job in view`, async () => {
        view = 110;
        const { at, finish } = await loading(3, {
          next: gone ? less("job012") : above(...less("job001", "job030")),
        });
        // The browser takes them there to show what has focus.
        scroll = 0;
        nodes.close.focus();
        await finish();
        assert.equal(scroll, 0);
        assert.equal(at.control.moves.differs, gone);
        assert.equal(drawnRows[0], gone ? "job001:0" : "new001:0");
      });

    for (const [shows, height] of [
      [1, 814],
      [0, 813],
    ] as const)
      it(`counts ${shows}px of a job as ${shows ? "shown" : "not shown"}`, async () => {
        view = height;
        const { at, finish } = await loading(3, { next: less("job021") });
        assert.equal(topOf("job021:0"), height - shows);
        await finish();
        assert.equal(at.control.moves.differs, shows === 1);
      });

    it("is not a press on what an answer put there, for the whole page", async () => {
      // No `Event` a test makes is the browser's own, as these have to be.
      const heard: [string, (event: unknown) => void][] = [];
      const { addEventListener } = window;
      window.addEventListener = ((
        ...given: Parameters<typeof window.addEventListener>
      ) => {
        heard.push([given[0], given[1] as (event: unknown) => void]);
        addEventListener.apply(window, given);
      }) as typeof addEventListener;
      const at = open();
      await at.settle();
      window.addEventListener = addEventListener;
      const tell = (type: string, target: unknown) => {
        const event = {
          ...{ isTrusted: true, timeStamp: performance.now() },
          ...{ pointerId: 1, detail: 1, button: 0, width: 1, height: 1 },
          ...{ type, target, dropped: false },
          preventDefault: () => {
            event.dropped = true;
          },
          stopImmediatePropagation: () => {},
        };
        for (const [of, listener] of heard) if (of === type) listener(event);
        return event;
      };
      const control = (name: string) => ({
        name,
        closest: (what: string) =>
          what === "[data-of]" ? null : control.of.get(name),
        matches: () => false,
      });
      control.of = new Map<string, object>();
      for (const name of ["Finished", "Returned"])
        control.of.set(name, control(name));
      const press = (from: string, to: string) => {
        tell("pointerdown", control.of.get(from));
        tell("pointerup", control.of.get(to));
        return !tell("click", control.of.get(to)).dropped;
      };
      assert.equal(press("Finished", "Returned"), false);
      assert.equal(press("Finished", "Finished"), true);
    });

    describe("a press that began before the bar showed", () => {
      const refreshed = () => pages.length > 0;
      const pressOn = (at: ReturnType<typeof open>, detail = 1) => {
        const button = at
          .jobs()
          .filter(({ props }) => props.className === "wkr-changed")
          .flatMap(elements)
          .find(({ type }) => type === "button");
        assert.ok(button);
        let kept = false;
        Object.assign(nodes.refresh, {
          contains: (on: unknown) => on === nodes.refresh,
        });
        button.props.onMouseDown({
          currentTarget: nodes.refresh,
          preventDefault: () => {
            kept = true;
          },
        });
        button.props.onClick({ detail, currentTarget: nodes.refresh });
        return kept;
      };
      const held = async (before: () => void) => {
        const { at, finish } = await loading(3, { next: less("job014") });
        before();
        await finish();
        assert.equal(at.control.moves.differs, true);
        pages = [];
        return at;
      };
      it("is not for Refresh list, on a job", async () => {
        const at = await held(() =>
          input("pointerdown", {}, rowNode("job012:0")),
        );
        assert.equal(pressOn(at), true, "nor does it take focus");
        await at.settle();
        assert.equal(refreshed(), false);
        assert.equal(focusName(), "job012:0");
        // The next one is.
        input("pointerdown", {}, nodes.refresh);
        assert.equal(pressOn(at), false);
        await at.settle();
        assert.equal(refreshed(), true);
      });
      it("is not for it when the browser tells of it only afterwards", async () => {
        const at = await held(() => {});
        const down = new Event("pointerdown");
        Object.defineProperties(down, {
          target: { value: nodes.refresh },
          timeStamp: { value: -1 },
        });
        window.dispatchEvent(down);
        pressOn(at);
        await at.settle();
        assert.equal(refreshed(), false);
      });
      for (const detail of [0, 1])
        it(`leaves a press with no pointer alone, ${detail}`, async () => {
          const at = await held(() => {
            if (detail === 0) input("pointerdown", {}, rowNode("job012:0"));
          });
          pressOn(at, detail);
          await at.settle();
          assert.equal(refreshed(), true);
        });
    });

    // Both ends of a short list show.
    for (const [what, more] of [
      ["before the first", move("x", 5)],
      ["after the last", move("x", -50)],
    ] as const)
      for (const wide of [true, false])
        it(`holds when a job would show ${what}, ${wide ? "beside" : "drawer"}`, async () => {
          beside = wide;
          work = run("job", 6);
          const at = open();
          await at.settle();
          if (!wide) await at.openFigure();
          at.leave("job003:0");
          const was = now();
          const still = place();
          change([...work, more]);
          await at.back();
          stays(at, was);
          assert.deepEqual(place(), still);
        });
  });

  // What would move is measured in a browser (`would-move-1786.test.ts` has the
  // comparison). Here the page is told what it found.
  describe("An update nobody asked for (#1786)", () => {
    const shownBar = (at: ReturnType<typeof open>) =>
      at
        .page()
        .filter(
          ({ type, props }) => type === "div" && props.className === "wkr-held",
        );
    for (const wide of [true, false])
      describe(wide ? "beside" : "in the drawer", () => {
        it("is held with its jobs when its figures would move", async () => {
          const { at, finish } = await loading(3, { wide });
          const was = now();
          const { read } = at.control;
          let asked = 0;
          at.control.mayShow.current = () => {
            asked += 1;
            return false;
          };
          await finish();
          assert.equal(asked, 1);
          assert.equal(at.control.held, true);
          assert.equal(at.control.read, read, "the figures stay");
          stays(at, was);
          // The list's own bar is the only one.
          assert.equal(shownBar(at).length, 0);
          assert.equal(focusName(), "job012:0");
          assert.deepEqual(pages, [0], "no list is read for figures not shown");

          await pressRefresh(at);
          await at.settle();
          assert.equal(asked, 1, "their own press comes in");
          assert.equal(at.control.held, false);
          assert.notEqual(at.control.read, read);
          assert.equal(at.control.moves.differs, false);
          assert.equal(drawnRows[0], "new001:0");
          assert.equal(focusName(), "jobs heading");
        });

        it("comes in by itself when nothing would move", async () => {
          const { at, finish } = await loading(3, { wide });
          const { read } = at.control;
          at.control.mayShow.current = () => true;
          await finish();
          assert.equal(at.control.held, false);
          assert.notEqual(at.control.read, read);
          assert.equal(at.control.moves.differs, false);
          assert.equal(drawnRows[0], "new001:0");
        });

        it("lets safe figures in over jobs that are held", async () => {
          const { at, finish } = await loading(3, {
            wide,
            next: run("job", 250).filter(({ id }) => id !== "job014"),
          });
          const was = now();
          const { read } = at.control;
          at.control.mayShow.current = () => true;
          await finish();
          assert.equal(at.control.held, false);
          assert.notEqual(at.control.read, read);
          stays(at, was);
        });

        for (const [what, choose] of [
          [
            "a kind",
            (at: ReturnType<typeof open>) =>
              at.control.show({ ...at.control.place, kind: "new" }),
          ],
          [
            "the same choice",
            (at: ReturnType<typeof open>) => at.control.show(at.control.place),
          ],
          [
            "dates",
            (at: ReturnType<typeof open>) =>
              at.control.chooseDates({ from: "2026-12-10", to: "2026-12-29" }),
          ],
        ] as const)
          it(`comes in once they choose ${what}`, async () => {
            const { at, finish } = await loading(3, { wide });
            const { read } = at.control;
            at.control.mayShow.current = () => false;
            await finish();
            assert.equal(at.control.held, true);
            choose(at);
            await at.settle();
            assert.equal(at.control.held, false);
            assert.notEqual(at.control.read, read);
            assert.equal(at.control.moves.differs, false);
          });

        it("goes at once when they may no longer see it", async () => {
          const { at, finish } = await loading(3, { wide });
          at.control.mayShow.current = () => false;
          await finish();
          assert.equal(at.control.held, true);
          refused = true;
          at.go(false);
          at.go(true);
          await at.settle();
          assert.equal(at.control.read, null);
          assert.equal(at.control.held, false);
          assert.deepEqual(drawnRows, []);
        });
      });

    it("says so at the foot of the report where no jobs show", async () => {
      beside = false;
      work = run("job", 20);
      const at = open();
      await at.settle();
      const { read } = at.control;
      at.control.mayShow.current = () => false;
      at.go(false);
      at.go(true);
      await at.settle();
      assert.equal(at.control.held, true);
      assert.equal(at.control.read, read);
      const [bar, ...more] = shownBar(at);
      assert.ok(bar);
      assert.equal(more.length, 0);
      const button = one(bar, "button");
      assert.match(JSON.stringify(bar.props.children), /This list has changed/);
      button.props.onClick();
      assert.equal(focusName(), "page heading");
      await at.settle();
      assert.equal(at.control.held, false);
      assert.notEqual(at.control.read, read);
      assert.equal(shownBar(at).length, 0);
      assert.equal(focusName(), "page heading");
    });

    /** Back from another screen, with nothing pressed there. */
    const again = (at: ReturnType<typeof open>) => {
      const { place } = at.control;
      at.go(false);
      at.control.arrive(place);
      at.go(true);
    };

    for (const which of ["the jobs", "both"] as const)
      it(`brings in ${which} kept back with the report's Try again, and not before it works`, async () => {
        const { at, finish } = await loading(3, { wide: true });
        at.control.mayShow.current = () => which === "the jobs";
        if (which === "the jobs") at.control.mayLetIn.current = () => false;
        await finish();
        assert.equal(at.control.held, which === "both");
        assert.equal(at.control.moves.differs, true);
        const was = [...drawnRows];
        for (let n = 1; n <= 3; n++) {
          figuresSay = refusal(500, "server");
          at.control.tryAgain();
          await at.settle();
          assert.equal(at.control.failures, n, "each failure is said");
          assert.equal(at.control.moves.differs, true, "and says so");
          assert.deepEqual(drawnRows, was);
        }
        figuresSay = null;
        at.control.tryAgain();
        await at.settle();
        assert.equal(at.control.failed, null);
        assert.equal(at.control.held, false);
        assert.equal(at.control.moves.differs, false);
        assert.equal(drawnRows[0], "new001:0");
      });

    it("keeps the words for no jobs while newer figures are held", async () => {
      work = [];
      const at = open();
      await at.settle();
      const none = () =>
        at
          .jobs()
          .filter(({ props }) => props.className === "wkr-none")
          .map(({ props }) => props.children);
      const was = none();
      assert.equal(was.length, 1);
      at.control.mayShow.current = () => false;
      again(at);
      await at.settle();
      assert.equal(at.control.held, true);
      assert.deepEqual(none(), was);
    });

    it("says each failure of the report, with figures there and with none", async () => {
      work = run("job", 20);
      figuresSay = refusal(500, "server");
      const at = open();
      const said = () =>
        at
          .page()
          .filter(
            ({ type, props }) =>
              type === "p" &&
              JSON.stringify(props.children)?.includes("This report didn"),
          )
          .map((each) => (each as { key?: unknown }).key);
      await at.settle();
      assert.equal(at.control.failures, 1);
      at.control.tryAgain();
      await at.settle();
      assert.equal(at.control.failures, 2);
      figuresSay = null;
      at.control.tryAgain();
      await at.settle();
      assert.ok(at.control.read);
      figuresSay = refusal(500, "server");
      at.control.reload();
      await at.settle();
      const first = said();
      at.control.tryAgain();
      await at.settle();
      assert.equal(first.length, 1);
      assert.equal(said().length, 1);
      assert.notDeepEqual(said(), first, "its words are put there again");
    });

    /** Whether figures may come in, and how often that is asked. */
    const judged = (at: ReturnType<typeof open>, may = false) => {
      const asked = { times: 0 };
      at.control.mayShow.current = () => {
        asked.times += 1;
        return may;
      };
      return asked;
    };
    /** Each `Refresh list` on the page and in what lies over it. */
    const refreshes = (at: ReturnType<typeof open>) => [
      ...shownBar(at),
      ...at
        .jobs()
        .filter(
          ({ type, props }) =>
            type === "button" &&
            [props.children].flat().includes("Refresh list"),
        ),
    ];
    const DATES = { from: "2026-12-10", to: "2026-12-29" };
    const unavailable = () => refusal(500, "server");

    it("holds moving figures beside a Jobs list that never loaded", async () => {
      work = run("job", 20);
      instead = unavailable;
      const at = open();
      await at.settle();
      const { read, place } = at.control;
      assert.ok(read);
      assert.equal(at.control.moves.list, null);
      assert.equal(at.control.moves.notice, "failed");
      at.go(false);
      at.control.arrive(place);
      at.go(true);
      let checked = 0;
      at.control.mayShow.current = () => {
        checked += 1;
        return false;
      };
      await at.settle();
      assert.deepEqual(
        {
          own: at.control.own.current,
          checked,
          held: at.control.held,
          figuresStayed: at.control.read === read,
          reportBars: shownBar(at).length,
        },
        {
          own: false,
          checked: 1,
          held: true,
          figuresStayed: true,
          reportBars: 1,
        },
      );
    });

    it("checks Hum's second read after dates they chose", async () => {
      work = run("job", 20);
      const at = open();
      await at.settle();
      const oldWhere = at.control.moves.list?.where;
      assert.ok(oldWhere);
      const requested = pages.length;
      instead = (n) =>
        n === requested + 1 ? refusal(409, "figures_changed") : undefined;
      const previousFigures = figures;
      let checked = 0;
      at.control.mayShow.current = () => {
        checked += 1;
        return false;
      };
      at.control.chooseDates({ from: "2026-12-10", to: "2026-12-29" });
      await at.settle();
      assert.notEqual(at.control.where, oldWhere);
      assert.equal(
        figures - previousFigures,
        2,
        "manual and automatic figure requests",
      );
      assert.deepEqual(
        {
          checked,
          held: at.control.held,
          jobsRequests: pages.length - requested,
        },
        { checked: 1, held: true, jobsRequests: 1 },
      );
      // The dates they chose are on screen, and the older jobs are marked old.
      assert.deepEqual(at.control.place.dates, DATES);
      assert.equal(at.control.settled, true);
      assert.equal(list(at).props["data-old"], true);
      assert.equal(shownBar(at).length, 1);
    });

    it("checks figures on Back after the jobs for chosen dates failed", async () => {
      work = run("job", 20);
      const at = open();
      await at.settle();
      const oldWhere = at.control.moves.list?.where;
      assert.ok(oldWhere);
      instead = unavailable;
      at.control.chooseDates({ from: "2026-12-10", to: "2026-12-29" });
      await at.settle();
      assert.equal(at.control.moves.notice, "failed");
      assert.equal(at.control.moves.list?.where, oldWhere);
      assert.notEqual(at.control.where, oldWhere);
      const { read, place } = at.control;
      const ownAfterFailure = at.control.own.current;
      at.go(false);
      at.control.arrive(place);
      at.go(true);
      let checked = 0;
      at.control.mayShow.current = () => {
        checked += 1;
        return false;
      };
      await at.settle();
      assert.deepEqual(
        {
          ownAfterFailure,
          ownAfterBack: at.control.own.current,
          checked,
          held: at.control.held,
          figuresStayed: at.control.read === read,
        },
        {
          ownAfterFailure: false,
          ownAfterBack: false,
          checked: 1,
          held: true,
          figuresStayed: true,
        },
      );
    });

    for (const wide of [true, false])
      describe(
        wide ? "with no such list beside" : "with none in the drawer",
        () => {
          /** Newer figures are held, and the jobs for what is chosen failed. */
          const without = async (older: boolean) => {
            beside = wide;
            work = run("job", 20);
            if (!older) instead = unavailable;
            const at = open();
            await at.settle();
            if (!wide) await at.openFigure();
            if (older) {
              instead = unavailable;
              at.control.chooseDates(DATES);
              await at.settle();
            }
            if (wide) again(at);
            else {
              // Still in the drawer, as after a lost connection.
              at.go(false);
              at.go(true);
            }
            const asked = judged(at);
            await at.settle();
            assert.equal(asked.times, 1);
            assert.equal(at.control.held, true);
            assert.equal(at.control.moves.notice, "failed");
            return at;
          };

          for (const older of [false, true]) {
            const which = older ? "one for older dates" : "none";
            it(`has one Refresh list, which brings in both, over ${which}`, async () => {
              const at = await without(older);
              const { read } = at.control;
              const [bar, ...more] = refreshes(at);
              assert.ok(bar);
              assert.equal(more.length, 0);
              // The page behind the drawer can't be reached.
              assert.equal(shownBar(at).length, wide ? 1 : 0);
              instead = () => undefined;
              const button = wide ? one(bar, "button") : bar;
              button.props.onClick({ detail: 0 });
              assert.equal(focusName(), "jobs heading");
              assert.equal(refreshes(at).length, 0, "it goes as it is pressed");
              await at.settle();
              assert.equal(at.control.held, false);
              assert.notEqual(at.control.read, read);
              assert.equal(at.control.moves.current, true);
              assert.equal(at.control.moves.list?.where, at.control.where);
              assert.equal(refreshes(at).length, 0);
            });

            it(`gives Try again the jobs of the figures on screen, over ${which}`, async () => {
              const at = await without(older);
              const { read } = at.control;
              instead = () => undefined;
              const asked = pages.length;
              at.tryAgain();
              await at.settle();
              assert.equal(pages.length, asked + 1);
              assert.equal(at.control.moves.notice, null);
              assert.equal(at.control.moves.current, true);
              assert.equal(at.control.read, read, "the figures are still held");
              assert.equal(at.control.held, true);
              assert.equal(refreshes(at).length, 1);
            });

            it(`says the work changed when Try again finds that, once, over ${which}`, async () => {
              const at = await without(older);
              const { read } = at.control;
              const [asked, reads] = [pages.length, figures];
              instead = () => refusal(409, "figures_changed");
              at.tryAgain();
              await at.settle();
              assert.equal(pages.length, asked + 1, "no more are asked for");
              assert.equal(figures, reads, "nor the figures again");
              assert.equal(at.control.moves.notice, "changed");
              assert.equal(at.control.read, read);
              assert.equal(shownBar(at).length, 0);
              assert.equal(refreshes(at).length, 1);
              assert.equal(focusName(), "jobs heading");
            });

            it(`lets Try again fail again and be pressed again, over ${which}`, async () => {
              const at = await without(older);
              for (let n = 1; n < 3; n++) {
                const asked = pages.length;
                const { failures } = at.control.moves;
                at.tryAgain();
                await at.settle();
                assert.equal(pages.length, asked + 1);
                assert.equal(at.control.moves.failures, failures + 1);
                assert.equal(at.control.moves.notice, "failed");
                assert.equal(refreshes(at).length, 1);
              }
            });
          }

          it("clears at once when they may no longer see it", async () => {
            const at = await without(true);
            refused = true;
            at.control.reload();
            await at.settle();
            assert.equal(at.control.read, null);
            assert.equal(at.control.held, false);
            assert.equal(at.control.moves.list, null);
            assert.equal(at.control.waits, false);
          });
        },
      );

    it("lets in figures that move nothing, whatever the jobs are", async () => {
      work = run("job", 20);
      instead = unavailable;
      const at = open();
      await at.settle();
      const { read } = at.control;
      again(at);
      const asked = judged(at, true);
      await at.settle();
      assert.equal(asked.times, 1);
      assert.equal(at.control.held, false);
      assert.notEqual(at.control.read, read);
      assert.equal(refreshes(at).length, 0);
    });

    for (const how of ["Refresh list", "Try again"])
      it(`keeps back jobs that would push out older ones, until ${how}`, async () => {
        work = run("job", 20);
        const at = open();
        await at.settle();
        const oldWhere = at.control.moves.list?.where;
        instead = unavailable;
        at.control.chooseDates(DATES);
        await at.settle();
        again(at);
        judged(at, true);
        instead = () => undefined;
        work = run("other", 20, 50);
        await at.settle();
        assert.equal(at.control.held, false, "the figures move nothing");
        assert.equal(at.control.moves.kept, true);
        assert.equal(at.control.moves.list?.where, oldWhere);
        assert.equal(list(at).props["data-old"], true);
        assert.equal(at.control.moves.notice, "failed", "nothing else changes");
        const [bar, ...more] = refreshes(at);
        assert.ok(bar);
        assert.equal(more.length, 0);
        if (how === "Try again") at.tryAgain();
        else one(bar, "button").props.onClick();
        await at.settle();
        assert.equal(at.control.moves.kept, false);
        assert.equal(at.control.moves.current, true);
        assert.equal(at.control.moves.list?.where, at.control.where);
        assert.equal(refreshes(at).length, 0);
      });

    for (const may of [true, false])
      it(`${may ? "still brings in" : "holds"} the jobs they chose when Hum's second figures ${may ? "move nothing" : "would move"}`, async () => {
        work = run("job", 20);
        const at = open();
        await at.settle();
        const oldWhere = at.control.moves.list?.where;
        const requested = pages.length;
        instead = (n) =>
          n === requested + 1 ? refusal(409, "figures_changed") : undefined;
        const asked = judged(at, may);
        work = run("other", 20, 50);
        at.control.chooseDates(DATES);
        await at.settle();
        assert.equal(asked.times, 1);
        assert.equal(at.control.held, !may);
        assert.equal(at.control.ownJobs.current, false, "answered, or held");
        const { list: shown, current } = at.control.moves;
        assert.equal(current, may);
        assert.equal(shown?.where === oldWhere, !may);
        assert.equal(refreshes(at).length, may ? 0 : 1);
      });

    it("lets jobs into an empty place by themselves", async () => {
      work = run("job", 20);
      instead = unavailable;
      const at = open();
      await at.settle();
      again(at);
      judged(at, true);
      instead = () => undefined;
      await at.settle();
      assert.equal(at.control.moves.kept, false);
      assert.equal(at.control.moves.current, true);
      assert.equal(refreshes(at).length, 0);
    });

    it("checks figures already on their way when they choose a kind", async () => {
      work = run("job", 20);
      const at = open();
      await at.settle();
      const { read } = at.control;
      again(at);
      const asked = judged(at);
      void at.control;
      at.control.show({ ...at.control.place, kind: "new" });
      await at.settle();
      assert.equal(asked.times, 1, "they asked for jobs, not for these");
      assert.equal(at.control.read, read);
      // The kind is theirs: its jobs come in, for the figures on screen.
      assert.equal(at.control.moves.current, true);
      assert.equal(at.control.moves.list?.where, at.control.where);
      assert.equal(refreshes(at).length, 1);
    });

    it("checks what comes after a press that read nothing", async () => {
      work = run("job", 20);
      const at = open();
      await at.settle();
      // The choice they have already.
      at.control.show(at.control.place);
      await at.settle();
      assert.equal(at.control.own.current, false);
      assert.equal(at.control.ownJobs.current, false);
      const asked = judged(at);
      at.go(false);
      at.go(true);
      await at.settle();
      assert.equal(asked.times, 1);
    });

    it("checks what comes after Refresh list or Try again failed", async () => {
      work = run("job", 20);
      const at = open();
      await at.settle();
      instead = unavailable;
      at.control.moves.refresh();
      await at.settle();
      assert.equal(at.control.own.current, false);
      assert.equal(at.control.ownJobs.current, false);
    });
  });

  it("updates by itself when the window changed size and moved the page", async () => {
    const { at, finish } = await loading(3);
    view -= 200;
    scroll += 30;
    await finish();
    assert.equal(drawnRows[0], "new001:0");
    assert.equal(at.control.moves.differs, false);
  });

  for (const wide of [true, false])
    it(`stays when a press on the scrollbar gives focus to what is around it, ${wide ? "beside" : "drawer"}`, async () => {
      const { at, from, finish } = await loading(35, { wide });
      input("pointerdown", {}, document.scrollingElement);
      focusOn(around);
      scroll = from - 58;
      heard();
      await finish();
      assert.equal(drawnRows[0], "job001:0");
      assert.equal(at.control.moves.differs, true);
      assert.equal(scroll, from - 58);
    });

  it("stays when the page moves some time after the window changed size", async () => {
    const { at, from, finish } = await loading(3);
    view -= 200;
    window.dispatchEvent(new Event("resize"));
    const ran = movesInTheFrame(() => {
      scroll = from - 12;
    });
    await finish();
    ran();
    assert.equal(drawnRows[0], "job001:0");
    assert.equal(at.control.moves.differs, true);
    assert.equal(scroll, from - 12);
  });

  it("updates by itself when a shorter page moved it, and the page has grown again", async () => {
    const { at, top, finish } = await loading(3, { row: "job100:0" });
    const room = under;
    for (const to of [0, room]) {
      under = to;
      const end = HEAD + drawnRows.length * ROW + under - view;
      scroll = Math.min(scroll, end);
      heard();
      for (const call of laidOut) call();
    }
    await finish();
    assert.equal(drawnRows[0], "new001:0");
    assert.equal(at.control.moves.differs, false);
    assert.equal(topOf("job100:0"), top);
  });

  it("looks before Try again, and before a failure is told", async () => {
    for (const when of ["the failure", "Try again"]) {
      const { at, from, finish } = await loading(35);
      instead = () => refusal(500, "failed");
      if (when === "the failure") scroll = from - 12;
      await finish();
      if (when === "Try again") scroll = from - 12;
      instead = () => undefined;
      at.tryAgain();
      await at.settle();
      assert.equal(at.control.moves.differs, true, when);
      assert.equal(drawnRows[0], "job001:0");
      assert.equal(scroll, from - 12);
      unmountAll();
      pages = [];
    }
  });

  it("gives React each row by its own key, so none is made again", async () => {
    const at = await opened(250);
    // A list inside the list has no key, and its rows go by their number.
    const nested = [list(at).props.children]
      .flat()
      .filter((each: unknown) => Array.isArray(each))
      .flat()
      .some((each: unknown) => Array.isArray(each));
    assert.equal(nested, false);
  });

  it("never keeps a scroll made after the new rows showed", async () => {
    const { at, finish } = await loading(110);
    await finish();
    const was = scroll;
    input("wheel", { deltaY: -500 });
    scroll -= 500;
    heard();
    await at.settle();
    assert.equal(scroll, was - 500, "only as far as they went");
    assert.equal(at.control.moves.differs, false);
  });

  it("decides in the frame that draws, with a scroll heard until then", async () => {
    const { at, from, finish } = await loading(3);
    const real = globalThis.requestAnimationFrame;
    // The input is told at the start of the very frame that would draw.
    globalThis.requestAnimationFrame = (call) =>
      real((time) => {
        if (!at.control.moves.differs && scroll === from) {
          key("PageUp");
          scroll -= 30;
        }
        call(time);
      });
    await finish();
    assert.equal(drawnRows[0], "job001:0");
    assert.equal(at.control.moves.differs, true);
    assert.equal(scroll, from - 30);
  });

  describe("The notice", () => {
    const scrolled = async (
      row: string,
      focus?: () => void,
      count = 3,
    ): Promise<ReturnType<typeof open>> => {
      const { at, from, finish } = await loading(count, { row });
      focus?.();
      input("wheel", { deltaY: 60 });
      scroll = from + 60;
      heard();
      await finish();
      return at;
    };
    const after = (at: ReturnType<typeof open>) => {
      const all = stops(at);
      return all[all.indexOf("notice") - 1] ?? "the start";
    };

    for (const row of ["job012:0", "job100:0"])
      it(`is the next stop after ${row}, and every row keeps its own`, async () => {
        const at = await scrolled(row);
        assert.equal(after(at), row);
        assert.deepEqual(
          stops(at).filter((each) => each !== "notice"),
          run("job", 100).map(({ id }) => `${id}:0`),
        );
        // It stays there while they go on.
        rowNode("job050:0").focus();
        await at.settle();
        assert.equal(after(at), row);
        assert.equal(focusName(), "job050:0");
      });

    it("comes before the rows for focus above them", async () => {
      const at = await scrolled("job012:0", () => nodes.kinds.focus());
      assert.equal(after(at), "the start");
      assert.equal(focusName(), "All");
    });

    it("comes before the first row that shows when nothing has focus", async () => {
      const at = await scrolled("job012:0", pressNothing);
      const first = firstShown() ?? "";
      assert.equal(after(at), drawnRows[drawnRows.indexOf(first) - 1]);
    });

    it("lies at the foot, and at the top while it would cover their focus", async () => {
      const at = await scrolled("job012:0");
      const edge = () =>
        elements(list(at).props.children).find(
          ({ props }) => props.className === "wkr-held",
        )?.props["data-edge"];
      const put = async (row: string, top: number) => {
        scroll += topOf(row) - top;
        heard();
        await at.settle(5);
      };
      assert.equal(edge(), "bottom");
      rowNode("job050:0").focus();
      await put("job050:0", view - foot - ROW);
      assert.equal(edge(), "top");
      // A press on it takes focus from the job before the button has it.
      focus = BODY;
      input("focusout");
      await at.settle(5);
      assert.equal(edge(), "top");
      rowNode("job050:0").focus();
      // `R` and back again moves nothing.
      presses(at, "job050:0");
      heard();
      await at.settle(5);
      assert.equal(focusName(), "Refresh list");
      assert.equal(edge(), "top");
      rowNode("job050:0").focus();
      await put("job050:0", 300);
      assert.equal(edge(), "bottom");
      await put("job050:0", 0);
      assert.equal(edge(), "bottom");
    });

    it("says that the list changed, and the old line stays for two pages", async () => {
      const at = await scrolled("job012:0");
      const words = () =>
        elements(at.jobs())
          .filter(({ type }) => type === "p")
          .map(({ props }) => props.children);
      assert.ok(words().includes("This list has changed."));
      assert.ok(!words().includes("Work changed while loading."));
      assert.equal(at.jobs()[0]?.props["aria-busy"], false);
      unmountAll();
      pages = [];
      const other = await opened(250);
      change([...work, ...run("new", 3, 500)]);
      await other.more();
      const all = elements(other.jobs()).map(({ props }) => props.children);
      assert.ok(all.includes("Work changed while loading."));
      assert.ok(!all.includes("This list has changed."));
    });

    it("gives the new rows and the heading to Refresh list", async () => {
      const at = await scrolled("job012:0");
      await pressRefresh(at);
      assert.equal(focusName(), "jobs heading");
      await at.settle();
      assert.equal(drawnRows[0], "new001:0");
      assert.equal(focusName(), "jobs heading");
      assert.equal(said(at), 0);
      assert.equal(list(at).props["data-old"], undefined);
    });

    it("keeps the rows, as old ones, when that read fails", async () => {
      const at = await scrolled("job012:0");
      instead = () => refusal(500, "failed");
      await pressRefresh(at);
      await at.settle();
      assert.equal(drawnRows[0], "job001:0");
      assert.equal(list(at).props["data-old"], true);
      assert.equal(at.control.moves.notice, "failed");
      assert.equal(focusName(), "jobs heading");
      instead = () => undefined;
      at.tryAgain();
      await at.settle();
      assert.equal(drawnRows[0], "new001:0");
    });

    it("shows a second change that lands while it reads", async () => {
      const at = await scrolled("job012:0");
      change([...work, ...run("more", 2, 900)]);
      await pressRefresh(at);
      await at.settle();
      assert.equal(drawnRows[0], "more001:0");
      assert.equal(at.control.moves.differs, false);
    });

    it("stays when the list is read again by itself", async () => {
      const at = await scrolled("job012:0");
      const was = now();
      change([...work, ...run("more", 2, 900)]);
      at.control.reload();
      for (let n = 0; n < 30; n++) {
        await frames(1);
        void at.control;
        stays(at, was);
      }
      await at.settle();
      stays(at, was);
    });
  });

  describe("R on a job (#1786)", () => {
    const held = async (row: string, count = 3) => {
      const { at, from, finish } = await loading(count, { row });
      input("wheel", { deltaY: 60 });
      scroll = from + 60;
      heard();
      return { at, finish };
    };
    const refreshes = (at: ReturnType<typeof open>) =>
      elements(at.jobs()).find(
        ({ props }) => props["aria-keyshortcuts"] === "R",
      );

    for (const row of ["job001:0", "job010:0", "job100:0", "job210:0"])
      for (const key of ["r", "R"])
        it(`goes to Refresh list from ${row} with ${key}, and no further`, async () => {
          const { at, finish } = await held(row);
          await finish();
          assert.ok(refreshes(at), "the button names its key");
          const was = now();
          pages = [];
          rowNode(row).focus();
          assert.equal(presses(at, row, { key }), true);
          assert.equal(focusName(), "Refresh list");
          await at.settle();
          stays(at, was);
          assert.deepEqual(pages, [], "nothing is read");
          await pressRefresh(at);
          await at.settle();
          assert.equal(drawnRows[0], "new001:0");
          assert.equal(focusName(), "jobs heading");
          assert.equal(refreshes(at), undefined);
        });

    const others: [string, object, boolean?][] = [
      ["Ctrl", { ctrlKey: true }],
      ["Cmd", { metaKey: true }],
      ["Alt", { altKey: true }],
      ["Shift", { shiftKey: true, key: "R" }],
      ["a key held down", { repeat: true }],
      ["a word being composed", {}, true],
      ["another key", { key: "t" }],
    ];
    for (const [name, more, composing] of others)
      it(`leaves alone ${name}`, async () => {
        const { at, finish } = await held("job012:0");
        await finish();
        rowNode("job012:0").focus();
        assert.equal(presses(at, "job012:0", more, composing), false);
        assert.equal(focusName(), "job012:0");
      });

    it("does nothing before a change is known, or once its read fails", async () => {
      const { at, finish } = await held("job012:0");
      assert.equal(refreshes(at), undefined);
      assert.equal(presses(at, "job012:0"), false);
      instead = () => refusal(500, "failed");
      await finish();
      assert.equal(refreshes(at), undefined);
      assert.equal(presses(at, "job012:0"), false);
      assert.equal(focusName(), "job012:0");
    });

    it("does nothing on a list that isn't held", async () => {
      const at = await opened(250);
      rowNode("job012:0").focus();
      assert.equal(refreshes(at), undefined);
      assert.equal(presses(at, "job012:0"), false);
      change([...work, ...run("new", 3, 500)]);
      await at.more();
      // The line for a change between two pages has no key of its own.
      assert.equal(refreshes(at), undefined);
      rowNode("job012:0").focus();
      assert.equal(presses(at, "job012:0"), false);
      assert.equal(focusName(), "job012:0");
    });
  });

  it("clears the mark and asks for nothing when no row has changed", async () => {
    const { at, from, finish } = await loading(0, { next: null });
    version += 1;
    input("wheel", { deltaY: -60 });
    scroll = from - 60;
    heard();
    const was = now();
    await finish();
    assert.deepEqual(now(), was);
    assert.equal(list(at).props["data-old"], undefined);
    assert.equal(said(at), 0);
    assert.ok(!stops(at).includes("notice"));
  });

  for (const [status, error] of [
    [403, "role_refused"],
    [404, "not_found"],
  ] as const)
    for (const when of ["reading", "kept"] as const)
      it(`drops the rows, the place and history at once on ${status}, ${when}`, async () => {
        const { at, from, finish } = await loading(3);
        input("wheel", { deltaY: -60 });
        scroll = from - 60;
        heard();
        if (when === "kept") await finish();
        instead = () => refusal(status, error);
        if (when === "kept") {
          at.control.reload();
          await at.settle();
        } else await finish();
        assert.deepEqual(drawnRows, []);
        assert.equal(at.control.moves.list, null);
        assert.equal(at.control.recordPlace.current, null);
        assert.equal(at.control.keepsRows.current, false);
        assert.doesNotMatch(JSON.stringify(entries), /job012/);
        assert.equal(said(at), 0);
      });

  it("drops them when the report itself is refused, for good", async () => {
    const { at, from, finish } = await loading(3);
    input("wheel", { deltaY: -60 });
    scroll = from - 60;
    heard();
    await finish();
    refused = true;
    at.control.reload();
    await at.settle();
    assert.deepEqual(drawnRows, []);
    assert.equal(at.control.moves.list, null);
    assert.doesNotMatch(JSON.stringify(entries), /job012/);
  });

  const without = (id: string, more: Move[] = []) => [
    ...work.filter((each) => each.id !== id),
    ...more,
  ];
  // Every one they have stays at its place, whether or not it shows.
  for (const row of ["job014", "job020", "job090"])
    it(`keeps ${row} when it has gone while the rows are held`, async () => {
      work = run("job", 250);
      const { at, from, finish } = await loading(3, {
        next: without(row, run("new", 3, 500)),
      });
      input("wheel", { deltaY: -60 });
      scroll = from - 60;
      heard();
      const was = now();
      await finish();
      stays(at, was);
      // And another, while they are kept.
      change(without("job013"));
      at.control.reload();
      await at.settle();
      stays(at, was);
    });

  it("keeps the rows when every one of them has gone", async () => {
    const { at, from, finish } = await loading(3, {
      next: run("new", 250, 500),
    });
    input("wheel", { deltaY: -60 });
    scroll = from - 60;
    heard();
    const was = now();
    await finish();
    stays(at, was);
    await pressRefresh(at);
    await at.settle();
    assert.equal(drawnRows[0], "new001:0");
  });

  it("reads no further than the first difference while rows are held", async () => {
    const { at, from, finish } = await loading(110, { row: "job100:0" });
    input("wheel", { deltaY: -60 });
    scroll = from - 60;
    heard();
    await finish();
    change(run("job", 250));
    pages = [];
    at.control.reload();
    await at.settle();
    assert.deepEqual(pages, starts(1), "the same, so the mark goes");
    assert.equal(at.control.moves.differs, false);
    change(without("job150", run("more", 110, 900)));
    pages = [];
    at.control.reload();
    await at.settle();
    assert.deepEqual(pages, starts(1));
  });

  it("still opens a job that shows, and a new return updates by itself", async () => {
    const { at, from, finish } = await loading(3);
    input("wheel", { deltaY: -60 });
    scroll = from - 60;
    heard();
    await finish();
    assert.equal(drawnRows[0], "job001:0");
    at.leave("job014:0");
    assert.equal(at.control.recordPlace.current, null);
    const top = topOf("job014:0");
    await at.back();
    assert.equal(drawnRows[0], "new001:0");
    assert.equal(focusName(), "job014:0");
    assert.equal(topOf("job014:0"), top);
    assert.equal(said(at), 0);
  });

  const choices: [string, (at: ReturnType<typeof open>) => void][] = [
    [
      "dates",
      (at) =>
        at.control.show({
          ...at.control.place,
          dates: { from: "2026-12-01", to: "2026-12-29" },
        }),
    ],
    ["a kind", (at) => at.control.show({ ...at.control.place, kind: "new" })],
    ["the same again", (at) => at.control.show({ ...at.control.place })],
  ];
  for (const [name, choose] of choices)
    it(`ends with another choice: ${name}`, async () => {
      const { at, from, finish } = await loading(3);
      input("wheel", { deltaY: -60 });
      scroll = from - 60;
      heard();
      await finish();
      choose(at);
      assert.equal(said(at), 0);
      await at.settle();
      assert.equal(drawnRows[0], "new001:0");
      assert.equal(at.control.moves.differs, false);
      assert.equal(list(at).props["data-old"], undefined);
    });
});

describe("Back to a report from a saved link (#1707)", () => {
  const linkTo = (to: string, more: Partial<WorkPlace> = {}) =>
    workReportAddress(SITE, {
      ...openingWorkPlace,
      dates: { from: "2026-11-30", to },
      ...more,
    });
  const TODAY = linkTo("2026-12-29");
  /** Days still to come. Hum ends it today. */
  const LATER = linkTo("2027-01-03");
  const both = [
    ["today", TODAY],
    ["after today", LATER],
  ] as const;
  const marked = () => /humWorkReturn.*job100/.test(JSON.stringify(entries[0]));
  const isBack = () => {
    assert.ok(drawnRows.includes("job100:0"), "the row is on the page");
    assert.equal(focusName(), "job100:0");
    assert.equal(topOf("job100:0"), 300, "it sits where it was");
    assert.ok(marked(), "the entry still holds its place");
  };
  const rounds = async (at: ReturnType<typeof open>) => {
    for (let n = 0; n < 3; n++) {
      await at.back();
      isBack();
      scroll = 0;
      at.land(1);
      await at.settle(5);
      assert.ok(marked(), "and while the job is open");
    }
  };
  const onLink = async (link: string) => {
    work = run("job", 250);
    const at = open();
    await at.follow(link);
    return at;
  };
  /** The jobs of a link, with the 100th opened. */
  const left = async (link: string) => {
    const at = await onLink(link);
    await at.more();
    at.leave("job100:0");
    return at;
  };
  /** The page loaded again on the job, as for Back from another site. */
  const loadedAgain = (reader?: string, site?: string) => {
    unmountAll();
    focus = BODY;
    scroll = 0;
    const at = open(reader, site);
    at.go(false);
    return at;
  };

  for (const [ends, link] of both) {
    it(`finds the row three times over when it ends ${ends}`, async () => {
      const at = await left(link);
      assert.equal(entries[0]?.address, TODAY);
      await rounds(at);
      assert.deepEqual([entries.length, on], [2, 1]);
    });

    it(`finds it in the drawer when it ends ${ends}`, async () => {
      beside = false;
      const at = await onLink(link);
      assert.deepEqual(drawnRows, []);
      await at.openFigure();
      await at.more();
      at.leave("job100:0");
      await rounds(at);
      await at.back();
      assert.equal(at.control.drawer, true);
    });

    // Every way there is to open the drawer today chooses again, with the
    // dates Hum ended. This one doesn't, so the place can't rest on that.
    it(`finds it in a drawer opened with no new choice, ${ends}`, async () => {
      beside = false;
      const at = await onLink(link);
      at.control.opener.current = { opens: "work-", nth: 0, top: 90 };
      at.control.setDrawer(true);
      await at.settle();
      await at.more();
      at.leave("job100:0");
      await rounds(at);
    });

    it(`finds it with Hum's own Back when it ends ${ends}`, async () => {
      const at = await left(link);
      await at.comeBack();
      assert.equal(focusName(), "job100:0");
      assert.equal(topOf("job100:0"), 300);
      assert.equal(entries[1]?.address, TODAY);
      at.leave("job040:0");
      await at.comeBack();
      assert.equal(focusName(), "job040:0");
    });

    for (const day of ["2026-12-28", "2026-12-29", "2026-12-30"])
      it(`finds it on a page load, ends ${ends}, clock at ${day}`, async () => {
        setClock(day);
        await left(link);
        const at = loadedAgain();
        written = [];
        await rounds(at);
        assert.deepEqual(written, [], "the entry keeps its address");
      });
  }

  for (const day of ["2026-12-28", "2026-12-30"])
    it(`ends the link on Hum's day, not this computer's ${day}`, async () => {
      setClock(day);
      const at = await onLink(LATER);
      assert.deepEqual(written, [TODAY]);
      assert.deepEqual(pages, [0], "the jobs are read once");
      assert.equal(at.control.moves.list?.rows.length, 100);
    });

  it("keeps it when a person goes on before Hum has said what day it is", async () => {
    await left(LATER);
    setClock("2026-12-28");
    const at = loadedAgain();
    let letGo = () => {};
    figuresHeld = new Promise((done) => {
      letGo = done;
    });
    at.land(-1);
    await at.settle();
    assert.equal(entries[0]?.address, TODAY, "its address is as it was");
    at.land(1);
    figuresHeld = null;
    letGo();
    await at.settle();
    await rounds(at);
  });

  const others: [string, string, string?, string?][] = [
    ["another end date", linkTo("2026-12-28")],
    [
      "another filter",
      linkTo("2026-12-29", {
        filters: { ...openingWorkPlace.filters, priority: "1" },
      }),
    ],
    ["another kind of move", linkTo("2026-12-29", { kind: "new" })],
    ["another reader or role", TODAY, "b"],
    [
      "another site",
      TODAY.replace(SITE, "1c9f7d2f-6b63-4e1d-8a4f-3a2a7a1b8d22"),
      "a",
      "1c9f7d2f-6b63-4e1d-8a4f-3a2a7a1b8d22",
    ],
  ];
  for (const [name, address, reader, site] of others)
    it(`is no place for ${name}`, async () => {
      await left(LATER);
      assert.ok(marked());
      const at = loadedAgain(reader, site);
      entries[0] = { address, state: entries[0]?.state };
      await at.back();
      assert.equal(at.control.recordPlace.current, null);
      assert.ok(!marked(), "it is dropped");
      assert.deepEqual(pages, [0], "nothing is looked for");
      assert.notEqual(focusName(), "job100:0");
    });
});
