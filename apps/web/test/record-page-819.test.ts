import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Action,
  type ChecklistState,
  can,
  type ReadinessCheck,
  type Role,
  type WorkOrderStatus,
} from "@hum/session";
import {
  barPrimaryOf,
  crumbOf,
  flagWeight,
  focusAfterResume,
  headerOf,
  type LeadInput,
  type LeadState,
  leadBlockOf,
  leadStateOf,
  nextStepSentence,
  overflowActions,
  pagerOf,
  RECORD_PAGE_ORDER,
  type RecordWidth,
  recordLayoutOf,
  recordPartsOf,
  recordWidthOf,
  stripColumnsOf,
  templateWeight,
} from "../src/record-page-model.ts";
import { moveOptions } from "../src/work-orders-model.ts";

const as =
  (...roles: Role[]) =>
  (a: Action) =>
    roles.some((r) => can(r, a));

function check(name: ReadinessCheck["check"], met = false): ReadinessCheck {
  return {
    check: name,
    met,
    note: null,
    applied_by_name: "Pat Planner",
    applied_by_role: "Planner",
    applied_at: "2026-12-06T08:00:00.000Z",
    marked_by: null,
    marked_by_name: null,
    marked_by_role: null,
    marked_at: null,
  };
}

/** A checklist with `done` of its steps recorded, the rest open. */
function checklist(
  titles: string[],
  done: number,
): Pick<ChecklistState, "sections" | "total"> {
  const steps = titles.map((title, i) => ({
    number: i + 1,
    step: { title },
    counted: i < done ? { id: `r${i}` } : null,
  }));
  return {
    total: titles.length,
    sections: [{ name: "", steps }],
  } as unknown as Pick<ChecklistState, "sections" | "total">;
}

const stopped = { canStart: true, running: false };
const running = { canStart: false, running: true };

function lead(
  status: WorkOrderStatus,
  over: Partial<LeadInput> & { roles?: Role[] } = {},
): LeadState {
  const { roles = ["Technician"], ...rest } = over;
  return leadStateOf({
    status,
    readiness: [],
    moves: moveOptions(status, as(...roles)),
    canHold: false,
    myTimer: null,
    checklist: null,
    ...rest,
  });
}

const block = (
  state: LeadState,
  over: Partial<Parameters<typeof leadBlockOf>[1]> = {},
) =>
  leadBlockOf(state, {
    myTimer: stopped,
    closing: false,
    width: "wide",
    ...over,
  });

describe("record page order (#819)", () => {
  it("reads crumbs, pager, actions, nameplate, notes, lead, status, strip, left, right", () => {
    assert.deepEqual(
      recordPartsOf({
        kind: "workOrder",
        layout: recordLayoutOf("wide"),
        lead: true,
        pager: true,
        strip: true,
      }),
      [...RECORD_PAGE_ORDER],
    );
  });

  it("leaves out a part with nothing to say and keeps the rest in order", () => {
    assert.deepEqual(
      recordPartsOf({
        kind: "workOrder",
        layout: recordLayoutOf("wide"),
        lead: false,
        pager: false,
        strip: false,
      }),
      [
        "crumbs",
        "actions",
        "nameplate",
        "exceptions",
        "status",
        "left",
        "right",
      ],
    );
  });

  it("the asset has no lead slot, status block or pager", () => {
    assert.deepEqual(
      recordPartsOf({
        kind: "asset",
        layout: recordLayoutOf("wide"),
        lead: true,
        pager: true,
        strip: true,
      }),
      [
        "crumbs",
        "actions",
        "nameplate",
        "exceptions",
        "strip",
        "left",
        "right",
      ],
    );
  });

  it("no pager below 600px even when opened from the list", () => {
    const parts = recordPartsOf({
      kind: "workOrder",
      layout: recordLayoutOf("phone"),
      lead: true,
      pager: true,
      strip: true,
    });
    assert.equal(parts.includes("pager"), false);
  });
});

describe("width step-down (#819)", () => {
  it("picks the tier at each boundary", () => {
    const at: [number, RecordWidth][] = [
      [390, "phone"],
      [599, "phone"],
      [600, "narrow"],
      [767, "narrow"],
      [768, "single"],
      [1023, "single"],
      [1024, "mid"],
      [1279, "mid"],
      [1280, "wide"],
      [1440, "wide"],
    ];
    for (const [px, tier] of at) assert.equal(recordWidthOf(px), tier, `${px}`);
  });

  it("wide and mid: two columns, lead beside, tabs in the right column, pager", () => {
    for (const tier of ["wide", "mid"] as const) {
      const l = recordLayoutOf(tier);
      assert.equal(l.columns, 2);
      assert.equal(l.leadBeside, true);
      assert.equal(l.tabs, "column");
      assert.equal(l.stripMax, 4);
      assert.equal(l.actionsRow, "crumbs");
      assert.equal(l.pager, true);
      assert.equal(l.leadButton, "block");
      assert.deepEqual(l.picture, { px: 88, side: "leading" });
    }
    assert.equal(recordLayoutOf("wide").padding, 32);
    assert.equal(recordLayoutOf("mid").padding, 24);
  });

  it("768-1023: one column, lead under the nameplate, underline tabs, strip still four", () => {
    const l = recordLayoutOf(recordWidthOf(900));
    assert.equal(l.columns, 1);
    assert.equal(l.leadBeside, false);
    assert.equal(l.tabs, "underline");
    assert.equal(l.stripMax, 4);
    assert.equal(l.actionsRow, "crumbs");
    assert.equal(l.padding, 24);
  });

  it("600-767: strip 2 × 2, record actions on their own row, 16px padding", () => {
    const l = recordLayoutOf(recordWidthOf(700));
    assert.equal(l.columns, 1);
    assert.equal(l.stripMax, 2);
    assert.equal(l.actionsRow, "own");
    assert.equal(l.pager, true);
    assert.equal(l.leadButton, "block");
    assert.equal(l.padding, 16);
  });

  it("below 600: no pager, the lead action in the pinned bar, 72px picture trailing", () => {
    const l = recordLayoutOf(recordWidthOf(390));
    assert.equal(l.pager, false);
    assert.equal(l.leadButton, "bar");
    assert.deepEqual(l.picture, { px: 72, side: "trailing" });
    assert.equal(l.stripMax, 2);
    assert.equal(l.padding, 16);
  });
});

describe("record actions that move into ⋯ (#819)", () => {
  it("none at 1280 and up", () => {
    assert.deepEqual(overflowActions("workOrder", "wide"), []);
    assert.deepEqual(overflowActions("asset", "wide"), []);
  });

  it("1024-1279: Follow-up then Edit on the work order, Print QR labels then Edit on the asset", () => {
    assert.deepEqual(overflowActions("workOrder", recordWidthOf(1024)), [
      "followUp",
      "edit",
    ]);
    assert.deepEqual(overflowActions("asset", recordWidthOf(1279)), [
      "printLabels",
      "edit",
    ]);
  });

  it("below 1024 keeps the build: compact moves Follow-up, the pinned bar Edit too", () => {
    assert.deepEqual(overflowActions("workOrder", "single"), ["followUp"]);
    assert.deepEqual(overflowActions("workOrder", "narrow"), ["followUp"]);
    assert.deepEqual(overflowActions("workOrder", "phone"), [
      "followUp",
      "edit",
    ]);
    assert.deepEqual(overflowActions("asset", "single"), []);
  });

  it("never moves Change status, Resume, Add child asset or Flag equipment", () => {
    const tiers: RecordWidth[] = ["wide", "mid", "single", "narrow", "phone"];
    for (const tier of tiers)
      for (const kind of ["workOrder", "asset"] as const)
        for (const action of overflowActions(kind, tier))
          assert.ok(["followUp", "printLabels", "edit"].includes(action));
  });

  it("Flag equipment is a secondary on the open asset, the primary on a selected location", () => {
    assert.equal(flagWeight("asset"), "secondary");
    assert.equal(flagWeight("location"), "primary");
  });
});

describe("work order lead slot (#819)", () => {
  it("on hold: no block, whatever else is true", () => {
    const state = lead("on_hold", { myTimer: stopped, canHold: true });
    assert.deepEqual(state, { kind: "onHold" });
    assert.equal(nextStepSentence(state), null);
    assert.equal(block(state), null);
  });

  it("not started, permit or lockout unmet: the block reason and Start work disabled with the reason under it", () => {
    const state = lead("scheduled", {
      readiness: [check("permit_or_lockout"), check("parts_kitted")],
    });
    assert.equal(state.kind, "notStarted");
    const b = block(state);
    assert.equal(
      b?.sentence,
      "Permit or lockout must be met before work can start.",
    );
    assert.equal(b?.button, "startBlocked");
    assert.equal(
      b?.blockedReason,
      "Permit or lockout isn’t met. A person must meet it before work starts. Also not met: Parts kitted.",
    );
    assert.equal(b?.lifted, false);
  });

  it("not started, one other check unmet: names it; Start work", () => {
    const b = block(
      lead("scheduled", {
        readiness: [check("parts_kitted"), check("machine_available", true)],
      }),
    );
    assert.equal(b?.sentence, "Not ready: Parts kitted. You can still start.");
    assert.equal(b?.button, "start");
    assert.equal(b?.blockedReason, null);
  });

  it("not started, two checks unmet: counts them", () => {
    const b = block(
      lead("scheduled", {
        readiness: [check("parts_kitted"), check("machine_available")],
      }),
    );
    assert.equal(b?.sentence, "Not ready: 2 checks. You can still start.");
    assert.equal(b?.button, "start");
  });

  it("not started, ready: Ready to start.", () => {
    const b = block(lead("scheduled"));
    assert.equal(b?.sentence, "Ready to start.");
    assert.equal(b?.button, "start");
  });

  it("a person who may not start a scheduled work order gets no block", () => {
    const state = lead("scheduled", { roles: ["Requester"] });
    assert.deepEqual(state, { kind: "none" });
    assert.equal(block(state), null);
  });

  it("in progress with steps left: the first step not done; Start timer while your timer is stopped", () => {
    const state = lead("in_progress", {
      myTimer: stopped,
      checklist: checklist(
        ["Isolate pump P-101", "Drain the casing", "Swap the seal"],
        1,
      ),
    });
    const b = block(state, { myTimer: stopped });
    assert.equal(b?.sentence, "Step 2 of 3: Drain the casing");
    assert.equal(b?.button, "startTimer");
    assert.equal(b?.lifted, false);
  });

  it("in progress with your timer running: the sentence alone, lifted", () => {
    const state = lead("in_progress", { myTimer: running });
    const b = block(state, { myTimer: running });
    assert.equal(b?.sentence, "Complete the work order when the job is done.");
    assert.equal(b?.button, null);
    assert.equal(b?.lifted, true);
  });

  it("in progress with every step done or no checklist: Complete when done", () => {
    const done = lead("in_progress", {
      checklist: checklist(["Isolate pump P-101"], 1),
    });
    assert.equal(
      nextStepSentence(done),
      "Complete the work order when the job is done.",
    );
    assert.equal(
      nextStepSentence(lead("in_progress")),
      "Complete the work order when the job is done.",
    );
  });

  it("in progress for a person who may not act on it: no block", () => {
    assert.deepEqual(
      lead("in_progress", { roles: ["Requester"], myTimer: null }),
      { kind: "none" },
    );
  });

  it("complete, the person may close it: the sentence, no button", () => {
    const state = lead("complete", { roles: ["Supervisor"] });
    assert.deepEqual(state, { kind: "closeOut" });
    const b = block(state);
    assert.equal(b?.sentence, "Check the close-out, then close it.");
    assert.equal(b?.button, null);
  });

  it("complete for someone else, closed and cancelled: no block", () => {
    assert.deepEqual(lead("complete", { roles: ["Technician"] }), {
      kind: "none",
    });
    assert.deepEqual(lead("closed", { roles: ["Supervisor"] }), {
      kind: "none",
    });
    assert.deepEqual(lead("cancelled", { roles: ["Supervisor"] }), {
      kind: "none",
    });
  });

  it("while the close-out or its confirm panel is open the block keeps its sentence and hides its button", () => {
    const b = block(lead("in_progress", { myTimer: stopped }), {
      closing: true,
    });
    assert.equal(b?.sentence, "Complete the work order when the job is done.");
    assert.equal(b?.button, null);
  });

  it("below 600px the block has no button; the pinned bar has the primary", () => {
    const state = lead("scheduled");
    assert.equal(block(state, { width: "phone" })?.button, null);
    assert.equal(block(state, { width: "narrow" })?.button, "start");
    assert.equal(
      barPrimaryOf(state, {
        myTimer: stopped,
        mayResume: false,
        closing: false,
      }),
      "start",
    );
  });

  it("the pinned bar: Resume on hold for who may resume, Start timer while stopped, none while running or closing", () => {
    const opts = { myTimer: stopped, mayResume: true, closing: false };
    assert.equal(barPrimaryOf({ kind: "onHold" }, opts), "resume");
    assert.equal(
      barPrimaryOf({ kind: "onHold" }, { ...opts, mayResume: false }),
      null,
    );
    const working = lead("in_progress", { myTimer: stopped });
    assert.equal(barPrimaryOf(working, opts), "startTimer");
    assert.equal(barPrimaryOf(working, { ...opts, myTimer: running }), null);
    assert.equal(barPrimaryOf(working, { ...opts, closing: true }), null);
    assert.equal(barPrimaryOf({ kind: "closeOut" }, opts), null);
  });
});

describe("one Marigold (#819)", () => {
  it("Add its steps is a secondary whenever the lead shows a button", () => {
    assert.equal(templateWeight(block(lead("scheduled"))), "secondary");
    assert.equal(
      templateWeight(
        block(lead("scheduled", { readiness: [check("permit_or_lockout")] })),
      ),
      "secondary",
    );
    const timing = lead("in_progress", { myTimer: running });
    assert.equal(
      templateWeight(block(timing, { myTimer: running })),
      "primary",
    );
    assert.equal(templateWeight(null), "primary");
    assert.equal(
      templateWeight(block(lead("scheduled"), { width: "phone" }), "start"),
      "secondary",
    );
  });

  it("after Resume work, focus goes to the block's button, else Change status", () => {
    assert.equal(
      focusAfterResume(block(lead("in_progress", { myTimer: stopped }))),
      "leadButton",
    );
    assert.equal(
      focusAfterResume(
        block(lead("in_progress", { myTimer: running }), { myTimer: running }),
      ),
      "changeStatus",
    );
    assert.equal(
      focusAfterResume(
        block(lead("scheduled", { readiness: [check("permit_or_lockout")] })),
      ),
      "changeStatus",
    );
    assert.equal(focusAfterResume(null), "changeStatus");
  });
});

describe("header states (#819)", () => {
  const shown = block(lead("scheduled"));

  it("loading: a skeleton lead slot beside the nameplate", () => {
    const h = headerOf({
      block: null,
      mayAct: true,
      online: true,
      loading: true,
    });
    assert.equal(h.lead, "skeleton");
    assert.equal(h.nameplateFull, false);
  });

  it("empty: no next step, no lead slot, the nameplate takes the full width", () => {
    const h = headerOf({
      block: null,
      mayAct: true,
      online: true,
      loading: false,
    });
    assert.equal(h.lead, "none");
    assert.equal(h.nameplateFull, true);
    assert.equal(h.changeStatus, "shown");
  });

  it("offline: the button and Change status disabled with the offline note", () => {
    const h = headerOf({
      block: shown,
      mayAct: true,
      online: false,
      loading: false,
    });
    assert.equal(h.lead, "shown");
    assert.equal(h.buttonDisabled, true);
    assert.equal(h.changeStatus, "disabled");
    assert.equal(h.offlineNote, true);
  });

  it("may only read: no lead slot, no primary, no Change status", () => {
    const h = headerOf({
      block: shown,
      mayAct: false,
      online: true,
      loading: false,
    });
    assert.equal(h.lead, "none");
    assert.equal(h.nameplateFull, true);
    assert.equal(h.changeStatus, "none");
    assert.equal(h.offlineNote, false);
  });

  it("online with a next step: the block shown and its button live", () => {
    const h = headerOf({
      block: shown,
      mayAct: true,
      online: true,
      loading: false,
    });
    assert.deepEqual(h, {
      lead: "shown",
      nameplateFull: false,
      buttonDisabled: false,
      changeStatus: "shown",
      offlineNote: false,
    });
  });
});

describe("strip columns (#819)", () => {
  const amounts = ["1,240.00", "386.50", "0.00", "72.10"];

  it("four cells in one row when each fits its widest amount", () => {
    assert.equal(stripColumnsOf({ widthPx: 900, amounts, max: 4 }), 4);
  });

  it("2 × 2 before an amount would truncate, then one column", () => {
    const wide = ["12,345,678.90", "1.00", "0.00", "0.00"];
    assert.equal(stripColumnsOf({ widthPx: 400, amounts: wide, max: 4 }), 2);
    assert.equal(stripColumnsOf({ widthPx: 200, amounts: wide, max: 4 }), 1);
  });

  it("capped by the tier: 2 × 2 from 767px down even when four would fit", () => {
    assert.equal(
      stripColumnsOf({
        widthPx: 1200,
        amounts,
        max: recordLayoutOf("narrow").stripMax,
      }),
      2,
    );
  });

  it("with no amounts yet (loading) the tier's cap holds", () => {
    assert.equal(stripColumnsOf({ widthPx: 900, amounts: [], max: 4 }), 4);
  });
});

describe("breadcrumb and pager (#819)", () => {
  const counts = { open: 58, closed: 112 };

  it("from the list: the view the person came from, with its count", () => {
    assert.deepEqual(
      crumbOf({ from: "list", view: "open", counts, status: "in_progress" }),
      { view: "open", label: "Open · 58" },
    );
    assert.deepEqual(
      crumbOf({ from: "list", view: "closed", counts, status: "closed" }),
      { view: "closed", label: "Closed and cancelled · 112" },
    );
  });

  it("from elsewhere: the view that holds it by status; on hold is in Open", () => {
    assert.equal(
      crumbOf({ from: "elsewhere", view: "closed", counts, status: "on_hold" })
        .label,
      "Open · 58",
    );
    assert.equal(
      crumbOf({ from: "elsewhere", view: "open", counts, status: "cancelled" })
        .label,
      "Closed and cancelled · 112",
    );
  });

  const rows = [{ id: "wo-0041" }, { id: "wo-0042" }, { id: "wo-0043" }];

  it("Previous and Next in list order, none at either end", () => {
    assert.deepEqual(pagerOf(rows, "wo-0042", "list"), {
      prev: "wo-0041",
      next: "wo-0043",
    });
    assert.deepEqual(pagerOf(rows, "wo-0041", "list"), {
      prev: null,
      next: "wo-0042",
    });
    assert.deepEqual(pagerOf(rows, "wo-0043", "list"), {
      prev: "wo-0042",
      next: null,
    });
  });

  it("no pager when not opened from the list, or not in the list's rows", () => {
    assert.equal(pagerOf(rows, "wo-0042", "elsewhere"), null);
    assert.equal(pagerOf(rows, "wo-0099", "list"), null);
  });
});
