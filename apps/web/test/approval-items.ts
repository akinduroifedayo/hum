import type {
  ApprovalBrief,
  ApprovalDecision,
  ApprovalEvidence,
  ApprovalItem,
  ApprovalQueue,
  ApprovalQueueItem,
  EvidenceCost,
  SimilarWork,
} from "@hum/session";

// Invented approvals as Hum sends them (#1488). Grace is asked and Sam backs up.

export const GRACE = { id: "p-grace", name: "Grace Mensah" };
export const SAM = { id: "p-sam", name: "Sam Kim" };
export const PRIYA = { id: "p-priya", name: "Priya Nair" };

export const item = (
  id: string,
  over: Partial<ApprovalItem> = {},
): ApprovalItem & ApprovalQueueItem =>
  ({
    approval_id: id,
    work_order: { id: `w-${id}`, code: `WO-${id}`, title: `Job ${id}` },
    asset: { id: "m", code: "AST-0001", name: "Filler 3" },
    location: { id: "l", name: "Line 1" },
    asked_at: "2026-12-22T14:00:00.000Z",
    asked_by: { kind: "person", ...PRIYA },
    estimated_cost: 4200,
    currency: "USD",
    started: null,
    backup: SAM,
    waits_for_me: true,
    waits_for: { kind: "person", ...GRACE },
    asked: {
      approver: { kind: "person", ...GRACE, can_decide: true },
      backup: { ...SAM, can_decide: true },
    },
    emergency: false,
    version: 1,
    facts_version: "1",
    state: "waiting",
    facts: {
      description: "It leaks.",
      work_type: "corrective",
      priority: 3,
      urgency: "normal",
      finish_by: "2027-01-02T12:00:00.000Z",
      labour_hours: {
        estimated_hours: 6,
        planned_headcount: 2,
        labour_hours_override: null,
      },
      estimated_cost: 4200,
      reserved_parts: { lines: [], amount: null, unpriced: 0 },
    },
    rule: { id: "r1", name: "Big jobs" },
    matched: null,
    readiness: [],
    you: {
      may_decide: true,
      as: "approver",
      own_request: false,
      barred_own_request: false,
    },
    reassign: null,
    decided: null,
    ended: null,
    history: [],
    ...over,
  }) as ApprovalItem & ApprovalQueueItem;

export const decision = (
  id: string,
  over: Partial<ApprovalDecision> = {},
): ApprovalDecision => ({
  approval_id: id,
  work_order_id: `w-${id}`,
  decision: "approved",
  reason: null,
  by: GRACE,
  decided_as: "approver",
  at: "2026-12-23T15:00:00.000Z",
  rule: { id: "r1", name: "Big jobs" },
  estimated_cost: 4200,
  own_request: false,
  started_before: false,
  ...over,
});

export const queue = (items: ApprovalQueueItem[]): ApprovalQueue => ({
  scope: "me",
  available: true,
  may_see_everyone: false,
  count: items.length,
  oldest_asked_at: items[0]?.asked_at ?? null,
  items,
});

export const similar = (
  id: string,
  cost: Partial<EvidenceCost> = {},
  over: Partial<SimilarWork> = {},
): SimilarWork => {
  const whole: EvidenceCost = {
    currency: "USD",
    total: null,
    excludes_labour: false,
    labour: null,
    parts: null,
    services: null,
    other: null,
    unpriced: [],
    ...cost,
  };
  return {
    id,
    code: `WO-${id}`,
    problem: `Past ${id}`,
    cause: "Worn bearing",
    remedy: "Bearing replaced",
    parts: [],
    worked_ms: 200 * 60_000,
    completed_at: "2026-08-12T23:30:00.000Z",
    other_asset: null,
    cost: whole,
    source: { kind: "work_order", id, code: `WO-${id}` },
    ...over,
  };
};

export const evidence = (
  id: string,
  over: Partial<ApprovalEvidence> = {},
): ApprovalEvidence => ({
  approval_id: id,
  facts_version: "1",
  similar: [similar("w1")],
  ai_on: true,
  ...over,
});

export const written = (facts_version: string) =>
  ({
    ai_on: true,
    ready: true,
    brief: {
      facts_version,
      written_at: "2026-12-26T13:58:00.000Z",
      lines: [
        {
          part: "what",
          fact: "work_type",
          text: "The work type is Corrective.",
          sources: [{ kind: "work_order", id: "w-a1", code: "WO-a1" }],
        },
        {
          part: "why",
          fact: "rule_asked",
          text: "An approval rule asked for approval.",
          sources: [{ kind: "approval", id: "a1", code: null }],
        },
        {
          part: "similar",
          fact: "similar_cost",
          text: "The similar work order cost $90.",
          sources: [{ kind: "work_order", id: "w1", code: "WO-w1" }],
        },
      ],
    },
  }) satisfies ApprovalBrief;
