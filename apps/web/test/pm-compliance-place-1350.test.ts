import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { openingPmComplianceView } from "@hum/session";
import { openingPmPage, type PmMore } from "../src/pm-page-model.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { dueWork, ten } from "./pm-page-fixture.ts";

const { PmComplianceReport } = await import(
  "../src/reports/PmComplianceReport.tsx"
);

const { value, work } = dueWork(ten());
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
  const place = {
    current: {
      ask: "",
      tables: {},
      day: null,
      top: null,
      sheet: null,
      row: null,
    } as Props,
  };
  let site = "s1";
  let range = thirty;
  let page: ReturnType<typeof mount>;
  let report: ReturnType<typeof mount>;
  let more: PmMore = "crew";
  let sheet: Props | null = null;
  const props = (): Props => ({
    pmc: {
      place,
      may: true,
      online: true,
      range,
      settings: { ...openingPmComplianceView, range },
      filtered: false,
      page: { ...openingPmPage, more },
      setPage: nothing,
      coverage: { online: true, view: null, failed: null, busy: true },
      choices: { crew: [], asset: [], location: [], plan: [] },
      report: {
        ...openingPmComplianceView,
        site,
        range,
        value,
        work,
        at: "2026-12-12T10:00:00.000Z",
      },
      recovery: {},
      failed: null,
      askFailed: null,
      refreshFailed: null,
      sheet,
      closeSheet: () => {
        sheet = null;
      },
    },
    timeZone: "UTC",
    narrow: false,
    views: null,
    recoveryPlan: () => null,
    onOpenPm: nothing,
    onOpenOrder: nothing,
    onOpenAsset: nothing,
    onExport: nothing,
    notify: nothing,
  });
  const drawReport = () => {
    const { type, props } = one(page.tree(), "PmComplianceMore");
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
  /** Opens one of the panels under `More on due work`. */
  const open = (panel: PmMore) => {
    if (more === panel) return;
    more = panel;
    page.update(props());
    drawReport();
  };
  const part = (name: string) => {
    open("cycles");
    return one(report.tree(), name);
  };
  const crew = () => {
    open("crew");
    return table("CrewTable");
  };
  const other = () => {
    open("asset");
    return table("Breakdown");
  };
  show();
  return {
    scroll,
    place,
    part,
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
    /** The same from an open list, by either way out, and what stays open. */
    sheetAndBack(way: "onOpenPm" | "onOpenOrder", comesBack: boolean) {
      const kept = { state: {}, opener: null, cycle: null };
      sheet = {};
      place.current.sheet = kept;
      page.update(props());
      one(page.tree(), "CyclesSheet").props[way]("id");
      const left = { open: sheet, kept: place.current.sheet === kept };
      sheet = comesBack ? {} : null;
      show();
      return left;
    },
  };
}

describe("a PM compliance report's settings (#1350)", () => {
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

  it("bring back the charts' figures and the picked day", () => {
    const pmc = shell();
    pmc.part("CycleTimeline").props.figures[1](true);
    pmc.part("CycleTimeline").props.onDay("2026-11-20");
    pmc.recordAndBack();
    assert.equal(pmc.part("CycleTimeline").props.figures[0], true);
    assert.equal(pmc.part("CycleTimeline").props.day, "2026-11-20");
    pmc.change({ range: ninety });
    assert.equal(pmc.part("CycleTimeline").props.figures[0], false);
    assert.equal(pmc.part("CycleTimeline").props.day, null);
  });

  it("keep the list a record opened from, by either way out", () => {
    for (const way of ["onOpenPm", "onOpenOrder"] as const) {
      const pmc = shell();
      const left = pmc.sheetAndBack(way, true);
      assert.deepEqual(left, { open: null, kept: true });
      assert.ok(pmc.place.current.sheet);
    }
  });

  it("forget that list when the page opens another way", () => {
    const pmc = shell();
    pmc.sheetAndBack("onOpenPm", false);
    assert.equal(pmc.place.current.sheet, null);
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
