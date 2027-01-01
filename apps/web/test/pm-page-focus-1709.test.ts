import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, describe, it } from "node:test";
import {
  openingPmComplianceView,
  type PmCoverageAnswer,
  pmDueFacts,
} from "@hum/session";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import {
  coverageOf,
  cycle,
  dueWork,
  machine,
  uuid,
} from "./pm-page-fixture.ts";

// Where focus goes on the PM compliance page, what its tables are called, and
// when its exception form goes away (#1709).

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { openingPmPage, PM_PAGE_ROWS } = await import("../src/pm-page-model.ts");
const { PmComplianceReport } = await import(
  "../src/reports/PmComplianceReport.tsx"
);
const { PmComplianceMore } = await import(
  "../src/reports/PmComplianceMore.tsx"
);
const { PmMachinesNow } = await import("../src/reports/PmMachinesNow.tsx");
const { PmDueWork } = await import("../src/reports/PmDueWork.tsx");
const { PmExceptionDialog } = await import(
  "../src/reports/PmExceptionDialog.tsx"
);
const { PopoverTrigger } = await import("../src/ui/popover.tsx");

const nothing = () => {};
type PmPage = typeof openingPmPage;

/** The page's real markup as nodes that hold focus, and no more than that. */
class Fake {
  children: Fake[] = [];
  parent: Fake | null = null;
  tag: string;
  attributes: Record<string, string>;
  gone = false;
  scrolled: unknown[] = [];
  /** A strip's own scroll; the rest of the page has no boxes. */
  clientWidth = 0;
  scrollWidth = 0;
  scrollLeft = 0;
  box = { left: 0, right: 0 };
  constructor(tag: string, attributes: Record<string, string>) {
    this.tag = tag;
    this.attributes = attributes;
  }
  get isConnected(): boolean {
    return this.parent ? this.parent.isConnected : !this.gone;
  }
  get lastElementChild(): Fake | null {
    return this.children.at(-1) ?? null;
  }
  getBoundingClientRect() {
    const { left, right } = this.box;
    return { left: left - this.moved(), right: right - this.moved() };
  }
  moved(): number {
    return this.parent ? this.parent.scrollLeft : 0;
  }
  get dataset() {
    return { record: this.attributes["data-record"] };
  }
  get tabIndex() {
    return this.tag === "button" ? 0 : Number(this.attributes.tabindex ?? -1);
  }
  set tabIndex(n: number) {
    this.attributes.tabindex = String(n);
  }
  hasAttribute(name: string) {
    return name in this.attributes;
  }
  focus(options?: unknown) {
    if (this.tag !== "button" && !this.hasAttribute("tabindex")) return;
    doc.activeElement = this;
    doc.asked = options;
  }
  scrollIntoView(options: unknown) {
    this.scrolled.push(options);
  }
  matches(selector: string) {
    return selector.split(",").some((each) =>
      (each.trim().match(/\[[^\]]+\]|\.[\w-]+|^\w+/g) ?? []).every((part) => {
        if (part.startsWith("."))
          return (this.attributes.class ?? "")
            .split(" ")
            .includes(part.slice(1));
        if (!part.startsWith("[")) return this.tag === part;
        const [, name = "", , value] =
          /\[([\w-]+)(="([^"]*)")?\]/.exec(part) ?? [];
        return value === undefined
          ? this.hasAttribute(name)
          : this.attributes[name] === value;
      }),
    );
  }
  querySelectorAll(selector: string): Fake[] {
    const hit = (child: Fake) =>
      selector.split(",").some((each) => {
        const [last = "", ...above] = each.trim().split(" ").reverse();
        return child.matches(last) && above.every((of) => child.under(of));
      });
    const found = (node: Fake): Fake[] =>
      node.children.flatMap((child) => [
        ...(hit(child) ? [child] : []),
        ...found(child),
      ]);
    return found(this);
  }
  under(selector: string): boolean {
    return (
      !!this.parent &&
      (this.parent.matches(selector) || this.parent.under(selector))
    );
  }
  querySelector(selector: string) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  closest(selector: string): Fake | null {
    return this.matches(selector)
      ? this
      : (this.parent?.closest(selector) ?? null);
  }
  contains(other: Fake | null): boolean {
    return !!other && (other === this || this.contains(other.parent));
  }
}
function nodes(html: string): Fake {
  const root = new Fake("root", {});
  let at = root;
  for (const [, end, tag = "", rest = ""] of html.matchAll(
    /<(\/?)([a-z][\w-]*)([^>]*)>/gi,
  )) {
    if (end) {
      at = at.parent ?? root;
      continue;
    }
    const next = new Fake(
      tag,
      Object.fromEntries(
        [...rest.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(
          ([, name, value = ""]) => [String(name).toLowerCase(), value],
        ),
      ),
    );
    next.parent = at;
    at.children.push(next);
    if (!/^(input|br|img|hr)$/.test(tag) && !rest.endsWith("/")) at = next;
  }
  return root;
}
const body = new Fake("body", {});
const doc = {
  body,
  activeElement: body as Fake,
  asked: undefined as unknown,
  querySelectorAll: () => [],
  addEventListener: nothing,
  removeEventListener: nothing,
};
const { document: was } = globalThis as { document?: unknown };
afterEach(() => {
  unmountAll();
  Object.assign(globalThis, { document: was });
  if (!was) Reflect.deleteProperty(globalThis, "document");
});
const standIn = () => {
  doc.activeElement = body;
  Object.assign(globalThis, { document: doc });
};
/** The row focus is in, or what holds it. */
const at = () =>
  doc.activeElement.closest("[data-row]")?.attributes["data-record"] ??
  doc.activeElement.tag;

const many = Array.from({ length: PM_PAGE_ROWS + 5 }, (_, n) => n);
const fleet = coverageOf(many.map((n) => machine(n)));
const late = many.map((n) =>
  cycle(n, "2026-12-01", { outcome: "late", done_on: null }),
);
const pageOf = (over: Partial<PmPage>): PmPage => ({
  ...openingPmPage,
  ...over,
});

const machinesNow = (page: Partial<PmPage> = {}): Props => ({
  shown: fleet,
  page: pageOf(page),
  setPage: nothing,
  turn: 0,
  narrow: false,
  onOpen: nothing,
  onExcept: nothing,
});
const workIn = (page: Partial<PmPage["due"]> = {}): Props => {
  const { work } = dueWork(late);
  return {
    work,
    facts: pmDueFacts(work),
    dates: "",
    page: pageOf({ due: { ...openingPmPage.due, ...page } }),
    setPage: nothing,
    turn: 0,
    narrow: false,
    onOpen: nothing,
  };
};
const html = (type: unknown, props: Props): string =>
  renderToStaticMarkup(createElement(type, props));

const more = (kind: PmPage["more"], over: Props = {}): Props => {
  const value = dueWork(late).value;
  const totals = value.site;
  return {
    more: kind,
    ask: "s1",
    place: { current: { ask: "s1", tables: {}, top: null, sheet: null } },
    value: {
      ...value,
      crews: [{ ...totals, crew: null }],
      assets: late.map((c) => ({ ...totals, asset: c.asset })),
      locations: [],
      plans: late.map((c) => ({ ...totals, plan: c.pm })),
    },
    presentation: openingPmComplianceView.presentation,
    onPresent: nothing,
    fresh: true,
    timeZone: "UTC",
    narrow: false,
    open: nothing,
    openList: nothing,
    insight: null,
    takesFocus: false,
    ...over,
  };
};

describe("names for the page's tables (#1709)", () => {
  const named = (drawn: string) =>
    [...drawn.matchAll(/<table[^>]*>(?:<caption[^>]*>([^<]*))?/g)].map(
      ([tag, caption]) => caption ?? /aria-label="([^"]*)"/.exec(tag)?.[1],
    );
  it("says what each one lists, in words the page shows", () => {
    assert.deepEqual(named(html(PmMachinesNow, machinesNow())), [
      "Machines now",
    ]);
    assert.deepEqual(named(html(PmDueWork, workIn())), ["Due work"]);
    assert.deepEqual(named(html(PmDueWork, workIn({ view: "week" }))), [
      "By week",
    ]);
    assert.deepEqual(named(html(PmComplianceMore, more("crew"))), ["By crew"]);
    const assets = named(html(PmComplianceMore, more("asset")));
    assert.ok(assets.length >= 2);
    assert.ok(assets.every(Boolean), String(assets));
    assert.equal(new Set(assets).size, assets.length);
  });
});

describe("the filters' buttons (#1709)", () => {
  it("open their popover through React Aria, which then warns of nothing", () => {
    const trigger = (children: unknown) =>
      elements(mount(PopoverTrigger as Drawn["type"], { children }).tree()).map(
        (e) => (typeof e.type === "string" ? e.type : "Part"),
      );
    const plain = createElement("button", { type: "button" }, "Assets");
    assert.deepEqual(trigger([plain]).slice(-3), ["span", "Part", "button"]);
    // A screen that presses its own button inside a box is left as it was.
    const boxed = createElement("div", {}, plain);
    assert.deepEqual(trigger([boxed]).slice(-3), ["span", "div", "button"]);
  });
});

describe("focus after Show all (#1709)", () => {
  /** Presses Show all in a list that is then drawn whole. */
  function showAll(type: unknown, short: Props, whole: Props) {
    standIn();
    let root = nodes(html(type, short));
    const part = (drawn: Drawn) =>
      nameOf(drawn) === "section" ? root.children[0] : new Fake("div", {});
    const list = mount(type as Drawn["type"], short, part);
    const press = elements(list.tree()).find(
      (e) =>
        e.type === "button" && /hum-btn--secondary/.test(e.props.className),
    );
    assert.ok(press, "there is more to show");
    press.props.onClick();
    root = nodes(html(type, whole));
    list.update(whole);
    list.tree();
    return root;
  }
  const nth = (root: Fake, n: number) => root.querySelectorAll("[data-row]")[n];

  for (const narrow of [false, true])
    it(`goes to the first new machine, and to the first new cycle${narrow ? ", on a narrow page" : ""}`, () => {
      const all = { tab: "gap" as const, all: true };
      const machines = showAll(
        PmMachinesNow,
        { ...machinesNow(), narrow },
        { ...machinesNow({ machines: all }), narrow },
      );
      assert.equal(doc.activeElement.tag, "button");
      assert.ok(nth(machines, PM_PAGE_ROWS)?.contains(doc.activeElement));
      assert.deepEqual(doc.asked, { preventScroll: true });
      assert.deepEqual(doc.activeElement.scrolled, [
        { block: "nearest", inline: "nearest", behavior: "instant" },
      ]);
      const due = showAll(
        PmDueWork,
        { ...workIn(), narrow },
        { ...workIn({ all: true }), narrow },
      );
      assert.ok(nth(due, PM_PAGE_ROWS)?.contains(doc.activeElement));
    });

  it("goes to the machine's name by week, not to a mark out of sight", () => {
    const week = { view: "week" as const };
    const root = showAll(
      PmDueWork,
      workIn(week),
      workIn({ ...week, all: true }),
    );
    assert.equal(doc.activeElement.tag, "th");
    assert.ok(nth(root, PM_PAGE_ROWS)?.contains(doc.activeElement));
    assert.equal(doc.activeElement.tabIndex, -1, "Tab skips it");
  });

  for (const narrow of [false, true])
    it(`goes to the first new row under More${narrow ? " on a narrow page" : ""}`, () => {
      const drawn = mount(
        PmComplianceMore as Drawn["type"],
        more("asset", { narrow }),
      );
      const lists = elements(drawn.tree()).filter(
        (e) => nameOf(e) === "Breakdown",
      );
      const list = lists[0];
      assert.ok(list);
      const root = showAll(list.type, list.props, {
        ...list.props,
        table: { ...list.props.table, all: true },
      });
      assert.ok(nth(root, 8)?.contains(doc.activeElement));
    });

  it("moves nothing for rows that came another way", () => {
    standIn();
    const list = mount(PmMachinesNow as Drawn["type"], machinesNow(), () =>
      nodes(html(PmMachinesNow, machinesNow())),
    );
    list.tree();
    list.update(machinesNow({ machines: { tab: "gap", all: true } }));
    list.tree();
    assert.equal(doc.activeElement, body);
  });
});

describe("the tabs of a narrow page (#1709)", () => {
  it("keep the chosen one in view, and never move the page for it", () => {
    standIn();
    Object.assign(globalThis, {
      getComputedStyle: () => ({ paddingLeft: "16px", paddingRight: "16px" }),
    });
    const tabs = ["gap", "excepted", "covered", "all"] as const;
    /** 100 wide each, in a strip 300 wide with 16 at its ends. */
    const drawn = (tab: (typeof tabs)[number], at: number) => {
      const root = nodes(
        html(PmMachinesNow, machinesNow({ machines: { tab, all: false } })),
      );
      const strip = root.querySelector('[role="tablist"]');
      assert.ok(strip);
      Object.assign(strip, { clientWidth: 300, scrollWidth: 432 });
      strip.box = { left: 0, right: 300 };
      strip.scrollLeft = at;
      for (const [n, tab] of strip.querySelectorAll('[role="tab"]').entries())
        tab.box = { left: 16 + n * 100, right: 116 + n * 100 };
      return { root, strip };
    };
    for (const [tab, from, to] of [
      ["all", 0, 132],
      ["covered", 0, 32],
      ["excepted", 32, 32],
      ["gap", 132, 0],
    ] as const) {
      const { root, strip } = drawn(tab, from);
      const list = mount(
        PmMachinesNow as Drawn["type"],
        machinesNow({ machines: { tab, all: false } }),
        () => root.children[0],
      );
      list.tree();
      assert.equal(strip.scrollLeft, to, tab);
      assert.equal(doc.activeElement, body);
      assert.ok(
        root.querySelectorAll("button").every((b) => b.scrolled.length === 0),
      );
      unmountAll();
      standIn();
    }
    Reflect.deleteProperty(globalThis, "getComputedStyle");
  });
});

const excepted = (n: number) =>
  machine(n, {
    cover: "excepted",
    exception: {
      id: uuid(60 + n),
      version: 1,
      reason: "Leased",
      by_name: "Sam Kim",
      at: "2026-12-12T10:00:00.000Z",
    },
  });
type Live = {
  view: PmCoverageAnswer | null;
  failed?: string | null;
  siteId?: string;
  grant?: object;
  online?: boolean;
  may?: boolean;
  tab?: PmPage["machines"]["tab"];
};

/** The page over coverage a test changes, with the form it opens. */
function report(first: Live) {
  standIn();
  let live: Live = first;
  const said: string[] = [];
  const props = (): Props => {
    const online = live.online ?? true;
    const work = dueWork(late.slice(0, 3));
    return {
      pmc: {
        place: {
          current: { ask: "", tables: {}, top: null, sheet: null, row: null },
        },
        may: live.may ?? true,
        online,
        range: openingPmComplianceView.range,
        settings: openingPmComplianceView,
        filtered: false,
        choices: { crew: [], asset: [], location: [], plan: [] },
        filterResets: 0,
        page: pageOf({ machines: { tab: live.tab ?? "gap", all: false } }),
        setPage: nothing,
        coverage: {
          siteId: live.siteId ?? "s1",
          grant: live.grant,
          online,
          view: live.view,
          failed: live.failed ?? null,
          busy: false,
          reload: nothing,
          write: nothing,
        },
        report: {
          site: "s1",
          ...openingPmComplianceView,
          ...work,
          at: "2026-12-12T10:00:00.000Z",
        },
        recovery: {},
        loading: false,
        failed: null,
        askFailed: null,
        refreshFailed: null,
        announced: "",
        sheet: null,
        retry: nothing,
      },
      timeZone: "UTC",
      narrow: false,
      views: null,
      recoveryPlan: () => null,
      onExport: nothing,
      notify: (words: string) => said.push(words),
      onOpenPm: nothing,
      onOpenOrder: nothing,
      onOpenAsset: nothing,
    };
  };
  const show = () => {
    const old = root;
    root = nodes(html(PmComplianceReport, props()));
    if (old) old.gone = true;
    if (!doc.activeElement.isConnected) doc.activeElement = body;
  };
  let root: Fake | undefined;
  show();
  const drawn = mount(PmComplianceReport as Drawn["type"], props(), (e) =>
    e.type === "main" ? root?.querySelector("main") : undefined,
  );
  const part = (name: string) =>
    elements(drawn.tree()).find((e) => nameOf(e) === name)?.props;
  const settle = () => void drawn.tree();
  settle();
  return {
    said,
    form: () => part("PmExceptionDialog"),
    open: (kind: string, of: PmCoverageAnswer["machines"][number]) => {
      part("PmMachinesNow")?.onExcept({ kind, machine: of });
      doc.activeElement = body;
      assert.ok(part("PmExceptionDialog"));
    },
    change: (to: Partial<Live>) => {
      live = { ...live, ...to };
      show();
      drawn.update(props());
      settle();
    },
    settle,
  };
}

describe("focus after the exception form (#1709)", () => {
  const four = [1, 2, 3, 4].map((n) => machine(n));
  const id = (n: number) => uuid(100 + n);

  it("goes to the next row after a save, and to the one before from the last", () => {
    for (const [from, to] of [
      [1, 2],
      [3, 4],
      [4, 3],
    ] as const) {
      const page = report({ view: coverageOf(four) });
      page.open("write", machine(from));
      page.change({
        view: coverageOf(
          four.map((m) => (m.asset.id === id(from) ? excepted(from) : m)),
        ),
      });
      page.form()?.onDone("Exception saved");
      page.settle();
      assert.equal(page.form(), undefined);
      assert.equal(at(), id(to));
      assert.deepEqual(doc.asked, { preventScroll: true });
      assert.deepEqual(page.said, ["Exception saved"]);
      unmountAll();
    }
  });

  it("does the same after a withdrawal, and goes to the tab of an empty list", () => {
    const page = report({
      view: coverageOf([excepted(1), excepted(2)]),
      tab: "excepted",
    });
    page.open("withdraw", excepted(1));
    page.change({ view: coverageOf([machine(1), excepted(2)]) });
    page.form()?.onDone("Exception withdrawn");
    page.settle();
    assert.equal(at(), id(2));
    page.open("withdraw", excepted(2));
    page.change({ view: coverageOf([machine(1), machine(2)]) });
    page.form()?.onDone("Exception withdrawn");
    page.settle();
    assert.equal(doc.activeElement.attributes.role, "tab");
    assert.equal(doc.activeElement.attributes["aria-selected"], "true");
  });

  it("goes back to the button that opened it after an edit or a cancel", () => {
    const view = coverageOf([excepted(1), excepted(2)]);
    for (const [kind, name] of [
      ["write", "Edit the exception for Conveyor 2"],
      ["withdraw", "Withdraw the exception for Conveyor 2"],
    ] as const)
      for (const leave of ["onDone", "onClose"]) {
        const page = report({ view, tab: "excepted" });
        page.open(kind, excepted(2));
        page.form()?.[leave]("Saved");
        page.settle();
        assert.equal(doc.activeElement.attributes["aria-label"], name);
        unmountAll();
      }
  });

  it("stays on the machine's own row where it is still listed", () => {
    const page = report({ view: coverageOf(four), tab: "all" });
    page.open("write", machine(2));
    page.change({
      view: coverageOf(
        four.map((m) => (m.asset.id === id(2) ? excepted(2) : m)),
      ),
    });
    page.form()?.onDone("Saved");
    page.settle();
    assert.equal(at(), id(2));
    assert.match(doc.activeElement.attributes["aria-label"] ?? "", /^Edit/);
  });

  it("goes to what stands in for coverage that is gone, and back to the list", () => {
    const page = report({ view: coverageOf(four) });
    page.open("write", machine(2));
    page.change({ view: null, online: false });
    page.form()?.onClose();
    page.settle();
    assert.match(doc.activeElement.attributes.class ?? "", /pmp-none/);
    page.change({ online: true, failed: "server_error" });
    assert.equal(doc.activeElement.tag, "button");
    assert.ok(doc.activeElement.closest(".pmp-failed"));
    page.change({ failed: null });
    assert.match(doc.activeElement.attributes.class ?? "", /pmp-card/);
    page.change({ view: coverageOf(four) });
    assert.equal(at(), id(2));
  });

  it("leaves focus where the person has put it since", () => {
    const page = report({ view: coverageOf(four) });
    page.open("write", machine(2));
    page.change({ view: null, failed: "server_error" });
    page.form()?.onClose();
    page.settle();
    const elsewhere = new Fake("button", {});
    doc.activeElement = elsewhere;
    page.change({ view: coverageOf(four), failed: null });
    assert.equal(doc.activeElement, elsewhere);
    doc.activeElement = body;
    page.change({ view: coverageOf(four.slice(1)) });
    assert.equal(doc.activeElement, body);
  });
});

describe("focus when Hum closes the exception form by itself (#1709)", () => {
  const four = [1, 2, 3, 4].map((n) => machine(n));
  const view = coverageOf(four);
  const planner = coverageOf(four, false);
  /** The form and its question as the browser has them, each in its dialog. */
  const inside = (kind: string, tag: string) => {
    const dialog = new Fake("dialog", { class: `at-dialog ${kind}` });
    const control = new Fake(tag, { tabindex: "0" });
    control.parent = dialog;
    dialog.children.push(control);
    return { dialog, control };
  };
  const opened = (kind = "pm-control-dialog", tag = "textarea") => {
    const grant = {};
    const page = report({ view, grant });
    page.open("write", machine(2));
    const form = mount(
      PmExceptionDialog as Drawn["type"],
      page.form() as Props,
    );
    form.tree();
    const { dialog, control } = inside(kind, tag);
    doc.activeElement = control;
    return {
      ...page,
      form: page.form,
      /** A commit that takes the form away, as React orders it. */
      closes: (to: Partial<Live>) => {
        form.unmount();
        dialog.gone = true;
        page.change(to);
        assert.equal(page.form(), undefined);
      },
    };
  };
  const lost = { view: null, grant: {} };
  const heading = (name = "") => {
    assert.equal(doc.activeElement.tag, "h2", name);
    assert.equal(doc.activeElement.tabIndex, -1, "by script only");
    assert.ok(doc.activeElement.closest(".pmp-card"), name);
    assert.equal(
      doc.activeElement.closest(".pmp-cards")?.lastElementChild,
      doc.activeElement.closest(".pmp-card"),
      `${name}: coverage's own card`,
    );
  };

  for (const [name, kind, tag] of [
    ["the reason", "pm-control-dialog", "textarea"],
    ["a button", "pm-control-dialog", "button"],
    ["the leave question", "at-confirm-sheet", "button"],
  ] as const)
    it(`goes to the coverage heading from ${name}, and follows it`, () => {
      for (const then of [
        { view: planner },
        { failed: "server_error" },
        { failed: "role_refused" },
        { online: false },
      ]) {
        const page = opened(kind, tag);
        page.closes(lost);
        heading("loading");
        const first = doc.activeElement;
        page.change(then);
        heading(JSON.stringify(Object.keys(then)));
        assert.notEqual(doc.activeElement, first, "the one in its place");
        page.change({ view, failed: null, online: true });
        heading("after that");
        unmountAll();
      }
    });

  it("goes there when coverage is refused under the form", () => {
    const page = opened();
    page.closes({ view: null, failed: "role_refused" });
    heading();
  });

  it("goes there when a read on show takes the right away, and follows the next", () => {
    const page = opened();
    page.closes({ view: planner, grant: {} });
    heading("the read that took it");
    page.change({ view: null });
    heading("the next reload");
    page.change({ view });
    heading("its answer");
    for (const where of [new Fake("button", {}), body]) {
      unmountAll();
      const other = opened();
      doc.activeElement = where;
      other.closes({ view: planner, grant: {} });
      assert.equal(doc.activeElement, where, "focus outside the form stays");
    }
  });

  it("leaves focus that was anywhere else, and never picks a machine", () => {
    for (const where of [new Fake("button", {}), body]) {
      const page = opened();
      doc.activeElement = where;
      page.closes(lost);
      assert.equal(doc.activeElement, where);
      page.change({ view: planner });
      assert.equal(doc.activeElement, where);
      unmountAll();
    }
  });

  it("stops following once the person moves", () => {
    const page = opened();
    page.closes(lost);
    const elsewhere = new Fake("button", {});
    doc.activeElement = elsewhere;
    page.change({ view: planner });
    assert.equal(doc.activeElement, elsewhere);
    doc.activeElement = body;
    page.change({ view: null });
    assert.equal(doc.activeElement, body);
  });

  it("leaves another site as it was", () => {
    const page = opened();
    doc.asked = undefined;
    page.closes({ siteId: "s2", grant: {} });
    assert.equal(doc.asked, undefined, "nothing here moves focus");
  });
});

describe("the exception form and access (#1709)", () => {
  const view = coverageOf([machine(1), machine(2)]);
  const open = () => {
    const page = report({ view });
    page.open("write", machine(1));
    return page;
  };

  for (const [name, lost, back] of [
    ["the page's access", { view: null, may: false }, { view, may: true }],
    [
      "the role that reads coverage",
      { view: null, failed: "role_refused" },
      { view, failed: null },
    ],
    ["the site", { view: null, failed: "not_found" }, { view, failed: null }],
    ["this site for another", { siteId: "s2" }, { siteId: "s1" }],
  ] as [string, Partial<Live>, Partial<Live>][])
    it(`goes for good when a person loses ${name}`, () => {
      const page = open();
      page.change(lost);
      assert.equal(page.form(), undefined);
      page.change(back);
      assert.equal(page.form(), undefined);
    });

  it("stays through a lost connection, a failed read and a refused save", () => {
    const page = open();
    const form = page.form();
    for (const to of [
      { view: null, online: false },
      { online: true },
      { failed: "server_error" },
      { failed: null },
      // What a refused role leaves: the coverage a person may still read.
      { view: coverageOf([machine(1), machine(2)], false) },
    ]) {
      page.change(to);
      assert.equal(page.form()?.machine, form?.machine);
    }
  });
});

describe("the exception form's Save and its refusals (#1709)", () => {
  function form({ withdrawing = false, online = true } = {}) {
    let answer: (said: unknown) => void = nothing;
    let sent = 0;
    const props = (on: boolean): Props => ({
      machine: withdrawing ? excepted(1) : machine(1),
      withdrawing,
      as_of: fleet.as_of,
      coverage: {
        online: on,
        write: () => {
          sent++;
          return new Promise((done) => {
            answer = done;
          });
        },
      },
      hadFocus: { current: false },
      onDone: nothing,
      onClose: nothing,
    });
    const drawn = mount(PmExceptionDialog as Drawn["type"], props(online));
    const modal = () => {
      const found = elements(drawn.tree()).find((e) => nameOf(e) === "Modal");
      assert.ok(found);
      return found.props;
    };
    const within = (tree: unknown, pick: (e: Drawn) => boolean) =>
      elements(tree).find(pick)?.props;
    return {
      sent: () => sent,
      save: () =>
        within(modal().actions, (e) => e.props.type === "submit") as Props,
      place: () =>
        elements(modal().actions).findIndex((e) => e.props.type === "submit"),
      foot: () => within(modal().note, (e) => e.props.role === "alert"),
      above: () => within(modal().body, (e) => e.props.role === "alert"),
      row: () => within(modal().body, (e) => nameOf(e) === "Row"),
      type: (value: string) =>
        within(modal().body, (e) => e.type === "textarea")?.onChange({
          target: { value },
        }),
      connect: (on: boolean) => drawn.update(props(on)),
      press: () =>
        modal().onSubmit({
          preventDefault: nothing,
          currentTarget: { elements: [] },
          target: null,
        }),
      refuse: async (error: Props) => {
        answer({ ok: false, error, now: null });
        await new Promise((go) => setTimeout(go));
        drawn.tree();
      },
    };
  }

  it("says a refusal in the foot, beside the action it refused", async () => {
    for (const withdrawing of [false, true]) {
      const dialog = form({ withdrawing });
      dialog.type("Leased");
      dialog.press();
      await dialog.refuse({ error: "unreachable" });
      assert.equal(dialog.above(), undefined);
      assert.equal(dialog.foot()?.className, "hum-field-error");
      assert.ok(String(dialog.foot()?.children).length > 20);
    }
  });

  it("says a refused reason at its field, and nowhere else", async () => {
    const dialog = form();
    dialog.type("Leased");
    dialog.press();
    await dialog.refuse({ error: "invalid", problem: "blank" });
    assert.ok(dialog.row()?.error);
    assert.equal(dialog.foot(), undefined);
    assert.equal(dialog.above(), undefined);
  });

  for (const withdrawing of [false, true])
    it(`keeps focus on ${withdrawing ? "Withdraw" : "Save"} while it can't be pressed`, async () => {
      const dialog = form({ withdrawing });
      dialog.type("Leased");
      const locked = () => [
        dialog.save().disabled ?? false,
        dialog.save()["aria-disabled"] ?? false,
      ];
      assert.deepEqual(locked(), [false, false]);
      dialog.connect(false);
      assert.deepEqual(locked(), [false, true]);
      // The look every locked button has (DESIGN.md, Forms and fields).
      assert.match(dialog.save().className, /is-locked/);
      dialog.press();
      assert.equal(dialog.sent(), 0);
      dialog.connect(true);
      assert.deepEqual(locked(), [false, false]);
      dialog.press();
      assert.equal(dialog.sent(), 1);
      assert.deepEqual(locked(), [false, true]);
      assert.equal(dialog.save()["aria-busy"], true);
      dialog.press();
      assert.equal(dialog.sent(), 1);
      await dialog.refuse({ error: "unreachable" });
      assert.deepEqual(locked(), [false, false]);
    });
});

describe("where the page is amber (#1709)", () => {
  const css = readFileSync(
    new URL("../src/pm-page.css", import.meta.url),
    "utf8",
  );
  it("has it for Below target, criticality A and the cycles not on time alone", () => {
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , style = ""]) => /amber/.test(style))
      .map(([, selector = ""]) => selector.replace(/\s+/g, " ").trim());
    assert.deepEqual(rules, [
      ".pmp-missed, .pmp-key.is-missed > path:first-child",
      ".pmp-state > span.is-amber:not(.pmp-dot)",
      ".pmp-level.is-A",
    ]);
    // Every one is this page's own class, so no other screen turns amber.
    assert.ok(
      rules.every((rule) =>
        rule.split(", ").every((s) => s.startsWith(".pmp-")),
      ),
    );
  });

  it("shows the A count, the A labels and Below target together, and no more", () => {
    const levels = ["A", "B", "C", "D", null] as const;
    for (const narrow of [false, true]) {
      const live = coverageOf([
        ...levels.map((criticality, n) => machine(n, { criticality })),
        machine(9, { criticality: "A" }),
      ]);
      const work = dueWork([
        ...late.slice(0, 3),
        cycle(7, "2026-12-09", { outcome: "skipped", done_on: null }),
        cycle(8, "2026-12-10"),
      ]);
      const page = { ...openingPmPage };
      const coverage = {
        siteId: "s1",
        online: true,
        view: live,
        failed: null,
        busy: false,
        reload: nothing,
      };
      const drawn = html(PmComplianceReport, {
        pmc: {
          place: {
            current: { ask: "", tables: {}, top: null, sheet: null, row: null },
          },
          may: true,
          online: true,
          range: openingPmComplianceView.range,
          settings: openingPmComplianceView,
          choices: { crew: [], asset: [], location: [], plan: [] },
          filterResets: 0,
          page,
          setPage: nothing,
          coverage,
          report: {
            site: "s1",
            ...openingPmComplianceView,
            ...work,
            at: "2026-12-12T10:00:00.000Z",
          },
          recovery: {},
          announced: "",
          sheet: null,
          failed: null,
          askFailed: null,
          refreshFailed: null,
          retry: nothing,
        },
        timeZone: "UTC",
        narrow,
        views: null,
        recoveryPlan: () => null,
      });
      const amber = [
        ...drawn.matchAll(
          /class="(?:is-amber|pmp-level is-A)">(?:<svg.*?<\/svg>)?([^<]+)/g,
        ),
      ].map(([, words]) => words);
      const label = narrow ? "Criticality A" : "A";
      assert.deepEqual(amber, [
        "Below target",
        "2 at criticality A",
        label,
        label,
      ]);
      assert.equal(drawn.match(/is-amber|is-A\b/g)?.length, 4);
      for (const level of ["B", "C", "D", "none"])
        assert.match(drawn, new RegExp(`pmp-level is-${level}"`));
      assert.match(drawn, /pmp-mark/);
      assert.match(drawn, /pmp-why/);
    }
  });
});
