import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ChecklistStep,
  type CloseOut,
  type CloseOutRule,
  type CloseOutValues,
  checklistState,
  closeOutRowsView,
  DEFAULT_CLOSE_OUT_RULES,
  DEFAULT_PICK_LISTS,
  emptyCloseOut,
  type WorkOrderDetail,
} from "@hum/session";
import { closeOutCopy } from "../src/close-out-copy.ts";
import {
  addPartRow,
  afterCompleteLine,
  changePartRow,
  checkCloseOut,
  choosePick,
  closeOutChanges,
  closeOutCheckpointLine,
  closeOutLayout,
  closeOutRefusal,
  closeOutSummary,
  closeOutTimeRows,
  confirmedLine,
  confirmForCommand,
  confirmForError,
  draftOfCloseOut,
  firstName,
  isCloseOutDirty,
  lateCloseOutLines,
  pickChoices,
  recordedLine,
  removePartRow,
  seenOf,
  toggleNoParts,
  typeOther,
  valuesOfDraft,
  waitingForConfirmation,
} from "../src/close-out-model.ts";
import { refusalText } from "../src/work-orders-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const ORDER = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";
const MARCO = "33333333-3333-4333-8333-333333333333";
const DANA = "44444444-4444-4444-8444-444444444444";
const SAM = "55555555-5555-4555-8555-555555555555";

const lists = DEFAULT_PICK_LISTS.corrective;
const rule = DEFAULT_CLOSE_OUT_RULES.corrective;
let n = 0;
const newId = () => `row-${++n}`;
const HOUR = 3_600_000;
const layoutOf = (
  workType: "corrective" | "preventive",
  of: CloseOutRule,
  values: CloseOutValues | null,
) =>
  closeOutLayout(
    workType,
    closeOutRowsView({ rule: of, closeOut: values, workedMs: HOUR }),
  );

describe("close-out draft", () => {
  it("starts empty with no parts answer, and reads a saved close-out back", () => {
    const empty = draftOfCloseOut(null, newId);
    assert.deepEqual(valuesOfDraft(empty), {
      problem: null,
      cause: null,
      remedy: null,
      parts_used: null,
      note: null,
    });
    const saved = draftOfCloseOut(
      {
        problem: { key: "leaking", text: "Leaking" },
        cause: null,
        remedy: null,
        parts_used: [],
        note: "Checked the seal",
      },
      newId,
    );
    assert.equal(saved.noParts, true);
    assert.deepEqual(valuesOfDraft(saved).parts_used, []);
  });

  it("picks a list entry by its name, Other with the words typed, and none", () => {
    let d = draftOfCloseOut(null, newId);
    d = choosePick(d, "cause", "wear", lists.cause);
    assert.deepEqual(d.cause, { key: "wear", text: "Wear" });
    d = choosePick(d, "cause", "other", lists.cause);
    assert.deepEqual(d.cause, { key: "other", text: "" });
    d = typeOther(d, "cause", "Bearing ran dry");
    d = choosePick(d, "cause", "other", lists.cause);
    assert.equal(d.cause?.text, "Bearing ran dry", "keeps the words typed");
    d = choosePick(d, "cause", "", lists.cause);
    assert.equal(d.cause, null);
  });

  it("offers live entries then Other last, keeping a retired pick on this close-out", () => {
    const offered = pickChoices(lists.cause, "cause", null);
    assert.equal(offered.at(-1)?.key, "other");
    assert.equal(offered.at(-1)?.hint, "Say it in your own words");
    const kept = pickChoices(lists.cause, "cause", {
      key: "gone",
      text: "Old cause",
    });
    assert.equal(kept[0]?.key, "gone");
    assert.match(kept[0]?.name ?? "", /Old cause/);
  });

  it("treats a row with no part name as no answer, and No parts used as an answer", () => {
    let d = addPartRow(draftOfCloseOut(null, newId), "p1");
    assert.equal(valuesOfDraft(d).parts_used, null);
    d = changePartRow(d, "p1", {
      name: "AF-220 filter element",
      quantity: "2",
    });
    assert.deepEqual(valuesOfDraft(d).parts_used, [
      { name: "AF-220 filter element", quantity: 2 },
    ]);
    d = toggleNoParts(d);
    assert.deepEqual(d.parts, []);
    assert.deepEqual(valuesOfDraft(d).parts_used, []);
    d = toggleNoParts(d);
    assert.equal(valuesOfDraft(d).parts_used, null);
    d = removePartRow(addPartRow(d, "p2"), "p2");
    assert.equal(d.parts.length, 0);
  });

  it("sends only the fields that changed", () => {
    const saved: CloseOut = {
      ...emptyCloseOut(ORDER, SITE),
      problem: { key: "leaking", text: "Leaking" },
    };
    const d = choosePick(
      draftOfCloseOut(saved, newId),
      "cause",
      "wear",
      lists.cause,
    );
    assert.deepEqual(closeOutChanges(saved, valuesOfDraft(d)), {
      cause: { key: "wear", text: "Wear" },
    });
    assert.equal(isCloseOutDirty(saved, d), true);
    assert.equal(isCloseOutDirty(saved, draftOfCloseOut(saved, newId)), false);
  });

  it("counts a quantity typed before its part has a name", () => {
    const saved = emptyCloseOut(ORDER, SITE);
    const d = addPartRow(draftOfCloseOut(saved, newId), "p1");
    assert.equal(isCloseOutDirty(saved, d), false);
    const parts = d.parts.map((part) => ({ ...part, quantity: "3" }));
    assert.equal(isCloseOutDirty(saved, { ...d, parts }), true);
  });
});

describe("close-out layout", () => {
  it("shows checkpoint progress and time for a route without asking for a separate checklist", () => {
    const view = closeOutRowsView({
      rule: DEFAULT_CLOSE_OUT_RULES.preventive,
      closeOut: null,
      workedMs: HOUR,
    });
    assert.match(closeOutLayout("preventive", view).needs, /checklist/);
    assert.equal(
      closeOutLayout("preventive", view, true).needs,
      "Preventive needs time worked and checkpoints",
    );
    const progress = {
      done: 2,
      skipped: 1,
      left_out: 1,
      to_do: 1,
      total: 5,
      next: "checkpoint",
    };
    assert.equal(
      closeOutCheckpointLine(progress),
      "2 of 4 checkpoints done · 1 skipped · 1 left out",
    );
    assert.equal(
      closeOutCheckpointLine({ ...progress, done: 3, to_do: 0, next: null }),
      "All checkpoints handled · 3 done · 1 skipped · 1 left out",
    );
  });
  it("shows failure fields with a pick count on Corrective work", () => {
    const layout = layoutOf("corrective", rule, null);
    assert.equal(layout.failure, true);
    assert.equal(layout.pickCount, "0 of 3 required");
    assert.equal(
      layout.needs,
      "Corrective needs problem, cause, remedy, time worked and parts used",
    );
  });

  it("shows checklist and time with no failure fields on Preventive work", () => {
    const layout = layoutOf(
      "preventive",
      DEFAULT_CLOSE_OUT_RULES.preventive,
      null,
    );
    assert.equal(layout.failure, false);
    assert.equal(layout.checklist, true);
    assert.equal(layout.pickCount, null);
  });

  it("shows the whole failure group on routine work once any of it holds a value", () => {
    const layout = layoutOf("preventive", DEFAULT_CLOSE_OUT_RULES.preventive, {
      ...emptyCloseOut(ORDER, SITE),
      cause: { key: "wear", text: "Wear" },
    });
    assert.equal(layout.failure, true);
    assert.equal(layout.pickCount, null);
  });

  it("counts the required picks filled", () => {
    const layout = layoutOf("corrective", rule, {
      ...emptyCloseOut(ORDER, SITE),
      problem: { key: "leaking", text: "Leaking" },
      remedy: { key: "replaced", text: "Replaced" },
    });
    assert.equal(layout.pickCount, "2 of 3 required");
  });

  it("names the auto-close or the supervisor who closes it after", () => {
    const people = [
      {
        id: SAM,
        name: "Sam Kim",
        roles: ["Supervisor" as const],
        active: true,
      },
    ];
    const layout = layoutOf("corrective", rule, null);
    assert.equal(
      afterCompleteLine(layout, people, MARCO),
      "Sam Kim reviews and closes it after.",
    );
    assert.equal(
      afterCompleteLine(layout, [], MARCO),
      "A supervisor reviews and closes it after.",
    );
    const auto = layoutOf(
      "preventive",
      { ...DEFAULT_CLOSE_OUT_RULES.preventive, close_automatically: true },
      null,
    );
    assert.match(
      afterCompleteLine(auto, people, MARCO),
      /closes automatically/,
    );
  });
});

describe("checking before Complete", () => {
  it("lists every missing required field with a summary and Go to the first", () => {
    let d = draftOfCloseOut(null, newId);
    d = choosePick(d, "problem", "leaking", lists.problem);
    d = choosePick(d, "remedy", "replaced", lists.remedy);
    const check = checkCloseOut({
      draft: d,
      rule,
      lists,
      workedMs: HOUR,
      workType: "corrective",
    });
    assert.deepEqual(check.fields, ["cause", "parts"]);
    assert.equal(check.summary?.title, "2 fields needed to complete");
    assert.equal(
      check.summary?.body,
      "Corrective work needs a cause and the parts used.",
    );
    assert.deepEqual(check.summary?.goTo, {
      field: "cause",
      label: "Go to Cause",
    });
    assert.equal(check.errors.parts, "Add a part, or choose No parts used.");
  });

  it("asks for time when nobody logged any, and for words with Other", () => {
    let d = draftOfCloseOut(null, newId);
    for (const which of ["problem", "cause", "remedy"] as const)
      d = choosePick(d, which, "other", lists[which]);
    d = toggleNoParts(d);
    const check = checkCloseOut({
      draft: d,
      rule,
      lists,
      workedMs: 0,
      workType: "corrective",
    });
    assert.deepEqual(check.fields, ["problem", "cause", "remedy", "time"]);
    assert.equal(check.errors.cause, closeOutCopy.otherBlank);
  });

  it("names a bad quantity and passes a full close-out", () => {
    let d = draftOfCloseOut(null, newId);
    d = choosePick(d, "problem", "leaking", lists.problem);
    d = choosePick(d, "cause", "wear", lists.cause);
    d = choosePick(d, "remedy", "replaced", lists.remedy);
    d = changePartRow(addPartRow(d, "p"), "p", { name: "Seal", quantity: "0" });
    const bad = checkCloseOut({
      draft: d,
      rule,
      lists,
      workedMs: HOUR,
      workType: "corrective",
    });
    assert.equal(bad.errors.parts, closeOutCopy.quantity);
    d = changePartRow(d, "p", { quantity: "1.5" });
    const good = checkCloseOut({
      draft: d,
      rule,
      lists,
      workedMs: HOUR,
      workType: "corrective",
    });
    assert.equal(good.summary, null);
  });

  it("asks nothing typed of Preventive work once time is logged", () => {
    const check = checkCloseOut({
      draft: draftOfCloseOut(null, newId),
      rule: DEFAULT_CLOSE_OUT_RULES.preventive,
      lists: DEFAULT_PICK_LISTS.preventive,
      workedMs: HOUR,
      workType: "preventive",
    });
    assert.equal(check.summary, null);
  });

  it("tells no checklist on Preventive work from one not read yet and from blank required steps (#400)", () => {
    const guard: ChecklistStep = {
      id: "66666666-6666-4666-8666-666666666666",
      site_id: SITE,
      work_order_id: ORDER,
      position: 1,
      from_template_id: null,
      version: 1,
      section: "",
      kind: "pass_fail",
      title: "Grease points done",
      required: true,
      reading_min: null,
      reading_max: null,
      reading_unit: null,
    };
    const check = (
      checklist: ReturnType<typeof checklistState> | null,
      workType: "preventive" | "corrective" = "preventive",
      fromPm = false,
    ) =>
      checkCloseOut({
        draft: draftOfCloseOut(null, newId),
        rule: DEFAULT_CLOSE_OUT_RULES[workType],
        lists: DEFAULT_PICK_LISTS[workType],
        workedMs: HOUR,
        workType,
        checklist,
        fromPm,
      });
    const none = checklistState({ steps: [], results: [] });
    // Read, and there is none: the work type needs one, with no step to go to.
    assert.deepEqual(check(none).checklist, {
      gap: "none",
      title:
        "Preventive work needs a checklist first. Ask a planner to add one.",
      goTo: null,
    });
    // Not read yet: nothing claimed here.
    assert.equal(check(null).checklist, null);
    // Blank required steps keep their count and Go to step.
    const blank = check(checklistState({ steps: [guard], results: [] }));
    assert.equal(blank.checklist?.gap, "blank_required");
    assert.equal(
      blank.checklist?.gap === "blank_required" && blank.checklist.goTo,
      "Go to step 1",
    );
    // Made from a PM, it needs no checklist, and its blank steps still hold it.
    assert.equal(check(none, "preventive", true).checklist, null);
    assert.equal(
      check(checklistState({ steps: [guard], results: [] }), "preventive", true)
        .checklist?.gap,
      "blank_required",
    );
    // Without the box, no checklist holds nothing.
    assert.equal(
      checkCloseOut({
        draft: draftOfCloseOut(null, newId),
        rule: { required: ["time"], close_automatically: false },
        lists: DEFAULT_PICK_LISTS.preventive,
        workedMs: HOUR,
        workType: "preventive",
        checklist: none,
      }).checklist,
      null,
    );
  });

  it("tells a planner to add the missing checklist and links to it; everyone else asks a planner (#400)", () => {
    const none = checklistState({ steps: [], results: [] });
    const check = (mayBuildChecklists: boolean) =>
      checkCloseOut({
        draft: draftOfCloseOut(null, newId),
        rule: { required: ["checklist"], close_automatically: false },
        lists: DEFAULT_PICK_LISTS.inspection,
        workedMs: HOUR,
        workType: "inspection",
        checklist: none,
        mayBuildChecklists,
      }).checklist;
    assert.deepEqual(check(true), {
      gap: "none",
      title: "Inspection work needs a checklist first. Add one in Checklist.",
      goTo: "Go to Checklist",
    });
    assert.deepEqual(check(false), {
      gap: "none",
      title:
        "Inspection work needs a checklist first. Ask a planner to add one.",
      goTo: null,
    });
    // Hum's refusal reads the same for each.
    const refused = (mayAuthor: boolean) =>
      refusalText(
        { error: "work_order_closeout_no_checklist" },
        "WO-1052",
        null,
        { workType: "inspection", mayAuthor },
      );
    assert.equal(refused(true), check(true)?.title);
    assert.equal(refused(false), check(false)?.title);
  });

  it("sends back the five values Hum holds as seen", () => {
    const co = emptyCloseOut(ORDER, SITE);
    assert.deepEqual(Object.keys(seenOf(co)).sort(), [
      "cause",
      "note",
      "parts_used",
      "problem",
      "remedy",
    ]);
  });
});

describe("who types and who confirms", () => {
  it("addresses the technician and names them for other viewers when known", () => {
    assert.equal(
      waitingForConfirmation("edit", "Marco Vélez"),
      "Waiting for you to confirm",
    );
    assert.equal(
      waitingForConfirmation("confirm_for", "Dana Reyes"),
      "Waiting for Dana Reyes to confirm",
    );
    assert.equal(
      waitingForConfirmation("read"),
      "Waiting for the technician to confirm",
    );
  });

  it("shortens a name to its first word", () => {
    assert.equal(firstName("Marco Vélez"), "Marco");
  });

  it("asks for the reason in words with Other and records who for whom", () => {
    assert.equal(
      confirmForError("other", " ", "Dana"),
      "Type why Dana can’t confirm.",
    );
    assert.equal(confirmForError("has_left", "", "Dana"), null);
    assert.equal(
      recordedLine("Sam Kim", "Dana Reyes", "other", "off sick today"),
      "Confirmed by Sam Kim for Dana Reyes · Other: off sick today",
    );
    const command = confirmForCommand(seenOf(null), DANA, "has_left", "  ");
    assert.equal(command.note, null);
    assert.equal(command.for, DANA);
  });
});

describe("read-only rows", () => {
  it("summarises picks and parts, and who confirmed", () => {
    const co: CloseOut = {
      ...emptyCloseOut(ORDER, SITE),
      problem: { key: "leaking", text: "Leaking" },
      parts_used: [{ name: "Seal kit", quantity: 2 }],
      confirmed_at: "2026-12-10T09:12:00.000Z",
      confirmed_by_name: "Sam Kim",
      confirmed_for_name: "Dana Reyes",
      confirm_reason: "has_left",
    };
    const rows = closeOutSummary(co, layoutOf("corrective", rule, co));
    assert.deepEqual(
      rows.map((r) => r.value),
      ["Leaking", "Not given", "Not given", "Seal kit × 2"],
    );
    assert.equal(
      confirmedLine(co, "America/Chicago"),
      "Confirmed by Sam Kim for Dana Reyes · Has left",
    );
    assert.equal(confirmedLine(emptyCloseOut(ORDER, SITE), "UTC"), null);
  });

  it("says a late confirm after Close went to the supervisor review queue", () => {
    assert.deepEqual(
      lateCloseOutLines([
        {
          review_id: ORDER,
          person_id: MARCO,
          kind: "confirm",
          late_reason: "closed",
          late_at: "2026-12-10T10:00:00.000Z",
          status: "open",
          resolution: null,
        },
      ]),
      [
        "Confirmed after it was closed · kept as recorded · sent to the supervisor review queue",
      ],
    );
  });

  it("reads time from the timers, mine first, and the asset's downtime", () => {
    const detail = {
      work_order: { id: ORDER },
      time: [
        {
          id: "a",
          kind: "manual",
          person_id: MARCO,
          started_at: "2026-12-10T07:30:00.000Z",
          ended_at: "2026-12-10T09:10:00.000Z",
          hold_id: null,
          stop_reason: null,
          created_by: MARCO,
          created_at: "2026-12-10T09:10:00.000Z",
        },
      ],
      holds: [],
    } as unknown as WorkOrderDetail;
    const rows = closeOutTimeRows({
      detail,
      viewerId: MARCO,
      downtime: {
        asset: "AC-02",
        stopped_at: "2026-12-10T08:10:00.000Z",
        restarted_at: "2026-12-10T09:05:00.000Z",
      },
      timeZone: "UTC",
      nowIso: "2026-12-10T09:30:00.000Z",
    });
    assert.deepEqual(
      rows.map((r) => [r.label, r.detail, r.value]),
      [
        ["My time worked", "from your timer", "1 h 40 min"],
        ["Downtime on AC-02", "stopped and restarted", "08:10 → 09:05"],
      ],
    );
  });

  it("words close-out refusals and leaves others alone", () => {
    assert.match(
      closeOutRefusal({ error: "work_order_closeout_changed" }) ?? "",
      /changed while you were looking/,
    );
    assert.equal(closeOutRefusal({ error: "not_found" }), null);
  });

  it("keeps banned words out of the copy", () => {
    const texts: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") texts.push(v);
      else if (typeof v === "function")
        texts.push(
          String((v as (...a: unknown[]) => string)("X", ["Y", "Z"], "Z")),
        );
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(closeOutCopy);
    assertNoBannedTerms(texts);
    assert.ok(!texts.some((t) => /queued/i.test(t)), "web never reads Queued");
  });
});
