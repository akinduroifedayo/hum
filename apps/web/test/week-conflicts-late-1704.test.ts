import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { JobConflict, WeekTile as WeekTileData } from "@hum/session";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  unmountAll,
} from "./drive-component.ts";
import { order, WEEK } from "./week-fixtures.ts";

const { ConflictCheck, ConflictList } = await import(
  "../src/planner/Conflicts.tsx"
);
const { WeekBlock, WeekTile } = await import("../src/planner/WeekPmTiles.tsx");

// #1704: the week is in use before a slow check answers. What it finds then
// must not move or redraw what a Planner is about to press.
const idle = { pending: false, late: false, note: null };
const check = (now: Partial<typeof idle>) =>
  Object.assign(ConflictCheck, { _currentValue: { ...idle, ...now } });
afterEach(() => {
  check({});
  unmountAll();
});

const conflict: JobConflict = {
  key: "time-0",
  kind: "overlap",
  reason: "Dana Reyes is planned on both from Mon 14 Dec, 09:30 to 11:00.",
  own: null,
  jobs: [{ id: "wo-2", label: "WO-2 · Service the fan", detail: null }],
};
const tile: WeekTileData = {
  kind: "single",
  id: "wo-1",
  order: order({ title: "Reseal the pump" }),
  hours: 2,
  ready: true,
  unmet: [],
  unmetLabels: [],
  placeLabel: "",
  pm: null,
};
const text = (tree: unknown): string =>
  Array.isArray(tree)
    ? tree.map(text).join(" ")
    : typeof tree === "string"
      ? tree
      : tree && typeof tree === "object" && "props" in tree
        ? text((tree as Drawn).props.children)
        : "";
const said = (tree: unknown) => text(tree).replace(/\s+/g, " ").trim();

describe("a full tile drawn before the week's first answer (#1704)", () => {
  const list = (conflicts: JobConflict[]) =>
    ({ conflicts, onOpenOrder: () => {} }) as const;
  it("keeps one row: checking, then the conflicts to open in place", () => {
    check({ pending: true });
    const drawn = mount(ConflictList as Drawn["type"], list([]));
    assert.equal(said(drawn.tree()), "Checking for conflicts…");
    check({ late: true });
    drawn.update(list([conflict]));
    const row = () => elements(drawn.tree()).find((e) => e.type === "button");
    assert.equal(said(row()), "Show 1 conflict");
    assert.equal(row()?.props["aria-expanded"], false);
    const items = () =>
      elements(drawn.tree()).filter((e) => nameOf(e) === "ConflictItems");
    assert.equal(items().length, 0, "nothing below it moves by itself");
    row()?.props.onClick();
    assert.equal(items().length, 1);
    assert.equal(row()?.props["aria-expanded"], true);
  });

  it("says when none were found, and when it couldn't check", () => {
    for (const [now, words] of [
      [{ late: true }, "No conflicts found"],
      [{ note: "failed" }, "Couldn’t check this week for conflicts."],
    ] as const) {
      check({ pending: true });
      const drawn = mount(ConflictList as Drawn["type"], list([]));
      drawn.tree();
      check(now as Partial<typeof idle>);
      drawn.update(list([]));
      assert.equal(said(drawn.tree()), words);
    }
  });

  it("lists them at once when the answer was quick, or came first", () => {
    check({ pending: true });
    const quick = mount(ConflictList as Drawn["type"], list([]));
    quick.tree();
    check({});
    quick.update(list([conflict]));
    assert.equal(nameOf(quick.tree() as Drawn), "ConflictItems");
    // A slow refresh later doesn't fold a list that is open.
    check({ late: true });
    quick.update(list([conflict]));
    assert.equal(nameOf(quick.tree() as Drawn), "ConflictItems");
    const after = mount(ConflictList as Drawn["type"], list([conflict]));
    assert.equal(nameOf(after.tree() as Drawn), "ConflictItems");
  });

  it("never swaps the box round a tile's button, so focus stays", () => {
    const shape = (conflicts: JobConflict[]) => {
      const set = mount(WeekTile as Drawn["type"], {
        tile,
        day: WEEK,
        weekStart: WEEK,
        breakInName: null,
        conflicts,
        onOpenOrder: () => {},
        onOpen: () => {},
      }).tree() as Drawn;
      const box = mount(set.type, set.props).tree() as Drawn;
      return [box.type, (box.props.children as Drawn[])[0]?.type];
    };
    assert.deepEqual(shape([]), ["div", "button"]);
    assert.deepEqual(shape([conflict]), ["div", "button"]);
  });
});

describe("a compact block's mark when the answer is slow (#1704)", () => {
  const props = (kind: "overlap" | null, isBreakIn = false) => ({
    tile,
    day: WEEK,
    weekStart: WEEK,
    isBreakIn,
    conflict: kind,
  });
  const mark = (first: ReturnType<typeof props>) => {
    const markOf = (p: ReturnType<typeof props>) => {
      const found = elements(mount(WeekBlock as Drawn["type"], p).tree()).find(
        (e) => nameOf(e) === "BlockMark",
      );
      assert.ok(found);
      return found;
    };
    const drawn = mount(markOf(first).type, markOf(first).props);
    return {
      tree: () => drawn.tree() as Drawn | null,
      next: (p: ReturnType<typeof props>) => drawn.update(markOf(p).props),
    };
  };
  it("says it is checking, then names the conflict on the same line", () => {
    check({ pending: true });
    const block = mark(props(null));
    assert.equal(said(block.tree()), "Checking…");
    check({ late: true });
    block.next(props("overlap"));
    assert.equal(said(block.tree()), "Overlap");
    assert.match(block.tree()?.props.className, /pw-block-late/);
    assert.equal(block.tree()?.props.title, "Overlap");
  });
  it("draws a quick answer as before", () => {
    check({ pending: true });
    const block = mark(props(null));
    block.tree();
    check({});
    block.next(props("overlap"));
    assert.equal(block.tree()?.props.className, "pw-block-mark is-amber");
  });
  it("leaves a mark that outranks it alone", () => {
    check({ pending: true });
    const block = mark(props(null, true));
    assert.equal(nameOf(block.tree() as Drawn), "BreakInMarker");
    check({ late: true });
    block.next(props("overlap", true));
    assert.equal(nameOf(block.tree() as Drawn), "BreakInMarker");
  });
});
