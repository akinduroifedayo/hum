import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t as serverT } from "@hum/i18n/server";
import {
  type AuditEntryView,
  type AuditExport,
  type AuditField,
  type AuditSource,
  auditDisplayFields,
  auditExportAs,
  auditNamedValue,
  auditPageAs,
  auditProposedBy,
  auditSourceBy,
  auditSources,
  exactAuditFilter,
  readableAuditSources,
} from "../src/audit.ts";

describe("audit sources", () => {
  it("lists the Source filter in the approved order, Hum last", () => {
    assert.deepEqual(auditSources, [
      "Person",
      "Import",
      "Sensor feed",
      "Agent",
      "Integration",
      "Automation rule",
      "Hum",
    ]);
  });

  it("names who wrote the rule or ran the import (#1464)", () => {
    const by = { name: "Priya Nair", role: "Planner", company: false } as const;
    const line = (source: AuditSource, sourceBy?: AuditEntryView["sourceBy"]) =>
      auditSourceBy({ source, sourceBy } as AuditEntryView);
    assert.equal(line("Automation rule", by), "Rule by Priya Nair, Planner");
    assert.equal(
      line("Import", { ...by, role: null }),
      "Started by Priya Nair",
    );
    assert.equal(line("Import"), null);
  });

  it("says an integration proposed it, and an agent as before (#1464)", () => {
    assert.equal(
      auditProposedBy({
        proposedBy: "Line Watch",
        proposedByKind: "integration",
      } as AuditEntryView),
      "Proposed by Integration Line Watch",
    );
    assert.equal(
      auditProposedBy({ proposedBy: "Plant Copilot" } as AuditEntryView),
      "Proposed by Plant Copilot",
    );
  });
});

describe("audit sources for a client that knows fewer (#1464)", () => {
  const first = ["Person", "Import", "Sensor feed", "Agent", "Hum"];
  const all = readableAuditSources(auditSources.join(","));
  const old = readableAuditSources(undefined);

  it("reads the header, and falls back to the first five", () => {
    assert.deepEqual(all, [...auditSources]);
    for (const header of [undefined, "", "Robot", "integration, ,Weather"])
      assert.deepEqual(readableAuditSources(header), first);
    assert.deepEqual(readableAuditSources("Robot, Integration "), [
      ...first.slice(0, 4),
      "Integration",
      "Hum",
    ]);
  });

  it("turns a client's filter into exact sources, once each", () => {
    const exact = (source: string, readable: typeof all) =>
      exactAuditFilter({ kind: "Assets", source }, readable);
    assert.deepEqual(exact("Hum,Agent", old), {
      kind: "Assets",
      source: "Automation rule,Hum,Agent,Integration",
    });
    assert.equal(exact("Hum,Agent", all)?.source, "Hum,Agent");
    assert.equal(
      exact("Agent,Hum", readableAuditSources("Integration"))?.source,
      "Agent,Automation rule,Hum",
    );
    assert.equal(exact("Person,Integration", old), null);
    assert.deepEqual(exactAuditFilter({ q: "motor" }, old), { q: "motor" });
  });

  it("adds a newer source's count to its older category's", () => {
    const page = {
      entries: [],
      total: 10,
      nextCursor: null,
      timeZone: "UTC",
      people: [],
      activityCounts: {
        Assets: 10,
        Agent: 1,
        Integration: 2,
        "Automation rule": 3,
        Hum: 4,
      },
    };
    assert.deepEqual(auditPageAs(page, old).activityCounts, {
      Assets: 10,
      Agent: 3,
      Hum: 7,
    });
    assert.deepEqual(auditPageAs(page, all), page);
  });

  it("says an export's kept filter in the reader's sources, without repeats", () => {
    const job: AuditExport = {
      state: "ready",
      id: "x1",
      count: 3,
      startedAt: "2026-12-02T15:40:00.000Z",
      finishedAt: "2026-12-02T15:41:00.000Z",
      filter: { from: "2026-12-01", source: "Integration,Agent,Person" },
    };
    assert.deepEqual(auditExportAs(job, old).filter, {
      from: "2026-12-01",
      source: "Agent,Person",
    });
    assert.deepEqual(auditExportAs(job, all), job);
    const { filter: _, ...hidden } = job;
    assert.deepEqual(auditExportAs(hidden, old), hidden);
  });
});

describe("audit display fields", () => {
  const finishBy = {
    name: "Finish by",
    before: null,
    after: "Sun 6 Dec, 20:04",
  };
  const priorityGiven = {
    name: "Priority given",
    before: null,
    after: "Priority 2",
  };
  const created: AuditEntryView = {
    id: "69",
    table: "work_order",
    recordId: "work-order-1",
    code: "WO-0001",
    name: "Fix drive motor",
    kind: "Work orders",
    activityKind: "Work",
    action: "Work order created",
    created: true,
    fields: [
      finishBy,
      priorityGiven,
      { name: "Urgency", before: null, after: "High" },
    ],
    actorId: "planner-1",
    actorName: "Priya Nair",
    actorRole: "Planner",
    companyRole: false,
    companyWide: false,
    madeAt: "2026-12-06T02:04:25Z",
    receivedAt: "2026-12-06T02:04:25Z",
    offline: false,
    clockAhead: false,
    source: "Person",
    reason: null,
  };

  it("shows only the original priority and finish by when a work order is created", () => {
    assert.deepEqual(auditDisplayFields(created), [finishBy, priorityGiven]);
  });

  it("names a restore's date, and no other entry's value, by its field (#1487)", () => {
    const fields = [
      { name: "Went back to", before: null, after: "5 Dec 2026, 23:45" },
    ];
    const entry: AuditEntryView = {
      ...created,
      table: "organisation",
      created: false,
      fields,
    };
    assert.equal(auditNamedValue({ ...entry, restored: true }), true);
    for (const other of [
      entry,
      { ...entry, intervalDismissed: true as const },
      created,
    ])
      assert.equal(auditNamedValue(other), false);
  });

  it("keeps fields hidden when another kind of record is created", () => {
    const asset: AuditEntryView = {
      ...created,
      table: "asset",
      kind: "Assets",
      activityKind: "Field edits",
      action: "Asset created",
      fields: [{ name: "Name", before: null, after: "Drive motor" }],
    };
    assert.deepEqual(auditDisplayFields(asset), []);
  });

  const label = {
    checkpoint: serverT(
      "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.checkpoint_id",
    ),
    reason: serverT(
      "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.reason",
    ),
    checkpointRecorded: serverT(
      "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.recorded_at",
    ),
    status: serverT(
      "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.status",
    ),
    note: serverT("server.audit-columns.AUDIT_COLUMNS.checklist_result.note"),
    result: serverT(
      "server.audit-columns.AUDIT_COLUMNS.checklist_result.outcome",
    ),
    reading: serverT(
      "server.audit-columns.AUDIT_COLUMNS.checklist_result.reading",
    ),
    stepRecorded: serverT(
      "server.audit-columns.AUDIT_COLUMNS.checklist_result.recorded_at",
    ),
    step: serverT(
      "server.audit-columns.AUDIT_COLUMNS.checklist_result.step_id",
    ),
  };
  const field = (name: string, after: string | null): AuditField => ({
    name,
    before: null,
    after,
  });
  const checkpoint = (reason: string | null, status: string) => ({
    ...created,
    table: "checkpoint_result",
    action: `Checkpoint ${status.toLowerCase()}`,
    fields: [
      field(label.checkpoint, "AST-0032 VC pump"),
      field(label.reason, reason),
      field(label.checkpointRecorded, "Sun 6 Dec, 20:04"),
      field(label.status, status),
    ],
  });
  const step = (
    note: string | null,
    result: string | null,
    reading: string | null,
    name: string,
  ) => ({
    ...created,
    table: "checklist_result",
    action: "Checklist result recorded",
    fields: [
      field(label.note, note),
      field(label.result, result),
      field(label.reading, reading),
      field(label.stepRecorded, "Sun 6 Dec, 20:04"),
      field(label.step, name),
    ],
  });

  it("shows the checkpoint when a checkpoint is done", () => {
    assert.deepEqual(auditDisplayFields(checkpoint(null, "Done")), [
      field(label.checkpoint, "AST-0032 VC pump"),
    ]);
  });

  it("shows the checkpoint and the reason when a checkpoint is skipped", () => {
    assert.deepEqual(
      auditDisplayFields(checkpoint("Pump isolated for repair", "Skipped")),
      [
        field(label.checkpoint, "AST-0032 VC pump"),
        field(label.reason, "Pump isolated for repair"),
      ],
    );
  });

  it("shows the step and its result when a step is passed or failed", () => {
    assert.deepEqual(
      auditDisplayFields(step(null, "Fail", null, "Check guard")),
      [field(label.step, "Check guard"), field(label.result, "Fail")],
    );
  });

  it("shows the step and its note when a note is written", () => {
    assert.deepEqual(
      auditDisplayFields(step("Bolt tightened", null, null, "Note any wear")),
      [field(label.step, "Note any wear"), field(label.note, "Bolt tightened")],
    );
  });

  it("shows the step and its reading when a reading is taken", () => {
    assert.deepEqual(
      auditDisplayFields(
        step(null, null, "4.2 bar", "Read discharge pressure"),
      ),
      [
        field(label.step, "Read discharge pressure"),
        field(label.reading, "4.2 bar"),
      ],
    );
  });

  const answer = (reason: string | null, linked: string | null) => ({
    ...created,
    table: "checklist_finding_response",
    action: linked ? "Work order linked to finding" : "Finding needs no action",
    fields: [
      field("Why no action is needed", reason),
      field("Step", "Guard in place"),
      field("Decided", "Sun 6 Dec, 20:04"),
      field("Linked work order", linked),
    ],
  });

  it("shows the step and the reason when a finding needs no action (#1701)", () => {
    assert.deepEqual(auditDisplayFields(answer("Cleaned and refitted", null)), [
      field("Step", "Guard in place"),
      field("Why no action is needed", "Cleaned and refitted"),
    ]);
  });

  it("shows the step and the work order when one is linked to a finding (#1701)", () => {
    assert.deepEqual(
      auditDisplayFields(answer(null, "WO-0012 Repack pump gland")),
      [
        field("Step", "Guard in place"),
        field("Linked work order", "WO-0012 Repack pump gland"),
      ],
    );
  });

  it("keeps before and after values on a priority override", () => {
    const fields = [
      { name: "Finish by", before: finishBy.after, after: "Sun 6 Dec, 00:04" },
      { name: "Priority", before: priorityGiven.after, after: "Priority 1" },
    ];
    assert.deepEqual(
      auditDisplayFields({
        ...created,
        action: "Priority changed",
        created: false,
        fields,
      }),
      fields,
    );
  });
});
