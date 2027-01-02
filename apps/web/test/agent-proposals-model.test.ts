import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type AgentProposalQueueRow,
  type AgentProposalRow,
  type AgentProposalView,
  MAX_REQUEST_TEXT,
  type WorkOrderAgentField,
} from "@hum/session";
import {
  createAgentProposalsApi,
  type ProposalFailure,
} from "../src/agent-proposals-api.ts";
import {
  barredView,
  blockMode,
  confirmBody,
  confirmEnabled,
  createTitle,
  decisionText,
  decisionToast,
  draftsOf,
  earlierWord,
  editsOf,
  inboxBadge,
  isEmptyValue,
  keepOpen,
  keyOffNote,
  lateLine,
  madeRecord,
  makesRecord,
  mayEdit,
  mayReadProposals,
  mergeNote,
  moveBlock,
  nextAfter,
  openMadeWord,
  type ProposalPick,
  priorityChange,
  priorityFor,
  proposalKey,
  proposers,
  provenanceLine,
  provenanceOf,
  refusalOf,
  requestOn,
  returnedLine,
  rowTitle,
  staleCommentDecision,
  staleNote,
  stillHidden,
  tableKind,
  tellsText,
  trayRows,
  typedProblem,
  undoLine,
  undoOutcome,
  valueText,
  whenText,
  withDecided,
} from "../src/agent-proposals-model.ts";
import { workOrdersCopy } from "../src/work-orders-copy.ts";

const TZ = "Europe/London";
const NOW = new Date("2026-12-09T10:00:00.000Z");
const COPILOT = "00000000-0000-4000-8000-00000000a601";
const BRIDGE = "00000000-0000-4000-8000-00000000a602";
const WO = "00000000-0000-4000-8000-000000000042";
const SHIFT = "00000000-0000-4000-8000-0000000005f1";

const scheduled: AgentProposalRow = {
  field: "scheduled_day",
  base: { value: "2026-12-11", names: [] },
  now: { value: "2026-12-11", names: [] },
  proposed: { value: "2026-12-09", names: [] },
  changed_since: null,
  saved: null,
  outcome: null,
};

const shift: AgentProposalRow = {
  field: "scheduled_shift_id",
  base: { value: null, names: [] },
  now: { value: null, names: [] },
  proposed: { value: SHIFT, names: ["Day shift"] },
  changed_since: null,
  saved: null,
  outcome: null,
};

function view(over: Partial<AgentProposalView> = {}): AgentProposalView {
  return {
    id: "00000000-0000-4000-8000-0000000000a1",
    kind: "change",
    site_id: "00000000-0000-4000-8000-000000000d02",
    agent: {
      id: COPILOT,
      name: "Plant Copilot",
      acting_role: "Planner",
      acting_company: false,
      site_code: "D02",
      key_ending: "7Q2m",
      key_revoked_at: null,
    },
    record: {
      id: WO,
      code: "WO-1042",
      title: "Replace seal",
      status: "planned",
    },
    place: null,
    rows: [scheduled, shift],
    reason: "The line is down on Friday.",
    sources: [],
    cited: false,
    created_at: "2026-12-09T08:12:00.000Z",
    may_decide: true,
    needs: { roles: ["Planner"], site_code: "D02" },
    waits_for: { names: ["Priya Nair", "Lena Okafor"], more: 0 },
    state: "waiting",
    final: false,
    decided: null,
    undo_until: null,
    reject_reason: null,
    closed_as: null,
    seen: { scheduled_day: 3, scheduled_shift_id: 1 },
    urgency: null,
    ...over,
  };
}

function createView(over: Partial<AgentProposalView> = {}): AgentProposalView {
  return view({
    kind: "create",
    record: null,
    place: {
      asset: {
        id: "00000000-0000-4000-8000-000000000304",
        code: "AST-0304",
        name: "Filler 3",
      },
      location: {
        id: "00000000-0000-4000-8000-000000000103",
        code: null,
        name: "Line 3",
      },
      path: ["Plant", "Line 3"],
    },
    rows: [
      {
        field: "title",
        base: null,
        now: null,
        proposed: { value: "Filler 3 leaking", names: [] },
        changed_since: null,
        saved: null,
        outcome: null,
      },
    ],
    seen: {},
    urgency: {
      suggested: "high",
      options: [
        {
          urgency: "emergency",
          priority: 1,
          finish_by: "2026-12-09T12:00:00.000Z",
        },
        { urgency: "high", priority: 2, finish_by: "2026-12-10T10:00:00.000Z" },
        {
          urgency: "normal",
          priority: 3,
          finish_by: "2026-12-16T10:00:00.000Z",
        },
        { urgency: "low", priority: 4, finish_by: "2026-12-30T10:00:00.000Z" },
      ],
      rescored: null,
    },
    ...over,
  });
}

const noPick = { choices: {}, drafts: null, urgency: null };

describe("the proposal block's footer", () => {
  it("offers Confirm, Edit and Reject to a reader who may decide, online", () => {
    assert.deepEqual(blockMode(view(), true, TZ), { kind: "decide" });
  });

  it("hides the buttons offline, so a decision is never made on old data", () => {
    assert.deepEqual(blockMode(view(), false, TZ), { kind: "offline" });
  });

  it("names who it waits for when the reader's role can't confirm", () => {
    assert.deepEqual(blockMode(view({ may_decide: false }), true, TZ), {
      kind: "waits",
      line: "Only a Planner at D02 can confirm this. It waits for Priya Nair and Lena Okafor.",
    });
  });

  it("shows another reader's decision inside its Undo, not buttons", () => {
    const decided = view({
      state: "confirmed",
      final: false,
      decided: { by_name: "Lena Okafor", at: "2026-12-09T09:14:00.000Z" },
    });
    assert.deepEqual(blockMode(decided, true, TZ), {
      kind: "decided",
      line: "Lena Okafor confirmed this at 09:14.",
    });
  });

  it("shows my own reject inside its Undo even while the state still reads waiting", () => {
    const mine = view({
      decided: { by_name: "Priya Nair", at: "2026-12-09T09:20:00.000Z" },
      undo_until: "2026-12-09T09:20:11.000Z",
      reject_reason: "Wrong line.",
    });
    assert.deepEqual(blockMode(mine, true, TZ), {
      kind: "decided",
      line: "Priya Nair rejected this at 09:20.",
    });
  });

  it("says a closed work order's proposal can't be confirmed", () => {
    assert.deepEqual(
      blockMode(view({ state: "closed", closed_as: "closed" }), true, TZ),
      {
        kind: "closed",
        line: "WO-1042 is Closed, so this can’t be confirmed. Nothing changed.",
      },
    );
  });
});

describe("Confirm and the C key", () => {
  it("is on for a plain proposal with nothing to pick", () => {
    assert.equal(confirmEnabled(view(), true, noPick), true);
  });

  it("is off offline and for a reader who may not decide", () => {
    assert.equal(confirmEnabled(view(), false, noPick), false);
    assert.equal(
      confirmEnabled(view({ may_decide: false }), true, noPick),
      false,
    );
  });

  it("waits for a choice on every changed field", () => {
    const stale = view({
      rows: [
        {
          ...scheduled,
          changed_since: { by_name: "Sam Kim", at: "2026-12-09T08:40:00.000Z" },
        },
        shift,
      ],
    });
    assert.equal(confirmEnabled(stale, true, noPick), false);
    assert.equal(
      confirmEnabled(stale, true, {
        ...noPick,
        choices: { scheduled_day: "now" },
      }),
      true,
    );
  });

  it("waits for urgency on a create, with nothing preselected", () => {
    assert.equal(confirmEnabled(createView(), true, noPick), false);
    assert.equal(
      confirmEnabled(createView(), true, { ...noPick, urgency: "low" }),
      true,
    );
  });

  it("is off while an edited title is blank or an estimate isn't hours", () => {
    const drafts = { ...draftsOf(createView()), title: "  " };
    assert.equal(
      confirmEnabled(createView(), true, { ...noPick, urgency: "low", drafts }),
      false,
    );
    const estimate = view({
      rows: [
        {
          field: "estimated_hours",
          base: { value: 2, names: [] },
          now: { value: 2, names: [] },
          proposed: { value: 3, names: [] },
          changed_since: null,
          saved: null,
          outcome: null,
        },
      ],
    });
    assert.equal(
      confirmEnabled(estimate, true, {
        ...noPick,
        drafts: { estimated_hours: "lots" },
      }),
      false,
    );
  });

  it("is off once the proposal is decided", () => {
    assert.equal(
      confirmEnabled(view({ state: "rejected" }), true, noPick),
      false,
    );
  });
});

describe("what a confirm sends", () => {
  it("sends only the values a person changed; one left as proposed stays the agent's", () => {
    const drafts = { ...draftsOf(view()), scheduled_day: "2026-12-10" };
    assert.deepEqual(editsOf(view(), drafts), { scheduled_day: "2026-12-10" });
    assert.deepEqual(editsOf(view(), draftsOf(view())), {});
  });

  it("sends the seen versions, the choices and the edits", () => {
    const stale = view({
      rows: [
        {
          ...scheduled,
          changed_since: { by_name: "Sam Kim", at: "2026-12-09T08:40:00.000Z" },
        },
        shift,
      ],
    });
    assert.deepEqual(
      confirmBody(stale, { ...noPick, choices: { scheduled_day: "proposed" } }),
      { seen: stale.seen, choices: { scheduled_day: "proposed" } },
    );
  });

  it("drops a choice the person replaced with an edit", () => {
    const drafts = { ...draftsOf(view()), scheduled_day: "2026-12-12" };
    assert.deepEqual(
      confirmBody(view(), {
        choices: { scheduled_day: "now" },
        drafts,
        urgency: null,
      }),
      { seen: view().seen, edits: { scheduled_day: "2026-12-12" } },
    );
  });

  it("sends a create's urgency with the priority the person saw for it", () => {
    assert.equal(priorityFor(createView(), null), null);
    assert.deepEqual(
      confirmBody(createView(), { ...noPick, urgency: "high" }),
      {
        seen: {},
        urgency: "high",
        priority: 2,
      },
    );
  });

  it("empties a cleared description and reads an estimate as hours", () => {
    const rows: AgentProposalRow[] = [
      {
        field: "description",
        base: { value: "Old", names: [] },
        now: { value: "Old", names: [] },
        proposed: { value: "New words", names: [] },
        changed_since: null,
        saved: null,
        outcome: null,
      },
      {
        field: "estimated_hours",
        base: { value: null, names: [] },
        now: { value: null, names: [] },
        proposed: { value: 2, names: [] },
        changed_since: null,
        saved: null,
        outcome: null,
      },
    ];
    assert.deepEqual(
      editsOf({ rows }, { description: " ", estimated_hours: "2,5" }),
      { description: null, estimated_hours: 2.5 },
    );
  });
});

describe("values in the record's own words", () => {
  it("names a shift, lead or assignees rather than showing an id", () => {
    assert.equal(valueText("scheduled_shift_id", shift.proposed), "Day shift");
    assert.equal(
      valueText("assignee_ids", {
        value: ["x", "y"],
        names: ["Sam Kim", "Ana Ruiz"],
      }),
      "Sam Kim, Ana Ruiz",
    );
  });

  it("writes days, hours, work types and priority as the record does", () => {
    assert.equal(valueText("scheduled_day", scheduled.proposed), "Wed 9 Dec");
    assert.equal(
      valueText("estimated_hours", { value: 2.5, names: [] }),
      "2.5 h",
    );
    assert.equal(
      valueText("work_type", { value: "corrective", names: [] }),
      "Corrective",
    );
    assert.equal(valueText("priority", { value: 1, names: [] }), "Priority 1");
  });

  it("says what an empty value means", () => {
    assert.equal(
      valueText("lead_id", { value: null, names: [] }),
      "No lead yet",
    );
    assert.equal(
      valueText("assignee_ids", { value: [], names: [] }),
      "Nobody else yet",
    );
    assert.equal(valueText("scheduled_day", null), "Not scheduled");
    for (const empty of [
      null,
      { value: null, names: [] },
      { value: [], names: [] },
      { value: "{}", names: [], parts: [] },
    ])
      assert.equal(isEmptyValue(empty), true);
    assert.equal(isEmptyValue({ value: 0, names: [] }), false);
    assert.equal(isEmptyValue(shift.proposed), false);
  });
});

describe("the table", () => {
  it("draws Field / Proposed for a create, and adds a column when stale", () => {
    assert.equal(tableKind(createView()), "create");
    assert.equal(tableKind(view()), "plain");
    const stale = view({
      rows: [
        {
          ...scheduled,
          changed_since: { by_name: "Sam Kim", at: "2026-12-09T08:40:00.000Z" },
        },
      ],
    });
    assert.equal(tableKind(stale), "stale");
  });

  it("names every changed field in the amber note", () => {
    const stale = view({
      rows: [
        {
          ...scheduled,
          changed_since: { by_name: "Sam Kim", at: "2026-12-09T08:40:00.000Z" },
        },
        {
          ...shift,
          changed_since: {
            by_name: "Dana Reyes",
            at: "2026-12-09T08:41:00.000Z",
          },
        },
      ],
    });
    const note = staleNote(stale, TZ);
    assert.match(note, /Sam Kim.*08:40/);
    assert.match(note, /Dana Reyes.*08:41/);
    assert.equal(staleNote(view(), TZ), "");
  });
});

describe("a create's priority", () => {
  it("marks a rescore as Changed with the new level", () => {
    const after = createView({
      urgency: {
        suggested: "high",
        options: [
          {
            urgency: "emergency",
            priority: 1,
            finish_by: "2026-12-09T12:00:00.000Z",
          },
          {
            urgency: "high",
            priority: 1,
            finish_by: "2026-12-10T10:00:00.000Z",
          },
          {
            urgency: "normal",
            priority: 3,
            finish_by: "2026-12-16T10:00:00.000Z",
          },
          {
            urgency: "low",
            priority: 4,
            finish_by: "2026-12-30T10:00:00.000Z",
          },
        ],
        rescored: { asset_code: "AST-0304", at: "2026-12-09T09:20:00.000Z" },
      },
    });
    assert.equal(
      priorityChange(createView(), after, "high", TZ),
      "Priority changed from 2 to 1: AST-0304 was rescored at 09:20. Confirm saves Priority 1.",
    );
    assert.equal(priorityChange(createView(), after, "low", TZ), null);
    assert.equal(priorityChange(createView(), after, null, TZ), null);
  });
});

describe("refused decisions", () => {
  it("shows who decided first", () => {
    const decided = { by_name: "Lena Okafor", at: "2026-12-09T09:14:00.000Z" };
    const refusal = refusalOf({
      error: "already_decided",
      state: "rejected",
      decided,
    });
    assert.deepEqual(refusal, { kind: "decided", state: "rejected", decided });
    assert.deepEqual(
      blockMode(withDecided(view(), "rejected", decided), true, TZ),
      { kind: "decided", line: "Lena Okafor rejected this at 09:14." },
    );
  });

  it("refreshes to a closed work order with the DESIGN words", () => {
    const closed = view({ state: "closed", closed_as: "cancelled" });
    assert.deepEqual(
      refusalOf({ error: "work_order_locked", proposal: closed }),
      {
        kind: "replace",
        view: closed,
        toast:
          "WO-1042 is Cancelled, so this can’t be confirmed. Nothing changed.",
      },
    );
  });

  it("takes the record's new values when it changed", () => {
    const fresh = view({ seen: { scheduled_day: 4, scheduled_shift_id: 1 } });
    assert.deepEqual(
      refusalOf({ error: "proposal_changed", proposal: fresh }),
      {
        kind: "replace",
        view: fresh,
        toast: null,
      },
    );
  });

  it("says a reject from an older card wasn't saved, in the late answer's words (#1525)", () => {
    const failure = { error: "proposal_changed", proposal: view() } as const;
    const says =
      "WO-1042: Hum didn’t save your choice on Plant Copilot’s proposal. If it’s still waiting, try again.";
    assert.deepEqual(refusalOf(failure, "reject"), {
      kind: "replace",
      view: failure.proposal,
      toast: says,
    });
    assert.equal(lateLine(view(), failure), says);
  });

  it("says nothing was saved once the role or the proposal is gone", () => {
    assert.deepEqual(refusalOf({ error: "role_refused" }), {
      kind: "barred",
      text: "Your roles here changed, so nothing was saved.",
    });
    assert.deepEqual(refusalOf({ error: "not_found" }), {
      kind: "gone",
      text: "This proposal isn’t here any more, so nothing was saved.",
    });
  });

  it("doesn't say a choice Undo couldn't reach was kept", () => {
    for (const error of [
      "role_refused",
      "not_found",
      "undo_unavailable",
    ] as const)
      assert.equal(
        undoLine(view(), { error }),
        "WO-1042: Hum couldn’t undo your choice on Plant Copilot’s proposal. It has changed since, or isn’t here any more.",
      );
    assert.equal(
      undoLine(createView(), { error: "undo_too_late" }),
      "New work order: It was too late to undo your choice on Plant Copilot’s proposal.",
    );
  });

  it("says when it can't tell what became of an Undo", () => {
    for (const failure of [
      { error: "no_connection" },
      { error: "server_error", status: 500 },
    ] as ProposalFailure[])
      assert.equal(
        undoLine(view(), failure),
        "WO-1042: Hum can’t tell if your choice on Plant Copilot’s proposal was undone. Check the proposal.",
      );
  });

  it("stops naming who a proposal waits for once the reader is barred", () => {
    const names = { names: ["Priya Nair", "Lena Okafor"], more: 2 };
    const barred = barredView(view({ waits_for: names }));
    assert.deepEqual(blockMode(barred, true, TZ), {
      kind: "waits",
      line: "Only a Planner at D02 can confirm this.",
    });
  });

  it("names the original Close proposal when its close-out refusal arrives late", () => {
    assert.equal(
      lateLine(view({ kind: "status_move" }), {
        error: "work_order_closeout_unconfirmed",
      }),
      "WO-1042: Hum didn’t save your choice on Plant Copilot’s proposal. If it’s still waiting, try again. The close-out needs confirming before this can move on.",
    );
  });

  it("names the proposal in a toast once it has left the screen", () => {
    const late = (error: string) =>
      lateLine(view(), { error } as ProposalFailure);
    const notSaved =
      "WO-1042: Hum didn’t save your choice on Plant Copilot’s proposal. If it’s still waiting, try again.";
    assert.equal(late("internal"), notSaved);
    assert.equal(
      late("no_connection"),
      "WO-1042: The connection dropped, so Hum can’t tell if your choice on Plant Copilot’s proposal was saved. Check the proposal.",
    );
    const { proposal: _, ...decided } = {
      proposal: null,
      error: "already_decided",
      state: "rejected",
      decided: { by_name: "Lena Okafor", at: "2026-12-09T09:14:00.000Z" },
    } as const;
    assert.equal(lateLine(view(), decided), notSaved);
    assert.equal(
      lateLine(createView(), { error: "server_error", status: 500 }),
      "New work order: Hum didn’t save your choice on Plant Copilot’s proposal. If it’s still waiting, try again.",
    );
    assert.equal(
      late("not_found"),
      "WO-1042: Plant Copilot’s proposal isn’t here any more, so nothing was saved.",
    );
    assert.equal(
      late("role_refused"),
      "Your roles here changed, so nothing was saved.",
    );
  });

  it("says why when the work order's own rules refuse the values", () => {
    assert.deepEqual(refusalOf({ error: "work_order_lead_twice" }), {
      kind: "toast",
      text: workOrdersCopy.refused.work_order_lead_twice,
    });
  });

  it("says plainly when nothing could be sent", () => {
    assert.deepEqual(refusalOf({ error: "no_connection" }), {
      kind: "toast",
      text: "Hum couldn’t apply that choice.",
    });
  });

  it("says a rejection wasn't saved, and that its reason is kept", () => {
    for (const refusal of [
      { error: "no_connection" },
      { error: "server_error", status: 500 },
    ] as const)
      assert.deepEqual(refusalOf(refusal, "reject"), {
        kind: "toast",
        text: "Hum couldn’t reject this proposal. Your reason is still here. Try again.",
      });
  });
});

describe("toasts", () => {
  const confirm = (choices: ProposalPick["choices"] = {}) => ({
    kind: "confirm" as const,
    pick: { choices, drafts: null, urgency: null },
  });
  it("leaves out a field kept as it is now", () => {
    assert.equal(
      decisionToast(view(), confirm({ scheduled_day: "now" }), undefined),
      "Confirmed 1 change to WO-1042",
    );
  });

  it("counts the confirmed changes and names the work order", () => {
    assert.equal(
      decisionToast(view(), confirm(), undefined),
      "Confirmed 2 changes to WO-1042",
    );
    assert.equal(
      decisionToast(view({ rows: [scheduled] }), confirm(), undefined),
      "Confirmed 1 change to WO-1042",
    );
  });

  it("names the agent on a reject and the new work order on a create", () => {
    assert.equal(
      decisionToast(view(), { kind: "reject" }, undefined),
      "Rejected Plant Copilot’s proposal",
    );
    assert.equal(
      decisionToast(createView(), confirm(), { code: "WO-1063" }),
      "Created WO-1063 from Plant Copilot’s proposal",
    );
  });
});

const row = (
  id: string,
  agent: { id: string; name: string },
  created_at: string,
  over: Partial<AgentProposalQueueRow> = {},
): AgentProposalQueueRow => ({
  id,
  kind: "change",
  record: { id: WO, code: "WO-1042", title: "Replace seal" },
  place_name: null,
  fields: ["scheduled_day"],
  agent,
  created_at,
  ...over,
});

describe("the Agent proposals tray", () => {
  const copilot = { id: COPILOT, name: "Plant Copilot" };
  const bridge = { id: BRIDGE, name: "ERP bridge (old)" };
  const rows = [
    row("c", copilot, "2026-12-09T09:00:00.000Z"),
    row("a", bridge, "2026-12-09T07:00:00.000Z"),
    row("b", copilot, "2026-12-09T08:00:00.000Z"),
  ];

  it("names each program with a waiting proposal once, by name", () => {
    assert.deepEqual(proposers(rows), [
      { id: BRIDGE, name: "ERP bridge (old)" },
      { id: COPILOT, name: "Plant Copilot" },
    ]);
    assert.deepEqual(proposers([]), []);
  });

  it("lists rows oldest first, filtered by agent, without those just decided", () => {
    assert.deepEqual(
      trayRows(rows, null, new Set()).map((r) => r.id),
      ["a", "b", "c"],
    );
    assert.deepEqual(
      trayRows(rows, COPILOT, new Set(["b"])).map((r) => r.id),
      ["c"],
    );
  });

  it("moves the selection to the next row after a decision", () => {
    const shown = trayRows(rows, null, new Set());
    assert.equal(nextAfter(shown, "b"), "c");
    assert.equal(nextAfter(shown, "c"), "b");
    assert.equal(nextAfter([shown[0] as AgentProposalQueueRow], "a"), null);
  });

  it("keeps the open proposal separate from the waiting rows", () => {
    const left = rows.filter((r) => r.id !== "a");
    const kept = keepOpen(rows, left, "a");
    assert.ok(kept);
    assert.equal(kept.id, "a");
    assert.equal(keepOpen([...left, kept], left, "a"), kept);
    assert.equal(keepOpen(rows, left, "b"), undefined);
    assert.equal(keepOpen(rows, left, null), undefined);
    assert.equal(keepOpen(rows, rows, "a"), undefined);
  });

  it("titles a create with its place", () => {
    assert.equal(
      rowTitle(
        row("n", copilot, "2026-12-09T09:00:00.000Z", {
          kind: "create",
          record: null,
          place_name: "Filler 3",
        }),
      ),
      "New work order · Filler 3",
    );
  });
});

describe("keys", () => {
  const key = (k: string, target: EventTarget | null = null) => ({
    key: k,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    target,
  });

  it("maps J, K, C and E, and has no key for Reject", () => {
    assert.equal(proposalKey(key("j")), "next");
    assert.equal(proposalKey(key("K")), "previous");
    assert.equal(proposalKey(key("c")), "confirm");
    assert.equal(proposalKey(key("e")), "edit");
    assert.equal(proposalKey(key("r")), null);
  });

  it("leaves typing alone", () => {
    assert.equal(
      proposalKey(key("c", { tagName: "TEXTAREA" } as unknown as EventTarget)),
      null,
    );
    assert.equal(proposalKey({ ...key("c"), metaKey: true }), null);
  });
});

describe("the sidebar badge", () => {
  it("shows crimson Needs review first, else the neutral proposals count", () => {
    assert.deepEqual(inboxBadge(2, 5), { count: 2, alert: true });
    assert.deepEqual(inboxBadge(0, 5), { count: 5, alert: false });
    assert.equal(inboxBadge(0, 0), null);
    assert.equal(inboxBadge(0, null), null);
  });
});

describe("provenance on the record", () => {
  const fields: WorkOrderAgentField[] = [
    {
      field: "scheduled_day",
      proposal_id: "p1",
      agent_name: "Plant Copilot",
      by_name: "Priya Nair",
      edited: false,
      proposed: { value: "2026-12-09", names: [] },
    },
    {
      field: "lead_id",
      proposal_id: "p1",
      agent_name: "Plant Copilot",
      by_name: "Priya Nair",
      edited: true,
      proposed: { value: "x", names: ["Sam Kim"] },
    },
  ];

  it("says who proposed and who confirmed or edited", () => {
    assert.equal(
      provenanceLine(fields, "scheduled_day"),
      "Proposed by Plant Copilot · confirmed by Priya Nair",
    );
    assert.equal(
      provenanceLine(fields, "lead_id"),
      "Proposed by Plant Copilot · edited by Priya Nair",
    );
    assert.equal(provenanceLine(fields, "title"), null);
    assert.equal(provenanceLine(undefined, "title"), null);
  });

  it("reads once for fields shown together", () => {
    assert.equal(
      provenanceOf(fields, ["scheduled_day", "scheduled_shift_id"]),
      "Proposed by Plant Copilot · confirmed by Priya Nair",
    );
  });
});

describe("the rail", () => {
  it("words each earlier outcome and leaves a closed one out", () => {
    assert.equal(earlierWord("edited"), "Edited");
    assert.equal(earlierWord("closed"), null);
  });

  it("shows today's time alone and an earlier day with its date", () => {
    assert.equal(whenText("2026-12-09T08:12:00.000Z", NOW, TZ), "08:12");
    assert.equal(
      whenText("2026-12-05T07:51:00.000Z", NOW, TZ),
      "Sat 5 Dec, 07:51",
    );
  });
});

describe("stillHidden", () => {
  it("hides my decision until its Undo closes, then shows one back in waiting", () => {
    const hidden = new Set(["a", "b", "c"]);
    const listed = [{ id: "a" }, { id: "b" }];
    assert.deepEqual([...stillHidden(hidden, listed, new Set())], ["a", "b"]);
    assert.deepEqual([...stillHidden(hidden, listed, new Set(["b"]))], ["a"]);
  });
});

// #575: asset and location creates, and triage on a request.

const REQUEST = "00000000-0000-4000-8000-0000000000b1";
const INTO = "00000000-0000-4000-8000-000000001042";

const proposed = (
  field: AgentProposalRow["field"],
  value: AgentProposalRow["proposed"]["value"],
  names: string[] = [],
): AgentProposalRow => ({
  field,
  base: null,
  now: null,
  proposed: { value, names },
  changed_since: null,
  saved: null,
  outcome: null,
});

function triageView(
  rows: AgentProposalRow[],
  over: Partial<AgentProposalView> = {},
): AgentProposalView {
  return view({
    kind: "triage",
    record: {
      id: REQUEST,
      code: "M-304",
      title: "Filler 3 leaking",
      status: "sent",
    },
    rows,
    seen: {},
    urgency: {
      suggested: "high",
      options: [
        {
          urgency: "emergency",
          priority: 1,
          finish_by: "2026-12-09T12:00:00.000Z",
        },
        { urgency: "high", priority: 1, finish_by: "2026-12-10T10:00:00.000Z" },
        {
          urgency: "normal",
          priority: 3,
          finish_by: "2026-12-16T10:00:00.000Z",
        },
        { urgency: "low", priority: 4, finish_by: "2026-12-30T10:00:00.000Z" },
      ],
      rescored: null,
    },
    ...over,
  });
}

const approve = () =>
  triageView([
    proposed("decision", "approve"),
    proposed("title", "Filler 3 leaking at the seal"),
    proposed("work_type", "corrective"),
  ]);
const merge = () =>
  triageView([
    proposed("decision", "merge"),
    proposed("merge_into", INTO, ["WO-1042"]),
  ]);
const reject = () =>
  triageView([
    proposed("decision", "reject"),
    proposed("requester_reason", "Already fixed on the night shift."),
  ]);
const assetCreate = () =>
  view({
    kind: "asset_create",
    record: null,
    rows: [
      proposed("name", "Capper 2"),
      proposed("state", "in_service"),
      proposed("installed_on", "2026-03-04"),
    ],
    seen: {},
  });

describe("triage proposals on a request", () => {
  const pick = (urgency: ProposalPick["urgency"] = null) => ({
    choices: {},
    drafts: null,
    urgency,
  });

  it("reads the decision as the person would say it", () => {
    assert.equal(decisionText(approve()), "Approve into a work order");
    assert.equal(decisionText(merge()), "Merge into WO-1042");
    assert.equal(decisionText(reject()), "Reject");
    assert.equal(decisionText(view()), null);
  });

  it("shows the merge target keeps its priority, only when Hum knows it", () => {
    assert.equal(
      mergeNote(merge(), [{ id: INTO, priority: 3 }]),
      "WO-1042 keeps Priority 3. Merging doesn’t change its priority or schedule.",
    );
    assert.equal(mergeNote(merge(), []), null);
    assert.equal(mergeNote(approve(), [{ id: INTO, priority: 3 }]), null);
  });

  it("lays a triage or create out as one proposed column", () => {
    assert.equal(tableKind(approve()), "create");
    assert.equal(tableKind(assetCreate()), "create");
    assert.equal(tableKind(view()), "plain");
  });

  it("sends urgency and its priority only on an approve", () => {
    assert.deepEqual(confirmBody(approve(), pick("normal")), {
      seen: {},
      urgency: "normal",
      priority: 3,
    });
    assert.deepEqual(confirmBody(merge(), pick("normal")), { seen: {} });
    assert.deepEqual(confirmBody(assetCreate(), pick("normal")), { seen: {} });
  });

  it("makes a record on an approve or a create, never on a merge or reject", () => {
    assert.equal(makesRecord(approve()), true);
    assert.equal(makesRecord(assetCreate()), true);
    assert.equal(makesRecord(merge()), false);
    assert.equal(makesRecord(reject()), false);
  });

  it("finds the record a confirm made", () => {
    assert.deepEqual(madeRecord({ work_order: { id: WO, code: "WO-1064" } }), {
      target: "work_order",
      id: WO,
      code: "WO-1064",
    });
    assert.deepEqual(
      madeRecord({ record: { target: "asset", id: WO, code: "AST-0312" } }),
      { target: "asset", id: WO, code: "AST-0312" },
    );
    assert.equal(madeRecord({}), null);
  });

  it("says what each decision did", () => {
    assert.equal(
      decisionToast(
        approve(),
        { kind: "confirm", pick: pick("high") },
        {
          code: "WO-1064",
        },
      ),
      "Approved. WO-1064 made from the M-304 request, Priority 1.",
    );
    assert.match(
      decisionToast(merge(), { kind: "confirm", pick: pick() }, undefined),
      /WO-1042/,
    );
    assert.match(
      decisionToast(reject(), { kind: "confirm", pick: pick() }, undefined),
      /M-304/,
    );
    assert.equal(
      decisionToast(
        assetCreate(),
        { kind: "confirm", pick: pick() },
        {
          code: "AST-0312",
        },
      ),
      "Created AST-0312 from Plant Copilot’s proposal",
    );
  });

  it("shows a request decided by hand meanwhile as a closed line", () => {
    const closed = triageView(approve().rows, {
      state: "closed",
      final: true,
      closed_as: "request_decided",
      request_decision: {
        state: "approved",
        by_name: "Lena Okafor",
        at: "2026-12-09T09:14:00.000Z",
      },
    });
    const mode = blockMode(closed, true, "UTC");
    assert.deepEqual(mode, {
      kind: "closed",
      line: "Lena Okafor approved this request at 09:14. Plant Copilot’s proposal is closed.",
    });
  });

  it("closes the proposal on a retired asset or a decided request", () => {
    const closed = triageView(approve().rows, { state: "closed" });
    assert.deepEqual(
      refusalOf({ error: "request_decided", proposal: closed }),
      {
        kind: "replace",
        view: closed,
        toast: null,
      },
    );
    const retired = view({
      state: "closed",
      record: {
        id: WO,
        code: "AST-0304",
        title: "Filler 3",
        status: "retired",
      },
    });
    const refusal = refusalOf({ error: "asset_retired", proposal: retired });
    assert.equal(refusal.kind, "replace");
    assert.match(
      refusal.kind === "replace" ? (refusal.toast ?? "") : "",
      /AST-0304/,
    );
  });
});

describe("asset and location create proposals", () => {
  it("titles each kind with its place", () => {
    const copilot = { id: COPILOT, name: "Plant Copilot" };
    const at = (kind: AgentProposalQueueRow["kind"], place: string | null) =>
      rowTitle(
        row("n", copilot, "2026-12-09T09:00:00.000Z", {
          kind,
          record: null,
          place_name: place,
        }),
      );
    assert.equal(at("asset_create", "Line 3"), "New asset · Line 3");
    assert.equal(at("asset_create", null), "New asset");
    assert.equal(
      at("location_create", "Packaging Hall"),
      "New location · Packaging Hall",
    );
    assert.equal(at("location_create", null), "New location");
  });

  it("reads a state and an install date in words", () => {
    assert.equal(
      valueText("state", { value: "in_service", names: [] }),
      "In service",
    );
    assert.equal(
      valueText("installed_on", { value: "2026-03-04", names: [] }),
      "4 Mar 2026",
    );
    assert.equal(
      valueText("decision", { value: "approve", names: [] }),
      "Approve into a work order",
    );
  });

  it("lets a person type only the text fields", () => {
    assert.deepEqual(Object.keys(draftsOf(assetCreate())), [
      "name",
      "installed_on",
    ]);
    assert.deepEqual(Object.keys(draftsOf(reject())), ["requester_reason"]);
  });
});

describe("who reads proposals on a record page (#575)", () => {
  const person = { companyRole: null, currentSiteCode: "D02" } as const;

  it("makes no call for a Requester alone or a contractor guest", () => {
    assert.equal(
      mayReadProposals({ ...person, rolesAt: { D02: ["Requester"] } }),
      false,
    );
    assert.equal(
      mayReadProposals({
        ...person,
        rolesAt: { D02: ["Requester"], T01: ["Planner"] },
      }),
      false,
    );
    assert.equal(
      mayReadProposals({
        ...person,
        guest: { ends_on: "2026-12-31" },
        rolesAt: { D02: ["Technician"] },
      }),
      false,
    );
  });

  it("loads them for anyone holding more than Requester at the open site", () => {
    assert.equal(
      mayReadProposals({ ...person, rolesAt: { D02: ["Viewer"] } }),
      true,
    );
    assert.equal(
      mayReadProposals({
        ...person,
        rolesAt: { D02: ["Requester", "Planner"] },
      }),
      true,
    );
    assert.equal(
      mayReadProposals({ ...person, companyRole: "Admin", rolesAt: {} }),
      true,
    );
  });
});

describe("a proposal whose agent's person lost access (#1008)", () => {
  const NOW = new Date("2027-01-12T18:00:00Z");
  const key_off = {
    person_name: "Lena Okafor",
    ended_at: "2027-01-12T15:00:00Z",
    many_keys: false,
  };
  const off = (over: Partial<AgentProposalView["agent"]>, may_decide = true) =>
    view({ agent: { ...view().agent, key_off, ...over }, may_decide });

  it("says the key or keys are off, and that it still waits for a decider", () => {
    assert.equal(
      keyOffNote(off({}), NOW),
      "Plant Copilot’s key is off because Lena Okafor’s access ended Jan 12. This proposal came before, so it waits for you.",
    );
    assert.equal(
      keyOffNote(off({ key_off: { ...key_off, many_keys: true } }, false), NOW),
      "Plant Copilot’s keys are off because Lena Okafor’s access ended Jan 12. This proposal came before.",
    );
  });

  it("says nothing once the key is revoked, or with no key_off", () => {
    assert.equal(
      keyOffNote(off({ key_revoked_at: "2027-01-12T16:00:00Z" }), NOW),
      null,
    );
    assert.equal(keyOffNote(off({ key_off: null }), NOW), null);
    assert.equal(keyOffNote(view(), NOW), null);
  });
});

it("limits status edits to the available moves and sends just the chosen move’s fields (#1474)", () => {
  const move = {
    targets: ["approved", "on_hold", "scheduled"] as (
      | "approved"
      | "on_hold"
      | "scheduled"
    )[],
    reasons: [{ key: "parts", name: "Parts", active: true }],
    blocked: "Choose a day and shift.",
    returned: null,
  };
  const v = view({
    kind: "status_move",
    move,
    seen: { status: 2 },
    rows: [
      {
        ...scheduled,
        field: "status",
        proposed: { value: "scheduled", names: [] },
      },
    ],
  });
  const base = { choices: {}, drafts: null, urgency: null };
  assert.equal(confirmEnabled(v, true, base), false);
  assert.equal(
    confirmEnabled(v, true, { ...base, drafts: { status: "closed" } }),
    false,
  );
  assert.equal(
    confirmEnabled(v, true, { ...base, drafts: { status: "approved" } }),
    false,
  );
  assert.equal(
    confirmEnabled(v, true, {
      ...base,
      drafts: { status: "on_hold", reason_key: "retired" },
    }),
    false,
  );
  const pick = {
    ...base,
    drafts: {
      status: "on_hold",
      reason_key: "parts",
      note: "Seal ordered",
      move_reason: "unused",
    },
  };
  assert.equal(confirmEnabled(v, true, pick), true);
  assert.deepEqual(confirmBody(v, pick), {
    seen: { status: 2 },
    edits: { status: "on_hold", reason_key: "parts", note: "Seal ordered" },
  });
  assert.equal(confirmEnabled({ ...v, may_decide: false }, true, pick), false);
  assert.equal(
    confirmEnabled({ ...v, move: { ...move, blocked: null } }, true, base),
    true,
  );
});

function statusProposal(changed: boolean): AgentProposalView {
  return view({
    kind: "status_move",
    move: { targets: ["on_hold"], reasons: [], blocked: null, returned: null },
    rows: [
      {
        ...scheduled,
        field: "status",
        base: { value: "approved", names: [] },
        now: { value: changed ? "planned" : "approved", names: [] },
        proposed: { value: "on_hold", names: [] },
        changed_since: changed
          ? { by_name: "Sam Kim", at: "2026-12-09T08:40:00.000Z" }
          : null,
      },
    ],
  });
}

it("labels each status pill when the proposal headings disappear (#1474)", async () => {
  await import("./drive-component.ts");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ProposalBlock } = await import("../src/conflicts/ProposalBlock.tsx");
  const comparison = (changed: boolean) => {
    const html = renderToStaticMarkup(
      createElement(ProposalBlock, {
        view: statusProposal(changed),
        online: true,
        offlineSince: "",
        timeZone: TZ,
        busy: false,
        options: null,
        onConfirm: async () => true,
        onReject: async () => "done" as const,
        onOpenSource() {},
      }),
    );
    const row = html.split("ap-tr-group")[1];
    assert.ok(row);
    return row;
  };
  assert.match(
    comparison(false),
    /ap-cell-label">Now.*<svg.*>To plan<.*ap-cell-label">Proposed.*<svg.*>On hold</,
  );
  assert.match(
    comparison(true),
    /ap-cell-label">Proposal was based on.*>To plan<.*ap-cell-label">Now.*>Planned<.*Changed.*ap-cell-label">Proposed.*>On hold</,
  );
});

it("says who changed the status and when in a stale proposal (#1474)", () => {
  assert.equal(
    staleNote(statusProposal(true), TZ),
    "Changed since the proposal. Sam Kim changed the status at 08:40, after Plant Copilot proposed at 08:12.",
  );
});

it("names the unsaved status move and says why it returned after Undo (#1474)", async () => {
  const proposal = statusProposal(true);
  assert.ok(proposal.move);
  assert.equal(returnedLine(proposal), null);
  const reason =
    "The proposed result changed. Review it again before confirming.";
  proposal.move.returned = reason;
  assert.equal(
    await undoOutcome(
      { detail: async () => ({ ok: true, value: { proposal, earlier: [] } }) },
      proposal.id,
    ),
    `WO-1042: Hum couldn’t save Plant Copilot’s proposal, so it’s waiting again. ${reason}`,
  );
  assert.equal(
    returnedLine({ ...proposal, state: "confirmed", final: true }),
    null,
  );
});

it("clears the waiting note and enables Confirm after the permit is met during review (#1474)", () => {
  const reason =
    "A person must meet the permit or lockout check before work starts.";
  const move: NonNullable<AgentProposalView["move"]> = {
    targets: ["in_progress"],
    reasons: [],
    blocked_code: "work_order_permit_not_met",
    blocked: reason,
    returned: reason,
  };
  const pick = { choices: {}, drafts: null, urgency: null };
  const proposal = view({ kind: "status_move", move, rows: [] });
  assert.equal(
    returnedLine(proposal),
    `WO-1042: Hum couldn’t save Plant Copilot’s proposal, so it’s waiting again. ${reason}`,
  );
  assert.deepEqual(moveBlock(proposal.move), {
    reason,
    wait: "Waits for the permit or lockout check",
  });
  assert.equal(confirmEnabled(proposal, true, pick), false);
  const resolved = {
    ...proposal,
    move: { ...move, blocked: null, blocked_code: undefined },
  };
  assert.equal(moveBlock(resolved.move), null);
  assert.equal(confirmEnabled(resolved, true, pick), true);
});

it("refreshes an open Close proposal when Confirm finds an unconfirmed close-out", async () => {
  const error = "work_order_closeout_unconfirmed";
  const api = createAgentProposalsApi(async () =>
    Response.json({ error }, { status: 409 }),
  );
  const move: NonNullable<AgentProposalView["move"]> = {
    targets: ["closed"],
    reasons: [],
    blocked: null,
    returned: null,
  };
  const proposal = view({
    kind: "status_move",
    move,
    rows: [
      {
        field: "status",
        base: { value: "complete", names: [] },
        now: { value: "complete", names: [] },
        proposed: { value: "closed", names: [] },
        changed_since: null,
        saved: null,
        outcome: null,
      },
    ],
  });
  const pick = { choices: {}, drafts: null, urgency: null };
  assert.equal(confirmEnabled(proposal, true, pick), true);

  const answer = await api.confirm(proposal.id, confirmBody(proposal, pick));
  assert.ok(!answer.ok);
  assert.deepEqual(answer.error, { error });
  assert.deepEqual(refusalOf(answer.error), {
    kind: "reload",
    toast: "The close-out needs confirming before this can move on.",
  });

  const reason = "Confirm the close-out before moving this work order.";
  const blocked = {
    ...proposal,
    move: { ...move, blocked: reason, blocked_code: error },
  };
  assert.deepEqual(moveBlock(blocked.move), {
    reason,
    wait: "Waits for close-out",
  });
  assert.equal(confirmEnabled(blocked, true, pick), false);
  assert.equal(mayEdit(blocked), true);
  assert.equal(confirmEnabled(proposal, true, pick), true);
});

it("says a move waits for approval, and reads it again when a confirm is refused for it (#1481)", () => {
  const reason =
    "The work order is waiting for a person to approve it, so work can’t start.";
  const move: NonNullable<AgentProposalView["move"]> = {
    targets: ["in_progress"],
    reasons: [],
    blocked_code: "work_order_waiting_approval",
    blocked: reason,
    returned: reason,
  };
  const proposal = view({ kind: "status_move", move, rows: [] });
  assert.equal(
    returnedLine(proposal),
    `WO-1042: Hum couldn’t save Plant Copilot’s proposal, so it’s waiting again. ${reason}`,
  );
  assert.deepEqual(moveBlock(proposal.move), {
    reason,
    wait: "Waits for approval",
  });
  assert.deepEqual(refusalOf({ error: "work_order_waiting_approval" }), {
    kind: "reload",
    toast: "This work order is waiting for approval.",
  });
  // One a person rejected can't start either, until it is approved (#1488).
  const rejected = { ...move, blocked_code: "work_order_approval_rejected" };
  assert.equal(moveBlock(rejected)?.wait, "Waits for approval");
  assert.deepEqual(refusalOf({ error: "work_order_approval_rejected" }), {
    kind: "reload",
    toast: "This work order was rejected. It can’t start until it is approved.",
  });
});

describe("a program's comment on a work order (#1473)", () => {
  const TEXT = "Same fault as last week. @Dana Reyes";
  const dana = {
    kind: "person" as const,
    id: "00000000-0000-4000-8000-0000000000da",
    label: "Dana Reyes",
    at: 25,
  };
  const row = (over: Partial<AgentProposalRow> = {}): AgentProposalRow => ({
    field: "comment",
    base: null,
    now: null,
    proposed: { value: TEXT, names: [] },
    changed_since: null,
    saved: null,
    outcome: null,
    ...over,
  });
  const fresh = view({
    kind: "comment",
    rows: [row()],
    seen: {},
    comment: {
      mentions: [dana],
      now_mentions: null,
      tells: ["Dana Reyes"],
      confirm_until: null,
    },
  });
  const change = view({
    kind: "comment_edit",
    rows: [row({ now: { value: "Same fault.", names: [] } })],
    seen: { comment: 1 },
    comment: {
      mentions: [dana],
      now_mentions: [],
      tells: ["Dana Reyes"],
      confirm_until: "2026-12-09T08:35:00.000Z",
    },
  });
  it("only reports a later decision on the same waiting comment or edit (#1525)", () => {
    const shown = { ...change, seen: { comment: 1, decision: 3 } };
    const changed = (over: Partial<AgentProposalView>) =>
      staleCommentDecision(shown, {
        error: "proposal_changed",
        proposal: { ...shown, seen: { comment: 1, decision: 5 }, ...over },
      });
    assert.ok(changed({}));
    assert.equal(changed({ seen: { comment: 2, decision: 3 } }), null);
    assert.equal(changed({ seen: { comment: 1, decision: 2 } }), null);
    assert.equal(changed({ id: "another" }), null);
    assert.equal(changed({ site_id: "elsewhere" }), null);
    assert.equal(changed({ state: "closed" }), null);
    assert.equal(staleCommentDecision(shown, { error: "no_connection" }), null);
  });

  const typing = (
    comment: string,
    mentions: ProposalPick["mentions"] = [],
  ): ProposalPick => ({
    choices: {},
    urgency: null,
    drafts: { comment },
    mentions,
  });

  it("says who it tells, from the words typed while editing", () => {
    const plain = { choices: {}, urgency: null, drafts: null };
    assert.equal(tellsText(fresh, plain), "Dana Reyes, when you confirm");
    assert.equal(
      tellsText({ ...fresh, may_decide: false }, plain),
      "Dana Reyes, once it’s confirmed",
    );
    assert.equal(tellsText(fresh, typing("Same fault as last week.")), null);
    assert.equal(tellsText(view(), plain), null);
  });

  it("sends typed words trimmed with their mentions, and nothing when they are the program's", () => {
    assert.deepEqual(confirmBody(fresh, typing(TEXT, [dana])), { seen: {} });
    assert.deepEqual(
      confirmBody(fresh, typing(`  ${TEXT}`, [{ ...dana, at: 27 }])),
      { seen: {} },
    );
    assert.deepEqual(confirmBody(fresh, typing("Ask @Dana Reyes ")), {
      seen: {},
      edits: { comment: "Ask @Dana Reyes" },
      mentions: [],
    });
    assert.deepEqual(confirmBody(fresh, typing(TEXT)), {
      seen: {},
      edits: { comment: TEXT },
      mentions: [],
    });
    assert.equal(confirmEnabled(fresh, true, typing("  ")), false);
    assert.equal(confirmEnabled(fresh, true, typing("x".repeat(4001))), false);
  });

  it("lets an edit of its own comment be confirmed or rejected, never edited", () => {
    assert.equal(mayEdit(fresh), true);
    assert.equal(mayEdit(change), false);
    assert.equal(tableKind(fresh), "create");
    assert.equal(tableKind(change), "plain");
  });

  it("says why a confirm was refused, and shows what closed", () => {
    const closed = {
      ...change,
      state: "closed" as const,
      closed_as: "comment_edit_window" as const,
    };
    const refusal = refusalOf({
      error: "comment_edit_window",
      proposal: closed,
    });
    assert.equal(refusal.kind, "replace");
    assert.match(("toast" in refusal && refusal.toast) || "", /15 minutes/);
    assert.deepEqual(refusalOf({ error: "mention_refused" }), {
      kind: "toast",
      text: "Someone this mentions can’t read the work order, so it can’t be posted.",
    });
  });

  it("gives the real reason when the edit closed before the confirm reached Hum", () => {
    const decided = { by_name: null, at: "2026-12-09T08:20:00.000Z" };
    const refusal = refusalOf({
      error: "already_decided",
      state: "closed",
      decided,
      closed_as: "comment_withdrawn",
    });
    assert.ok(refusal.kind === "decided");
    assert.deepEqual(
      blockMode(
        withDecided(change, refusal.state, decided, refusal.closed_as),
        true,
        TZ,
      ),
      {
        kind: "closed",
        line: "The comment was withdrawn, so this edit can’t be confirmed. Nothing changed.",
      },
    );
  });

  it("shows what stopped an edit confirmed in time, not that time ran out", () => {
    for (const [closed_as, says] of [
      ["comment_changed", /comment changed/],
      ["role_refused", /person who confirmed/],
      ["mention_refused", /can no longer read the work order/],
      ["not_saved", /couldn’t save/],
    ] as const) {
      const mode = blockMode(
        { ...change, state: "closed", closed_as },
        true,
        TZ,
      );
      assert.ok(mode.kind === "closed");
      assert.match(mode.line, says);
      assert.doesNotMatch(mode.line, /15 minutes/);
    }
  });

  it("asks until Hum has finished, then says why it wasn't posted", async () => {
    const decided = { by_name: "Priya Nair", at: "2026-12-09T08:14:00.000Z" };
    const outcome = (...reads: AgentProposalView[]) =>
      undoOutcome(
        {
          detail: async () => ({
            ok: true,
            value: {
              proposal: reads.shift() as AgentProposalView,
              earlier: [],
            },
          }),
        },
        fresh.id,
        async () => {},
      );
    const pending = { ...fresh, decided };
    assert.equal(
      await outcome(pending, pending, {
        ...fresh,
        returned_as: "mention_refused",
      }),
      "WO-1042: Plant Copilot’s comment wasn’t posted. Someone it mentions can’t read the work order any more, so it’s waiting again.",
    );
    assert.equal(
      await outcome(pending, {
        ...fresh,
        state: "confirmed",
        decided,
        final: true,
      }),
      null,
    );
    assert.match(
      (await outcome({
        ...change,
        state: "closed",
        closed_as: "comment_withdrawn",
        final: true,
      })) ?? "",
      /withdrawn/,
    );
  });

  it("puts who an edit tells under its label where the table is one column", () => {
    const css = readFileSync(
      new URL("../src/agent-proposals.css", import.meta.url),
      "utf8",
    );
    const [wide = "", narrow = ""] = css.split("@media (max-width: 767px)");
    const column = /\.ap-table\.is-plain \.ap-tells \{\s*grid-column: ([^;]+);/;
    assert.equal(column.exec(wide)?.[1], "2 / -1");
    assert.equal(column.exec(narrow)?.[1], "auto");
  });
});

describe("a new request from a key (#1475)", () => {
  const words = "Outfeed bearing is running hot";
  const requestView = (over: Partial<AgentProposalView> = {}) =>
    createView({
      kind: "request_create",
      rows: [
        {
          field: "description",
          base: null,
          now: null,
          proposed: { value: words, names: [] },
          changed_since: null,
          saved: null,
          outcome: null,
        },
      ],
      urgency: null,
      ...over,
    });
  const atPlace = () => {
    const { place } = createView();
    return place && { ...place, asset: null };
  };

  it("is titled by its asset's code or its place, in the list and on its page", () => {
    assert.equal(createTitle(requestView()), "New request on AST-0304");
    assert.equal(
      createTitle(requestView({ place: atPlace() })),
      "New request on Line 3",
    );
    assert.equal(requestOn(requestView()), "AST-0304 · Filler 3");
    assert.equal(requestOn(requestView({ place: atPlace() })), "Line 3");
    assert.equal(requestOn(createView()), null);
    const row: AgentProposalQueueRow = {
      id: "r1",
      kind: "request_create",
      agent: { id: BRIDGE, name: "Line Watch", kind: "integration" },
      record: null,
      place_name: "M-304",
      fields: ["description"],
      created_at: "2026-12-09T08:12:00.000Z",
    };
    assert.equal(rowTitle(row), "New request on M-304");
    assert.equal(createTitle(createView()), "Filler 3 leaking");
  });

  it("asks for no urgency and sends only the words a person changed", () => {
    assert.equal(confirmEnabled(requestView(), true, noPick), true);
    assert.deepEqual(confirmBody(requestView(), noPick), { seen: {} });
    const drafts = { description: "Bearing hot at the outfeed" };
    assert.deepEqual(confirmBody(requestView(), { ...noPick, drafts }), {
      seen: {},
      edits: drafts,
    });
  });

  it("keeps Confirm off while the words are blank or too long", () => {
    for (const description of [" ", "x".repeat(MAX_REQUEST_TEXT + 1)]) {
      assert.equal(
        confirmEnabled(requestView(), true, {
          ...noPick,
          drafts: { description },
        }),
        false,
      );
      assert.equal(
        typedProblem("description", description, "request_create"),
        "Say what’s wrong, in up to 2,000 characters.",
      );
    }
    assert.equal(typedProblem("description", " ", "create"), null);
  });

  it("offers the request it made, never an Undo", () => {
    const made = { target: "request" as const, id: "q1", code: "AST-0304" };
    assert.equal(makesRecord(requestView()), true);
    assert.equal(
      decisionToast(requestView(), { kind: "confirm", pick: noPick }, made),
      "Request sent to triage",
    );
    assert.equal(openMadeWord(made), "Open request");
    assert.equal(
      openMadeWord({ target: "asset", code: "AST-0312" }),
      "Open AST-0312",
    );
  });

  it("says why it can't be sent now, and leaves it waiting", () => {
    assert.deepEqual(refusalOf({ error: "request_paused" }), {
      kind: "toast",
      text: "Requests are paused for this asset or location, so nothing was sent. Confirm this once they are back on, or reject it.",
    });
    assert.deepEqual(refusalOf({ error: "request_place_missing" }), {
      kind: "toast",
      text: "This asset or location was removed or retired, so nothing was sent. You can reject this proposal.",
    });
  });
});
