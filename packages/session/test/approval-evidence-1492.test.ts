import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseApprovalBrief,
  parseApprovalEvidence,
} from "../src/approval-evidence.ts";
import { SessionViewError } from "../src/parse.ts";
import { approvalPaths } from "../src/work-order-approval-views.ts";

const source = {
  kind: "work_order",
  id: "00000000-0000-4000-8000-000000000001",
  code: "WO-1",
};
const cost = {
  currency: "EUR",
  total: "85.00",
  excludes_labour: false,
  labour: "60.00",
  parts: "25.00",
  services: null,
  other: null,
  unpriced: ["parts"],
};
const { labour: _, ...withoutLabour } = {
  ...cost,
  total: "25.00",
  excludes_labour: true,
};
const work = {
  id: "00000000-0000-4000-8000-000000000001",
  code: "WO-1",
  problem: "Press leaks",
  cause: null,
  remedy: "Seal replaced",
  parts: [{ name: "Shaft seal", quantity: 1 }],
  completed_at: "2026-08-05T10:00:00.000Z",
  other_asset: null,
  worked_ms: 5_400_000,
  cost,
  source,
};
const evidence = {
  approval_id: "a1",
  facts_version: "v1",
  similar: [work],
  ai_on: true,
};
const refused = (parse: (body: unknown) => unknown, body: unknown) =>
  assert.throws(() => parse(body), SessionViewError, JSON.stringify(body));

describe("the evidence answer (#1492)", () => {
  it("reads whole, with and without labour cost", () => {
    const other = {
      ...work,
      worked_ms: null,
      cost: withoutLabour,
      other_asset: { code: "A-2", name: "Example Press 2" },
    };
    const body = { ...evidence, similar: [work, other] };
    assert.deepEqual(parseApprovalEvidence(body), body);
    assert.deepEqual(
      parseApprovalEvidence({ ...evidence, similar: [], more: 1 }),
      { ...evidence, similar: [] },
    );
  });

  it("keeps a cost of 0 apart from no price", () => {
    for (const parts of ["0.00", null]) {
      const only = { ...cost, total: parts, labour: null, parts };
      const body = { ...evidence, similar: [{ ...work, cost: only }] };
      assert.equal(parseApprovalEvidence(body).similar[0]?.cost.total, parts);
    }
  });

  it("refuses a missing or wrong field", () => {
    for (const over of [
      { approval_id: null },
      { facts_version: "" },
      { ai_on: "yes" },
      { similar: null },
    ])
      refused(parseApprovalEvidence, { ...evidence, ...over });
    for (const over of [
      { worked_ms: 0 },
      { worked_ms: undefined },
      { source: null },
      { source: { ...source, id: "00000000-0000-4000-8000-000000000002" } },
      { source: { ...source, kind: "person" } },
    ])
      refused(parseApprovalEvidence, {
        ...evidence,
        similar: [{ ...work, ...over }],
      });
  });

  it("refuses a cost that can't be", () => {
    for (const wrong of [
      { ...cost, total: 85 },
      { ...cost, total: "about 85" },
      { ...cost, total: null },
      { ...cost, labour: null, parts: null },
      { ...cost, unpriced: ["services"] },
      { ...cost, excludes_labour: true },
      { ...withoutLabour, excludes_labour: false },
      { ...withoutLabour, unpriced: ["labour"] },
    ])
      refused(parseApprovalEvidence, {
        ...evidence,
        similar: [{ ...work, cost: wrong }],
      });
  });
});

const line = (part: string, fact: string, over = {}) => ({
  part,
  fact,
  text: "The work type is Corrective.",
  sources: [source],
  ...over,
});
const lines = [
  line("what", "work_type"),
  line("why", "rule_asked"),
  line("similar", "similar_cost"),
];
const written = (over: object = {}) => ({
  ai_on: true,
  ready: true,
  brief: {
    facts_version: "v1",
    written_at: "2026-12-26T09:15:00.000Z",
    lines,
    ...over,
  },
});

describe("the brief answer (#1492)", () => {
  it("reads off, not waiting, unwritten and written", () => {
    for (const body of [
      { ai_on: false, ready: false, brief: null },
      { ai_on: true, ready: false, brief: null },
      { ai_on: true, ready: true, brief: null },
      written(),
      written({ lines: lines.slice(0, 2) }),
    ])
      assert.deepEqual(parseApprovalBrief(body), body);
  });

  it("refuses what can't be together", () => {
    for (const body of [
      { ai_on: false, ready: true, brief: null },
      { ...written(), ai_on: false },
      { ...written(), ready: false },
      { ai_on: true, ready: true },
    ])
      refused(parseApprovalBrief, body);
  });

  it("refuses lines Hum doesn't write", () => {
    for (const wrong of [
      [],
      lines.slice(0, 1),
      lines.slice(1),
      [lines[1], lines[0]],
      [...lines, line("similar", "similar_cost")],
      [...lines, line("similar", "work_type")],
      [...lines, line("advice", "approve")],
      [...lines, line("similar", "similar_work", { text: " " })],
      [...lines, line("similar", "similar_work", { sources: [] })],
      [
        line("what", "work_type"),
        line("what", "urgency"),
        line("what", "estimated_cost"),
        line("what", "finish_by"),
        line("why", "rule_asked"),
        line("why", "from_request"),
        line("similar", "similar_work"),
      ],
    ])
      refused(parseApprovalBrief, written({ lines: wrong }));
    refused(parseApprovalBrief, written({ written_at: "today" }));
    refused(parseApprovalBrief, written({ facts_version: null }));
  });
});

it("has a path for each", () => {
  assert.equal(
    approvalPaths.evidence("a1"),
    "/api/work-order-approvals/a1/evidence",
  );
  assert.equal(approvalPaths.brief("a1"), "/api/work-order-approvals/a1/brief");
});
