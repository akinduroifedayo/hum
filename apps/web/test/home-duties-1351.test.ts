import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type PlannerHomeState,
  plannerCapacity,
  type Shortage,
  type ShortageBoard,
  type ShortageTarget,
  type SiteCrew,
  shortageView,
  type WorkOrder,
} from "@hum/session";
import {
  createSiteHome,
  type SiteHomeView,
  siteHomeView,
} from "@hum/session/site-home";
import type {
  ReadSiteFigure,
  SiteFigureId,
} from "@hum/session/site-performance";
import ts from "typescript";
import {
  CREW_A,
  CREW_B,
  DAY_SHIFT,
  order,
  PERMIT_UNMET,
  ZONE,
} from "./week-fixtures.ts";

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

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { AdminSummary, PlannerWeek, ShortageCards, SiteCards } = await import(
  "../src/home/HomeDuties.tsx"
);

const AT = "2026-12-07T15:00:00.000Z";
const context = {
  siteId: "site-1",
  timeZone: ZONE,
  online: true,
  now: new Date(AT),
  openOrder: () => {},
};
const nothing = () => {};

/** What is seen: no markup and none of the words kept for screen readers. */
const seen = (html: string) =>
  html
    .replace(/<span class="sr-only[^"]*"[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const times = (text: string, words: string) => text.split(words).length - 1;
/** One panel's markup, by its title. */
const cardOf = (html: string, title: string): string => {
  const card = html
    .split('<section class="home-card"')
    .find((part) => new RegExp(`<h2[^>]*>${title}<`).test(part));
  assert.ok(card, title);
  return card;
};
const rowsOf = (html: string) =>
  [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row = ""]) =>
    [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(([, cell = ""]) =>
      seen(cell),
    ),
  );

describe("Site performance on Home", () => {
  const figure = (
    id: SiteFigureId,
    over: Partial<ReadSiteFigure> = {},
  ): ReadSiteFigure => ({
    id,
    state: "read",
    value: 12,
    target: { state: "no_target_set" },
    change: { state: "missing_history", recorded_from: "2026-12-01" },
    left_out: 0,
    definition: [],
    money: null,
    ...over,
  });
  const read = (figures: ReadSiteFigure[]): SiteHomeView => ({
    ...siteHomeView({
      ...createSiteHome().state(),
      duty: "manager",
      performance: {
        status: "ready",
        value: {
          site_id: "site-1",
          as_of: AT,
          range: { from: "2026-11-08", to: "2026-12-07" },
          comparison: { from: "2026-10-09", to: "2026-11-07" },
          figures,
        },
      },
    }),
    approvals: null,
  });
  const draw = (view: SiteHomeView, onApproval?: () => void) =>
    renderToStaticMarkup(
      createElement(SiteCards, {
        view,
        context,
        buttons: new Map(),
        onOpen: nothing,
        onClose: nothing,
        onRefresh: nothing,
        onApproval,
      }),
    );
  const six = (over: Partial<ReadSiteFigure> = {}) => [
    figure("pm_compliance", over),
    figure("downtime"),
    figure("time_to_repair"),
  ];

  it("shows once what every figure says, and still says it with each", () => {
    const html = draw(read(six()));
    const earlier = "No comparison before Tue 1 Dec 2026";
    assert.equal(times(seen(html), "No targets set"), 1);
    assert.equal(times(seen(html), earlier), 1);
    assert.equal(times(seen(html), "No target set"), 0);
    const measures = html.split('<div class="home-measures">')[1] ?? "";
    assert.equal(times(measures, "No target set"), 3);
    assert.equal(times(measures, earlier), 3);
  });

  it("leaves a different first day beside its own figure", () => {
    const html = draw(
      read(
        six({
          change: { state: "missing_history", recorded_from: "2026-11-30" },
        }),
      ),
    );
    assert.equal(times(seen(html), "No comparison before Tue 1 Dec 2026"), 1);
    assert.equal(times(seen(html), "No comparison before Mon 30 Nov 2026"), 1);
    assert.equal(times(seen(html), "No comparison before"), 2);
  });

  it("shows it with each figure as soon as one has it", () => {
    const html = draw(
      read(
        six({
          target: { state: "off_target", applied: 90, entered: 90 },
          change: {
            state: "changed",
            before: 10,
            amount: 2,
            before_left_out: 0,
          },
        }),
      ),
    );
    assert.equal(times(seen(html), "No targets set"), 0);
    assert.equal(times(seen(html), "No target set"), 2);
    assert.equal(times(seen(html), "No comparison before"), 2);
    assert.match(html, /data-tone="amber"/);
  });

  const waiting = (code: string, vendor: string, total: string) => ({
    kind: "order" as const,
    id: code,
    request_id: null,
    code,
    name: null,
    vendor,
    total,
    currency: "USD",
  });
  const queue = (rows: ReturnType<typeof waiting>[]): SiteHomeView => ({
    ...read(six()),
    approvals: {
      rows,
      complete: true,
      status: "ready",
      quiet: rows.length === 0,
    },
  });

  it("gives a purchase its vendor and its total, and opens it where that is allowed", () => {
    const view = queue([
      waiting("PO-1", "Example Supply", "1250"),
      waiting("PO-2", "Sample Bearings", "80"),
    ]);
    const card = cardOf(draw(view, nothing), "Waiting for your approval");
    assert.equal(times(card, '<button type="button" class="home-row"'), 2);
    assert.match(
      card,
      /PO-1<\/strong>[\s\S]*Example Supply[\s\S]*class="home-row-end">[^<]*1,250/,
    );
    const plain = cardOf(draw(view), "Waiting for your approval");
    assert.doesNotMatch(plain, /<button/);
    assert.match(plain, /1,250/);
  });

  it("marks an empty queue's count, and says nothing waits", () => {
    const card = cardOf(draw(queue([])), "Waiting for your approval");
    assert.match(card, /class="home-count" data-empty="true">0</);
    assert.match(card, /No purchases are waiting\./);
  });
});

describe("This week on Home", () => {
  const plan = (crews: SiteCrew[], ...work_orders: Partial<WorkOrder>[]) =>
    plannerCapacity(
      {
        work_orders: work_orders.map((over, at) =>
          order({ id: `job-${at}`, title: `Job ${at}`, ...over }),
        ),
        shifts: [DAY_SHIFT],
        crews,
      },
      "2026-12-07",
    );
  const draw = (
    capacity: ReturnType<typeof plan>,
    over: { selected?: string; onDay?: () => void } = {},
  ) =>
    renderToStaticMarkup(
      createElement(PlannerWeek, {
        state: {
          kind: "ready",
          as_of: AT,
          stale: false,
          failure: null,
          refreshing: false,
          capacity,
          selected: over.selected ?? "2026-12-07",
        } satisfies PlannerHomeState,
        context,
        onSelect: nothing,
        onRefresh: nothing,
        onDay: over.onDay,
      }),
    );
  const staffed = { ...CREW_A, member_ids: ["p-1"] };
  const second = { ...CREW_B, member_ids: ["p-2"] };
  const on = (scheduled_day: string, over: Partial<WorkOrder> = {}) => ({
    crew_id: CREW_A.id,
    scheduled_shift_id: DAY_SHIFT.id,
    scheduled_day,
    ...over,
  });

  it("opens the table with the whole day, over the crews' own rows", () => {
    const html = draw(
      plan(
        [staffed, second],
        on("2026-12-07", { estimated_hours: 5 }),
        on("2026-12-07", { crew_id: CREW_B.id, estimated_hours: 3 }),
      ),
    );
    const [, ...rows] = rowsOf(cardOf(html, "This week"));
    assert.deepEqual(
      rows.map(([name]) => name),
      ["Planned", "Available", "Left", "Crew A Day shift", "Crew B Day shift"],
    );
    const monday = rows.map((cells) => cells[1]);
    assert.equal(monday[0], "8 h");
    assert.equal(monday[3]?.startsWith("5 h of "), true);
    assert.equal(monday[4]?.startsWith("3 h of "), true);
  });

  it("puts a lone crew in the title, and leaves out the row that repeats it", () => {
    const html = draw(
      plan(
        [staffed],
        on("2026-12-07", { estimated_hours: 5 }),
        // Planned for a day, with no crew and so no hours to compare with.
        on("2026-12-08", { crew_id: null, estimated_hours: 2 }),
      ),
    );
    const card = cardOf(html, "This week, Crew A");
    const [, ...rows] = rowsOf(card);
    assert.deepEqual(
      rows.slice(0, 3).map(([name]) => name),
      ["Planned", "Available", "Left"],
    );
    assert.equal(
      rows.some(([name]) => name?.startsWith("Crew A")),
      false,
    );
    assert.ok(rows.length > 3, "the hours without a crew keep their own row");
    assert.equal(rows[0]?.[2], "0 h", "and stay out of the day's total");
  });

  it("keeps a figure on the same line as its unit in a crew's day", () => {
    const card = cardOf(
      draw(
        plan(
          [staffed, second],
          on("2026-12-07", { estimated_hours: 40 }),
          // Crew A has no shift on a Sunday, so these hours are booked off shift.
          on("2026-12-13", { estimated_hours: 14 }),
        ),
      ),
      "This week",
    );
    assert.match(card, /40\u00a0h of \d/);
    assert.match(card, /\u00a0h over/);
    assert.match(card, /Off shift, 14\u00a0h booked/);
  });

  it("says Not known for hours left while work has no estimate, and how much is over", () => {
    const html = draw(
      plan(
        [staffed],
        on("2026-12-07", { estimated_hours: null }),
        on("2026-12-08", { estimated_hours: 40 }),
      ),
    );
    const [, planned, , left] = rowsOf(cardOf(html, "This week, Crew A"));
    assert.equal(planned?.[1], "0 h 1 without an estimate");
    assert.equal(left?.[1], "Not known");
    assert.match(left?.[2] ?? "", /^\d+(\.\d+)? h over$/);
    assert.match(html, /home-week-over/);
  });

  it("groups what needs attention by day, and counts every row", () => {
    const html = draw(
      plan(
        [staffed],
        on("2026-12-09", { readiness: PERMIT_UNMET }),
        on("2026-12-08", { readiness: PERMIT_UNMET }),
        on("2026-12-09", { readiness: PERMIT_UNMET }),
      ),
    );
    const card = cardOf(html, "Needs attention");
    assert.match(card, /home-count">3</);
    assert.deepEqual(
      [...card.matchAll(/<h3 class="home-group-head">([\s\S]*?)<\/h3>/g)].map(
        ([, words = ""]) => seen(words),
      ),
      ["Tue 8 Dec 1", "Wed 9 Dec 2"],
    );
    assert.equal(times(card, "<li"), 3);
  });

  it("lists the chosen day under the table, and offers the board where it can open", () => {
    const capacity = plan(
      [staffed],
      on("2026-12-08", { title: "Grease rollers" }),
    );
    const html = draw(capacity, { selected: "2026-12-08", onDay: nothing });
    const card = cardOf(html, "This week, Crew A");
    assert.match(card, /aria-pressed="true"/);
    assert.match(
      card,
      /<\/table>[\s\S]*Grease rollers[\s\S]*Open this day in Planner/,
    );
    assert.doesNotMatch(draw(capacity), /Open this day in Planner/);
  });
});

describe("a Storekeeper's Home", () => {
  const shortage = (id: string, over: Partial<Shortage> = {}): Shortage => ({
    kind: "stockout",
    part: { id, code: `P-${id}`, name: `Part ${id}`, stock_unit: "each" },
    storeroom: { id: "main", name: "Main store" },
    bins: [],
    on_hand: 0,
    available: 0,
    on_order: 0,
    minimum: 5,
    jobs: [],
    ...over,
  });
  const board: ShortageBoard = {
    today: "2026-12-07",
    shortages: [
      shortage("low", { kind: "low_stock", available: 2 }),
      shortage("out"),
    ],
    kits: [
      {
        work_order_id: "kit-1",
        code: "WO-1001",
        title: "Change filter",
        scheduled_day: "2026-12-07",
        lines: 3,
        short: 1,
      } as ShortageBoard["kits"][number],
    ],
    deliveries: [
      {
        id: "d-1",
        kind: "order",
        code: "PO-1",
        vendor: "Example Supply",
        lines: [
          {
            part_id: "seal",
            storeroom_id: "main",
            due: 4,
            expected_date: "2026-12-07",
          },
        ],
      },
    ],
  };
  const draw = (
    given: ShortageBoard = board,
    canOpen: (target: ShortageTarget) => boolean = () => true,
  ) =>
    renderToStaticMarkup(
      createElement(ShortageCards, {
        state: {
          as_of: AT,
          failure: null,
          refreshing: false,
          stale: false,
          expired: false,
        },
        view: shortageView(given),
        context,
        canOpen,
        onOpen: nothing,
        onRefresh: nothing,
      }),
    );

  it("says what is out first, with the minimum and the next delivery in words", () => {
    const text = seen(cardOf(draw(), "Stock shortages"));
    assert.match(text, /Out of stock 1 Part out[\s\S]*Low stock 1 Part low/);
    assert.match(text, /Not on order/);
  });

  it("keeps kits and deliveries in a panel each, with outlined buttons", () => {
    const html = draw();
    const kits = cardOf(html, "Kits to pick");
    assert.match(kits, /Change filter[\s\S]*Mon 7 Dec[\s\S]*3 parts/);
    assert.match(kits, /class="hum-btn hum-btn--secondary"[^>]*>Pick</);
    const due = cardOf(html, "Deliveries");
    assert.match(due, /Example Supply[\s\S]*Mon 7 Dec[\s\S]*4 still to come/);
    assert.match(due, /class="hum-btn hum-btn--secondary"[^>]*>Receive</);
    assert.doesNotMatch(html, /class="hum-btn"/);
  });

  it("leaves deliveries out for someone who may not see them", () => {
    const html = draw({ ...board, deliveries: null });
    assert.match(html, />Kits to pick</);
    assert.doesNotMatch(html, />Deliveries</);
  });

  it("stands kits over deliveries beside the shortages, and kits alone beside them", () => {
    const spans = (given?: ShortageBoard) =>
      [
        ...draw(given).matchAll(/class="home-card" ([^>]*?) aria-labelledby/g),
      ].map(([, attributes]) => attributes);
    assert.deepEqual(spans(), [
      'data-span="wide" style="grid-row:span 2"',
      'data-span="compact"',
      'data-span="compact"',
    ]);
    assert.deepEqual(spans({ ...board, deliveries: null }), [
      'data-span="wide"',
      'data-span="compact"',
    ]);
  });

  it("offers no button for what this person can't open", () => {
    const html = draw(board, () => false);
    assert.doesNotMatch(html, />(Pick|Receive)</);
    assert.match(html, /Change filter/);
  });
});

describe("Site summary", () => {
  it("shows four figures that open nothing, and never an unread one as zero", () => {
    const read = (count: number | null, stale = false) => ({
      count,
      stale,
      failure: null,
    });
    const html = renderToStaticMarkup(
      createElement(AdminSummary, {
        summary: {
          assigned_work: read(0),
          maintenance: read(3),
          low_stock: read(null),
          backlog: read(9, true),
        },
      }),
    );
    assert.deepEqual(
      [...html.matchAll(/<dd>([\s\S]*?)<\/dd>/g)].map(
        ([, words = ""]) => seen(words).split(" ")[0],
      ),
      ["0", "3", "No", "9"],
    );
    assert.doesNotMatch(html, /<button|<a /);
  });
});
