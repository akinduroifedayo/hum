import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ChecklistResult,
  type ChecklistSignoff,
  type ChecklistStep,
  checklistCountLine,
  checklistGate,
  checklistProgress,
  checklistResultOf,
  checklistState,
  checklistStepOf,
  checklistStepProblem,
  followUpFor,
  limitsLine,
  maySignOff,
  newStepFields,
  outsideLimitsLine,
  parseChecklistResultInput,
  parseChecklistStepChanges,
  readingCheck,
  resultValueFor,
  templateStepsFrom,
  templateStepsOf,
} from "../src/checklist.ts";
import {
  type CloseOutRule,
  closeOutMissing,
  DEFAULT_CLOSE_OUT_RULES,
  madeFromPm,
} from "../src/close-out.ts";
import { acceptEffect, wasNowOf } from "../src/review.ts";

// Checklists (#171, WO rule 22). Sample: Dallas Plant 02, WO-1056 Inspect
// Line 3 drive motor, M-304; Priya Nair builds it, Dana Reyes runs it.

const SITE = "00000000-0000-4000-8000-000000000001";
const WO = "00000000-0000-4000-8000-000000001056";
const DANA = "00000000-0000-4000-8000-0000000000da";
const ALEX = "00000000-0000-4000-8000-0000000000a1";

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

function step(extra: Partial<ChecklistStep> = {}): ChecklistStep {
  return {
    id: id(),
    site_id: SITE,
    work_order_id: WO,
    position: n,
    from_template_id: null,
    version: 1,
    section: "Before start",
    kind: "pass_fail",
    title: "Guard in place",
    required: true,
    reading_min: null,
    reading_max: null,
    reading_unit: null,
    ...extra,
  };
}

function result(
  of: ChecklistStep,
  value: ChecklistResult["value"],
  extra: Partial<ChecklistResult> = {},
): ChecklistResult {
  return {
    id: id(),
    site_id: SITE,
    work_order_id: WO,
    step_id: of.id,
    value,
    recorded_at: "2026-12-07T10:00:00.000Z",
    recorded_by: DANA,
    recorded_by_name: "Dana Reyes",
    made_offline: true,
    sync_seq: null,
    ...extra,
  };
}

const pass = { kind: "pass_fail", outcome: "pass" } as const;
const fail = { kind: "pass_fail", outcome: "fail" } as const;

const vibration = (extra: Partial<ChecklistStep> = {}) =>
  step({
    section: "Running",
    kind: "reading",
    title: "Drive-end vibration",
    reading_min: 2,
    reading_max: 11,
    reading_unit: "mm/s",
    ...extra,
  });

describe("a checklist's state", () => {
  it("groups steps by section in order of their first step, numbers them through, and counts each section and the whole", () => {
    const guard = step({ section: "Before start", position: 1 });
    const lock = step({
      section: "Before start",
      position: 2,
      title: "Lockout applied",
    });
    const vib = vibration({ position: 3 });
    const late = step({
      section: "Before start",
      position: 4,
      title: "Added later",
      required: false,
    });
    const note = step({
      section: "Running",
      position: 5,
      kind: "note",
      title: "Anything odd",
      required: false,
    });
    const state = checklistState({
      steps: [note, vib, late, lock, guard],
      results: [
        result(guard, pass),
        result(vib, { kind: "reading", reading: 5 }),
      ],
    });
    assert.deepEqual(
      state.sections.map((s) => [s.name, s.steps.map((x) => x.number)]),
      [
        ["Before start", [1, 2, 4]],
        ["Running", [3, 5]],
      ],
    );
    assert.deepEqual(
      state.sections.map((s) => checklistCountLine(s)),
      ["1 of 3 done · 1 required left", "1 of 2 done"],
    );
    assert.equal(checklistCountLine(state), "2 of 5 done · 1 required left");
    assert.deepEqual(
      checklistProgress(state).map((stop) => stop.fraction),
      [1, 0, 0, 1, 0],
    );
    assert.equal(state.first_missing_step_id, lock.id);
    assert.equal(state.done_for_complete, false);
    assert.equal(state.started, true);
  });

  it("shows the recorded share for long checklists without treating a Fail as missing", () => {
    const first = step();
    const steps = [first, ...Array.from({ length: 19 }, () => step())];
    const state = checklistState({ steps, results: [result(first, fail)] });
    assert.deepEqual(checklistProgress(state), [
      { id: "total", fraction: 0.05 },
    ]);
    assert.deepEqual(
      checklistProgress(checklistState({ steps: [], results: [] })),
      [],
    );
  });

  it("counts a Fail and a valid reading outside its limits as recorded; both offer a follow-up", () => {
    const guard = step();
    const vib = vibration();
    const state = checklistState({
      steps: [guard, vib],
      results: [
        result(guard, fail),
        result(vib, { kind: "reading", reading: 12.4 }),
      ],
    });
    const [g, v] = state.sections.flatMap((s) => s.steps);
    assert.equal(g?.status, "fail");
    assert.equal(v?.status, "outside_limits");
    assert.deepEqual(v?.outside, {
      within: false,
      side: "over",
      limit: 11,
      by: 1.4,
    });
    assert.ok(g?.offers_follow_up && v?.offers_follow_up);
    assert.equal(state.done_for_complete, true);
    assert.equal(state.required_left, 0);
  });

  it("counts the first result to reach Hum and keeps every result for the step", () => {
    const guard = step();
    const second = result(guard, pass, { sync_seq: 90, recorded_by: ALEX });
    const first = result(guard, fail, { sync_seq: 41 });
    const local = result(guard, pass);
    const state = checklistState({
      steps: [guard],
      results: [local, second, first],
    });
    const [s] = state.sections.flatMap((x) => x.steps);
    assert.equal(s?.counted?.id, first.id);
    assert.equal(s?.status, "fail");
    assert.deepEqual(
      s?.results.map((r) => r.id),
      [first.id, second.id, local.id],
    );
  });

  it("marks a result that reached Hum after the sign-off, and one waiting in review for that reason", () => {
    const guard = step();
    const other = step({ required: false, title: "Belt tension" });
    const signoff: ChecklistSignoff = {
      id: id(),
      site_id: SITE,
      work_order_id: WO,
      signed_at: "2026-12-07T10:52:00.000Z",
      signed_by: DANA,
      signed_by_name: "Dana Reyes",
      made_offline: false,
      sync_seq: 50,
    };
    const state = checklistState({
      steps: [guard, other],
      results: [
        result(guard, pass, { sync_seq: 40 }),
        result(guard, fail, { sync_seq: 60 }),
      ],
      signoff,
      late: [
        {
          review_id: id(),
          step_id: other.id,
          person_id: ALEX,
          value: pass,
          late_reason: "signed_off",
          late_at: signoff.signed_at,
          status: "open",
          resolution: null,
        },
      ],
    });
    const [g, o] = state.sections.flatMap((x) => x.steps);
    assert.equal(g?.status, "pass");
    assert.equal(g?.after_signoff, true);
    assert.equal(o?.status, "blank");
    assert.equal(o?.after_signoff, true);
    assert.equal(o?.late.length, 1);
  });

  it("shows a result still on this phone as after the sign-off when Hum already holds the sign-off", () => {
    const guard = step();
    const signoff: ChecklistSignoff = {
      id: id(),
      site_id: SITE,
      work_order_id: WO,
      signed_at: "2026-12-07T09:00:00.000Z",
      signed_by: ALEX,
      signed_by_name: "Alex Moreno",
      made_offline: false,
      sync_seq: 10,
    };
    const state = checklistState({
      steps: [guard],
      results: [
        result(guard, pass, { recorded_at: "2026-12-07T08:00:00.000Z" }),
      ],
      signoff,
    });
    assert.equal(state.sections[0]?.steps[0]?.after_signoff, true);
    const queuedBoth = checklistState({
      steps: [guard],
      results: [
        result(guard, pass, { recorded_at: "2026-12-07T08:00:00.000Z" }),
      ],
      signoff: { ...signoff, sync_seq: null },
    });
    assert.equal(queuedBoth.sections[0]?.steps[0]?.after_signoff, false);
  });

  it("an empty checklist holds nothing back and can't be signed off", () => {
    const state = checklistState({ steps: [], results: [] });
    assert.equal(state.done_for_complete, true);
    assert.equal(maySignOff(state, "dana"), false);
    const guard = step();
    assert.equal(
      maySignOff(checklistState({ steps: [guard], results: [] }), "dana"),
      false,
    );
    assert.equal(
      maySignOff(
        checklistState({
          steps: [guard],
          results: [result(guard, fail, { recorded_by: "dana" })],
        }),
        "dana",
      ),
      true,
    );
  });
});

describe("readings", () => {
  it("names the limit a reading passed and the signed distance, to the decimals shown", () => {
    const vib = vibration();
    assert.deepEqual(readingCheck(vib, 11), { within: true });
    assert.deepEqual(readingCheck(vib, 2), { within: true });
    assert.deepEqual(readingCheck(vib, 1.7), {
      within: false,
      side: "under",
      limit: 2,
      by: 0.3,
    });
    assert.equal(
      outsideLimitsLine(vib, 12.4),
      "12.4 mm/s · 1.4 over the 11.0 limit",
    );
    assert.equal(
      outsideLimitsLine(vib, 1.75),
      "1.75 mm/s · 0.25 under the 2.00 limit",
    );
    assert.equal(outsideLimitsLine(vib, 9), null);
    assert.equal(limitsLine(vib), "Limits 2–11 mm/s");
    assert.equal(
      limitsLine(vibration({ reading_min: null, reading_max: 7.1 })),
      "At most 7.1 mm/s",
    );
  });

  it("an open limit never fails", () => {
    const open = vibration({ reading_min: null, reading_max: null });
    assert.deepEqual(readingCheck(open, -1e6), { within: true });
  });
});

describe("what a phone and a Planner send", () => {
  it("takes a value only of the step's kind: Pass or Fail, a valid number, or a note with words", () => {
    const guard = step();
    const vib = vibration();
    const note = step({ kind: "note", required: false });
    assert.deepEqual(resultValueFor(guard, { outcome: "fail" }), fail);
    assert.equal(resultValueFor(guard, { reading: 3 }), null);
    assert.deepEqual(resultValueFor(vib, { reading: 99 }), {
      kind: "reading",
      reading: 99,
    });
    assert.deepEqual(resultValueFor(note, { note: "  bearing warm  " }), {
      kind: "note",
      note: "bearing warm",
    });
    assert.equal(resultValueFor(note, { note: "   " }), null);
    assert.equal(parseChecklistResultInput({ step_id: guard.id }), null);
    assert.equal(
      parseChecklistResultInput({ step_id: guard.id, outcome: "maybe" }),
      null,
    );
    assert.equal(
      parseChecklistResultInput({
        step_id: guard.id,
        outcome: "pass",
        reading: 1,
      }),
      null,
    );
    assert.equal(
      parseChecklistResultInput({ step_id: guard.id, reading: Number.NaN }),
      null,
    );
  });

  it("judges a step's fields beside the field they are about", () => {
    const fields = newStepFields(
      parseChecklistStepChanges({
        kind: "reading",
        title: " Drive-end vibration ",
        reading_min: 12,
        reading_max: 11,
      }) ?? {},
    );
    assert.ok(fields);
    assert.deepEqual(checklistStepProblem(fields), {
      field: "reading_max",
      problem: "limits_reversed",
    });
    assert.deepEqual(checklistStepProblem({ ...fields, kind: "pass_fail" }), {
      field: "reading_min",
      problem: "reading_only",
    });
    assert.deepEqual(checklistStepProblem({ ...fields, title: "  " }), {
      field: "title",
      problem: "blank",
    });
    assert.equal(checklistStepProblem({ ...fields, reading_min: null }), null);
    assert.equal(parseChecklistStepChanges({ kind: "photo" }), null);
    assert.equal(newStepFields({ title: "No kind" }), null);
  });

  it("reads rows from a pull: a removed step is not there; numeric text from the server is a number", () => {
    const guard = step();
    assert.equal(
      checklistStepOf({ ...guard, deleted_at: "2026-12-07T00:00:00Z" }),
      null,
    );
    assert.equal(
      checklistStepOf({ ...guard, reading_min: "2.5" })?.reading_min,
      2.5,
    );
    const row = {
      id: id(),
      site_id: SITE,
      work_order_id: WO,
      step_id: guard.id,
      outcome: null,
      reading: "12.40",
      note: null,
      recorded_at: "2026-12-07T10:00:00Z",
      created_by: DANA,
      recorded_by_name: "Dana Reyes",
      made_offline: true,
      sync_seq: "77",
    };
    assert.deepEqual(checklistResultOf(row)?.value, {
      kind: "reading",
      reading: 12.4,
    });
    assert.equal(checklistResultOf(row)?.sync_seq, 77);
    assert.equal(checklistResultOf({ ...row, outcome: "pass" }), null);
  });

  it("a template's steps are the work order's steps in order, fields only", () => {
    const b = step({ position: 2, title: "Second" });
    const a = step({ position: 1, title: "First" });
    const steps = templateStepsFrom([b, a]);
    assert.deepEqual(
      steps.map((s) => s.title),
      ["First", "Second"],
    );
    assert.deepEqual(templateStepsOf(steps), steps);
    assert.equal(templateStepsOf([{ ...steps[0], id: a.id }]), null);
  });
});

describe("the follow-up a step offers", () => {
  it("prefills a linked Corrective follow-up with the asset, the source work order and the step", () => {
    const guard = step({ position: 1 });
    const vib = vibration({ position: 4 });
    const state = checklistState({
      steps: [guard, vib, step({ position: 2 }), step({ position: 3 })],
      results: [
        result(vib, { kind: "reading", reading: 12.4 }),
        result(guard, pass),
      ],
    });
    const steps = state.sections.flatMap((s) => s.steps);
    const order = {
      id: WO,
      code: "WO-1056",
      asset_id: id(),
      location_id: id(),
    };
    const offer = followUpFor(
      order,
      "M-304",
      steps.find((s) => s.step.id === vib.id) as (typeof steps)[number],
    );
    assert.deepEqual(
      offer && {
        follow_up_of: offer.follow_up_of,
        follow_up_step_id: offer.follow_up_step_id,
        asset_id: offer.asset_id,
        work_type: offer.work_type,
        title: offer.title,
        line: offer.line,
      },
      {
        follow_up_of: WO,
        follow_up_step_id: vib.id,
        asset_id: order.asset_id,
        work_type: "corrective",
        title: "Outside limits: Drive-end vibration",
        line: "Prefilled with M-304, WO-1056 and step 4",
      },
    );
    assert.match(offer?.description ?? "", /1\.4 over the 11\.0 limit/);
    assert.equal(
      followUpFor(
        order,
        "M-304",
        steps.find((s) => s.step.id === guard.id) as (typeof steps)[number],
      ),
      null,
    );
  });
});

describe("close-out and review", () => {
  it("a blank required step blocks Complete for every work type, with the count and the first missing step", () => {
    const guard = step();
    const vib = vibration();
    const blank = checklistState({
      steps: [guard, vib],
      results: [result(vib, { kind: "reading", reading: 3 })],
    });
    const corrective: CloseOutRule = {
      required: [],
      close_automatically: false,
    };
    const held = closeOutMissing({
      closeOut: null,
      rule: corrective,
      workedMs: 0,
      checklist: checklistGate(blank),
    });
    assert.deepEqual(held.missing, ["checklist"]);
    assert.deepEqual(held.checklist, {
      attached: true,
      required_left: 1,
      first_missing_step_id: guard.id,
    });
    assert.equal(held.checklistGap, "blank_required");
    const failed = checklistState({
      steps: [guard, vib],
      results: [
        result(vib, { kind: "reading", reading: 3 }),
        result(guard, fail),
      ],
    });
    assert.equal(
      closeOutMissing({
        closeOut: null,
        rule: DEFAULT_CLOSE_OUT_RULES.inspection,
        workedMs: 60_000,
        checklist: checklistGate(failed),
      }).ready,
      true,
    );
    assert.equal(
      closeOutMissing({ closeOut: null, rule: corrective, workedMs: 0 }).ready,
      true,
    );
  });

  it("the work type's Checklist box asks for a checklist on the work order (#400)", () => {
    const preventive = DEFAULT_CLOSE_OUT_RULES.preventive;
    const corrective: CloseOutRule = {
      required: [],
      close_automatically: false,
    };
    const hour = 3_600_000;
    const none = checklistGate(checklistState({ steps: [], results: [] }));
    assert.deepEqual(none, { attached: false });

    // Box on, no checklist: held, and the gap says there is none.
    const bare = closeOutMissing({
      closeOut: null,
      rule: preventive,
      workedMs: hour,
      checklist: none,
    });
    assert.equal(bare.ready, false);
    assert.deepEqual(bare.missing, ["checklist"]);
    assert.equal(bare.checklistGap, "none");
    // None given is a work order with no checklist.
    assert.equal(
      closeOutMissing({ closeOut: null, rule: preventive, workedMs: hour })
        .checklistGap,
      "none",
    );

    // Made from a PM: no checklist is asked for; time still is (WO rule 11).
    // A row says so with `pm_id`, a parsed work order with its PM's part.
    for (const made of [{ pm_id: WO }, { pm: {} }, { pm_meter: {} }])
      assert.equal(madeFromPm(made), true);
    for (const byHand of [{}, { pm_id: null }])
      assert.equal(madeFromPm(byHand), false);
    const fromPm = { closeOut: null, rule: preventive, fromPm: true };
    for (const checklist of [none, undefined]) {
      const pm = closeOutMissing({ ...fromPm, workedMs: hour, checklist });
      assert.equal(pm.ready, true);
      assert.equal(pm.checklistGap, null);
    }
    assert.deepEqual(
      closeOutMissing({ ...fromPm, workedMs: 0, checklist: none }).missing,
      ["time"],
    );

    // Box on, every required step answered: ready.
    const guard = step();
    const answered = checklistState({
      steps: [guard],
      results: [result(guard, pass)],
    });
    const done = closeOutMissing({
      closeOut: null,
      rule: preventive,
      workedMs: hour,
      checklist: checklistGate(answered),
    });
    assert.equal(done.ready, true);
    assert.equal(done.checklistGap, null);

    // Box on, only optional steps, none answered: attached, so ready.
    const optional = checklistState({
      steps: [step({ required: false }), vibration({ required: false })],
      results: [],
    });
    assert.equal(
      closeOutMissing({
        closeOut: null,
        rule: preventive,
        workedMs: hour,
        checklist: checklistGate(optional),
      }).ready,
      true,
    );

    // Box off, no checklist: ready.
    const off = closeOutMissing({
      closeOut: null,
      rule: corrective,
      workedMs: 0,
      checklist: none,
    });
    assert.equal(off.ready, true);
    assert.equal(off.checklistGap, null);

    // A blank required step holds Complete with the box on or off.
    const lock = step({ title: "Lockout applied" });
    const blank = checklistGate(checklistState({ steps: [lock], results: [] }));
    for (const [rule, fromPm] of [
      [preventive, false],
      [corrective, false],
      [preventive, true],
    ] as const) {
      const held = closeOutMissing({
        closeOut: null,
        rule,
        workedMs: hour,
        checklist: blank,
        fromPm,
      });
      assert.equal(held.ready, false);
      assert.deepEqual(held.missing, ["checklist"]);
      assert.equal(held.checklistGap, "blank_required");
    }

    // A checklist not known here holds nothing: Hum judges it.
    const unknown = closeOutMissing({
      closeOut: null,
      rule: preventive,
      workedMs: hour,
      checklist: null,
    });
    assert.equal(unknown.ready, true);
    assert.equal(unknown.checklistGap, null);
  });

  it("an accepted late result is filed by its work order's status, and reads as words in the queue", () => {
    const entry = {
      table_name: "checklist_result",
      late_reason: "signed_off",
    } as const;
    assert.equal(acceptEffect(entry, "in_progress"), "apply");
    assert.equal(acceptEffect(entry, "closed"), "reopen_then_apply");
    assert.equal(acceptEffect(entry, "cancelled"), "attach_as_note");
    const words = wasNowOf({
      id: id(),
      site_id: SITE,
      table_name: "checklist_result",
      record_id: id(),
      status: "open",
      version: 1,
      late_reason: "signed_off",
      late_at: "",
      late_was: null,
      op: "create",
      fields: { work_order_id: WO, step_id: id(), outcome: "fail" },
      choice: null,
      change_id: "c",
      client_person_id: DANA,
      client_name: null,
      client_device: "phone",
      client_made_at: null,
      client_made_offline: true,
      client_received_at: "",
      resolution: null,
      resolved_by: null,
      resolved_name: null,
      resolved_at: null,
      reject_reason: null,
      resolved_change_id: null,
      pending: false,
    });
    assert.deepEqual(words, [
      { field: "Checklist result", was: null, now: "Fail" },
    ]);
  });
});
