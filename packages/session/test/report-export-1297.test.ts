import assert from "node:assert/strict";
import { it } from "node:test";
import {
  MAX_REPORT_CHARTS,
  parseReportExport,
  parseReportExportEntries,
  parseStartReportExport,
  parseStartReportRun,
  pmComplianceState,
  ReportProblem,
  SessionViewError,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const asked = {
  id: id(9),
  format: "pdf",
  handoff: "preview",
  charts: [id(1), id(2)],
};

it("reads which charts to export, and how", () => {
  assert.deepEqual(parseStartReportExport(asked), asked);
  for (const format of ["summary_csv", "detail_csv"])
    assert.equal(parseStartReportExport({ ...asked, format }).format, format);
});

it("reads a handover to export, as a PDF and without charts of its own", () => {
  const { charts, ...head } = asked;
  const handover = { ...head, handover: id(7) };
  assert.deepEqual(parseStartReportExport(handover), handover);
  for (const [change, field] of [
    [{ format: "summary_csv" }, "format"],
    [{ format: "detail_csv" }, "format"],
    [{ handover: "first" }, "handover"],
    [{ handover: null }, "handover"],
    [{ charts }, "format"],
  ] as const)
    assert.throws(
      () => parseStartReportExport({ ...handover, ...change }),
      (err) => err instanceof ReportProblem && err.field === field,
    );
});

it("reads how an export is going, and refuses one that contradicts itself", () => {
  const at = "2026-12-22T08:00:00.000Z";
  const going = {
    id: id(9),
    run_id: id(8),
    format: "pdf",
    handoff: "preview",
    state: "preparing",
    record_count: 2,
    started_at: at,
    finished_at: null,
  };
  assert.deepEqual(parseReportExport(going), going);
  const ready = { ...going, state: "ready", finished_at: at };
  assert.deepEqual(parseReportExport(ready), ready);
  for (const wrong of [
    { ...going, state: "ready" },
    { ...going, finished_at: at },
    { ...going, state: "sent" },
    { ...going, record_count: -1 },
    null,
  ])
    assert.throws(() => parseReportExport(wrong), SessionViewError);
});

it("reads the list of a run's exports, and refuses one it can't open", () => {
  const entry = {
    id: id(9),
    format: "pdf",
    handoff: "preview",
    handover: null,
    left_out: [id(2)],
  };
  const exports = [
    entry,
    { ...entry, id: id(8), handover: id(7), left_out: [] },
  ];
  assert.deepEqual(parseReportExportEntries({ exports }), exports);
  for (const wrong of [
    { ...entry, id: "first" },
    { ...entry, format: "xlsx" },
    { ...entry, handover: "first" },
    { ...entry, left_out: ["first"] },
    { ...entry, left_out: undefined },
    null,
  ])
    assert.throws(() => parseReportExportEntries({ exports: [wrong] }));
  assert.throws(() => parseReportExportEntries(null), SessionViewError);
});

it("reads an earlier run to prepare again, by its id alone", () => {
  const start = { id: id(9), source: { kind: "run", run_id: id(8) } };
  assert.deepEqual(parseStartReportRun(start), start);
  for (const source of [
    { kind: "run", run_id: "first" },
    { kind: "run" },
    { kind: "run", run_id: id(8), name: "Another name" },
  ])
    assert.throws(
      () => parseStartReportRun({ id: id(9), source }),
      ReportProblem,
    );
});

it("refuses an export it can't make whole", () => {
  const many = Array.from({ length: MAX_REPORT_CHARTS + 1 }, (_, n) => id(n));
  for (const [change, field] of [
    [{ id: "first" }, "id"],
    [{ format: "xlsx" }, "format"],
    [{ handoff: "email" }, "handoff"],
    [{ charts: [] }, "charts"],
    [{ charts: [id(1), id(1)] }, "charts"],
    [{ charts: ["first"] }, "charts"],
    [{ charts: many }, "charts"],
    [{ person: id(3) }, "format"],
  ] as const)
    assert.throws(
      () => parseStartReportExport({ ...asked, ...change }),
      (err) => err instanceof ReportProblem && err.field === field,
    );
});

it("checks for a target before data, then compares the shown rate", () => {
  for (const [rate, target, state] of [
    [null, null, "no_target_set"],
    [null, 90, "no_data"],
    [90, 90, "on_target"],
    [89, 90, "below_target"],
  ] as const)
    assert.equal(pmComplianceState({ rate }, target), state);
});
