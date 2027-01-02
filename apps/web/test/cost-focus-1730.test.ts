import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  type CostOpen,
  type CostPageAnswer,
  type CostPlace,
  costOpenKey,
} from "@hum/session/cost-page";
import {
  answerOf,
  blind,
  december,
  november,
  PUMP,
  place,
  posting,
  unrated,
} from "../../../packages/session/test/cost-page-fixture.ts";
import {
  costReportAddress,
  costReportLink,
} from "../src/reports/cost/cost-place.ts";
import {
  type Drawn,
  mount,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// A browser drops focus to the page when the control holding it is taken off
// and drawn again. No DOM here: React keeps a node while every type, key and
// place above it stays the same, so these compare that way down to it. Real
// focus is in verify-hum's Cost steps.

const { createElement } = createRequire(import.meta.url)("react");
const { CostReport } = await import("../src/reports/cost/CostReport.tsx");

const many = (day: string, name: string) =>
  Array.from({ length: 60 }, (_, n) =>
    posting(day, "parts", 10, `${name} ${n}`),
  );
const euros = (day: string) =>
  ["Seal", "Ring"].map((name) =>
    posting(day, "parts", 70, name, { currency: "EUR" }),
  );
const answer = answerOf(
  [...december(), ...many("2026-12-10", "New"), ...euros("2026-12-11")],
  [...november(), ...many("2026-11-10", "Old"), ...euros("2026-11-11")],
);

type Step = [type: unknown, key: unknown, at: number];
type Found = { element: Drawn; way: Step[] };
/** Everything drawn, down through its components, with its way down. */
function drawn(tree: unknown, above: Step[] = [], at = 0): Found[] {
  if (Array.isArray(tree))
    return tree.flatMap((node, n) => drawn(node, above, n));
  if (!tree || typeof tree !== "object" || !("props" in tree)) return [];
  const element = tree as Drawn & { key: string | null };
  // A keyed child keeps its node wherever it is among the others.
  const way: Step[] = [
    ...above,
    [element.type, element.key, element.key === null ? at : 0],
  ];
  const under =
    typeof element.type === "function" &&
    /^(Charge|Change|Columns|Headline|Panel|RowButton|Show|Spend|Waterfall)/.test(
      element.type.name,
    )
      ? mount(element.type, element.props).tree()
      : element.props.children;
  return [{ element, way }, ...drawn(under, way)];
}

/** The card under the page, as its own hooks run it, `wide` pixels across. */
function card(
  wide: number,
  first: Partial<CostPlace>,
  value: CostPageAnswer = answer,
) {
  let now = place({ view: "change", ...first });
  let asked = 0;
  /** What was given focus, in order, and whether the page may scroll to it. */
  const given: string[] = [];
  const give = (name: string, options?: FocusOptions) =>
    given.push(options?.preventScroll ? `${name}, no scroll` : name);
  const heading = {
    scrollIntoView() {},
    focus: (options?: FocusOptions) => {
      asked++;
      give("heading", options);
    },
  };
  /** The card's own controls, found as the page finds them. */
  const openers = (selector: string) => {
    const key = /^\[data-opens="(.*)"\]$/.exec(selector)?.[1];
    assert.ok(key, selector);
    return drawn(it.tree())
      .filter(({ element: e }) => e.props["data-opens"] === key)
      .map(({ element: e }, n) => ({
        focus: (options?: FocusOptions) =>
          give(
            `${key}${e.type === "button" ? "" : " (no button)"} ${n}`,
            options,
          ),
      }));
  };
  const node = {
    clientWidth: wide,
    querySelector: (selector: string) => openers(selector)[0] ?? null,
    querySelectorAll: openers,
  };
  const report = {
    shown: { scope: "s", asked: "a", value },
    place: now,
    choose: (next: Partial<CostPlace>) => {
      // The same thing opened at other dates may well be the same object.
      const open =
        next.open &&
        now.open &&
        costOpenKey(next.open) === costOpenKey(now.open)
          ? now.open
          : next.open;
      now = { ...now, ...next, ...(open !== undefined && { open }) };
      it.update({ ...props, place: now });
    },
    width: { current: wide },
  };
  const find = (tree: unknown): Drawn | undefined => {
    if (Array.isArray(tree)) return tree.map(find).find(Boolean);
    if (!tree || typeof tree !== "object" || !("props" in tree)) return;
    const element = tree as Drawn;
    if (typeof element.type === "function" && element.type.name === "Statement")
      return element;
    return find(element.props.children);
  };
  const statement = find(
    mount(CostReport as Drawn["type"], {
      report: {
        ...report,
        address: "",
        waiting: false,
        may: true,
        failed: false,
        loading: false,
        online: true,
        retry() {},
        settle: () => true,
        back: { current: null },
      },
      onOpen: () => {},
      footer: createElement("i"),
    }).tree(),
  );
  assert.ok(statement, "the page draws its card");
  const props: Props = { ...statement.props, choose: report.choose };
  /** Gives the panel its heading, as React does before any effect runs. */
  const attach = (found: Found[]) => {
    for (const { element } of found)
      if (element.props.heading) element.props.heading.current = heading;
    return found;
  };
  const it = mount(statement.type, props, (root) => {
    attach(drawn(root));
    return node;
  });
  const all = () => attach(drawn(it.tree()));
  const text = (e: Drawn) => [e.props.children].flat(9).join("");
  return {
    at: () => now,
    asked: () => asked,
    /** What was given focus since this was last asked. */
    given: () => given.splice(0),
    choose: report.choose,
    /** Presses a button, which a mouse in some browsers gives no focus. */
    press: (words: RegExp, held = true) => {
      const found = all().find(
        ({ element: e }) => e.type === "button" && words.test(text(e)),
      );
      assert.ok(found, `a button that says ${words}`);
      const currentTarget = {};
      Object.assign(globalThis.document, {
        activeElement: held ? currentTarget : null,
      });
      found.element.props.onClick({ currentTarget });
      all();
    },
    /** Where the charges are: in the table's columns, or in a panel under what. */
    charges: () => {
      const found = all();
      const of = (name: string) =>
        found.filter(
          ({ element: e }) =>
            typeof e.type === "function" && e.type.name === name,
        );
      const [panel] = of("ChargePanel");
      const rows = of("ChargeTableRows");
      assert.ok(!panel || rows.length === 0, "never both");
      const row = found.findIndex(
        ({ element: e }) => e.type === "tr" && e.props["data-open"],
      );
      const next = found
        .slice(row + 1)
        .find(({ element: e }) => e.type === "tr")?.element;
      return {
        where: panel ? "panel" : rows.length > 0 ? "table" : null,
        title: (panel ?? rows[0])?.element.props.charges.title as string,
        /** The cell the panel fills, where it stands right under its row. */
        span:
          row >= 0 && next?.props.className === "crp-panel-row"
            ? (next.props.children as Drawn).props.colSpan
            : null,
        columns: found.filter(({ element: e }) => e.type === "col").length,
      };
    },
    close: () => {
      const found = all().find(
        ({ element: e }) => e.props.className === "crp-close",
      );
      assert.ok(found, "a close button");
      found.element.props.onClick();
      all();
    },
    button: (words: RegExp) => {
      const found = all().find(
        ({ element: e }) => e.type === "button" && words.test(text(e)),
      );
      assert.ok(found, `a button that says ${words}`);
      return { ...found, words: text(found.element) };
    },
    links: () =>
      all().filter(
        ({ element: e }) =>
          e.type === "button" && e.props["data-opens"] === "left_out",
      ),
    /** The components that hold the charges, which keep what was asked of them. */
    list: () => {
      const rows = all().filter(
        ({ element: e }) => e.type === "li" && e.props["data-record"],
      );
      const row = rows.find(({ way }) =>
        way.some(
          ([type]) => (type as { name?: string }).name === "ChargePanel",
        ),
      );
      assert.ok(row, "the panel lists charges");
      return row.way.filter(([type]) => typeof type === "function");
    },
    escape: () =>
      (it.tree() as Drawn).props.onKeyDown({
        key: "Escape",
        defaultPrevented: false,
        stopPropagation() {},
      }),
    settle: () => void all(),
  };
}

const had = globalThis as { ResizeObserver?: unknown; CSS?: unknown };
beforeEach(() => {
  had.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  had.CSS = { escape: (text: string) => text };
});
afterEach(() => {
  unmountAll();
  Reflect.deleteProperty(globalThis, "ResizeObserver");
  Reflect.deleteProperty(globalThis, "CSS");
});

const WIDE = 1090;
const NARROW = 358;
const rows: [string, CostOpen][] = [
  ["an asset", { by: "asset", key: PUMP.id }],
  ["a work type", { by: "work_type", key: "corrective" }],
  ["all charges", { by: "all" }],
];

describe("swapping the dates of opened charges (#1730)", () => {
  for (const [size, wide] of [
    ["wide", WIDE],
    ["narrow", NARROW],
  ] as const)
    for (const [name, open] of rows)
      it(`keeps the pressed control, and starts a new list: ${name}, ${size}`, () => {
        const page = card(wide, { open });
        const swap = /^Show \d.* (Nov|Dec)$/;
        for (const earlier of [true, false, true]) {
          const pressed = page.button(swap);
          const list = page.list();
          pressed.element.props.onClick();
          assert.equal(page.at().earlier, earlier);
          const after = page.button(swap);
          assert.notEqual(
            after.words,
            pressed.words,
            "it offers the other dates",
          );
          assert.deepEqual(after.way, pressed.way, "the same control is drawn");
          assert.notDeepEqual(page.list(), list, "Show all starts again");
          assert.equal(page.asked(), 0, "nothing else takes focus");
        }
        page.escape();
        assert.equal(page.at().open, null);
      });

  it("still goes to the heading from one left-out link to the other", () => {
    const page = card(WIDE, { open: { by: "left_out" } });
    for (const [turn, earlier] of [true, false, true].entries()) {
      const [now, before] = page.links();
      assert.ok(now && before, "a link for each period");
      (earlier ? before : now).element.props.onClick();
      page.links();
      assert.equal(page.at().earlier, earlier);
      assert.equal(page.asked(), turn + 1);
    }
  });
});

const TO_NOV = /^Show 3 to 30 Nov$/;
const TO_DEC = /^Show 1 to 28 Dec$/;
const ROWS = rows.slice(0, 2);

describe("a row open at the earlier dates, in Where it went (#1730)", () => {
  for (const [name, open] of ROWS) {
    const key = costOpenKey(open);
    const inPanel = (page: ReturnType<typeof card>) => {
      const { where, title, span, columns } = page.charges();
      assert.equal(where, "panel");
      assert.match(title, /, 3 to 30 Nov$/, "the heading names the dates");
      // Compared, so with shares and the earlier amounts, and never a gap.
      assert.equal(columns, 9);
      assert.equal(span, columns, "under its row, across every column");
    };
    const inColumns = (page: ReturnType<typeof card>) => {
      const { where, title, span } = page.charges();
      assert.deepEqual([where, span], ["table", null]);
      assert.match(title, /, 1 to 28 Dec$/);
    };

    it(`shows their dates in the panel: ${name}`, () => {
      const page = card(WIDE, { open });
      page.press(TO_NOV);
      page.choose({ view: "spend" });
      inPanel(page);
      assert.deepEqual([page.at().open, page.at().earlier], [open, true]);
      assert.deepEqual(page.given(), [], "choosing a view moves no focus");
    });

    it(`goes back to the table's columns, and focus to the row: ${name}`, () => {
      const page = card(WIDE, { view: "spend", open, earlier: true });
      inPanel(page);
      page.press(TO_DEC);
      inColumns(page);
      assert.deepEqual(page.given(), [`${key} 0`]);
      page.choose({ view: "change" });
      page.press(TO_NOV);
      page.choose({ view: "spend" });
      inPanel(page);
      assert.deepEqual(page.given(), []);
      page.escape();
      page.settle();
      assert.equal(page.at().open, null);
      assert.deepEqual(page.given(), [`${key} 0`]);
    });

    it(`reads the same from an address: ${name}`, () => {
      const at = place({ view: "spend", open, earlier: true });
      const address = costReportAddress(
        "0c000000-0000-4000-8000-000000000001",
        at,
      );
      const link = costReportLink(new URL(address, "http://hum.test").search);
      assert.deepEqual([link?.place.open, link?.place.earlier], [open, true]);
      inPanel(card(WIDE, { ...link?.place }));
    });

    it(`keeps the swap control in the lists: ${name}`, () => {
      const page = card(NARROW, { view: "spend", open, earlier: true });
      const pressed = page.button(TO_DEC);
      const list = page.list();
      page.press(TO_DEC);
      assert.deepEqual(page.button(TO_NOV).way, pressed.way);
      assert.notDeepEqual(page.list(), list);
      assert.deepEqual(page.given(), []);
    });

    it(`stays in the table's columns where no earlier charges are given: ${name}`, () => {
      const none = { ...answer, previous: null, withheld: null };
      none.dates = { ...none.dates, previous: null };
      for (const value of [none, blind(), answerOf(unrated(), november())])
        inColumns(card(WIDE, { view: "spend", open, earlier: true }, value));
    });
  }
});

describe("Show all, once pressed, is gone (#1730)", () => {
  for (const [view, open, next] of [
    ["change", { by: "asset", key: PUMP.id }, "heading"],
    ["change", { by: "work_type", key: "corrective" }, "heading"],
    ["change", { by: "all" }, "heading"],
    ["spend", { by: "all" }, "heading"],
    ["spend", { by: "asset", key: PUMP.id }, `asset:${PUMP.id} 0`],
    ["spend", { by: "work_type", key: "corrective" }, "work_type:corrective 0"],
  ] as const)
    it(`gives focus to ${next} in ${view}, and the page stays still: ${open.by}`, () => {
      const page = card(WIDE, { view, open });
      page.press(/^Show all \d/);
      assert.deepEqual(page.given(), [`${next}, no scroll`]);
      page.press(/^Show all \d/, false);
      assert.deepEqual(page.given(), [], "focus that was elsewhere stays");
    });
});

describe("closing what was left out (#1730)", () => {
  const [NOW, BEFORE] = ["left_out 0", "left_out 1"];
  const follow = (page: ReturnType<typeof card>, n: number) => {
    page.links()[n]?.element.props.onClick();
    page.settle();
  };
  const ends = {
    Escape: (page: ReturnType<typeof card>) => {
      page.escape();
      page.settle();
    },
    Close: (page: ReturnType<typeof card>) => page.close(),
  };
  for (const [how, end] of Object.entries(ends)) {
    for (const wide of [WIDE, NARROW])
      it(`returns to the link that was used: ${how}, ${wide}`, () => {
        const page = card(wide, {});
        for (const [n, link] of [NOW, BEFORE, NOW].entries()) {
          follow(page, n % 2);
          assert.equal(page.at().earlier, link === BEFORE);
          end(page);
          assert.equal(page.at().open, null);
          assert.deepEqual(page.given(), ["heading", link]);
        }
      });

    it(`returns to it after its dates were swapped: ${how}`, () => {
      for (const [n, swap, link] of [
        [1, TO_DEC, BEFORE],
        [0, TO_NOV, NOW],
      ] as const) {
        const page = card(WIDE, {});
        follow(page, n);
        page.press(swap);
        end(page);
        assert.deepEqual(page.given(), ["heading", link]);
      }
    });

    it(`goes to the link for the open dates where none was used: ${how}`, () => {
      for (const [earlier, link] of [
        [true, BEFORE],
        [false, NOW],
      ] as const) {
        const page = card(WIDE, { open: { by: "left_out" }, earlier });
        end(page);
        assert.deepEqual(page.given(), [link]);
      }
    });
  }

  it("returns to the last one used of the two", () => {
    const page = card(WIDE, {});
    follow(page, 0);
    follow(page, 1);
    ends.Escape(page);
    assert.deepEqual(page.given(), ["heading", "heading", BEFORE]);
  });

  it("stays on the link that closes it", () => {
    const page = card(WIDE, {});
    follow(page, 1);
    page.press(TO_DEC);
    follow(page, 0);
    assert.equal(page.at().open, null);
    assert.deepEqual(page.given(), ["heading", NOW]);
  });

  it("says only the link whose dates are open is expanded", () => {
    const page = card(WIDE, {});
    const expanded = () =>
      page.links().map(({ element: e }) => e.props["aria-expanded"]);
    assert.deepEqual(expanded(), [false, false]);
    follow(page, 1);
    assert.deepEqual(expanded(), [false, true]);
    page.press(TO_DEC);
    assert.deepEqual(expanded(), [true, false]);
  });
});
