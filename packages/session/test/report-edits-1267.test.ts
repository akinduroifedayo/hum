import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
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
});
