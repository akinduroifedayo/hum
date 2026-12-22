import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  groupReportChart,
  newReportChart,
  parseReportDraftDefinition,
  type ReportChart,
  type ReportContent,
  type SavedReport,
  sameReportContent,
} from "@hum/session";
import {
  addTab,
  addWords,
  blockId,
  changeMeasure,
  compareChart,
  connectCharts,
  dropPlace,
  duplicateChart,
  exceptFromFilter,
  findChart,
  linkChart,
  pagesOf,
  placeOf,
  removeChart,
  removeTab,
  reportContentProblem,
  reportPreviewKey,
  resizeBlock,
  restoreChart,
  sendBlockToTab,
  setSharedDates,
  setSharedFilter,
  showChartAs,
  stepBlock,
  viewOf,
  withPages,
} from "../src/reports/builder/builder-edits.ts";
import {
  checkCalculation,
  newCalculation,
} from "../src/reports/builder/formula-edits.ts";
import { linkFits } from "../src/reports/builder/link-targets.ts";

const id = (n: number) =>
  `50000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ids = (from: number) => {
  let n = from;
  return () => id(n++);
};
const count = groupReportChart(
  newReportChart(id(1), "backlog_count"),
  "priority",
);
const hours = groupReportChart(newReportChart(id(2), "backlog_hours"), "asset");
const MONTH = {
  period: { kind: "rolling", days: 30 },
  comparison: { kind: "none" },
} as const;

const report = (...charts: ReportChart[]): ReportContent => ({
  name: "Open work",
  definition: { charts },
});
const paged = (...charts: ReportChart[]) => {
  const content = report(...charts);
  return withPages(content, pagesOf(content, ids(100)));
};
const pagesIn = ({ definition }: ReportContent) => {
  assert.ok(definition.pages);
  return definition.pages;
};
const kept = (content: ReportContent) => {
  assert.equal(reportContentProblem(content), null);
  parseReportDraftDefinition(content.definition);
  return content;
};

describe("arranging a report", () => {
  it("moves blocks one place at a time and to another page", () => {
    const start = paged(count, hours);
    const later = kept(stepBlock(start, count.id, 1, ids(200)));
    assert.equal(placeOf(pagesIn(later), count.id)?.at, 1);
    assert.equal(stepBlock(later, count.id, 1, ids(200)), later);

    const added = addTab(later, ids(300));
    assert.ok(added);
    const sent = kept(
      sendBlockToTab(added.content, count.id, added.tab, ids(400)),
    );
    assert.equal(placeOf(pagesIn(sent), count.id)?.tab, added.tab);
  });

  it("keeps the charts of a page that is removed", () => {
    const added = addTab(paged(count, hours), ids(300));
    assert.ok(added);
    const sent = sendBlockToTab(added.content, count.id, added.tab, ids(400));
    const left = kept(removeTab(sent, added.tab, ids(500)));
    assert.equal(pagesIn(left).tabs.length, 1);
    assert.ok(placeOf(pagesIn(left), count.id));
  });

  it("drops a block before or after another, never on itself", () => {
    const words = addWords(paged(count, hours), {
      kind: "heading",
      text: "This week",
      tab: null,
      newId: ids(600),
    });
    assert.ok(words);
    const [group] = pagesIn(kept(words)).tabs[0]?.groups ?? [];
    assert.ok(group);
    const [first, second, third] = group.blocks.map(blockId);
    assert.ok(first && second && third);
    assert.equal(dropPlace(group.blocks, first, third, false), 1);
    assert.equal(dropPlace(group.blocks, first, third, true), 2);
    assert.equal(dropPlace(group.blocks, third, first, false), 0);
    assert.equal(dropPlace(group.blocks, first, null, true), 2);
    assert.equal(dropPlace(group.blocks, second, second, true), null);
  });

  it("keeps sizes inside the page", () => {
    const wide = kept(
      resizeBlock(paged(count), count.id, { columns: 40, rows: 0 }, ids(200)),
    );
    const [block] = pagesIn(wide).tabs[0]?.groups[0]?.blocks ?? [];
    assert.deepEqual(block?.size, { columns: 12, rows: 1 });
  });

  it("copies a chart beside itself and cleans up after a removed one", () => {
    const joined = connectCharts(
      paged(count, hours),
      count.id,
      hours.id,
      "highlight",
      ids(200),
    );
    const copy = duplicateChart(kept(joined), count.id, ids(700));
    assert.ok(copy);
    assert.equal(placeOf(pagesIn(kept(copy.content)), copy.id)?.at, 1);
    const left = kept(removeChart(joined, count.id));
    assert.deepEqual(pagesIn(left).connections, []);
  });
});

describe("settings for the whole report", () => {
  it("shares a filter with exceptions", () => {
    const filtered = setSharedFilter(
      paged(count, hours),
      "priority",
      "1",
      ids(200),
    );
    const some = kept(
      exceptFromFilter(filtered, "priority", hours.id, true, ids(200)),
    );
    assert.deepEqual(pagesIn(some).filters, [
      { field: "priority", value: "1", except: [hours.id] },
    ]);
    assert.notEqual(reportPreviewKey(some), reportPreviewKey(filtered));
  });

  it("leaves a chart on the same period once dates aren't shared", () => {
    const compliance = newReportChart(id(3), "pm_compliance");
    const shared = setSharedDates(
      report({ ...compliance, dates: { kind: "inherit" } }),
      MONTH,
    );
    const apart = kept(setSharedDates(kept(shared), null));
    assert.deepEqual(findChart(apart, compliance.id)?.dates, {
      kind: "own",
      dates: MONTH,
    });
  });

  it("makes the same report whichever setting was chosen first", () => {
    const plain = report(count);
    const pages = pagesOf(plain, ids(100));
    const datedFirst = withPages(setSharedDates(plain, MONTH), pages);
    const pagedFirst = setSharedDates(withPages(plain, pages), MONTH);
    assert.ok(sameReportContent(kept(datedFirst), kept(pagedFirst)));
    assert.deepEqual(
      kept(setSharedDates(datedFirst, null)),
      withPages(plain, pages),
    );
  });

  it("links to a report only when it can take what goes along", () => {
    const compliance = newReportChart(id(3), "pm_compliance");
    const source = paged(count);
    const link = { report: id(90), pass: { dates: false, filters: [] } };
    const to = (chart: ReportChart): SavedReport => ({
      id: id(90),
      name: "Destination",
      definition: { charts: [chart] },
      revision: 1,
      access: "viewer",
    });
    assert.equal(linkFits(source, count.id, link, to(hours)), true);
    assert.equal(linkFits(source, count.id, link, to(compliance)), false);
    kept(linkChart(source, count.id, link, ids(200)));
  });
});

describe("one chart's settings", () => {
  it("compares only a chart that has dates", () => {
    const compliance = newReportChart(id(3), "pm_compliance");
    assert.equal(compareChart(count, true, null), null);
    const compared = compareChart(compliance, true, null);
    assert.equal(
      compared?.dates?.kind === "own" && compared.dates.dates.comparison.kind,
      "matched_elapsed",
    );
  });

  it("keeps the title through another measure and restored defaults", () => {
    const titled = { ...count, title: "Waiting" };
    assert.equal(changeMeasure(titled, "backlog_hours").title, "Waiting");
    const pie = showChartAs(titled, "pie");
    assert.equal(viewOf(pie), "pie");
    const plain = restoreChart(pie);
    assert.equal(plain.title, "Waiting");
    assert.equal(plain.options, undefined);
  });

  it("keeps a PM chart's location and plan through restored defaults", () => {
    const compliance = newReportChart(id(3), "pm_compliance");
    assert.ok(compliance.measure === "pm_compliance");
    const filters = { asset: null, crew: null, location: id(4), plan: id(5) };
    assert.deepEqual(restoreChart({ ...compliance, filters }).filters, filters);
  });

  it("asks for new figures only when they could change", () => {
    const before = reportPreviewKey(report(count));
    assert.equal(
      reportPreviewKey(report({ ...count, title: "Waiting" })),
      before,
    );
    assert.notEqual(reportPreviewKey(report(hours)), before);
  });

  it("says in words what a formula does, or what it still needs", () => {
    const ready = checkCalculation(
      newCalculation("Open jobs"),
      "backlog_count",
    );
    assert.equal(ready.state, "ready");
    assert.ok(ready.state === "ready" && ready.words.length > 0);
    assert.equal(
      checkCalculation(newCalculation(""), "backlog_count").state,
      "problem",
    );
  });
});
