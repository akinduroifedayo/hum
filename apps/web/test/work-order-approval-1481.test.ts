import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ApprovalRule,
  type ApprovalWork,
  emptyDraft,
  emptyPlan,
  type ReadinessCheck,
  type WaitingApproval,
  type WorkOrder,
  type WorkOrderApproval,
} from "@hum/session";
import {
  type ApprovalEditCase,
  approvalEditCases,
  ruleName,
} from "../../../packages/session/test/approval-edit-cases.ts";
import { startPrompt } from "../src/readiness-model.ts";
import { leadBlockOf, leadStateOf } from "../src/record-page-model.ts";
import {
  type ApprovalAsk,
  approvalAskLine,
  approvalCheckLine,
  approvalHeldReason,
  approvalMark,
  approvalMarkOf,
  approvalRefusedText,
  emergencyLine,
  orderState,
  placesAbove,
  rowShowsChecks,
  workOfForm,
} from "../src/work-order-approval-model.ts";
import { rowState } from "../src/work-orders/row-state.ts";
import { moveOptions } from "../src/work-orders-model.ts";
import { decision } from "./approval-items.ts";

// A work order's approval on the web (#1481). All names are invented.

const waiting: WaitingApproval = {
  id: "a1",
  version: 1,
  state: "waiting",
  started_before: false,
  emergency: false,
  rule: { id: "r1", name: "Big jobs" },
  asked_at: "2026-12-22T14:00:00.000Z",
  waits_for: { kind: "person", id: "p1", name: "Grace Mensah" },
  backup: { id: "p2", name: "Sam Kim" },
};
const permit = { check: "permit_or_lockout", met: false } as ReadinessCheck;
const kit = { check: "parts_kitted", met: false } as ReadinessCheck;

const order = (over: Partial<WorkOrder> = {}): WorkOrder =>
  ({
    id: "w",
    status: "planned",
    readiness: [],
    approval: waiting,
    ...emptyPlan,
    ...over,
  }) as WorkOrder;
const over = (approval: Partial<WaitingApproval>) => ({
  approval: { ...waiting, ...approval },
});

describe("the approval beside the status", () => {
  it("shows nothing for work no rule matches, or that nobody spoke for", () => {
    for (const approval of [null, undefined]) {
      const plain = order({ approval } as Partial<WorkOrder>);
      assert.equal(approvalMark(plain), null);
      assert.deepEqual(orderState(plain), { showStatus: true, approval: null });
      assert.equal(approvalHeldReason(plain), null);
    }
    assert.equal(approvalMark(order({ status: "cancelled" })), null);
  });

  it("is amber only while it stops the start, and says who aloud", () => {
    assert.deepEqual(approvalMark(order()), {
      text: "Waiting for approval",
      spoken: "Waiting for approval from Grace Mensah",
      tone: "waiting",
    });
    assert.equal(
      approvalMark(
        order(over({ waits_for: { kind: "role", role: "Supervisor" } })),
      )?.spoken,
      "Waiting for approval from any Supervisor",
    );
    assert.equal(approvalMark(order(over({ emergency: true })))?.tone, "quiet");
    for (const status of ["in_progress", "complete", "closed"] as const)
      assert.deepEqual(
        approvalMark(order({ status, ...over({ started_before: true }) })),
        {
          text: "Started before approval",
          spoken: "Started before approval",
          tone: "quiet",
        },
      );
  });
});

describe("one state a row", () => {
  const word = (work: WorkOrder) => {
    const state = rowState(work, false);
    return state?.kind === "approval"
      ? `${state.mark.text}, ${state.tone}`
      : state?.kind === "status"
        ? state.status
        : (state?.kind ?? null);
  };

  it("puts an approval that stops the start after On hold and before the checks", () => {
    const checks = { readiness: [kit] };
    assert.equal(word(order({ status: "on_hold", ...checks })), "on_hold");
    assert.equal(word(order(checks)), "Waiting for approval, waiting");
    assert.equal(
      word(order({ status: "scheduled" })),
      "Waiting for approval, waiting",
      "before a missing day too",
    );
    assert.equal(rowShowsChecks(order(checks)), false);
    assert.equal(rowShowsChecks(order({ ...checks, approval: null })), true);
  });

  it("lets Started before approval replace In progress, and nothing to act on", () => {
    const begun = {
      status: "in_progress" as const,
      ...over({ started_before: true }),
    };
    assert.equal(word(order(begun)), "Started before approval, quiet");
    assert.equal(word(order({ ...begun, readiness: [kit] })), "check");
    assert.equal(rowShowsChecks(order({ ...begun, readiness: [kit] })), true);
    assert.equal(orderState(order(begun)).showStatus, false);
    for (const status of ["on_hold", "complete"] as const) {
      assert.equal(word(order({ ...begun, status })), status);
      assert.equal(orderState(order({ ...begun, status })).showStatus, true);
    }
  });

  it("names one approval for work placed together, and who only when they agree", () => {
    const other = order(
      over({ waits_for: { kind: "role", role: "Supervisor" } }),
    );
    const begun = order({
      status: "in_progress",
      ...over({ started_before: true }),
    });
    const clear = order({ approval: null });
    const said = (orders: WorkOrder[]) => approvalMarkOf(orders)?.spoken;
    assert.equal(approvalMarkOf([clear, clear]), null);
    assert.equal(
      said([begun, clear, order()]),
      "Waiting for approval from Grace Mensah",
    );
    assert.equal(said([order(), other]), "Waiting for approval");
  });

  it("shows emergency work's status, with the approval after it", () => {
    const urgent = order(over({ emergency: true }));
    const state = orderState(urgent);
    assert.deepEqual([state.showStatus, state.approval?.tone], [true, "quiet"]);
    assert.equal(word(order({ ...urgent, readiness: [kit] })), "check");
  });
});

describe("the held start", () => {
  it("says who, the same whoever looks, and a permit after the approval", () => {
    const held = "Can’t start yet. This is waiting for approval";
    assert.equal(approvalHeldReason(order()), `${held} from Grace Mensah.`);
    assert.equal(
      approvalHeldReason(order({ readiness: [kit] })),
      `${held} from Grace Mensah.`,
    );
    assert.equal(
      approvalHeldReason(order({ readiness: [kit, permit] })),
      `${held} from Grace Mensah. 1 more check stops it too.`,
    );
    assert.equal(
      approvalHeldReason(
        order(over({ waits_for: { kind: "nobody" }, backup: null })),
      ),
      `${held}. Nobody can decide this one. An Admin has to reassign it.`,
    );
    assert.equal(
      approvalHeldReason(order({ approval: { state: "held" } })),
      `${held}.`,
    );
  });

  it("locks Start work whatever the checks say, and says the reason in the refusal", () => {
    const lead = leadStateOf({
      status: "scheduled",
      readiness: [],
      approvalHeld: approvalHeldReason(order()),
      moves: moveOptions("scheduled", () => true),
      canHold: false,
      myTimer: null,
      checklist: null,
    });
    const block = leadBlockOf(lead, {
      myTimer: null,
      closing: false,
      width: "wide",
    });
    assert.equal(block?.button, "startBlocked");
    assert.equal(
      block?.blockedReason,
      "Can’t start yet. This is waiting for approval from Grace Mensah.",
    );
    assert.equal(startPrompt(order(), "WO-1").kind, "held");
    assert.equal(startPrompt(order({ approval: null }), "WO-1").kind, "ready");
    assert.equal(
      approvalRefusedText(order()),
      "This work order is waiting for approval from Grace Mensah.",
    );
    assert.equal(
      approvalRefusedText(order({ approval: null })),
      "This work order is waiting for approval.",
    );
  });

  it("locks work held before it ever started, and never work that started", () => {
    assert.ok(approvalHeldReason(order({ status: "on_hold" })));
    const started = over({ started_before: true });
    assert.equal(
      approvalHeldReason(order({ status: "on_hold", ...started })),
      null,
    );
    assert.equal(approvalHeldReason(order(over({ emergency: true }))), null);
  });

  it("says in the check who, since when, and who else", () => {
    const line = (work: WorkOrder) =>
      approvalCheckLine(work, "America/Chicago");
    assert.equal(
      line(order()),
      "Waiting for Grace Mensah since Tue 22 Dec. Sam Kim is the backup.",
    );
    assert.equal(
      line(
        order(
          over({
            waits_for: { kind: "role", role: "Supervisor" },
            backup: null,
          }),
        ),
      ),
      "Waiting for any Supervisor since Tue 22 Dec.",
    );
    assert.equal(
      line(order(over({ waits_for: { kind: "nobody" }, backup: null }))),
      "Nobody can decide this one. An Admin has to reassign it.",
    );
  });

  it("tells emergency work apart before and after its start", () => {
    const urgent = order(over({ emergency: true }));
    assert.equal(
      emergencyLine(urgent),
      "Emergency work doesn’t wait. Grace Mensah is asked, and decides when they can.",
    );
    const begun = over({ emergency: true, started_before: true });
    assert.equal(
      emergencyLine(order({ status: "in_progress", ...begun })),
      "Emergency work doesn’t wait. Grace Mensah still decides, and either answer goes on the record. Work carries on.",
    );
    assert.equal(emergencyLine(order({ status: "complete", ...begun })), null);
    assert.equal(emergencyLine(order()), null);
  });
});

/** What the work order's detail says of an approval that stands this way. */
const standing = ({
  rule: name,
  stands,
}: NonNullable<ApprovalEditCase["asked"]>): WorkOrderApproval | null => {
  const rule = { id: name, name };
  if (stands === "ended") return null;
  if (stands === "waiting") return { ...waiting, rule };
  const started_before = stands === "rejected_started";
  const state = stands === "approved" ? "approved" : "rejected";
  return {
    id: "a1",
    state,
    started_before,
    rule,
    decided: decision("a1", {
      decision: state,
      reason: state === "rejected" ? "Too dear this month" : null,
      rule,
      started_before,
    }),
    submit_again: null,
  };
};
describe("the line above a save", () => {
  const rule = (over: Partial<ApprovalRule> = {}): ApprovalRule => ({
    id: "r1",
    version: 1,
    name: "Big jobs",
    enabled: true,
    work_type: null,
    cost_over: 2500,
    place: null,
    approver: {
      kind: "person",
      id: "p1",
      name: "Grace Mensah",
      can_decide: true,
    },
    backup: { id: "p2", name: "Sam Kim", can_decide: true },
    forbid_own_request: false,
    ...over,
  });
  const work = (over: Partial<ApprovalWork> = {}): ApprovalWork => ({
    work_type: "corrective",
    estimated_cost: 3000,
    within: new Set(),
    ...over,
  });
  const line = (
    rules: ApprovalRule[],
    over: Partial<Omit<ApprovalAsk, "view">> = {},
    on = true,
  ) =>
    approvalAskLine({
      view: { on, currency: "USD", rules },
      work: work(),
      before: work({ estimated_cost: null }),
      approval: null,
      asksOn: "crossing",
      raisedBy: "someone",
      started: false,
      emergency: false,
      ...over,
    });

  it("says what the server does, over the edits both are tested on", () => {
    for (const row of approvalEditCases) {
      const rules = row.rules.map((one, index) => {
        const name = ruleName(one);
        return rule({
          id: name,
          name,
          enabled: !row.off?.includes(index),
          cost_over: null,
          approver: { kind: "person", id: name, name, can_decide: true },
          ...one,
        });
      });
      const started = row.asked?.stands === "rejected_started";
      const said = line(rules, {
        work: work({ ...row.before, ...row.edit }),
        before: work(row.before),
        asksOn: row.asks_on,
        approval: row.asked && standing(row.asked),
        started,
        emergency: started,
      });
      if (row.asks === null) assert.equal(said, null, row.name);
      else
        assert.ok(
          said?.includes(`asks ${row.asks} to`),
          `${row.name}: ${said}`,
        );
    }
  });

  it("goes by a crossing when Hum doesn't say which edits ask", () => {
    const cheaper = { before: work({ estimated_cost: 2600 }) };
    assert.ok(line([rule()], { ...cheaper, asksOn: "change" }));
    assert.equal(line([rule()], { ...cheaper, asksOn: undefined }), null);
    assert.ok(line([rule()], { asksOn: undefined }));
  });

  it("reads an order being edited where it is, wherever its asset is now", () => {
    const form = { ...emptyDraft(), on: "asset", asset_id: "press" } as const;
    const assets = [{ id: "press", location_id: "store" }];
    const made = order({
      work_type: "corrective",
      estimated_cost: 3000,
      asset_id: "press",
      location_id: "line",
    });
    assert.deepEqual(
      workOfForm({ ...form, work_type: "safety" }, made, assets),
      {
        work_type: "safety",
        estimated_cost: 3000,
        asset_id: "press",
        location_id: "line",
      },
    );
    assert.deepEqual(workOfForm(form, null, assets), {
      work_type: form.work_type,
      estimated_cost: null,
      asset_id: "press",
      location_id: "store",
    });
    assert.equal(
      workOfForm({ ...form, on: "location", location_id: "yard" }, null, assets)
        .location_id,
      "yard",
    );
  });

  it("names the reason and who, for an edit that crosses a rule and not for one that doesn't", () => {
    assert.equal(
      line([rule()]),
      "Over $2,500, so saving asks Grace Mensah to approve it before work starts.",
    );
    assert.equal(line([rule()], { before: work() }), null);
    assert.equal(line([rule()], { work: work({ estimated_cost: 9 }) }), null);
    assert.equal(line([rule()], over({})), null);
    assert.equal(line([rule({ enabled: false })]), null);
    assert.equal(line([rule()], {}, false), null, "the site asks nobody");
    assert.equal(
      approvalAskLine({
        view: null,
        work: work(),
        before: null,
        approval: null,
        raisedBy: "",
        started: false,
        emergency: false,
      }),
      null,
      "the rules haven't loaded",
    );
  });

  it("says the work carries on once it started, and that an emergency doesn't wait", () => {
    assert.equal(
      line([rule()], { started: true }),
      "Over $2,500, so saving asks Grace Mensah to approve it. The work carries on.",
    );
    assert.equal(
      line([rule()], { emergency: true }),
      "Over $2,500, so saving asks Grace Mensah to approve it. Emergency work doesn’t wait.",
    );
  });

  it("reads the place with anything under it, and the role or backup who decides", () => {
    const within = placesAbove(
      [
        { id: "motor", parent_id: "press" },
        { id: "press", parent_id: null },
      ],
      [
        { id: "bay", parent_id: "line" },
        { id: "line", parent_id: null },
      ],
    )({ asset_id: "motor", location_id: "bay" });
    assert.deepEqual([...within].sort(), ["bay", "line", "motor", "press"]);
    const improve = rule({
      work_type: "improvement",
      cost_over: null,
      place: { kind: "location", id: "line", code: "L1", name: "Line 1" },
      approver: { kind: "role", role: "Supervisor", holders: 2 },
    });
    const now = work({ work_type: "improvement", within });
    assert.equal(
      line([improve], { work: now, before: null }),
      "Improvement work on Line 1, so saving asks any Supervisor to approve it before work starts.",
    );
    const empty = { kind: "role", role: "Supervisor", holders: 0 } as const;
    assert.equal(
      line([rule({ approver: empty, cost_over: 2500 })]),
      "Over $2,500, so saving asks Sam Kim to approve it before work starts.",
    );
    assert.equal(
      line([rule({ forbid_own_request: true })], { raisedBy: "p1" }),
      "Over $2,500, so saving asks Sam Kim to approve it before work starts.",
    );
  });
});
