import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AuditEntryView,
  auditDisplayFields,
  auditSources,
} from "../src/audit.ts";

describe("audit sources", () => {
  it("lists the Source filter in the approved order, Hum last", () => {
    assert.deepEqual(auditSources, [
      "Person",
      "Import",
      "Sensor feed",
      "Agent",
      "Hum",
    ]);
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
