import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t as serverT } from "@hum/i18n/server";
import {
  type AuditEntryView,
  type AuditField,
  type AuditSource,
  auditDisplayFields,
  auditProposedBy,
  auditSourceBy,
  auditSources,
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
