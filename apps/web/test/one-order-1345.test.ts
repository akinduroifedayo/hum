import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { workOrdersCopy } from "../src/work-orders-copy.ts";
import {
  defaultOrderDisplay,
  type OrderDisplay,
} from "../src/work-orders-model.ts";
import { drawPage, job, type Props, type Use } from "./work-orders-page.ts";

// The page's clock is Tuesday 22 December 2026, 10:00 in Chicago.
const orders = [
  job("spring", { finish_by: "2027-03-01T15:00:00Z", priority: 1 }),
  job("friday", { finish_by: "2026-12-25T15:00:00Z", priority: 2 }),
  job("newYear", { finish_by: "2026-12-30T15:00:00Z", priority: 2 }),
  job("tonight", { finish_by: "2026-12-23T01:00:00Z", priority: 3 }),
  job("noon", { finish_by: "2026-12-22T18:00:00Z", priority: 3 }),
  job("late", { finish_by: "2026-12-20T15:00:00Z", priority: 4 }),
];
const without = (...folded: string[]): OrderDisplay => ({
  ...defaultOrderDisplay,
  folded,
});
const byPriority: OrderDisplay = { ...defaultOrderDisplay, group: "priority" };

const draw = (width: number, opening: string | null, display: OrderDisplay) => {
  const { html, drawn } = drawPage({
    orders,
    width,
    opening,
    choices: { display },
  });
  const headings = [
    ...html.matchAll(
      /<(th|h2|h3)\b[^>]*class="[^"]*(?:wo-set-heading|nq-head)[^"]*"[^>]*>(.*?)<\/\1>/g,
    ),
  ].map(([, , words = ""]) => ({
    label: /(?:^|>)([^<>]+)</.exec(words)?.[1],
    open: /<button[^>]*aria-expanded="(\w+)"/.exec(words)?.[1],
  }));
  const pager = drawn.findLast(({ props }) => "pager" in props)?.props.pager as
    | { prev: string | null; next: string | null }
    | null
    | undefined;
  return {
    html,
    drawn,
    headings,
    pager,
    rows: [...html.matchAll(/data-work-id="(\w+)"/g)].map(([, id]) => id),
  };
};

/** The row an arrow key moves to from `id` in the list beside the record. */
function arrowFrom(
  drawn: { props: Props }[],
  id: string,
  key: "ArrowDown" | "ArrowUp",
) {
  let reached: string | null = null;
  const row = drawn.findLast(
    ({ props }) => props["data-work-id"] === id && "onKeyDown" in props,
  );
  Object.assign(globalThis, { CSS: { escape: String } });
  assert.ok(row);
  (row.props.onKeyDown as (event: unknown) => void)({
    key,
    preventDefault() {},
    currentTarget: {
      closest: () => ({
        querySelector: (selector: string) => {
          reached = /data-work-id="(\w+)"/.exec(selector)?.[1] ?? null;
          return null;
        },
      }),
    },
  });
  return reached;
}

describe("one order for the table, both lists, the pager and the arrow keys (#1345)", () => {
  it("skips a group folded in the table when the record steps on or back", () => {
    const folded = without("thisWeek");
    assert.deepEqual(draw(1280, null, folded).rows, [
      "late",
      "noon",
      "tonight",
      "newYear",
      "spring",
    ]);
    assert.deepEqual(draw(1280, "tonight", folded).pager, {
      prev: "noon",
      next: "newYear",
    });
    assert.deepEqual(draw(1280, "newYear", folded).pager, {
      prev: "tonight",
      next: "spring",
    });
  });

  it("steps from a record in a folded group to the nearest rows on show", () => {
    assert.deepEqual(draw(1280, "friday", without("thisWeek")).pager, {
      prev: "tonight",
      next: "newYear",
    });
    assert.deepEqual(draw(1280, "late", without("late", "today")).pager, {
      prev: null,
      next: "friday",
    });
  });

  it("shows the same headings, folds and rows at every width and beside a record", () => {
    for (const display of [
      defaultOrderDisplay,
      without("late", "nextWeek"),
      byPriority,
      { ...byPriority, folded: ["priority:2"] },
      { ...defaultOrderDisplay, group: "status" as const },
    ]) {
      const table = draw(1280, null, display);
      assert.ok(table.headings.length > 0);
      for (const [width, opening] of [
        [1280, "tonight"],
        [1024, "tonight"],
        [767, null],
        [390, null],
      ] as const) {
        const list = draw(width, opening, display);
        const where = `${width} ${opening} ${JSON.stringify(display)}`;
        assert.deepEqual(list.headings, table.headings, where);
        assert.deepEqual(list.rows, table.rows, where);
      }
    }
  });

  it("moves the arrow keys over a folded group", () => {
    const { drawn } = draw(1280, "tonight", without("thisWeek"));
    assert.equal(arrowFrom(drawn, "tonight", "ArrowDown"), "newYear");
    assert.equal(arrowFrom(drawn, "newYear", "ArrowUp"), "tonight");
  });

  it("can clear a chosen group on a narrow screen, where columns have no use", () => {
    const { html, drawn } = draw(390, null, byPriority);
    const chip = (name: string) =>
      drawn.findLast(({ props }) => props.name === name && "onClear" in props)
        ?.props;
    assert.equal(chip("Group by")?.active, true);
    assert.equal(chip("Columns"), undefined);
    // The bar that holds both is for the table.
    assert.doesNotMatch(html, /class="wo-display"/);
  });

  it("keeps a list whose every group is folded, so each can be opened again", () => {
    const all = without("late", "today", "thisWeek", "nextWeek", "later");
    for (const [width, opening] of [
      [1280, "noon"],
      [390, null],
    ] as const) {
      const { headings, rows } = draw(width, opening, all);
      assert.deepEqual(rows, []);
      assert.deepEqual(
        headings.map(({ open }) => open),
        ["false", "false", "false", "false", "false"],
      );
    }
  });
});

describe("a list that a search emptied", () => {
  it("keeps its headings over the words and the way back (#1353)", () => {
    const { html } = drawPage({
      orders: [job("A"), job("B")],
      width: 1440,
      choices: { query: "nothing like this" },
    });
    assert.match(html, /<thead/);
    const [, below = ""] = html.split("</thead>");
    assert.ok(below.includes(workOrdersCopy.noResults("nothing like this")));
    assert.ok(below.includes(workOrdersCopy.clearSearch));
    assert.doesNotMatch(html, /wo-list-foot/);
  });
});

describe("the tabs over the lists", () => {
  it("counts the open work orders in the list beside a record, and not over the board", () => {
    const tab = (opening: string | null, uses?: Use[]) =>
      [
        ...drawPage({
          orders,
          width: 1280,
          opening,
          choices: { display: defaultOrderDisplay },
          uses,
        }).html.matchAll(/aria-label="(Work orders[^"]*)"/g),
      ].map((match) => match[1]);
    const openFilters: Use = {
      what: "the list's filters",
      when: (type, props) =>
        type === "button" && props["aria-label"] === "Filters",
      fire: (props) => (props.onClick as () => void)(),
    };
    assert.ok(tab("tonight", [openFilters]).includes("Work orders 6"));
    const board = tab(null);
    assert.ok(board.includes("Work orders"));
    assert.ok(!board.some((name) => /\d/.test(name ?? "")));
  });
});
