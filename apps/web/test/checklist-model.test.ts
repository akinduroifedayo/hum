import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type ChecklistStep,
  checklistGate,
  DEFAULT_PICK_LISTS,
  followUpFor,
} from "@hum/session";
import {
  checklistSections,
  checklistSummary,
  checkStepDraft,
  draftOfStep,
  orderWalk,
  parseChecklistRecord,
  resultOfDraft,
  stateOf,
  stepsToDoOf,
} from "../src/checklist-model.ts";
import { checkCloseOut, draftOfCloseOut } from "../src/close-out-model.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";

const id = "00000000-0000-4000-8000-000000001039";
const at = "2026-12-07T16:52:00.000Z";
const step: ChecklistStep = {
  id: "bearing",
  site_id: "site",
  work_order_id: id,
  position: 1,
  from_template_id: null,
  version: 1,
  section: "Checks",
  kind: "reading",
  title: "Measure fan vibration",
  required: true,
  reading_min: 2,
  reading_max: 11,
  reading_unit: "mm/s",
};

it("links a route to its issued steps in walk order, even if the equipment is no longer visible", () => {
  const checkpoint = {
    id: "a",
    position: 1,
    work_order_id: id,
    site_id: "site",
    asset_id: "motor",
    state: "active" as const,
    readings: [],
  };
  const linked = { ...step, checkpoint_id: checkpoint.id };
  const walk = orderWalk(
    {
      steps: [
        { ...linked, id: "later", position: 3 },
        linked,
        { ...step, id: "loose", position: 2 },
      ],
      checkpoints: [
        {
          ...checkpoint,
          id: "b",
          position: 2,
          asset_id: "unknown",
          state: "left_out",
        },
        { ...checkpoint, id: "removed", position: 3, state: "dropped" },
        checkpoint,
      ],
      checkpointResults: [],
    },
    new Map([["motor", { name: "Drive", code: "AST-0001" }]]),
  );
  assert.deepEqual([...walk.keys()], ["a", "b"]);
  assert.equal(walk.get("a")?.stepId, step.id);
  assert.equal(walk.get("a")?.code, "AST-0001");
  assert.equal(walk.get("b")?.status, "left_out");
  assert.equal(walk.get("b")?.name, undefined);
  assert.equal(walk.get("b")?.stepId, undefined);
});

const result = {
  id: "reading",
  site_id: step.site_id,
  work_order_id: id,
  step_id: step.id,
  value: { kind: "reading", reading: 12.4 },
  recorded_at: at,
  recorded_by: "tech",
  recorded_by_name: "Dana Reyes",
  made_offline: false,
  sync_seq: 1,
};

const signoff = {
  id: "signed",
  site_id: step.site_id,
  work_order_id: id,
  signed_at: at,
  signed_by: "tech",
  signed_by_name: "Dana Reyes",
  made_offline: false,
  sync_seq: 2,
};

const body = {
  work_order_id: id,
  steps: [step],
  results: [],
  signoff: null,
  late_results: [],
  may: { build: false, record: true, sign: false },
};

it("adapts add-only REST results, permissions and sign-off to the checklist view", () => {
  const record = parseChecklistRecord({
    ...body,
    results: [
      result,
      {
        ...result,
        id: "duplicate",
        value: { kind: "reading", reading: 5 },
        sync_seq: 3,
      },
    ],
    signoff,
    late_results: [
      {
        review_id: "review",
        step_id: step.id,
        person_id: "tech",
        value: { kind: "reading", reading: 4 },
        late_reason: "signed_off",
        late_at: at,
        status: "open",
        resolution: null,
      },
    ],
  });
  assert.ok(record);
  assert.deepEqual(record.may, { build: false, record: true, sign: false });
  assert.equal(record.results[0]?.recorded_by, "tech");
  assert.equal(record.signoff?.signed_by, "tech");
  assert.deepEqual(record.late[0]?.value, { kind: "reading", reading: 4 });
  const state = stateOf(record);
  assert.equal(state.started, true);
  assert.equal(state.required_left, 0);
  assert.match(
    checklistSummary(state, "America/Chicago").signedOff ?? "",
    /Signed off by Dana Reyes · .*10:52/,
  );
  const [section] = checklistSections(state, {
    timeZone: "America/Chicago",
    followUps: [],
    missingShown: true,
  });
  const row = section?.steps[0];
  assert.equal(row?.result?.detail, "12.4 mm/s · 1.4 over the 11.0 limit");
  assert.equal(row?.afterSignoff?.label, "Recorded after sign-off");
  assert.equal(row?.missing, false);

  const recorded = state.sections[0]?.steps[0];
  assert.ok(recorded);
  const followUp = followUpFor(
    { id, code: "WO-1039", asset_id: "asset", location_id: "place" },
    "AC-02",
    recorded,
  );
  assert.equal(followUp?.line, "Prefilled with AC-02, WO-1039 and step 1");
  assert.equal(followUp?.work_type, "corrective");
  assert.equal(followUp?.follow_up_step_id, step.id);
});

it("blocks Corrective Complete on a blank required step even without a site checklist requirement", () => {
  const record = parseChecklistRecord(body);
  assert.ok(record);
  const check = (checklist: typeof record) =>
    checkCloseOut({
      draft: draftOfCloseOut(null, () => "draft"),
      rule: { required: [], close_automatically: false },
      lists: DEFAULT_PICK_LISTS.corrective,
      workedMs: 0,
      workType: "corrective",
      checklist: stateOf(checklist),
    });
  assert.equal(check(record).summary, null);
  const block = check(record).checklist;
  assert.equal(block?.gap, "blank_required");
  assert.equal(block?.gap === "blank_required" && block.goTo, "Go to step 1");
  assert.equal(block?.gap === "blank_required" && block.stepId, step.id);
  const recorded = parseChecklistRecord({ ...body, results: [result] });
  assert.ok(recorded);
  assert.equal(check(recorded).checklist, null);
  assert.equal(parseChecklistRecord({ ...body, steps: [{}] }), null);
});

it("keeps an invalid range beside its limit and accepts a valid reading outside it", () => {
  const draft = { ...draftOfStep(step), max: "1" };
  const check = checkStepDraft(draft);
  assert.ok(!check.ok);
  assert.equal(check.field, "reading_max");
  assert.equal(resultOfDraft(step, "0x0b"), null);
  assert.equal(resultOfDraft(step, "1000000000001"), null);
  assert.deepEqual(resultOfDraft(step, "12.4"), {
    step_id: step.id,
    reading: 12.4,
  });
});

it("sends a stable client result ID and parses the checklist returned by the write", async () => {
  const api = createWorkOrdersApi(async (path, init) => {
    assert.equal(path, `/api/work-orders/${id}/checklist/results`);
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), {
      id: result.id,
      step_id: step.id,
      reading: 12.4,
    });
    return Response.json({ ...body, results: [result] });
  });
  const response = await api.recordChecklistResult(id, {
    id: result.id,
    step_id: step.id,
    reading: 12.4,
  });
  assert.ok(response.ok);
  assert.equal(stateOf(response.value).done, 1);
});

it("lets a route's skipped or left-out stop hold nothing (#522)", () => {
  const stop = (n: number, state = "active") => ({
    id: `stop-${n}`,
    site_id: step.site_id,
    work_order_id: id,
    position: n,
    asset_id: `asset-${n}`,
    state,
    readings: [],
  });
  const at_ = (n: number) => ({
    ...step,
    id: `step-${n}`,
    position: n,
    checkpoint_id: `stop-${n}`,
  });
  const skipped = {
    id: "skip-1",
    site_id: step.site_id,
    work_order_id: id,
    checkpoint_id: "stop-1",
    status: "skipped",
    reason: "Guard locked, no key on shift",
    recorded_at: at,
    sync_seq: 4,
  };
  const route = {
    ...body,
    steps: [at_(1), at_(2), at_(3)],
    checkpoints: [stop(1), stop(2, "left_out"), stop(3)],
    checkpoint_results: [skipped],
  };
  const record = parseChecklistRecord(route);
  assert.ok(record);
  const state = stateOf(record);
  assert.equal(state.total, 3, "every step still shows");
  assert.equal(state.required_left, 1);
  assert.equal(state.first_missing_step_id, "step-3");
  assert.deepEqual(
    stepsToDoOf(record).sections.flatMap((s) =>
      s.steps.map((row) => [row.number, row.step.id]),
    ),
    [[3, "step-3"]],
    "the next step keeps its number and is never at a decided stop",
  );
  const all = parseChecklistRecord({
    ...route,
    checkpoint_results: [1, 3].map((n) => ({
      ...skipped,
      id: `skip-${n}`,
      checkpoint_id: `stop-${n}`,
    })),
  });
  assert.ok(all);
  assert.deepEqual(checklistGate(stateOf(all)), {
    attached: true,
    required_left: 0,
    first_missing_step_id: null,
  });
  const none = parseChecklistRecord({ ...body, steps: [] });
  assert.ok(none);
  assert.deepEqual(checklistGate(stateOf(none)), { attached: false });
});

it("shows a finding's linked work, who has it and a reason, and offers a follow-up again once that work is cancelled (#1701)", () => {
  const finding = {
    id: result.id,
    inspection_id: id,
    step_id: step.id,
    checkpoint_id: null,
    kind: "reading",
    recorded_at: at,
    outside: null,
    status: "linked",
    open: true,
    work_order_id: "repair",
    responsible_id: "marco",
    decision: null,
  };
  const rowOf = (
    findings: unknown[],
    status: "approved" | "cancelled" | null = "approved",
    finished = true,
  ) => {
    const record = parseChecklistRecord({
      ...body,
      results: [result],
      findings,
    });
    assert.ok(record);
    const [section] = checklistSections(stateOf(record), {
      timeZone: "America/Chicago",
      missingShown: false,
      findings: record.findings,
      finished,
      nameOf: (person) => (person === "marco" ? "Marco Velez" : null),
      followUps: status
        ? [
            {
              id: "repair",
              code: "WO-1060",
              title: "Repack gland",
              title_by: null,
              status,
              approval: null,
              follow_up_step_id: null,
              lead_id: "marco",
            },
          ]
        : [],
    });
    const row = section?.steps[0];
    assert.ok(row);
    return row;
  };
  const linked = rowOf([finding]);
  assert.deepEqual(
    linked.followUps.map((f) => f.label),
    ["WO-1060 · Repack gland"],
  );
  assert.deepEqual(linked.finding, ["Responsible: Marco Velez"]);
  assert.equal(linked.unanswered, false);
  assert.deepEqual(rowOf([finding], "approved", false).finding, []);
  // Work the reader's list doesn't hold still answers it.
  assert.equal(rowOf([finding], null).unanswered, false);
  const cancelled = rowOf([finding], "cancelled");
  assert.deepEqual(cancelled.finding, ["Unassigned"]);
  assert.equal(cancelled.unanswered, true);

  const decision = {
    id: "decision",
    site_id: "site",
    work_order_id: id,
    result_id: result.id,
    kind: "no_action",
    linked_work_order_id: null,
    reason: "Gauge was being bled",
    decided_at: at,
    decided_by: "tech",
    decided_by_name: "Dana Reyes",
    made_offline: false,
    created_at: at,
  };
  const decided = rowOf(
    [
      {
        ...finding,
        kind: "failed_step",
        status: "no_action",
        open: false,
        work_order_id: null,
        responsible_id: null,
        decision,
      },
    ],
    null,
  );
  assert.equal(decided.unanswered, false);
  assert.equal(decided.finding[0], "No action needed · Gauge was being bled");
  assert.match(decided.finding[1] ?? "", /^Dana Reyes · .*10:5\d$/);
  assert.equal(
    parseChecklistRecord({ ...body, findings: [{ ...finding, status: "?" }] }),
    null,
  );
  assert.deepEqual(parseChecklistRecord(body)?.findings, []);
});
