import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type Drawn, mount, one, unmountAll } from "./drive-component.ts";

const { useFolded } = await import("../src/shell/FilterFold.tsx");

// A row of controls in a page too small to run a browser in: it knows which of
// them are drawn, which has focus and which has its menu open. Taking away the
// one with focus gives focus to the page, as a browser does.
const page = "page";
const filter = "filter";
const foldButton = "filter button";
const foldedFilter = "filter in the opened row";

class Box {
  children: Box[] = [];
  offsetTop = 0;
  offsetHeight = 32;
}

function register(need = 700, minWidth?: number) {
  let width = 1000;
  let focus = page;
  let menu: "shut" | "open" | "leaving" = "shut";
  let label = 0;
  let resized = () => {};
  let asked = 0;
  const frames = new Map<number, () => void>();
  const heard: Record<string, () => void> = {};
  Object.assign(globalThis, {
    HTMLElement: Box,
    getComputedStyle: () => ({ display: "block" }),
    ResizeObserver: class {
      constructor(run: () => void) {
        resized = run;
      }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: (run: () => void) => {
      frames.set(++asked, run);
      return asked;
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
    document: {
      get activeElement() {
        return focus;
      },
      querySelector: (what: string) =>
        what === "[data-exiting]" && menu === "leaving" ? {} : null,
      addEventListener: (name: string, run: () => void) => {
        heard[name] = run;
      },
      removeEventListener: () => {},
    },
  });
  const Row = () => {
    const [ref, folded] = useFolded(...((minWidth ? [minWidth] : []) as []));
    return { type: "div", props: { ref, folded } };
  };
  const row = mount(Row as Drawn["type"], {});
  const folded = (): boolean => {
    const now: boolean = one(row.tree(), "div").props.folded;
    const gone = now ? [filter] : [foldButton, foldedFilter];
    if (gone.includes(focus)) focus = page;
    return now;
  };
  const search = new Box();
  const controls = new Box();
  Object.defineProperty(controls, "offsetTop", {
    get: () => (!folded() && width < need + label ? 40 : 0),
  });
  one(row.tree(), "div").props.ref({
    children: [search, controls],
    get clientWidth() {
      return width;
    },
    contains: (it: string) => [filter, foldButton, foldedFilter].includes(it),
    querySelector: () => (menu === "open" ? {} : null),
  });
  return {
    folded,
    focus() {
      folded();
      return focus;
    },
    resize(to: number) {
      folded();
      width = to;
      resized();
      return folded();
    },
    go(to: string) {
      folded();
      focus = page;
      heard.focusout?.();
      focus = to;
      if (to !== page) heard.focusin?.();
      folded();
    },
    menu(to: typeof menu) {
      menu = to;
      row.update({});
      folded();
    },
    /** The chosen option's words are longer than the ones they replace. */
    choose(more: number) {
      label = more;
      row.update({});
      folded();
    },
    frame(times = 1) {
      for (let i = 0; i < times; i++) {
        const due = [...frames.values()];
        frames.clear();
        for (const run of due) run();
        folded();
      }
    },
  };
}

afterEach(unmountAll);

for (const [name, minWidth] of [
  ["the width its controls need", undefined],
  ["a set width", 700],
] as const)
  describe(`A row of filters that folds at ${name} (#1353)`, () => {
    it("folds and unfolds with the page when nobody is using it", () => {
      const row = register(700, minWidth);
      assert.equal(row.folded(), false);
      assert.equal(row.resize(500), true);
      assert.equal(row.resize(1000), false);
    });

    it("keeps a focused filter while the page narrows, then folds", () => {
      const row = register(700, minWidth);
      row.go(filter);
      assert.equal(row.resize(500), false);
      assert.equal(row.focus(), filter);
      row.go("list");
      row.frame(4);
      assert.equal(row.folded(), true);
      assert.equal(row.focus(), "list");
    });

    it("keeps the focused filter button while the page widens, then unfolds", () => {
      const row = register(700, minWidth);
      row.resize(500);
      row.go(foldButton);
      assert.equal(row.resize(1000), true);
      assert.equal(row.focus(), foldButton);
      row.go("list");
      row.frame(4);
      assert.equal(row.folded(), false);
    });

    it("keeps a filter inside the opened row while the page widens", () => {
      const row = register(700, minWidth);
      row.resize(500);
      row.go(foldedFilter);
      assert.equal(row.resize(1000), true);
      row.go(foldButton);
      row.frame(4);
      assert.equal(row.folded(), true);
      row.go(page);
      row.frame(4);
      assert.equal(row.folded(), false);
    });

    it("keeps a filter whose menu is open, both ways, until focus is back and leaves", () => {
      for (const [from, to] of [
        [1000, 500],
        [500, 1000],
      ] as const) {
        const row = register(700, minWidth);
        row.resize(from);
        const was = row.folded();
        row.menu("open");
        row.go("menu option");
        assert.equal(row.resize(to), was);
        // The menu goes, and focus is on the page until it comes back.
        row.menu("leaving");
        row.go(page);
        row.frame(6);
        assert.equal(row.folded(), was);
        row.menu("shut");
        row.frame();
        assert.equal(row.folded(), was);
        const trigger = was ? foldedFilter : filter;
        row.go(trigger);
        row.frame(4);
        assert.equal(row.focus(), trigger);
        assert.equal(row.folded(), was);
        row.go("list");
        row.frame(4);
        assert.equal(row.folded(), !was);
        unmountAll();
      }
    });
  });

describe("A chosen filter with longer words (#1353)", () => {
  it("folds the row only after focus is back on the filter and leaves it", () => {
    const row = register(700);
    row.resize(720);
    row.go(filter);
    row.menu("open");
    row.go("menu option");
    row.menu("leaving");
    row.choose(60);
    row.go(page);
    row.menu("shut");
    row.frame();
    assert.equal(row.folded(), false);
    row.go(filter);
    row.frame(4);
    assert.equal(row.focus(), filter);
    row.go("list");
    row.frame(4);
    assert.equal(row.folded(), true);
  });
});
