import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyReaderFilters,
  changeReport,
  groupReportChart,
  newReportChart,
  parseReportGrants,
  parseSavedReport,
  parseSavedReportDraft,
  parseSavedReportDrafts,
  parseSaveReportDraft,
  parseSaveReportGrant,
  parseStartReportRun,
  type ReportContent,
  ReportProblem,
  redoReport,
  sameReportContent,
  startReportEdits,
  undoReport,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const chart = newReportChart(id(1), "backlog_count");
const opened: ReportContent = {
  name: "Backlog",
  definition: { charts: [chart] },
};
const grouped: ReportContent = {
  ...opened,
  definition: { charts: [groupReportChart(chart, "priority")] },
};
const renamed: ReportContent = { ...grouped, name: "Backlog by priority" };

const keysReversed = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(keysReversed);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, each]) => [key, keysReversed(each)]),
  );
};

describe("undoing and redoing changes to a report", () => {
  it("steps back and forward with the same chart identities", () => {
    const edited = changeReport(
      changeReport(startReportEdits(opened), grouped),
      renamed,
    );
    const back = undoReport(undoReport(edited));
    assert.deepEqual(back.present, opened);
    const forward = redoReport(back);
    assert.deepEqual(forward.present, grouped);
    assert.equal(forward.present.definition.charts[0]?.id, chart.id);
    assert.deepEqual(redoReport(forward), edited);
  });

  it("stays put with nothing to undo or redo", () => {
    const edits = startReportEdits(opened);
    assert.deepEqual(undoReport(edits), edits);
    assert.deepEqual(redoReport(edits), edits);
  });

  it("drops the undone changes once a new one is made", () => {
    const back = undoReport(changeReport(startReportEdits(opened), grouped));
    const other = { ...opened, name: "Another way" };
    const changed = changeReport(back, other);
    assert.deepEqual(redoReport(changed).present, other);
    assert.deepEqual(undoReport(changed).present, opened);
  });

  it("counts a change to the same content as no change", () => {
    const back = undoReport(changeReport(startReportEdits(opened), grouped));
    const same = changeReport(back, structuredClone(opened));
    assert.deepEqual(redoReport(same).present, grouped);
  });

  it("compares content by value, whatever order its keys are in", () => {
    const other = newReportChart(id(2), "backlog_hours");
    const both = { name: "Backlog", definition: { charts: [chart, other] } };
    const reordered = { ...both, definition: keysReversed(both.definition) };
    assert.notEqual(
      JSON.stringify(reordered.definition),
      JSON.stringify(both.definition),
    );
    assert.ok(sameReportContent(both, reordered));
    assert.ok(
      sameReportContent(both, {
        ...both,
        definition: { ...both.definition, dates: undefined },
      }),
    );
    assert.ok(
      !sameReportContent(both, {
        ...both,
        definition: { charts: [other, chart] },
      }),
    );
    assert.ok(!sameReportContent(opened, grouped));
    assert.ok(!sameReportContent(grouped, renamed));
  });
});

describe("reading drafts, grants and access", () => {
  const refuses = (run: () => unknown, field: string) =>
    assert.throws(
      run,
      (err) => err instanceof ReportProblem && err.field === field,
    );
  const draft = { ...opened, report_id: id(2), base: 1, revision: 0 };

  it("keeps a draft whole and refuses a broken one", () => {
    assert.deepEqual(parseSaveReportDraft(draft), draft);
    const saved = { ...draft, id: id(3), revision: 1 };
    assert.deepEqual(parseSavedReportDrafts({ drafts: [saved] }), [saved]);
    refuses(() => parseSaveReportDraft({ ...draft, base: -1 }), "revision");
    refuses(() => parseSaveReportDraft({ ...draft, report_id: "x" }), "id");
    refuses(
      () => parseSaveReportDraft({ ...draft, person_id: id(4) }),
      "definition",
    );
    refuses(() => parseSavedReportDraft({ ...saved, revision: 0 }), "revision");
  });

  it("grants viewing or editing, never ownership", () => {
    assert.deepEqual(parseSaveReportGrant({ access: "editor" }), {
      access: "editor",
    });
    refuses(() => parseSaveReportGrant({ access: "owner" }), "access");
    const grant = { person_id: id(5), name: "Sample Reader", access: "viewer" };
    assert.deepEqual(parseReportGrants({ grants: [grant] }), [grant]);
    refuses(
      () => parseReportGrants({ grants: [{ ...grant, access: "owner" }] }),
      "access",
    );
  });

  it("says how the reader may use a saved report", () => {
    const saved = { ...opened, id: id(2), revision: 3 };
    assert.equal(
      parseSavedReport({ ...saved, access: "viewer" }).access,
      "viewer",
    );
    refuses(() => parseSavedReport(saved), "access");
  });

  it("runs a draft by its own id", () => {
    const start = { id: id(6), source: { kind: "draft", draft_id: id(3) } };
    assert.deepEqual(parseStartReportRun(start), start);
  });

  it("runs a saved report with its reader's own filters, and takes no content from them", () => {
    const { measure, filters, dates, sort, columns } = chart;
    const own = {
      id: chart.id,
      measure,
      filters: { ...filters, priority: "1" },
      dates,
      sort,
      columns,
    };
    const shared = {
      period: { kind: "rolling", days: 7 },
      comparison: { kind: "none" },
    };
    const source = {
      kind: "filtered",
      report_id: id(2),
      filters: { view: { charts: [own] }, dates: shared },
    };
    const start = { id: id(6), source };
    const read = parseStartReportRun(start);
    assert.deepEqual(read, start);
    for (const more of [{ name: "Mine" }, { definition: opened.definition }])
      refuses(
        () => parseStartReportRun({ ...start, source: { ...source, ...more } }),
        "source",
      );
    refuses(
      () =>
        parseStartReportRun({
          ...start,
          source: { ...source, filters: { view: { charts: [own] } } },
        }),
      "source",
    );

    assert.ok(read.source.kind === "filtered");
    const shown = applyReaderFilters(grouped.definition, read.source.filters);
    const [seen] = shown?.charts ?? [];
    assert.deepEqual(
      [seen?.group, seen?.filters, shown?.dates],
      ["priority", own.filters, shared],
    );
    assert.equal(
      applyReaderFilters(
        { charts: [newReportChart(id(9), "backlog_count")] },
        read.source.filters,
      ),
      null,
    );
  });
});
