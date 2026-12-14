import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  AgentProposalQueueRow,
  AgentProposalRow,
  AgentProposalView,
  WorkOrderAgentField,
} from "@hum/session";
import {
  agentChips,
  blockMode,
  confirmBody,
  confirmEnabled,
  decisionToast,
  draftsOf,
  earlierWord,
  editsOf,
  inboxBadge,
  keepOpen,
  latestStaleRow,
  nextAfter,
  type ProposalPick,
  priorityChange,
  priorityFor,
  proposalKey,
  provenanceLine,
  provenanceOf,
  refusalOf,
  rowTitle,
  stillHidden,
  tableKind,
  trayRows,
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
    assert.equal(latestStaleRow(stale)?.field, "scheduled_day");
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
    assert.deepEqual(priorityChange(createView(), after, "high", TZ), {
      to: 1,
      line: "Priority changed from 2 to 1: AST-0304 was rescored at 09:20. Confirm saves Priority 1.",
    });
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

  it("reloads when the role was removed, so the waits-for line shows", () => {
    assert.deepEqual(refusalOf({ error: "role_refused" }), {
      kind: "reload",
      toast: null,
    });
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

  it("has All agents, then a chip per agent with its count", () => {
    assert.deepEqual(
      agentChips(rows).map((c) => [c.name, c.count]),
      [
        ["All agents", 3],
        ["Plant Copilot", 2],
        ["ERP bridge (old)", 1],
      ],
    );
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

  it("keeps the open proposal listed when someone else decides it", () => {
    const left = rows.filter((r) => r.id !== "a");
    const ids = (open: string | null, read = left) =>
      trayRows(keepOpen(rows, read, open), null, new Set()).map((r) => r.id);
    assert.deepEqual(ids("a"), ["a", "b", "c"]);
    assert.deepEqual(ids("b"), ["b", "c"]);
    assert.deepEqual(ids(null), ["b", "c"]);
    assert.deepEqual(ids("a", rows), ["a", "b", "c"]);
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
