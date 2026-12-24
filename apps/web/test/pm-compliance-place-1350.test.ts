import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  openingPmComplianceView,
  type PmComplianceAnswer,
  type PmComplianceTotals,
} from "@hum/session";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

const { PmComplianceReport } = await import(
  "../src/reports/PmComplianceReport.tsx"
);

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const totals: PmComplianceTotals = {
  due: 10,
  left_out: 0,
  rate: 90,
  counts: {
    on_time: 9,
    early: 0,
    late: 1,
    overdue: 0,
    skipped: 0,
    paused: 0,
    switched_off: 0,
  },
  shares: { on_time: 90, early: 0, late: 10, overdue: 0, skipped: 0 },
};
const line = { id: uuid(3), name: "Line 3", code: "L3" };
const value: PmComplianceAnswer = {
  range: { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" },
  site: {
    ...totals,
    target: 95,
    state: "below_target",
    more_on_time_needed: 1,
  },
  crews: [{ ...totals, crew: { id: uuid(1), name: "Days" } }],
  assets: [
    {
      ...totals,
      asset: { id: uuid(2), name: "Sealer", code: "CS-3", location: line },
    },
  ],
  locations: [{ ...totals, location: line }],
  plans: [],
  switched_off: { pms: 0, cycles: 0, list: [] },
  assets_with_cycles: 1,
  definition: { metric: "Metric words.", target: null, route: "Route words." },
};
const nothing = () => {};
const thirty = { kind: "days", days: 30 };
const ninety = { kind: "days", days: 90 };

/** The page inside a shell that keeps the place while a record is open. */
function shell() {
  const scroll = { scrollTop: 0, went: [] as number[] };
  Object.assign(globalThis, {
    document: {
      scrollingElement: {
        get scrollTop() {
          return scroll.scrollTop;
        },
        scrollTo: ({ top }: { top: number }) => scroll.went.push(top),
      },
    },
  });
  const place = { current: { ask: "", tables: {}, top: null, cycle: null } };
  let site = "s1";
  let range = thirty;
  let page: ReturnType<typeof mount>;
  let report: ReturnType<typeof mount>;
  const props = (): Props => ({
    pmc: {
      place,
      may: true,
      online: true,
      range,
      settings: { ...openingPmComplianceView, range },
      filtered: false,
      report: {
        ...openingPmComplianceView,
        site,
        range,
        value,
        at: "2026-12-12T10:00:00.000Z",
      },
      recovery: {},
      failed: null,
      askFailed: null,
      refreshFailed: null,
      sheet: null,
      closeSheet: nothing,
    },
    siteName: "Example Bottling",
    timeZone: "UTC",
    layout: "wide",
    narrow: false,
    views: null,
    recoveryPlan: () => null,
    onOpenPm: nothing,
    onOpenOrder: nothing,
  });
  const drawReport = () => {
    const { type, props } = one(page.tree(), "Report");
    report = mount(type, props);
    report.tree();
  };
  const show = () => {
    page = mount(PmComplianceReport as Drawn["type"], props());
    drawReport();
  };
  const change = (to: { site?: string; range?: typeof thirty }) => {
    site = to.site ?? site;
    range = to.range ?? range;
    page.update(props());
    drawReport();
  };
  const table = (name: string) =>
    elements(report.tree()).find(
      (part) => nameOf(part) === name && part.props.setTable,
    ) as Drawn;
  const crew = () => table("CrewTable");
  const other = () => table("Breakdown");
  show();
  return {
    scroll,
    crew,
    other,
    change,
    search: () => other().props.table.query,
    /** Opens a record from the cycle list and comes back. */
    recordAndBack(meanwhile: { site?: string } = {}) {
      one(page.tree(), "CyclesSheet").props.onOpenPm("pm");
      site = meanwhile.site ?? site;
      show();
    },
  };
}

describe("a PM compliance table's settings (#1350)", () => {
  afterEach(unmountAll);

  it("come back with the page after a record", () => {
    const pmc = shell();
    pmc.other().props.setTable({ query: "zzz" });
    pmc.other().props.setTable({ all: true });
    pmc.crew().props.setTable({ sort: { metric: "due", descending: true } });
    pmc.scroll.scrollTop = 640;
    pmc.recordAndBack();
    assert.deepEqual(pmc.other().props.table, {
      sort: null,
      all: true,
      query: "zzz",
    });
    assert.deepEqual(pmc.crew().props.table.sort, {
      metric: "due",
      descending: true,
    });
    assert.deepEqual(pmc.scroll.went, [640]);
  });

  it("never reach another site, also after a record opened there", () => {
    const pmc = shell();
    pmc.other().props.setTable({ query: "zzz", all: true });
    pmc.crew().props.setTable({ sort: { metric: "due", descending: true } });
    pmc.change({ site: "s2" });
    assert.equal(pmc.search(), "");
    pmc.recordAndBack();
    assert.equal(pmc.search(), "");
    assert.equal(pmc.other().props.table.all, false);
    assert.equal(pmc.crew().props.table.sort, null);
  });

  it("never reach other dates, also after a record opened there", () => {
    const pmc = shell();
    pmc.other().props.setTable({ query: "zzz" });
    pmc.change({ range: ninety });
    pmc.recordAndBack();
    assert.equal(pmc.search(), "");
  });

  it("start afresh, at the top, when the site changes on the record", () => {
    const pmc = shell();
    pmc.other().props.setTable({ query: "zzz" });
    pmc.scroll.scrollTop = 640;
    pmc.recordAndBack({ site: "s2" });
    assert.equal(pmc.search(), "");
    assert.deepEqual(pmc.scroll.went, []);
  });

  it("start afresh on the way back to a site", () => {
    const pmc = shell();
    pmc.other().props.setTable({ query: "zzz" });
    pmc.change({ site: "s2" });
    pmc.change({ site: "s1" });
    assert.equal(pmc.search(), "");
  });
});
