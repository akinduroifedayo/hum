import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AgentProposalView,
  agentWrites,
  closedLine,
  confirmedState,
  keyOffLine,
  mayConfirm,
  parseAgentProposalBody,
  parseAgentProposalError,
  parseAgentProposalView,
  parseConfirmRequest,
  parseRejectRequest,
  proposalActions,
  proposalOutcome,
  readsGrant,
  readsProposalKind,
  rolesThatConfirm,
  SessionViewError,
  waitsForLine,
  whatChanges,
} from "../src/index.ts";

// An outside agent's proposals (#572). Invented sample data only.

const SHIFT = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const ASSET = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

function view(over: Partial<AgentProposalView> = {}): AgentProposalView {
  const value = (v: string | number | null) => ({ value: v, names: [] });
  return {
    id: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
    kind: "change",
    site_id: "2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
    agent: {
      id: "3d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a",
      name: "Plant Copilot",
      acting_role: "Planner",
      acting_company: false,
      site_code: "D02",
      key_ending: "x9Q_",
      key_revoked_at: null,
    },
    record: null,
    place: null,
    rows: [
      {
        field: "scheduled_day",
        base: value("2027-01-12"),
        now: value("2027-01-12"),
        proposed: value("2027-01-13"),
        changed_since: null,
        saved: null,
        outcome: null,
      },
      {
        field: "estimated_hours",
        base: value(2),
        now: value(4),
        proposed: value(3),
        changed_since: { by_name: "Lena Okafor", at: "2027-01-11T08:40:00Z" },
        saved: null,
        outcome: null,
      },
    ],
    reason: "Bearing noise rose on the last three rounds",
    sources: [],
    cited: false,
    created_at: "2027-01-11T08:12:00Z",
    may_decide: true,
    needs: { roles: ["Planner"], site_code: "D02" },
    waits_for: { names: ["Priya Nair"], more: 0 },
    state: "waiting",
    final: false,
    decided: null,
    undo_until: null,
    reject_reason: null,
    closed_as: null,
    seen: { scheduled_day: 1, estimated_hours: 2 },
    urgency: null,
    ...over,
  };
}

describe("an outside agent's proposals (#572)", () => {
  it("needs the same actions as a person's change by hand, and only the roles with all of them confirm", () => {
    assert.deepEqual(proposalActions("create", []), ["planWorkOrders"]);
    assert.deepEqual(proposalActions("priority", ["priority"]), [
      "overridePriority",
    ]);
    assert.deepEqual(proposalActions("change", ["scheduled_day", "lead_id"]), [
      "planWorkOrders",
    ]);
    assert.deepEqual(proposalActions("change", ["title"]), ["editWorkOrders"]);
    assert.deepEqual(proposalActions("change", ["title", "scheduled_day"]), [
      "editWorkOrders",
      "planWorkOrders",
    ]);
    assert.deepEqual(rolesThatConfirm(["planWorkOrders"]), ["Planner"]);
    assert.deepEqual(rolesThatConfirm(["editWorkOrders", "planWorkOrders"]), [
      "Planner",
    ]);
    assert.deepEqual(rolesThatConfirm(["overridePriority"]), ["Planner"]);
  });

  it("names what changes with the first label capitalised and the rest in a list", () => {
    assert.equal(whatChanges(["estimated_hours"]), "Estimate");
    assert.equal(
      whatChanges(["scheduled_shift_id", "scheduled_day"]),
      "Scheduled and shift",
    );
    assert.equal(
      whatChanges(["lead_id", "scheduled_shift_id", "scheduled_day"]),
      "Scheduled, shift and lead",
    );
    assert.equal(whatChanges([]), "");
  });

  it("says who a proposal waits for, then how many more", () => {
    const needs = { roles: ["Planner" as const], site_code: "D02" };
    assert.equal(
      waitsForLine(needs, { names: [], more: 0 }),
      "Only a Planner at D02 can confirm this.",
    );
    assert.equal(
      waitsForLine(needs, { names: ["Priya Nair", "Lena Okafor"], more: 0 }),
      "Only a Planner at D02 can confirm this. It waits for Priya Nair and Lena Okafor.",
    );
    assert.equal(
      waitsForLine(needs, {
        names: ["Lena Okafor", "Omar Haddad", "Priya Nair"],
        more: 1,
      }),
      "Only a Planner at D02 can confirm this. It waits for Lena Okafor, Omar Haddad, Priya Nair and 1 other.",
    );
    assert.equal(
      waitsForLine(
        { roles: ["Planner", "Supervisor"], site_code: "D02" },
        { names: [], more: 0 },
      ),
      "Only a Planner or a Supervisor at D02 can confirm this.",
    );
  });

  it("says why a proposal closed", () => {
    assert.equal(
      closedLine("WO-1042", "cancelled"),
      "WO-1042 is Cancelled, so this can’t be confirmed. Nothing changed.",
    );
  });

  it("reads Edited when any field ended other than as proposed", () => {
    assert.equal(proposalOutcome(3, 3, undefined), "unchanged");
    assert.equal(proposalOutcome(3, 3, "proposed"), "unchanged");
    assert.equal(proposalOutcome(3, 4, undefined), "edited");
    assert.equal(proposalOutcome(3, 2, "now"), "kept_now");
    assert.equal(
      proposalOutcome(["a", "b"], ["a", "b"], undefined),
      "unchanged",
    );
    assert.equal(
      proposalOutcome(["a", "b"], ["b", "a"], undefined),
      "unchanged",
      "the same people in another order",
    );
    assert.equal(proposalOutcome(["a", "b"], ["a", "c"], undefined), "edited");
    assert.equal(confirmedState(["unchanged", "unchanged"]), "confirmed");
    assert.equal(confirmedState(["unchanged", "edited"]), "edited");
    assert.equal(confirmedState(["kept_now"]), "edited");
  });

  it("lets Confirm go only to a decider, while waiting, with every changed field chosen and a create's urgency picked", () => {
    assert.equal(
      mayConfirm(view(), {}),
      false,
      "a changed field needs a choice",
    );
    assert.equal(
      mayConfirm(view(), { choices: { estimated_hours: "now" } }),
      true,
    );
    assert.equal(mayConfirm(view(), { edits: { estimated_hours: 5 } }), true);
    const chosen = { choices: { estimated_hours: "proposed" as const } };
    assert.equal(mayConfirm(view({ may_decide: false }), chosen), false);
    assert.equal(mayConfirm(view({ state: "rejected" }), chosen), false);
    const create = view({ kind: "create", rows: [] });
    assert.equal(mayConfirm(create, {}), false);
    assert.equal(mayConfirm(create, { urgency: "high" }), true);
  });

  it("splits a proposing body into the person's body, a required reason and the sources", () => {
    assert.deepEqual(
      parseAgentProposalBody({
        reason: "  Bearing noise rose  ",
        sources: [
          { kind: "asset", id: ASSET.toUpperCase() },
          { kind: "asset", id: ASSET },
        ],
        scheduled_day: "2027-01-13",
        scheduled_shift_id: SHIFT,
      }),
      {
        rest: { scheduled_day: "2027-01-13", scheduled_shift_id: SHIFT },
        reason: "Bearing noise rose",
        sources: [{ kind: "asset", id: ASSET }],
      },
    );
    for (const reason of [undefined, null, "", "   "])
      assert.deepEqual(parseAgentProposalBody({ reason, estimated_hours: 3 }), {
        error: "reason_required",
        reason: "Every proposal must say why. Send a reason.",
      });
    assert.deepEqual(parseAgentProposalBody({ reason: "x".repeat(501) }), {
      error: "invalid",
      field: "reason",
      problem: "too_long",
    });
    for (const sources of [
      "asset",
      [{ kind: "person", id: ASSET }],
      [{ kind: "asset", id: "not-a-uuid" }],
      [{ kind: "asset", id: ASSET, title: "Filler" }],
      Array.from({ length: 21 }, () => ({ kind: "asset", id: ASSET })),
    ])
      assert.deepEqual(parseAgentProposalBody({ reason: "Why", sources }), {
        error: "bad_request",
      });
    assert.deepEqual(parseAgentProposalBody([]), { error: "bad_request" });
    assert.deepEqual(parseAgentProposalBody({ reason: 3 }), {
      error: "bad_request",
    });
  });

  it("reads a confirm body, refusing anything off-shape", () => {
    assert.deepEqual(
      parseConfirmRequest({
        seen: { estimated_hours: 2 },
        edits: { estimated_hours: 4, assignee_ids: [SHIFT] },
        choices: { scheduled_day: "now" },
        urgency: "high",
        priority: 2,
      }),
      {
        seen: { estimated_hours: 2 },
        edits: { estimated_hours: 4, assignee_ids: [SHIFT] },
        choices: { scheduled_day: "now" },
        urgency: "high",
        priority: 2,
      },
    );
    assert.deepEqual(parseConfirmRequest({ seen: {} }), { seen: {} });
    for (const body of [
      null,
      {},
      { seen: { title: -1 } },
      { seen: { title: 1.5 } },
      { seen: {}, extra: true },
      { seen: {}, edits: { status: "done" } },
      { seen: {}, edits: { title: { nested: true } } },
      { seen: {}, choices: { title: "mine" } },
      { seen: {}, urgency: "whenever" },
      { seen: {}, priority: 5 },
    ])
      assert.equal(parseConfirmRequest(body), null, JSON.stringify(body));
  });

  it("needs a reject reason, trimmed, up to 500 characters", () => {
    assert.deepEqual(parseRejectRequest({ reason: " Checked on Monday " }), {
      reason: "Checked on Monday",
    });
    assert.deepEqual(parseRejectRequest({ reason: "  " }), {
      error: "invalid",
      field: "reason",
      problem: "blank",
    });
    assert.equal(
      (parseRejectRequest({ reason: "x".repeat(501) }) as { problem: string })
        .problem,
      "too_long",
    );
    for (const body of [null, {}, { reason: 3 }, { reason: "Why", extra: 1 }])
      assert.deepEqual(parseRejectRequest(body), { error: "bad_request" });
  });

  it("takes the decision a reject was made on, and nothing that isn't a version (#1525)", () => {
    const body = { reason: "Why" };
    for (const seen_decision of [0, 7])
      assert.deepEqual(parseRejectRequest({ ...body, seen_decision }), {
        ...body,
        seen_decision,
      });
    for (const seen_decision of [null, "0", -1, 1.5, {}])
      assert.deepEqual(parseRejectRequest({ ...body, seen_decision }), {
        error: "bad_request",
      });
  });

  it("reads a refusal by the work order's own rules", () => {
    for (const error of ["work_order_lead_twice", "work_order_locked"])
      assert.deepEqual(parseAgentProposalError({ error }), { error });
    assert.equal(parseAgentProposalError({ error: "no_such_code" }), null);
  });
});

describe("a proposal from an agent whose person's access ended (#1008)", () => {
  const keyOff = {
    person_name: "Lena Okafor",
    ended_at: "2027-01-12T09:00:00Z",
    many_keys: false,
  };

  it("reads key_off, null, and nothing from a server before #1008", () => {
    const sent = (agent: object) =>
      parseAgentProposalView(
        JSON.parse(
          JSON.stringify({ ...view(), agent: { ...view().agent, ...agent } }),
        ),
      ).agent;
    assert.deepEqual(sent({ key_off: keyOff }).key_off, keyOff);
    assert.equal(sent({ key_off: null }).key_off, null);
    assert.equal(sent({}).key_off, undefined);
    assert.throws(
      () => sent({ key_off: { ...keyOff, many_keys: "no" } }),
      SessionViewError,
    );
  });

  it("says the key or keys are off, and waits for a decider", () => {
    assert.equal(
      keyOffLine("Plant Copilot", keyOff, "12 Jan", true),
      "Plant Copilot’s key is off because Lena Okafor’s access ended 12 Jan. This proposal came before, so it waits for you.",
    );
    assert.equal(
      keyOffLine(
        "Plant Copilot",
        { ...keyOff, many_keys: true },
        "12 Jan",
        false,
      ),
      "Plant Copilot’s keys are off because Lena Okafor’s access ended 12 Jan. This proposal came before.",
    );
  });
});

describe("a program's comment on a work order (#1473)", () => {
  const value = (v: string) => ({ value: v, names: [] });
  const dana = {
    kind: "person",
    id: "4e5f6a7b-8c9d-4e0f-8a1b-2c3d4e5f6a7b",
    label: "Dana Reyes",
    at: 4,
  } as const;
  const comment = view({
    kind: "comment_edit",
    rows: [
      {
        field: "comment",
        base: value("Ask someone"),
        now: value("Ask someone"),
        proposed: value("Ask @Dana Reyes"),
        changed_since: null,
        saved: null,
        outcome: null,
      },
    ],
    seen: { comment: 1 },
    comment: {
      mentions: [dana],
      now_mentions: [],
      tells: ["Dana Reyes"],
      confirm_until: "2027-01-11T08:35:00.000Z",
    },
  });

  it("reads one back whole, and refuses one with its comment part broken", () => {
    const sent = JSON.parse(JSON.stringify(comment));
    const read = parseAgentProposalView(sent);
    assert.deepEqual([read.kind, read.rows], [comment.kind, comment.rows]);
    assert.deepEqual(read.comment, comment.comment);
    assert.ok(!("undo_remaining_ms" in read));
    for (const ms of [0, 11000]) {
      const parsed = parseAgentProposalView({ ...sent, undo_remaining_ms: ms });
      assert.equal(parsed.undo_remaining_ms, ms);
    }
    for (const invalid of [-1, 0.1, "500", null])
      assert.throws(() =>
        parseAgentProposalView({ ...sent, undo_remaining_ms: invalid }),
      );
    // A server from before #1525 sends no decision_version.
    assert.ok(read.comment && !("decision_version" in read.comment));
    const versioned = (decision_version: unknown) =>
      parseAgentProposalView({
        ...sent,
        comment: { ...sent.comment, decision_version },
      }).comment?.decision_version;
    assert.equal(versioned(0), 0);
    assert.throws(() => versioned("0"), SessionViewError);
    assert.throws(
      () =>
        parseAgentProposalView({
          ...sent,
          comment: { ...sent.comment, tells: "Dana" },
        }),
      SessionViewError,
    );
  });

  it("is a kind of its own, that an older client has to say it reads", () => {
    assert.ok(
      agentWrites.includes("comment") && agentWrites.includes("comment_edit"),
    );
    assert.equal(readsProposalKind(["meter_reading"], "comment"), false);
    assert.equal(readsGrant(["meter_reading"], "commentOnWorkOrders"), false);
    assert.equal(
      readsGrant(["comment", "comment_edit"], "commentOnWorkOrders"),
      true,
    );
    assert.equal(readsGrant([], "planWorkOrders"), true);
  });

  it("needs only a role that may comment, and says what it is in the queue", () => {
    assert.deepEqual(proposalActions("comment", ["comment"]), [
      "commentOnRecords",
    ]);
    assert.equal(
      rolesThatConfirm(proposalActions("comment", ["comment"])).includes(
        "Viewer",
      ),
      false,
    );
    assert.equal(whatChanges(["comment"], "comment"), "New comment");
    assert.equal(whatChanges(["comment"], "comment_edit"), "Edit a comment");
  });

  it("takes the mentions with a confirmer's words, never without", () => {
    const read = parseConfirmRequest({
      seen: {},
      edits: { comment: "Ask @Dana Reyes" },
      mentions: [dana],
    });
    assert.deepEqual(read, {
      seen: {},
      edits: { comment: "Ask @Dana Reyes" },
      mentions: [dana],
    });
  });

  it("reads what stopped an edit confirmed in time, and says that (#1473)", () => {
    for (const [closed_as, line] of [
      [
        "comment_changed",
        "The comment changed before this edit was saved, so this can’t be confirmed. Nothing changed.",
      ],
      [
        "role_refused",
        "The person who confirmed this edit can’t save it any more, so it closed. Nothing changed.",
      ],
      [
        "mention_refused",
        "Someone this edit mentions can no longer read the work order, so it closed. Nothing changed.",
      ],
      [
        "not_saved",
        "Hum couldn’t save this edit, so it closed. Nothing changed.",
      ],
    ] as const) {
      const read = parseAgentProposalView({
        ...comment,
        state: "closed",
        closed_as,
      });
      assert.equal(read.closed_as, closed_as);
      assert.equal(closedLine("WO-1042", closed_as), line);
      const late = parseAgentProposalError({
        error: "already_decided",
        state: "closed",
        decided: { by_name: null, at: "2026-12-09T08:20:00.000Z" },
        closed_as,
      });
      assert.ok(late?.error === "already_decided");
      assert.equal(late.closed_as, closed_as);
    }
  });
});
