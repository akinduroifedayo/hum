import assert from "node:assert/strict";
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
import {
  blockFooter,
  blockHeader,
  queueRowView,
  rowViews,
} from "../src/agent-proposals/model.ts";

// #575: outside agents' asset, location and triage proposals. The phone has
// no screens of its own for them yet; its cached answers from before #575
// still open, and the new kinds open in the generic preview without crashing.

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
  it("opens an asset, location or triage proposal in the preview, not a work order", () => {
    for (const kind of ["asset_change", "location_change", "triage"] as const)
      assert.deepEqual(
        queueRowView(
          queueRow({
            kind,
            record: { id: "r-1", code: "AST-0300", title: "Filler F-12" },
          }),
          NOW,
        ).target,
        { kind: "create", proposalId: "p-1" },
        kind,
      );
    assert.equal(
      queueRowView(queueRow({ kind: "asset_create", record: null }), NOW).target
        .kind,
      "create",
    );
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
