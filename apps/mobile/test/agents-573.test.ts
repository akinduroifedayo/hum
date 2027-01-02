import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type AgentActivityItem,
  type AgentDetail,
  type AgentProposalView,
  type AgentRow,
  auditUnderGrant,
  parseAgentDetail,
  parseAgentProposalView,
  parsePeopleAndAgentsView,
  type WorkOrder,
  type WorkOrderGrantField,
} from "@hum/session";
import { agentProposalsApi } from "../src/agent-proposals/api.ts";
import {
  blockHeader,
  grantLine,
  provenanceByFact,
} from "../src/agent-proposals/model.ts";
import { agentsApi } from "../src/agents/api.ts";
import * as copy from "../src/agents/copy.ts";
import {
  agentOutcome,
  lastActivity,
  mayOpenAgentTrail,
  onlyAdminLine,
  readOnlyRow,
  rowMeta,
} from "../src/agents/model.ts";
import { parseAuditEntry } from "../src/audit/types.ts";

// #573 on phones: the Read-only switch, Last activity, the People row's
// trailing meta, the proposal block's paused note, `Written by … under
// grant` on a work order and `Under grant: …` in the audit trail. Grants,
// Add agent and Issue new key stay on the web.

const SERVER = "https://hum.example";
const TZ = "UTC";
const NOW = new Date("2026-12-04T15:00:00Z");
const D02 = { id: "s-d02", code: "D02", name: "Riverside Plant" };
const FW1 = { id: "s-fw1", code: "FW1", name: "Eastgate Works" };

function row(over: Partial<AgentRow> = {}): AgentRow {
  return {
    id: "a-1",
    name: "Plant Copilot",
    acts_for: null,
    company_role: null,
    roles: ["Planner"],
    key_endings: ["7Q2m"],
    may_act: true,
    read_only: false,
    grant_count: 2,
    ...over,
  };
}

function item(over: Partial<AgentActivityItem> = {}): AgentActivityItem {
  return {
    kind: "proposed",
    id: "p-1",
    work_order_id: "wo-1",
    code: "WO-1042",
    fields: ["scheduled_day", "scheduled_shift_id", "estimated_hours"],
    at: "2026-12-04T08:12:00Z",
    outcome: null,
    ...over,
  };
}

/** What a server from before #573 sends: no read-only, grants or activity. */
function olderDetail(over: Partial<AgentDetail> = {}): AgentDetail {
  return {
    id: "a-1",
    name: "Plant Copilot",
    acts_for: null,
    added_by: "Priya Natarajan",
    added_at: "2026-12-02T10:00:00Z",
    company_role: null,
    sites: [{ ...D02, roles: ["Planner"], may_edit: true }],
    keys: [
      {
        id: "k-1",
        last_four: "7Q2m",
        issued_at: "2026-12-02T10:00:00Z",
        issued_by_name: "Priya Natarajan",
        last_used_at: "2026-12-04T09:12:00Z",
      },
    ],
    revoked: null,
    may_act: true,
    may_edit_company_role: true,
    addable_sites: [],
    sign_in_sites: [D02.id],
    admins: { sites: [D02], hidden_sites: 0, company: false, yours: [D02] },
    ...over,
  };
}

function detail(over: Partial<AgentDetail> = {}): AgentDetail {
  return olderDetail({
    read_only: null,
    grants: [],
    activity: {
      last_change: item(),
      recent: [
        item({
          kind: "wrote",
          id: "e-9",
          work_order_id: "wo-2",
          code: "WO-1051",
          fields: ["scheduled_day"],
          at: "2026-12-04T09:12:00Z",
        }),
        item({
          outcome: { state: "confirmed", by_name: "Priya Nair" },
        }),
      ],
    },
    ...over,
  });
}

const READ_ONLY = { at: "2026-12-04T09:05:00Z", by_name: "Priya Natarajan" };

describe("the Read-only switch (#573)", () => {
  it("is a switch for an Admin who may act, disabled offline", () => {
    assert.deepEqual(readOnlyRow(detail(), true), {
      on: false,
      control: "switch",
      disabled: false,
    });
    assert.deepEqual(readOnlyRow(detail({ read_only: READ_ONLY }), false), {
      on: true,
      control: "switch",
      disabled: true,
    });
  });

  it("is text for an Admin who may not act, never a disabled switch", () => {
    assert.equal(
      readOnlyRow(detail({ may_act: false, read_only: READ_ONLY }), true)
        ?.control,
      "text",
    );
  });

  it("names the key and read-only in the line for an Admin who may not act", () => {
    assert.equal(
      onlyAdminLine(
        detail({
          may_act: false,
          admins: {
            sites: [D02, FW1],
            hidden_sites: 0,
            company: false,
            yours: [D02],
          },
        }),
      ),
      "Only an Admin at D02 and FW1 can change Plant Copilot’s key and read-only. You’re Admin at D02.",
    );
    assert.equal(
      onlyAdminLine(
        detail({
          may_act: false,
          admins: { sites: [], hidden_sites: 0, company: true, yours: [] },
        }),
      ),
      "Only a company-level Admin can change Plant Copilot’s key and read-only.",
    );
  });

  it("switches on its own route, and a refusal reads as the people screens do", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const answer = (status: number, body: unknown) => ({
      fetch: async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      },
    });
    const after = detail({ read_only: READ_ONLY });
    assert.deepEqual(
      await agentsApi(SERVER, "t-1", answer(200, { agent: after })).readOnly(
        "a-1",
        true,
      ),
      { kind: "ok", value: { agent: after } },
    );
    assert.equal(calls[0]?.url, `${SERVER}/api/agents/a-1/read-only`);
    assert.equal(calls[0]?.init.method, "PUT");
    assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), { on: true });
    const refused = await agentsApi(
      SERVER,
      "t-1",
      answer(403, { error: "not_allowed" }),
    ).readOnly("a-1", false);
    assert.equal(agentOutcome(refused).kind, "refused");
    const gone = await agentsApi(
      SERVER,
      "t-1",
      answer(404, { error: "not_found" }),
    ).readOnly("a-1", false);
    assert.equal(agentOutcome(gone).kind, "stale");
  });
});

describe("Last activity (#573)", () => {
  it("reads the last change, each key's last use and the recent entries", () => {
    assert.deepEqual(lastActivity(detail(), TZ, NOW), {
      lastChange: {
        title: "Last change",
        line: "Proposed a change to WO-1042 · 08:12",
      },
      keys: [{ ending: "…7Q2m", used: "09:12" }],
      recent: [
        {
          id: "wrote:e-9",
          line: "Wrote · Scheduled · WO-1051 · 09:12",
          outcome: null,
        },
        {
          id: "proposed:p-1",
          line: "Proposed · 3 fields · WO-1042 · 08:12",
          outcome: "Confirmed by Priya Nair",
        },
      ],
    });
  });

  it("says why a comment's edit closed, not that its work order did (#1473)", () => {
    const outcome = {
      state: "closed" as const,
      by_name: null,
      closed_as: "comment_withdrawn" as const,
    };
    const shown = lastActivity(
      detail({ activity: { last_change: null, recent: [item({ outcome })] } }),
      TZ,
      NOW,
    );
    assert.equal(
      shown?.recent[0]?.outcome,
      "Closed when the comment was withdrawn",
    );
  });

  it("says `Last change: none yet` alone for an agent that only reads", () => {
    const quiet = lastActivity(
      detail({ activity: { last_change: null, recent: [] } }),
      TZ,
      NOW,
    );
    assert.deepEqual(quiet?.lastChange, {
      title: null,
      line: "Last change: none yet",
    });
    assert.deepEqual(quiet?.recent, []);
  });

  it("offers Open in audit trail online, with the trail, when there is something to see", () => {
    assert.equal(mayOpenAgentTrail(detail(), true, true), true);
    assert.equal(mayOpenAgentTrail(detail(), false, true), false);
    assert.equal(mayOpenAgentTrail(detail(), true, false), false);
    assert.equal(
      mayOpenAgentTrail(
        detail({ activity: { last_change: null, recent: [] } }),
        true,
        true,
      ),
      false,
    );
  });
});

describe("People rows for agents (#573)", () => {
  it("shows one trailing meta: Key revoked, then Read-only, then the grant count", () => {
    assert.deepEqual(rowMeta(row()), {
      kind: "text",
      label: "2 direct-write grants",
    });
    assert.deepEqual(rowMeta(row({ effective_grant_count: 0 })), {
      kind: "text",
      label: "Proposals only · 2 configured grants",
    });
    assert.deepEqual(rowMeta(row({ effective_grant_count: 1 })), {
      kind: "text",
      label: "1 direct-write grant · 2 configured grants",
    });
    assert.deepEqual(rowMeta(row({ grant_count: 0 })), {
      kind: "text",
      label: "Proposals only",
    });
    assert.deepEqual(rowMeta(row({ read_only: true })), {
      kind: "pill",
      icon: "hold",
      label: "Read-only",
    });
    assert.deepEqual(rowMeta(row({ read_only: true, key_endings: [] })), {
      kind: "pill",
      icon: "lock",
      label: "Key revoked",
    });
  });

  it("shows no count to a reader who isn't Admin at the listed site", () => {
    assert.equal(rowMeta(row({ grant_count: null })), null);
  });
});

describe("the proposal block's paused note (#573)", () => {
  const agent: AgentProposalView["agent"] = {
    id: "ag-1",
    name: "Plant Copilot",
    acting_role: "Planner",
    acting_company: false,
    site_code: "D02",
    key_ending: "",
    key_revoked_at: null,
  };
  const view = (over: Partial<AgentProposalView>) =>
    ({
      agent,
      created_at: "2026-12-04T08:12:00Z",
      may_decide: true,
      ...over,
    }) as AgentProposalView;

  it("tells a reader who may decide that it waits for them", () => {
    assert.equal(
      blockHeader(view({ agent: { ...agent, read_only: READ_ONLY } }), TZ)
        .paused,
      "Plant Copilot is read-only. Priya Natarajan switched it at 09:05. It makes no new changes. This proposal came before, so it waits for you.",
    );
  });

  it("doesn't tell a reader who can't decide that it waits for them", () => {
    assert.equal(
      blockHeader(
        view({ agent: { ...agent, read_only: READ_ONLY }, may_decide: false }),
        TZ,
      ).paused,
      "Plant Copilot is read-only. Priya Natarajan switched it at 09:05. It makes no new changes. This proposal came before.",
    );
  });

  it("leaves the revoked key's note as it was", () => {
    const header = blockHeader(
      view({
        agent: { ...agent, key_revoked_at: "2026-12-04T09:52:00Z" },
        may_decide: false,
      }),
      TZ,
    );
    assert.equal(header.paused, null);
    assert.equal(
      header.revoked,
      "Plant Copilot’s key was revoked at 09:52. This proposal came before.",
    );
  });
});

describe("Written under a grant (#573)", () => {
  const granted = (
    over: Partial<WorkOrderGrantField>,
  ): WorkOrderGrantField => ({
    field: "scheduled_day",
    agent_id: "ag-1",
    agent_name: "Plant Copilot",
    at: "2026-12-04T09:12:00Z",
    ...over,
  });

  it("puts the line under the fact it wrote", () => {
    assert.equal(
      grantLine(granted({}), TZ, NOW),
      "Written by Plant Copilot under grant · 09:12",
    );
    const lines = provenanceByFact([], {
      fields: [
        granted({}),
        granted({ field: "scheduled_shift_id" }),
        granted({ field: "estimated_hours", at: "2026-12-02T09:12:00Z" }),
      ],
      timeZone: TZ,
      now: NOW,
    });
    assert.deepEqual(lines.day, [
      "Written by Plant Copilot under grant · 09:12",
    ]);
    assert.deepEqual(lines.duration, [
      "Written by Plant Copilot under grant · 2 Dec",
    ]);
  });
});

describe("Under grant in the audit trail (#573)", () => {
  const wire = {
    id: "e-1",
    table: "work_order",
    recordId: "wo-2",
    code: "WO-1051",
    name: "Filler 2 seal leak",
    kind: "Work orders",
    activityKind: "Field edits",
    action: "Changed",
    fields: [{ name: "Day", before: "Wed 9 Dec", after: "Thu 10 Dec" }],
    actorId: "ag-1",
    actorName: "Plant Copilot",
    actorRole: "Planner",
    companyRole: false,
    companyWide: false,
    madeAt: "2026-12-04T09:12:00Z",
    receivedAt: "2026-12-04T09:12:00Z",
    offline: false,
    clockAhead: false,
    source: "Agent",
    reason: null,
  };

  it("reads the grant rows and shows them as one detail line", () => {
    const entry = parseAuditEntry({
      ...wire,
      underGrant: ["Create, assign and schedule work orders"],
    });
    assert.equal(
      auditUnderGrant(entry),
      "Under grant: Create, assign and schedule work orders",
    );
  });

  it("reads who proposed it and who is behind the source (#1464)", () => {
    const by = { name: "Priya Nair", role: "Planner", company: false };
    const entry = parseAuditEntry({
      ...wire,
      source: "Automation rule",
      sourceBy: by,
      proposedBy: "Line Watch",
      proposedByKind: "integration",
    });
    assert.deepEqual(entry.sourceBy, by);
    assert.equal(entry.proposedByKind, "integration");
    const old = parseAuditEntry(wire);
    assert.equal("sourceBy" in old || "proposedByKind" in old, false);
  });

  it("leaves the line out for an entry with none, or a garbled list", () => {
    assert.equal(auditUnderGrant(parseAuditEntry(wire)), null);
    assert.equal(
      parseAuditEntry({ ...wire, underGrant: [3] }).underGrant,
      undefined,
    );
  });
});

describe("answers from before #573 still open (#573)", () => {
  it("opens an agent page with no read-only or activity: keys only", () => {
    const old = parseAgentDetail(JSON.parse(JSON.stringify(olderDetail())));
    assert.equal(readOnlyRow(old, true), null);
    assert.deepEqual(lastActivity(old, TZ, NOW), {
      lastChange: null,
      keys: [{ ending: "…7Q2m", used: "09:12" }],
      recent: [],
    });
    assert.equal(mayOpenAgentTrail(old, true, true), false);
    assert.equal(
      onlyAdminLine({
        ...old,
        may_act: false,
        admins: { sites: [D02], hidden_sites: 0, company: false, yours: [] },
      }),
      "Only an Admin at D02 can change Plant Copilot’s key.",
    );
  });

  it("lists an agent row with no read-only or count", () => {
    const { read_only: _r, grant_count: _g, ...old } = row();
    const view = parsePeopleAndAgentsView({
      people: [],
      sites: [],
      may_give_company_role: false,
      sign_in_sites: [],
      agents: [old],
    });
    const listed = view.agents[0];
    assert.ok(listed);
    assert.equal(rowMeta(listed), null);
  });

  it("opens a proposal with no read-only on its agent", () => {
    const parsed = parseAgentProposalView(
      JSON.parse(
        JSON.stringify({
          id: "p-1",
          kind: "change",
          site_id: "s-d02",
          agent: {
            id: "ag-1",
            name: "Plant Copilot",
            acting_role: "Planner",
            acting_company: false,
            site_code: "D02",
            key_ending: "",
            key_revoked_at: null,
          },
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
        }),
      ),
    );
    assert.equal(blockHeader(parsed, TZ).paused, null);
  });

  it("reads a work order with no grant fields", async () => {
    const order: WorkOrder = {
      id: "00000000-0000-4000-8000-000000000001",
      site_id: "00000000-0000-4000-8000-000000000002",
      code: "WO-1042",
      asset_id: null,
      location_id: "00000000-0000-4000-8000-000000000003",
      title: "Filler 2 seal leak",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: 2,
      urgency: "normal",
      priority: 3,
      priority_overridden: false,
      target_from: "2026-12-07T00:00:00Z",
      finish_by: "2026-12-14T00:00:00Z",
      status: "scheduled",
      status_since: "2026-12-07T00:00:00Z",
      lead_id: null,
      assignee_ids: [],
      crew_id: null,
      scheduled_day: "2026-12-09",
      scheduled_shift_id: null,
      scheduled_start_time: null,
      readiness: [],
      created_at: "2026-12-06T00:00:00Z",
      created_by: "p-1",
      version: 3,
    };
    const api = (body: unknown) =>
      agentProposalsApi(SERVER, "t-1", {
        fetch: async () =>
          new Response(JSON.stringify(body), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      });
    assert.deepEqual(
      await api({ work_order: order, events: [] }).agentFields("wo-1"),
      { kind: "ok", value: { confirmed: [], granted: [] } },
    );
    const written = {
      field: "scheduled_day",
      agent_id: "ag-1",
      agent_name: "Plant Copilot",
      at: "2026-12-04T09:12:00Z",
    };
    assert.deepEqual(
      await api({
        work_order: order,
        events: [],
        agent_grant_fields: [written],
      }).agentFields("wo-1"),
      { kind: "ok", value: { confirmed: [], granted: [written] } },
    );
  });
});

describe("agents words on phones (#573)", () => {
  const words = (value: unknown): string[] => {
    if (typeof value === "string") return [value];
    if (typeof value === "function")
      return [String(value("Plant Copilot", "09:12", "D02"))];
    return Object.values(value as object).flatMap(words);
  };
  const all = words(copy);

  it("says grants and new keys are set on the web", () => {
    assert.equal(
      copy.agentScreen.webOnly,
      "Agents, integrations, grants and new keys are set on the web.",
    );
  });

  it("offers no grant switch, new key, key off or send back", () => {
    // The Key off pill (#1008) names a state the phone shows, not an action.
    for (const text of all.filter((t) => !/^Keys? off$/.test(t)))
      assert.doesNotMatch(
        text,
        /never granted|not yet for agents|end access|remove agent|issue new key|add agent|key off|keys off|send back/i,
        text,
      );
  });

  it("never calls a grant route or issues a key from the phone", () => {
    const dir = new URL("../src/agents/", import.meta.url);
    for (const file of readdirSync(dir)) {
      const text = readFileSync(new URL(file, dir), "utf8");
      assert.doesNotMatch(text, /\/grants|\/keys"|issueKey|agent_key\b/, file);
    }
  });
});
