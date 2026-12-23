import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import type { Priority, WorkOrder } from "@hum/session";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import {
  type QueueChoices,
  queueList,
} from "../src/work-orders/queue-groups.ts";
import { filtersBeyondTab } from "../src/work-orders/queue-tabs.ts";
import {
  defaultOrderDisplay,
  initialQueue,
  nextOrderSort,
  type OrderDisplay,
  type QueueFilters,
  queueOf,
  toggleOrderGroup,
} from "../src/work-orders-model.ts";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    // The table reads the window's width from here, and there is no window.
    if (url.endsWith("/work-orders/RecordPage.tsx"))
      return {
        format: "module",
        source: "export const useRecordWidth = () => 'single';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { GroupedRows } = await import("../src/work-orders/QueueRows.tsx");
const { OrderTable, useOrderRegister } = await import(
  "../src/work-orders/OrderTable.tsx"
);
const page = readFileSync(
  new URL("work-orders/WorkOrdersPage.tsx", src),
  "utf8",
);

const order = (id: string, finish_by: string): WorkOrder =>
  ({ id, finish_by, status: "planned", readiness: [] }) as unknown as WorkOrder;

// Tuesday 22 December 2026, 10:00 in New York.
const now = new Date("2026-12-22T15:00:00Z");
const orders = [
  order("spring", "2027-03-01T15:00:00Z"),
  order("late", "2026-12-20T15:00:00Z"),
  order("today", "2026-12-22T20:00:00Z"),
  order("alsoLate", "2026-12-21T15:00:00Z"),
];

const none: QueueChoices = {
  view: "open",
  sorted: false,
  narrowed: false,
  searching: false,
  grouped: false,
};
const drawn = (chosen: QueueChoices) => {
  const List = () => {
    const { sets, orders: shown } = useOrderRegister(
      queueList(orders, chosen, now, "America/New_York"),
      defaultOrderDisplay,
      { shifts: [], people: [] },
    );
    return createElement(GroupedRows, {
      sets,
      orders: shown,
      onFold: () => {},
      level: 2,
      row: ({ id }: WorkOrder) =>
        createElement("li", { key: id, "data-row": id }),
    });
  };
  return renderToStaticMarkup(createElement(List));
};
const rowsIn = (html: string) =>
  [...html.matchAll(/data-row="(\w+)"/g)].map(([, id]) => id);

describe("rows under their finish times (#1345)", () => {
  it("gives each group one heading with its count, and each order one row", () => {
    const html = drawn(none);
    assert.deepEqual(
      [...html.matchAll(/<h2 class="([^"]+)">(.*?)<\/h2>/g)].map(
        ([, name, words]) => [name, words?.replace(/(<[^>]+>)+/g, "|")],
      ),
      [
        ["nq-head is-late", "|Late|2|2 work orders|"],
        ["nq-head", "|Today|1|1 work order|"],
        ["nq-head", "|Later|1|1 work order|"],
      ],
    );
    assert.deepEqual(rowsIn(html), ["late", "alsoLate", "today", "spring"]);
  });

  it("draws one run with no heading when a choice orders the list", () => {
    const html = drawn({ ...none, sorted: true });
    assert.doesNotMatch(html, /<h2|nq-group/);
    assert.deepEqual(rowsIn(html), ["spring", "late", "today", "alsoLate"]);
  });

  it("folds the group whose heading is pressed", () => {
    const folded: string[] = [];
    const heads = GroupedRows({
      sets: ["late", "priority:2"].map((id) => ({
        id,
        label: id,
        open: true,
        orders,
      })),
      orders,
      onFold: (id) => folded.push(id),
      level: 3,
      row: () => null,
    }) as ReactElement<{
      children: [ReactElement<{ children: ReactElement<{ onClick(): void }> }>];
    }>[];
    for (const head of heads)
      head.props.children[0].props.children.props.onClick();
    assert.deepEqual(folded, ["late", "priority:2"]);
  });
});

// The server's order is priority first, whatever the finish.
const job = (code: number, id: string, finish: string, more = {}) =>
  ({
    ...order(id, finish),
    code: `WO-${code}`,
    title: id,
    lead_id: null,
    scheduled_day: null,
    scheduled_shift_id: null,
    ...more,
  }) as unknown as WorkOrder;
const jobs = [
  job(6, "late", "2026-12-20T15:00:00Z", { priority: 4 }),
  job(5, "tonight", "2026-12-22T23:00:00Z", { priority: 3, status: "on_hold" }),
  job(4, "noon", "2026-12-22T17:00:00Z", {
    priority: 3,
    status: "in_progress",
  }),
  job(3, "friday", "2026-12-25T15:00:00Z", { priority: 2 }),
  job(2, "newYear", "2026-12-30T15:00:00Z", { priority: 2 }),
  job(1, "spring", "2027-03-01T15:00:00Z", { priority: 1 }),
  job(7, "shutFirst", "2026-12-18T15:00:00Z", {
    status: "closed",
    status_since: "2026-12-10T15:00:00Z",
  }),
  job(8, "shutLast", "2026-12-21T15:00:00Z", {
    status: "closed",
    status_since: "2026-12-19T15:00:00Z",
  }),
];
const soonest = ["late", "noon", "tonight", "friday", "newYear", "spring"];
const urgent = ["spring", "friday", "newYear", "tonight", "noon", "late"];

/** The full-width table, and the list beside a record, for the same choices. */
function shownFor({
  view = "open",
  query = "",
  chosen = [],
  display = defaultOrderDisplay,
  ...more
}: Partial<QueueFilters> & {
  view?: "open" | "closed";
  query?: string;
  chosen?: Priority[];
  display?: OrderDisplay;
} = {}) {
  const filters = { ...initialQueue, ...more };
  const queue = queueList(
    queueOf(jobs, view, query, chosen, filters).rows,
    {
      view,
      sorted: filters.sort !== null,
      narrowed: filtersBeyondTab(view, filters, chosen),
      searching: query !== "",
      grouped: display.group !== null,
    },
    now,
    "America/New_York",
  );
  const found = { split: "", list: [""] };
  const Page = () => {
    const register = useOrderRegister(queue, display, {
      shifts: [],
      people: [],
    });
    found.split = register.orders[0]?.id ?? "";
    found.list = register.orders.map(({ id }) => id);
    return createElement(OrderTable, {
      register,
      display,
      filters,
      dense: false,
      onDisplay: () => {},
      change: () => {},
      preview: () => null,
      actions: () => null,
      cells: (row: WorkOrder) =>
        ({
          workOrder: createElement("i", { "data-row": row.id }),
        }) as ReturnType<Parameters<typeof OrderTable>[0]["cells"]>,
    });
  };
  const html = renderToStaticMarkup(createElement(Page));
  return {
    ...found,
    headings: [...html.matchAll(/<th scope="rowgroup"[^>]*>(.*?)<\/th>/g)].map(
      ([, words]) =>
        words
          ?.replace(/<[^>]+>/g, " ")
          .trim()
          .replace(/\s+/g, " "),
    ),
    table: rowsIn(html),
  };
}

describe("the full-width table (#1345)", () => {
  it("opens on every open job once, under its finish time, soonest first", () => {
    const { headings, table } = shownFor();
    assert.deepEqual(headings, [
      "Late 1 job",
      "Today 2 jobs",
      "This week 1 job",
      "Next week 1 job",
      "Later 1 job",
    ]);
    assert.deepEqual(table, soonest);
  });

  it("leaves out a group with nothing in it, on a tab too", () => {
    const { headings, table } = shownFor({ statuses: ["in_progress"] });
    assert.deepEqual([headings, table], [["Today 1 job"], ["noon"]]);
  });

  it("keeps the order and place of a job opened from it and left again", () => {
    for (const choice of [
      {},
      { chosen: [2 as const] },
      { query: "n" },
      { mine: true },
      { sort: nextOrderSort(null, "priority") },
      { display: { ...defaultOrderDisplay, group: "status" as const } },
      { view: "closed" as const },
    ]) {
      const { table, list, split } = shownFor(choice);
      assert.deepEqual(list, table, JSON.stringify(choice));
      assert.equal(split, table[0] ?? "");
    }
  });

  it("lets a chosen sort win, priority among them", () => {
    const up = nextOrderSort(null, "priority");
    const { headings, table } = shownFor({ sort: up });
    assert.deepEqual([headings, table], [[], urgent]);
    assert.equal(
      shownFor({ sort: nextOrderSort(up, "priority") }).table[0],
      "late",
    );
  });

  it("drops the headings for a filter or a search, and stays soonest first", () => {
    for (const [choice, rows] of [
      [{ chosen: [2 as const, 4 as const] }, ["late", "friday", "newYear"]],
      [{ statuses: ["on_hold" as const] }, ["tonight"]],
      [{ query: "WO-" }, soonest],
    ] as const) {
      const { headings, table } = shownFor(choice as object);
      assert.deepEqual([headings, table], [[], rows]);
    }
  });

  it("lets a chosen group win, priority among them", () => {
    const { headings, table } = shownFor({
      display: { ...defaultOrderDisplay, group: "priority" },
    });
    assert.deepEqual(headings, [
      "Priority 1 1 job",
      "Priority 2 2 jobs",
      "Priority 3 2 jobs",
      "Priority 4 1 job",
    ]);
    assert.deepEqual(table, urgent);
  });

  it("leaves closed work newest first", () => {
    const { headings, table } = shownFor({ view: "closed" });
    assert.deepEqual([headings, table], [[], ["shutLast", "shutFirst"]]);
  });

  it("folds a finish group as it folds a chosen one, for the list and the pager too", () => {
    const { headings, table, list, split } = shownFor({
      display: toggleOrderGroup(defaultOrderDisplay, "late"),
    });
    assert.equal(headings[0], "Late 1 job");
    assert.deepEqual(table, soonest.slice(1));
    assert.equal(split, "noon");
    assert.deepEqual(list, table);
  });

  it("opens its first row from the page, and keeps its clock while nothing is open", () => {
    assert.match(page, /const first = register\.orders\[0\];/);
    assert.match(
      page,
      /useEffect\(\(\) => \{\s*setNowIso\(new Date\(\)\.toISOString\(\)\);\s*const id = setInterval/,
    );
    assert.match(
      page,
      /shown === "open" && display\.group === null\s*\? t\("web\.orderPage\.soonestFirst"\)/,
    );
    assert.match(
      page,
      /pendingScroll\.current\.list = scrolled\.current\.list;/,
    );
  });
});
