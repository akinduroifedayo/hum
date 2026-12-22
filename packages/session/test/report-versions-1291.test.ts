import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  changeReport,
  compareReportContent,
  groupReportChart,
  isUnresolvedReportChart,
  newReportChart,
  newReportChartOptions,
  parsePastReportDefinition,
  parseReportDefinition,
  parseReportVersion,
  parseReportVersions,
  parseRestoreReport,
  parseSaveReport,
  parseSaveReportDraft,
  parseStartReportRun,
  type ReportContent,
  ReportProblem,
  replaceReportChart,
  resolvedReportDefinition,
  startReportEdits,
  startReportPages,
  suggestReportReplacements,
  undoReport,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const count = newReportChart(id(1), "backlog_count");
const compliance = newReportChart(id(2), "pm_compliance");
const retired = { ...count, title: "Oldest work", measure: "backlog_age" };

const refuses = (run: () => unknown, field: string) =>
  assert.throws(
    run,
    (err) => err instanceof ReportProblem && err.field === field,
  );

function unresolvedIn(value: unknown) {
  const definition = parsePastReportDefinition(value);
  const chart = definition.charts.find(isUnresolvedReportChart);
  assert.ok(chart);
  return { definition, chart };
}

describe("reading a past version", () => {
  it("keeps a retired measure as it was, beside the charts that still work", () => {
    const { definition, chart } = unresolvedIn({
      charts: [retired, compliance],
    });
    const { id: _, title: __, ...settings } = retired;
    assert.deepEqual(chart, {
      id: id(1),
      title: "Oldest work",
      unresolved: settings,
    });
    assert.deepEqual(definition.charts[1], compliance);
    assert.equal(resolvedReportDefinition(definition), null);
    refuses(() => parseReportDefinition({ charts: [retired] }), "measure");
  });

  it("holds an unresolved chart in a draft, never in a report", () => {
    const { definition } = unresolvedIn({ charts: [retired] });
    const save = { name: "Backlog", revision: 0, definition };
    const draft = { ...save, report_id: id(3), base: 2 };
    assert.deepEqual(
      parseSaveReportDraft(JSON.parse(JSON.stringify(draft))),
      draft,
    );
    refuses(() => parseSaveReport(save), "charts");
    const bare = { charts: [retired] };
    refuses(
      () => parseSaveReportDraft({ ...draft, definition: bare }),
      "measure",
    );
  });
});

describe("replacing a retired measure", () => {
  it("suggests only measures that keep every setting and the chart's identity", () => {
    const { chart } = unresolvedIn({
      charts: [groupReportChart(count, "priority")].map((each) => ({
        ...each,
        measure: "backlog_age",
      })),
    });
    const suggested = suggestReportReplacements(chart);
    assert.deepEqual(
      suggested.map(({ measure }) => measure),
      ["backlog_count", "backlog_hours"],
    );
    for (const each of suggested) {
      assert.equal(each.id, id(1));
      assert.equal(each.group, "priority");
    }
    const odd = unresolvedIn({ charts: [{ ...retired, group: "shift" }] });
    assert.deepEqual(suggestReportReplacements(odd.chart), []);
  });

  it("resolves the draft in place, and can be undone", () => {
    const { definition, chart } = unresolvedIn({
      charts: [retired, compliance],
    });
    const [replacement] = suggestReportReplacements(chart);
    assert.ok(replacement);
    const before: ReportContent = { name: "Backlog", definition };
    const after = {
      ...before,
      definition: replaceReportChart(definition, replacement),
    };
    assert.deepEqual(resolvedReportDefinition(after.definition), {
      charts: [replacement, compliance],
    });
    const edits = changeReport(startReportEdits(before), after);
    assert.deepEqual(undoReport(edits).present, before);
  });
});

describe("pages around a retired measure", () => {
  let last = 20;
  const pages = {
    ...startReportPages([count, compliance], () => {
      last += 1;
      return id(last);
    }),
    links: [
      {
        from: compliance.id,
        report: id(9),
        pass: { dates: true, filters: ["crew" as const] },
      },
    ],
  };
  const value = {
    charts: [count, { ...compliance, measure: "pm_age" }],
    pages,
  };

  it("stay whole in a past version and its draft", () => {
    const { definition } = unresolvedIn(value);
    assert.deepEqual(definition.pages, pages);
    assert.equal(resolvedReportDefinition(definition), null);
    const draft = {
      name: "Backlog",
      revision: 0,
      definition,
      report_id: id(3),
      base: 2,
    };
    assert.deepEqual(
      parseSaveReportDraft(JSON.parse(JSON.stringify(draft))),
      draft,
    );
  });

  it("fit the replacement, so the draft can be published", () => {
    const { definition } = unresolvedIn(value);
    const replaced = replaceReportChart(
      definition,
      newReportChart(compliance.id, "backlog_count"),
    );
    assert.deepEqual(replaced.pages?.tabs, pages.tabs);
    assert.deepEqual(replaced.pages?.links[0]?.pass, {
      dates: false,
      filters: [],
    });
    assert.deepEqual(resolvedReportDefinition(replaced), replaced);
    assert.deepEqual(parseReportDefinition(replaced), replaced);
  });

  it("show as a change of their own", () => {
    const charts = [count, compliance];
    const changes = compareReportContent(
      { name: "Backlog", definition: { charts } },
      { name: "Backlog", definition: { charts, pages } },
    );
    assert.deepEqual(changes, {
      renamed_from: null,
      rearranged: false,
      charts: [],
      pages_changed: true,
    });
    const version = {
      revision: 2,
      name: "Backlog",
      at: "2026-12-22T08:00:00.000Z",
      by: null,
      changes,
    };
    const page = { versions: [version], next: null };
    assert.deepEqual(parseReportVersions(page), page);
  });
});

describe("a shared period around a retired measure (#1269)", () => {
  const dates = {
    period: { kind: "rolling", days: 7 },
    comparison: { kind: "none" },
  } as const;
  const following = { ...compliance, dates: { kind: "inherit" } };
  const value = { charts: [retired, following], dates };

  it("stays in a past version and its replacement", () => {
    const { definition, chart } = unresolvedIn(value);
    assert.deepEqual(definition.dates, dates);
    const [replacement] = suggestReportReplacements(chart);
    assert.ok(replacement);
    const replaced = replaceReportChart(definition, replacement);
    assert.deepEqual(resolvedReportDefinition(replaced), {
      charts: [replacement, following],
      dates,
    });
  });

  it("suggests a replacement that follows it too", () => {
    const { chart } = unresolvedIn({
      ...value,
      charts: [{ ...following, measure: "pm_age" }],
    });
    const suggested = suggestReportReplacements(chart);
    assert.deepEqual(
      suggested.map((each) => [each.measure, each.dates?.kind]),
      [["pm_compliance", "inherit"]],
    );
  });

  it("shows as a change of its own", () => {
    const definition = parseReportDefinition({ charts: [count] });
    const changes = compareReportContent(
      { name: "Backlog", definition },
      { name: "Backlog", definition: { ...definition, dates } },
    );
    assert.deepEqual(changes, {
      renamed_from: null,
      rearranged: false,
      charts: [],
      dates_changed: true,
    });
    const version = {
      revision: 2,
      name: "Backlog",
      at: "2026-12-22T08:00:00.000Z",
      by: null,
      changes,
    };
    const page = { versions: [version], next: null };
    assert.deepEqual(parseReportVersions(page), page);
  });
});

describe("comparing two versions", () => {
  const before: ReportContent = {
    name: "Backlog",
    definition: { charts: [count, compliance] },
  };

  it("follows each chart by its identity", () => {
    const added = newReportChart(id(4), "backlog_hours");
    const after: ReportContent = {
      name: "Backlog by priority",
      definition: { charts: [groupReportChart(count, "priority"), added] },
    };
    assert.deepEqual(compareReportContent(before, after), {
      renamed_from: "Backlog",
      rearranged: false,
      charts: [
        {
          id: id(1),
          title: null,
          change: "changed",
          settings: ["presentation", "group"],
        },
        { id: id(4), title: null, change: "added" },
        { id: id(2), title: null, change: "removed" },
      ],
    });
  });

  it("names a change to how a chart is drawn, pivoted or calculated", () => {
    const [plain] = parseReportDefinition({ charts: [compliance] }).charts;
    assert.ok(plain);
    const due = {
      kind: "sum",
      of: { kind: "field", field: "due" },
      where: null,
    };
    const added = {
      options: newReportChartOptions(plain, "gauge"),
      pivot: {
        rows: ["asset"],
        columns: [],
        measures: ["pm_compliance"],
        sort: null,
        limit: null,
      },
      calculation: {
        name: "Due cycles",
        description: null,
        formula: { expression: due, classes: null, formats: [] },
        comparison: { kind: "none" },
      },
    };
    const contentWith = (settings: object): ReportContent => ({
      name: "Compliance",
      definition: parseReportDefinition({
        charts: [{ ...plain, ...settings }],
      }),
    });
    for (const [setting, value] of Object.entries(added)) {
      const changes = compareReportContent(
        contentWith({}),
        contentWith({ [setting]: value }),
      );
      assert.deepEqual(changes.charts, [
        { id: id(2), title: null, change: "changed", settings: [setting] },
      ]);
      const version = {
        revision: 2,
        name: "Compliance",
        at: "2026-12-22T08:00:00.000Z",
        by: null,
        changes,
      };
      const page = { versions: [version], next: null };
      assert.deepEqual(parseReportVersions(page), page);
    }
  });

  it("tells moved charts from changed ones, and ignores stored key order", () => {
    const reordered = Object.fromEntries(
      Object.entries(count.filters).reverse(),
    );
    const { definition } = unresolvedIn({ charts: [retired] });
    const same = unresolvedIn({ charts: [{ ...retired, filters: reordered }] });
    const none = { renamed_from: null, rearranged: false, charts: [] };
    assert.deepEqual(
      compareReportContent(
        { name: "Backlog", definition },
        { name: "Backlog", definition: same.definition },
      ),
      none,
    );
    assert.deepEqual(
      compareReportContent(before, {
        ...before,
        definition: { charts: [compliance, count] },
      }),
      { ...none, rearranged: true },
    );
  });
});

it("reads versions, a restore and a version preview, and refuses broken ones", () => {
  const first = {
    revision: 1,
    name: "Backlog",
    at: "2026-12-22T08:00:00.000Z",
    by: "Sample Owner",
    changes: null,
  };
  const second = {
    ...first,
    revision: 2,
    by: null,
    changes: compareReportContent(
      { name: "Old", definition: { charts: [count] } },
      {
        name: "Backlog",
        definition: { charts: [groupReportChart(count, "status"), compliance] },
      },
    ),
  };
  const page = { versions: [second, first], next: null };
  assert.deepEqual(parseReportVersions(page), page);
  const whole = {
    ...first,
    definition: unresolvedIn({ charts: [retired] }).definition,
  };
  assert.deepEqual(parseReportVersion(whole), whole);
  for (const broken of [
    { ...first, at: "yesterday" },
    { ...first, revision: 0 },
    { ...second, changes: { ...second.changes, charts: [{ id: id(1) }] } },
  ])
    assert.throws(() =>
      parseReportVersions({ versions: [broken], next: null }),
    );

  const restore = { draft_id: id(5), base: 3, revision: 0 };
  assert.deepEqual(parseRestoreReport(restore), restore);
  refuses(() => parseRestoreReport({ ...restore, base: -1 }), "revision");
  refuses(() => parseRestoreReport({ ...restore, name: "Mine" }), "revision");
  const start = {
    id: id(6),
    source: { kind: "version", report_id: id(3), revision: 2 },
  };
  assert.deepEqual(parseStartReportRun(start), start);
});
