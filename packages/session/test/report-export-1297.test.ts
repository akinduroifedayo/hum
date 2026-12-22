import assert from "node:assert/strict";
import { it } from "node:test";
import {
  MAX_REPORT_CHARTS,
  parseReportExport,
  pmComplianceState,
  ReportProblem,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const asked = { format: "pdf", handoff: "preview", charts: [id(1), id(2)] };

it("reads which charts to export, and how", () => {
  assert.deepEqual(parseReportExport(asked), asked);
  for (const format of ["summary_csv", "detail_csv"])
    assert.equal(parseReportExport({ ...asked, format }).format, format);
});

it("refuses an export it can't make whole", () => {
  const many = Array.from({ length: MAX_REPORT_CHARTS + 1 }, (_, n) => id(n));
  for (const [change, field] of [
    [{ format: "xlsx" }, "format"],
    [{ handoff: "email" }, "handoff"],
    [{ charts: [] }, "charts"],
    [{ charts: [id(1), id(1)] }, "charts"],
    [{ charts: ["first"] }, "charts"],
    [{ charts: many }, "charts"],
    [{ person: id(3) }, "format"],
  ] as const)
    assert.throws(
      () => parseReportExport({ ...asked, ...change }),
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
