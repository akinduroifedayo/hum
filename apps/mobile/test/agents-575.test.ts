import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type AgentProposalQueueRow,
  agentMarksOf,
  parseAgentOwnProposals,
  parseAgentProposalDecision,
  parseAgentProposalQueue,
  parseAgentProposalView,
  parseAssetDetail,
  parseLocationRow,
  siteRequestOf,
} from "@hum/session";
import { agentProposalsApi } from "../src/agent-proposals/api.ts";
import {
  approvedToast,
  blockFooter,
  blockHeader,
  changedEdits,
  confirmBody,
  confirmedToast,
  confirmLabel,
  decisionOutcome,
  editControl,
  editStart,
  editsOf,
  emptyQueue,
  mergeNote,
  needsUrgency,
  newRecordTitle,
  proposalsWaiting,
  provenanceByField,
  type QueueState,
  queueRowView,
  rowViews,
  waitingRequestIds,
} from "../src/agent-proposals/model.ts";

// #575: outside agents' asset, location and triage proposals on the phone.
// Cached answers from before #575 still open; the new kinds show on their
// asset, location or request, and their creates in the preview.

const TZ = "UTC";
const NOW = Date.parse("2026-12-14T09:00:00Z");
const ID = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e50";
const LOC = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e51";

const agent = {
  id: "ag-1",
  name: "Plant Copilot",
  acting_role: "Planner",
  acting_company: false,
  site_code: "D02",
  key_ending: "",
  key_revoked_at: null,
};

/** A proposal view as Hum answered it before #575: no target, no request decision. */
function olderView(over: Record<string, unknown> = {}) {
  return JSON.parse(
    JSON.stringify({
      id: "p-1",
      kind: "change",
      site_id: "s-d02",
      agent,
      record: {
        id: "wo-1",
        code: "WO-1042",
        title: "Filler 2 seal leak",
        status: "scheduled",
      },
      place: null,
      rows: [],
      reason: "The seal kit arrives Thursday morning.",
      sources: [],
      cited: false,
      created_at: "2026-12-04T08:12:00Z",
      may_decide: true,
      needs: { roles: ["Planner"], site_code: "D02" },
      waits_for: { names: [], more: 0 },
      state: "waiting",
      final: false,
      decided: null,
      undo_until: null,
      reject_reason: null,
      closed_as: null,
      seen: {},
      ...over,
    }),
  );
}

function queueRow(
  over: Partial<AgentProposalQueueRow> = {},
): AgentProposalQueueRow {
  return {
    id: "p-1",
    kind: "change",
    record: { id: "wo-1", code: "WO-1042", title: "Filler 2 seal leak" },
    place_name: null,
    fields: ["scheduled_day"],
    agent: { id: "ag-1", name: "Plant Copilot" },
    created_at: "2026-12-14T08:00:00Z",
    ...over,
  };
}

describe("answers from before #575 still open (#575)", () => {
  it("opens a proposal with no record target or request decision as a work order's", () => {
    const parsed = parseAgentProposalView(olderView());
    assert.equal(parsed.record?.target ?? "work_order", "work_order");
    assert.equal(parsed.request_decision ?? null, null);
    assert.equal(parsed.closed_as, null);
    assert.equal(blockHeader(parsed, TZ).agent, "Plant Copilot");
  });

  it("reads an agent's own proposal with no target or record from its work order", () => {
    const mine = parseAgentOwnProposals({
      proposals: [
        {
          id: "p-1",
          kind: "change",
          site_id: "s-d02",
          work_order_id: "wo-1",
          work_order_code: "WO-1042",
          state: "waiting",
          created_at: "2026-12-04T08:12:00Z",
          reason: "The seal kit arrives Thursday morning.",
          sources: [],
          fields: [],
          urgency: null,
          decided: null,
          reject_reason: null,
          closed_reason: null,
        },
        {
          id: "p-2",
          kind: "create",
          site_id: "s-d02",
          work_order_id: null,
          work_order_code: null,
          state: "waiting",
          created_at: "2026-12-04T08:12:00Z",
          reason: "Capper 3 drifts out of torque.",
          sources: [],
          fields: [],
          urgency: null,
          decided: null,
          reject_reason: null,
          closed_reason: null,
        },
      ],
      next: null,
    });
    assert.equal(mine.proposals[0]?.target, "work_order");
    assert.deepEqual(mine.proposals[0]?.record, {
      id: "wo-1",
      code: "WO-1042",
    });
    assert.equal(mine.proposals[1]?.target, "work_order");
    assert.equal(mine.proposals[1]?.record, null);
  });

  it("reads a decision with no record, and a queue row of before", () => {
    const decision = parseAgentProposalDecision({
      proposal: olderView({ state: "confirmed" }),
      work_order: { id: "wo-1", code: "WO-1042" },
    });
    assert.equal(decision.record, undefined);
    assert.deepEqual(decision.work_order, { id: "wo-1", code: "WO-1042" });
    const queue = parseAgentProposalQueue({ proposals: [queueRow()] });
    const first = queue.proposals[0];
    assert.ok(first);
    assert.equal(queueRowView(first, NOW).target.kind, "work_order");
  });

  it("opens an asset page and a location with no agent marks", () => {
    const page = parseAssetDetail({
      id: "a",
      site_id: "s",
      location_id: "l",
      parent_id: null,
      name: "Filler F-12",
      code: "AST-0300",
      state: "in_service",
      asset_type_id: null,
      version: 1,
      criticality: null,
      make: null,
      model: null,
      serial_number: null,
      installed_on: null,
      field_values: {},
      created_at: "2026-01-01T00:00:00.000Z",
      created_by: "Dana Reyes",
      updated_at: "2026-01-01T00:00:00.000Z",
      may_edit: true,
      may_move: false,
      may_retire: false,
      may_score: false,
    });
    assert.equal("agent_fields" in page, false);
    assert.equal("agent_grant_fields" in page, false);
    const location = parseLocationRow({
      id: "l",
      site_id: "s",
      parent_id: null,
      name: "Bay 2",
      code: "BAY-2",
      version: 1,
      updated_at: "2026-01-01T00:00:00.000Z",
    });
    assert.equal("agent_fields" in location, false);
    assert.deepEqual(agentMarksOf({}), {});
    assert.equal(agentMarksOf({ agent_fields: "x" }), null);
  });

  it("reads a cached request row with no agent decision", () => {
    const row = siteRequestOf({
      id: ID,
      location_id: LOC,
      description: "Leak under the filler bowl",
      state: "rejected",
      decided_at: "2026-12-03T07:44:00Z",
      decided_by: "p1",
      decided_by_name: "Lena Okafor",
      created_at: "2026-12-03T07:30:00Z",
    });
    assert.ok(row);
    assert.equal("agent_decision" in row, false);
    const marked = siteRequestOf({
      id: ID,
      location_id: LOC,
      description: "Leak under the filler bowl",
      state: "approved",
      created_at: "2026-12-03T07:30:00Z",
      agent_decision: {
        agent_id: ID,
        agent_name: "Plant Copilot",
        proposal_id: null,
        confirmed_by_name: null,
      },
    });
    assert.equal(marked?.agent_decision?.agent_name, "Plant Copilot");
  });

  it("reads the agent waiting on a Sent request, and drops one off-shape", () => {
    const sent = {
      id: ID,
      location_id: LOC,
      description: "Leak under the filler bowl",
      state: "sent",
      created_at: "2026-12-03T07:30:00Z",
    };
    const waiting = {
      proposal_id: ID,
      agent_id: LOC,
      agent_name: "Plant Copilot",
      decision: "merge",
    };
    assert.equal("agent_waiting" in (siteRequestOf(sent) ?? {}), false);
    assert.deepEqual(
      siteRequestOf({ ...sent, agent_waiting: waiting })?.agent_waiting,
      waiting,
    );
    for (const off of [
      { ...waiting, decision: "close" },
      { ...waiting, agent_name: 7 },
      { ...waiting, proposal_id: undefined },
      "Plant Copilot",
    ]) {
      const row = siteRequestOf({ ...sent, agent_waiting: off });
      assert.ok(row, JSON.stringify(off));
      assert.equal("agent_waiting" in row, false, JSON.stringify(off));
    }
  });
});

describe("the new proposal kinds on a phone (#575)", () => {
  it("opens an asset, location or triage proposal on its record", () => {
    for (const [kind, target] of [
      ["asset_change", "asset"],
      ["location_change", "location"],
      ["triage", "request"],
    ] as const)
      assert.deepEqual(
        queueRowView(
          queueRow({
            kind,
            record: { id: "r-1", code: "AST-0300", title: "Filler F-12" },
          }),
          NOW,
        ).target,
        {
          kind: "record",
          target,
          proposalId: "p-1",
          recordId: "r-1",
          code: "AST-0300",
        },
        kind,
      );
    assert.equal(
      queueRowView(queueRow({ kind: "asset_create", record: null }), NOW).target
        .kind,
      "create",
    );
  });

  it("edits a new asset's name with its make, model and serial number left blank", () => {
    const row = (field: string, value: string | null) => ({
      field,
      now: null,
      proposed: { value, names: [] },
      saved: null,
      outcome: null,
      changed_since: null,
    });
    const view = parseAgentProposalView(
      olderView({
        kind: "asset_create",
        record: null,
        rows: [
          row("name", "Labeller L-4"),
          row("make", "Krones"),
          row("model", null),
          row("serial_number", null),
        ],
      }),
    );
    const start = Object.fromEntries(
      view.rows.map((r) => {
        const control = editControl(r.field);
        assert.ok(control);
        return [r.field, editStart(control, r)];
      }),
    );
    const named = editsOf(view, { ...start, name: "Labeller L-5", make: "" });
    assert.ok(named);
    assert.deepEqual(changedEdits(view, named), {
      name: "Labeller L-5",
      make: null,
    });
    assert.equal(editsOf(view, { ...start, name: " " }), null);
  });

  it("titles a create's queue row by what it makes", () => {
    const title = (kind: AgentProposalQueueRow["kind"], place: string) =>
      queueRowView(queueRow({ kind, record: null, place_name: place }), NOW)
        .title;
    assert.equal(title("asset_create", "Line 3"), "New asset · Line 3");
    assert.equal(
      title("location_create", "Building 2"),
      "New location · Building 2",
    );
    assert.equal(newRecordTitle("create", "Line 3"), "New work order · Line 3");
  });

  it("shows an asset change's extra fields as label, value and unit", () => {
    const view = parseAgentProposalView(
      olderView({
        kind: "asset_change",
        record: {
          id: "as-1",
          code: "AST-0300",
          title: "Filler F-12",
          status: "in_service",
          target: "asset",
        },
        rows: [
          {
            field: "field_values",
            base: { value: { f1: 40 }, names: [], parts: [] },
            now: {
              value: { f1: 40 },
              names: [],
              parts: [{ label: "Flow rate", unit: "m³/h", value: "40" }],
            },
            proposed: {
              value: { f1: 45 },
              names: [],
              parts: [{ label: "Flow rate", unit: "m³/h", value: "45" }],
            },
            changed_since: null,
            saved: null,
            outcome: null,
          },
        ],
      }),
    );
    const [shown] = rowViews(view);
    assert.equal(shown?.now, "Flow rate 40 m³/h");
    assert.equal(shown?.proposed, "Flow rate 45 m³/h");
    assert.equal(blockHeader(view, TZ).agent, "Plant Copilot");
  });

  it("closes a triage proposal a person decided by hand", () => {
    const view = parseAgentProposalView(
      olderView({
        kind: "triage",
        record: {
          id: ID,
          code: "BAY-2",
          title: "Leak under the filler bowl",
          status: "approved",
          target: "request",
        },
        closed_as: "request_decided",
        request_decision: {
          state: "approved",
          by_name: "Lena Okafor",
          at: "2026-12-14T08:30:00Z",
        },
      }),
    );
    assert.equal(view.request_decision?.by_name, "Lena Okafor");
    const footer = blockFooter(view, {
      online: true,
      offlineSince: null,
      timeZone: TZ,
      now: NOW,
    });
    assert.equal(footer.kind, "closed");
  });
});

/** A triage proposal on the M-304 request, as Hum answers it. */
function triageView(
  decision: "approve" | "merge" | "reject",
  over: Record<string, unknown> = {},
) {
  const row = (field: string, value: unknown, names: string[] = []) => ({
    field,
    base: null,
    now: null,
    proposed: { value, names },
    changed_since: null,
    saved: null,
    outcome: null,
  });
  const rows = [row("decision", decision)];
  if (decision === "approve")
    rows.push(
      row("title", "Replace the filler bowl seal"),
      row("work_type", "corrective"),
    );
  if (decision === "merge") rows.push(row("merge_into", "wo-42", ["WO-1042"]));
  if (decision === "reject")
    rows.push(row("requester_reason", "Already fixed on the night shift."));
  return parseAgentProposalView(
    olderView({
      kind: "triage",
      record: {
        id: ID,
        code: "M-304",
        title: "Leak under the filler bowl",
        status: "sent",
        target: "request",
      },
      rows,
      urgency:
        decision === "approve"
          ? {
              suggested: "high",
              options: [
                {
                  urgency: "high",
                  priority: 1,
                  finish_by: "2026-12-15T09:00:00Z",
                },
                {
                  urgency: "low",
                  priority: 4,
                  finish_by: "2026-12-28T09:00:00Z",
                },
              ],
              rescored: null,
            }
          : null,
      ...over,
    }),
  );
}

describe("a triage proposal on a request (#575)", () => {
  it("reads the decision in words, the title as the agent's words, and no merge row", () => {
    const approve = rowViews(triageView("approve"));
    assert.deepEqual(
      approve.map((r) => [r.label, r.proposed]),
      [
        ["Decision", "Approve into a work order"],
        ["Title", "Replace the filler bowl seal"],
        ["Work type", "Corrective"],
      ],
    );
    assert.equal(approve[1]?.words, "Plant Copilot’s words");
    assert.equal(approve[0]?.words, null);
    const merge = rowViews(triageView("merge"));
    assert.deepEqual(
      merge.map((r) => r.proposed),
      ["Merge into WO-1042"],
    );
    const reject = rowViews(triageView("reject"));
    assert.deepEqual(
      reject.map((r) => [r.label, r.proposed]),
      [
        ["Decision", "Reject"],
        ["Reason the requester sees", "Already fixed on the night shift."],
      ],
    );
  });

  it("asks urgency only for an approve, with nothing picked", () => {
    const approve = triageView("approve");
    assert.equal(needsUrgency(approve), true);
    assert.equal(confirmLabel(approve), "Confirm with my choices");
    assert.equal(needsUrgency(triageView("merge")), false);
    assert.equal(confirmLabel(triageView("merge")), "Confirm");
    const body = confirmBody(approve, {
      choices: {},
      edits: {},
      urgency: "high",
    });
    assert.equal(body.urgency, "high");
    assert.equal(body.priority, 1);
  });

  it("edits the title and reason, never the decision or the merge target", () => {
    assert.equal(editControl("decision"), null);
    assert.equal(editControl("merge_into"), null);
    assert.equal(editControl("requester_reason"), "multiline");
    assert.equal(editControl("title"), "text");
    assert.deepEqual(
      editsOf(triageView("approve"), {
        decision: "merge",
        title: "Reseal the filler bowl",
      }),
      { title: "Reseal the filler bowl" },
    );
    assert.equal(
      editsOf(triageView("reject"), { requester_reason: " " }),
      null,
    );
  });

  it("toasts an approve with its work order and priority, a merge as one change", () => {
    const pick = { choices: {}, edits: {}, urgency: "high" as const };
    assert.equal(
      approvedToast(triageView("approve"), pick, "WO-1064"),
      "Approved. WO-1064 made from the M-304 request, Priority 1.",
    );
    assert.equal(
      confirmedToast(triageView("merge"), { ...pick, urgency: null }),
      confirmedToast(triageView("reject"), { ...pick, urgency: null }),
    );
  });

  it("notes a merge target's priority when the phone holds it", () => {
    const merge = triageView("merge");
    assert.equal(
      mergeNote(merge, (id) => (id === "wo-42" ? 3 : null)),
      "WO-1042 keeps Priority 3. Merging doesn’t change its priority or schedule.",
    );
    assert.equal(
      mergeNote(merge, () => null),
      null,
    );
    assert.equal(
      mergeNote(triageView("approve"), () => 3),
      null,
    );
  });

  it("says who decided the request by hand, with no buttons", () => {
    const view = triageView("approve", {
      closed_as: "request_decided",
      request_decision: {
        state: "approved",
        by_name: "Lena Okafor",
        at: "2026-12-14T09:14:00Z",
      },
    });
    const footer = blockFooter(view, {
      online: true,
      offlineSince: null,
      timeZone: TZ,
      now: NOW,
    });
    assert.deepEqual(footer, {
      kind: "closed",
      line: "Lena Okafor approved this request at 09:14. Plant Copilot’s proposal is closed.",
    });
  });

  it("marks the requests with a triage proposal waiting, not one decided here", () => {
    const state = {
      rows: [
        queueRow({
          id: "p-1",
          kind: "triage",
          record: { id: "rq-1", code: "M-304", title: "Leak" },
        }),
        queueRow({
          id: "p-2",
          kind: "triage",
          record: { id: "rq-2", code: "M-305", title: "Noise" },
        }),
        queueRow({ id: "p-3" }),
      ],
      hidden: false,
      loading: false,
      loadingSince: null,
      failed: false,
      failures: 0,
      loadedAt: NOW,
      held: { "p-2": NOW + 10_000 },
    } as QueueState;
    assert.deepEqual([...waitingRequestIds(state)], ["rq-1"]);
  });
});

describe("a decision on an asset, location or request (#575)", () => {
  it("opens the record a confirmed create made, a work order as before", () => {
    const made = decisionOutcome({
      kind: "ok",
      value: {
        proposal: olderView({ state: "confirmed" }),
        record: { target: "asset", id: "as-9", code: "AST-0312" },
      },
    });
    assert.equal(made.kind, "done");
    assert.deepEqual(made.kind === "done" && made.created, {
      target: "asset",
      id: "as-9",
      code: "AST-0312",
    });
  });

  it("closes a proposal whose asset retired or request was decided", () => {
    const retired = decisionOutcome({
      kind: "refused",
      error: {
        error: "asset_retired",
        proposal: parseAgentProposalView(
          olderView({
            kind: "asset_change",
            record: {
              id: "as-1",
              code: "AST-0304",
              title: "Capper 3",
              status: "retired",
              target: "asset",
            },
            closed_as: "retired",
            state: "closed",
          }),
        ),
      },
    });
    assert.equal(retired.kind, "closed");
    const decided = decisionOutcome(
      {
        kind: "refused",
        error: {
          error: "request_decided",
          proposal: triageView("approve", {
            closed_as: "request_decided",
            state: "closed",
            request_decision: {
              state: "rejected",
              by_name: "Lena Okafor",
              at: "2026-12-14T09:14:00Z",
            },
          }),
        },
      },
      TZ,
    );
    assert.equal(decided.kind, "closed");
    assert.match(decided.kind === "closed" ? decided.line : "", /Lena Okafor/);
    assert.equal(
      decisionOutcome({ kind: "refused", error: { error: "request_decided" } })
        .kind,
      "reload",
    );
  });

  it("keys an asset's agent-set fields by field, once each", () => {
    const field = {
      field: "make",
      proposal_id: "p-1",
      agent_name: "Plant Copilot",
      by_name: "Priya Nair",
      edited: false,
      proposed: null,
    };
    const lines = provenanceByField([field, { ...field }] as never);
    assert.deepEqual(Object.keys(lines), ["make"]);
    assert.equal(lines.make?.length, 1);
  });
});

describe("a reader who can confirm none (#575)", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

  it("sees the blocks on records, whose queue Hum refuses", () => {
    assert.match(
      source("SignedIn.tsx"),
      /proposals: proposalsShown\s*\? \{ queue: agentProposals, phone: phoneProposals \}/,
    );
    const view = parseAgentProposalView(
      olderView({
        kind: "asset_change",
        record: {
          id: "as-1",
          code: "AST-0300",
          title: "Filler F-12",
          status: "in_service",
          target: "asset",
        },
        may_decide: false,
        waits_for: { names: ["Priya Nair"], more: 0 },
      }),
    );
    const footer = blockFooter(view, {
      online: true,
      offlineSince: null,
      timeZone: TZ,
      now: NOW,
    });
    assert.notEqual(footer.kind, "buttons");
    assert.match(JSON.stringify(footer), /waits for Priya Nair/);
  });

  it("gets no Agent proposals list, count or preview", () => {
    const hidden = { ...emptyQueue, rows: [queueRow()], hidden: true };
    assert.equal(proposalsWaiting(hidden), null);
    assert.equal(waitingRequestIds(hidden).size, 0);
    assert.match(
      source("inbox/InboxTab.tsx"),
      /if \(!proposals \|\| proposals\.queue\.state\.hidden\) return null;/,
    );
    assert.match(
      source("shell/PhoneShell.tsx"),
      /inbox\.proposals\?\.queue\.state\.hidden === false &&/,
    );
  });
});

describe("the record proposals api (#575)", () => {
  function recorder(answers: Record<string, unknown>) {
    const asked: string[] = [];
    const fetcher = async (input: unknown) => {
      const url = String(input);
      asked.push(url);
      const path = new URL(url).pathname;
      return new Response(JSON.stringify(answers[path] ?? {}), {
        status: path in answers ? 200 : 404,
        headers: { "content-type": "application/json" },
      });
    };
    return { asked, fetcher };
  }

  it("reads a record's waiting proposals from its own path", async () => {
    const { asked, fetcher } = recorder({
      "/api/requests/rq-1/agent-proposals": { proposals: [] },
      "/api/assets/as-1/agent-proposals": { proposals: [] },
      "/api/locations/l-1/agent-proposals": { proposals: [] },
    });
    const api = agentProposalsApi("https://hum.test", "t-1", {
      fetch: fetcher,
    });
    assert.equal((await api.onRecord("request", "rq-1")).kind, "ok");
    assert.equal((await api.onRecord("asset", "as-1")).kind, "ok");
    assert.equal((await api.onRecord("location", "l-1")).kind, "ok");
    assert.deepEqual(
      asked.map((u) => new URL(u).pathname),
      [
        "/api/requests/rq-1/agent-proposals",
        "/api/assets/as-1/agent-proposals",
        "/api/locations/l-1/agent-proposals",
      ],
    );
  });

  it("finds a location's marks in its site's list", async () => {
    const written = {
      field: "name",
      agent_id: "ag-1",
      agent_name: "Plant Copilot",
      at: "2026-12-14T08:12:00Z",
    };
    const row = (id: string, more = {}) => ({
      id,
      site_id: "s-d02",
      parent_id: null,
      name: "Bay 2",
      code: "BAY-2",
      version: 1,
      updated_at: "2026-01-01T00:00:00.000Z",
      ...more,
    });
    const { fetcher } = recorder({
      "/api/sites/s-d02/locations": {
        locations: [row("l-1"), row("l-2", { agent_grant_fields: [written] })],
        may_edit: true,
      },
    });
    const api = agentProposalsApi("https://hum.test", "t-1", {
      fetch: fetcher,
    });
    assert.deepEqual(await api.recordMarks("location", "l-2", "s-d02"), {
      kind: "ok",
      value: { confirmed: [], granted: [written] },
    });
  });
});
