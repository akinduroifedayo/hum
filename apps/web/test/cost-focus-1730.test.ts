import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  type CostOpen,
  type CostPlace,
  costOpenKey,
} from "@hum/session/cost-page";
import {
  answerOf,
  december,
  november,
  PUMP,
  place,
  posting,
} from "../../../packages/session/test/cost-page-fixture.ts";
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
    /^(Charge|Change|Headline|Panel|Show|Waterfall)/.test(element.type.name)
      ? mount(element.type, element.props).tree()
      : element.props.children;
  return [{ element, way }, ...drawn(under, way)];
}

/** The card under the page, as its own hooks run it, `wide` pixels across. */
function card(wide: number, first: Partial<CostPlace>) {
  let now = place({ view: "change", ...first });
  let asked = 0;
  const heading = { scrollIntoView() {}, focus: () => void asked++ };
  const report = {
    shown: { scope: "s", asked: "a", value: answer },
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
  const it = mount(statement.type, props);
  const all = () => {
    const tree = it.tree();
    const found = drawn(tree);
    for (const { element } of found)
      if (element.props.heading) element.props.heading.current = heading;
    return found;
  };
  const text = (e: Drawn) => [e.props.children].flat(9).join("");
  return {
    at: () => now,
    asked: () => asked,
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
  };
}

const had = globalThis as { ResizeObserver?: unknown; CSS?: unknown };
beforeEach(() => {
  had.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});
afterEach(() => {
  unmountAll();
  Reflect.deleteProperty(globalThis, "ResizeObserver");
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
