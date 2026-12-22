import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseReportActivity,
  parseReportActivityFilter,
  parseReportsAwaitingOwner,
  parseReportTransfer,
  parseTransferReport,
  type ReportActivity,
  ReportProblem,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const owner = { person_id: id(90), name: "Sample Owner" };
const heir = { person_id: id(91), name: "Zoë Example" };

const refuses = (run: () => unknown, field: string) =>
  assert.throws(
    run,
    (err) => err instanceof ReportProblem && err.field === field,
  );

describe("asking for report activity", () => {
  it("reads each filter, and none", () => {
    assert.deepEqual(parseReportActivityFilter({}), {});
    assert.deepEqual(
      parseReportActivityFilter({
        report: id(1).toUpperCase(),
        actor: id(2),
        event: "blocked,access_given,blocked",
        from: "2026-12-01",
        to: "2026-12-01",
        cursor: "42",
      }),
      {
        report: id(1),
        actor: id(2),
        events: ["blocked", "access_given"],
        from: "2026-12-01",
        to: "2026-12-01",
        cursor: "42",
      },
    );
  });

  it("refuses what it can't search by, naming the filter", () => {
    refuses(() => parseReportActivityFilter({ report: "x" }), "report");
    refuses(() => parseReportActivityFilter({ actor: "x" }), "actor");
    refuses(() => parseReportActivityFilter({ event: "opened" }), "event");
    refuses(() => parseReportActivityFilter({ event: "" }), "event");
    refuses(() => parseReportActivityFilter({ from: "2026-02-30" }), "dates");
    refuses(
      () => parseReportActivityFilter({ from: "2026-12-02", to: "2026-12-01" }),
      "dates",
    );
    refuses(() => parseReportActivityFilter({ cursor: "-1" }), "cursor");
    refuses(
      () => parseReportActivityFilter({ cursor: "9".repeat(19) }),
      "cursor",
    );
    refuses(() => parseReportActivityFilter({ name: "Backlog" }), "definition");
  });
});

describe("reading ownership answers", () => {
  it("reads a transfer and the reports waiting for one", () => {
    assert.deepEqual(parseTransferReport({ person_id: id(91) }), {
      person_id: id(91),
    });
    refuses(() => parseTransferReport({ person_id: "x" }), "id");
    refuses(() => parseTransferReport({ person_id: id(1), force: true }), "id");
    const transfer = { report_id: id(1), owner: heir };
    assert.deepEqual(parseReportTransfer(transfer), transfer);
    const report = { report_id: id(1), name: "Backlog by line", owner };
    assert.deepEqual(parseReportsAwaitingOwner({ reports: [report] }), [
      report,
    ]);
  });

  it("reads every kind of entry, and refuses a mixed one", () => {
    const head = {
      id: "7",
      at: "2026-12-20T08:00:00.000Z",
      by: owner,
      report: { report_id: id(1), name: "Backlog by line" },
    };
    const person = { kind: "person", ...heir } as const;
    const activity: ReportActivity = {
      entries: [
        { ...head, event: "created" },
        {
          ...head,
          by: null,
          report: { ...head.report, name: null },
          event: "changed",
        },
        { ...head, event: "transferred", from: owner, to: heir },
        {
          ...head,
          event: "access_given",
          who: { kind: "crew", crew_id: id(5), name: "Packaging crew" },
          was: null,
          now: "viewer",
        },
        {
          ...head,
          event: "access_changed",
          who: { kind: "role", role: "Planner" },
          was: "viewer",
          now: "editor",
        },
        {
          ...head,
          event: "access_removed",
          who: { kind: "site" },
          was: "editor",
          now: null,
        },
        { ...head, event: "blocked", who: person },
      ],
      next: "7",
    };
    assert.deepEqual(
      parseReportActivity(JSON.parse(JSON.stringify(activity))),
      activity,
    );
    refuses(
      () =>
        parseReportActivity({
          entries: [{ ...head, event: "blocked", who: { kind: "site" } }],
          next: null,
        }),
      "access",
    );
    refuses(
      () =>
        parseReportActivity({
          entries: [{ ...head, event: "created", who: person }],
          next: null,
        }),
      "event",
    );
  });
});
