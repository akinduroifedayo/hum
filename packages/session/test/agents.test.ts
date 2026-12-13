import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AGENT_KEY_PREFIX,
  agentCallReason,
  agentKeyLastFour,
  isAgentKey,
  parseAddAgentRequest,
  parseAgentAnswer,
  parseAgentCallError,
  parseAgentDetail,
  parseAgentError,
  parsePeopleAndAgentsView,
} from "../src/agents.ts";
import { SessionViewError } from "../src/parse.ts";
import { grant, level, roles } from "../src/roles.ts";

const SITE = "6f9a3c1e-2b4d-4e8f-9a1b-3c5d7e9f1a2b";
const PERSON = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
const sampleKey = `${AGENT_KEY_PREFIX}${"Ab9_-".repeat(8)}abc`;

const detail = {
  id: "a1",
  name: "Parts Bot",
  acts_for: { id: PERSON, name: "Tia Sample" },
  added_by: "Ada Sample",
  added_at: "2026-12-01T10:00:00.000Z",
  company_role: null,
  sites: [
    {
      id: SITE,
      code: "S1",
      name: "Sample Plant",
      roles: ["Planner"],
      may_edit: true,
    },
  ],
  keys: [
    {
      id: "k1",
      last_four: "x9Q_",
      issued_at: "2026-12-01T10:00:00.000Z",
      issued_by_name: "Ada Sample",
      last_used_at: null,
    },
  ],
  revoked: null,
  may_act: true,
  may_edit_company_role: false,
  addable_sites: [],
  sign_in_sites: [SITE],
  admins: {
    sites: [{ id: SITE, code: "S1", name: "Sample Plant" }],
    hidden_sites: 2,
    company: false,
    yours: [],
  },
};

describe("outside agent shapes (#571)", () => {
  it("tells a key by its prefix and exact length", () => {
    assert.equal(sampleKey.length, AGENT_KEY_PREFIX.length + 43);
    assert.ok(isAgentKey(sampleKey));
    assert.equal(agentKeyLastFour(sampleKey), "-abc");
    for (const bad of [
      `${sampleKey}x`,
      sampleKey.slice(0, -1),
      `hum_sb_${sampleKey.slice(7)}`,
      `${AGENT_KEY_PREFIX}${"=".repeat(43)}`,
      ` ${sampleKey}`,
    ])
      assert.equal(isAgentKey(bad), false, bad);
  });

  it("reads an add request, and refuses anything off its shape", () => {
    assert.deepEqual(
      parseAddAgentRequest({
        name: "Parts Bot",
        acts_for_id: PERSON.toUpperCase(),
        sites: [{ site_id: SITE, roles: ["Planner"] }],
        company_role: null,
      }),
      {
        name: "Parts Bot",
        acts_for_id: PERSON,
        sites: [{ site_id: SITE, roles: ["Planner"] }],
        company_role: null,
      },
    );
    const base = {
      name: "Bot",
      acts_for_id: null,
      sites: [],
      company_role: null,
    };
    assert.equal(
      (parseAddAgentRequest(base) as { acts_for_id: unknown }).acts_for_id,
      null,
    );
    for (const body of [
      null,
      [],
      { ...base, name: 3 },
      { ...base, name: "a\0b" },
      { ...base, name: "x".repeat(1001) },
      { ...base, acts_for_id: "not-a-uuid" },
      { ...base, acts_for_id: undefined },
      { ...base, sites: "S1" },
      // An email isn't asked for, so one sent is ignored rather than read.
    ])
      assert.deepEqual(parseAddAgentRequest(body), { error: "bad_request" });
    assert.deepEqual(
      parseAddAgentRequest({
        ...base,
        sites: [{ site_id: SITE, roles: ["Wizard"] }],
      }),
      { error: "invalid", field: "roles", problem: "bad_role" },
    );
  });

  it("reads a detail with the Admins who may act, counting the sites it can't name", () => {
    const parsed = parseAgentDetail(detail);
    assert.deepEqual(parsed.admins, detail.admins);
    assert.deepEqual(parsed.keys, detail.keys);
    assert.deepEqual(parseAgentAnswer({ agent: null }), { agent: null });
    assert.equal(parseAgentAnswer({ agent: detail }).agent?.name, "Parts Bot");
    for (const hidden of [-1, 1.5, "2", null])
      assert.throws(
        () =>
          parseAgentDetail({
            ...detail,
            admins: { ...detail.admins, hidden_sites: hidden },
          }),
        SessionViewError,
      );
    assert.throws(
      () =>
        parseAgentDetail({
          ...detail,
          keys: [{ ...detail.keys[0], key: undefined, last_four: 4 }],
        }),
      SessionViewError,
    );
  });

  it("reads the people list's agents, and none from a server before #571", () => {
    const people = {
      people: [],
      may_give_company_role: false,
      sign_in_sites: [],
    };
    const row = {
      id: "a1",
      name: "Parts Bot",
      acts_for: null,
      company_role: null,
      roles: ["Planner"],
      key_endings: ["x9Q_"],
      may_act: false,
    };
    const view = parsePeopleAndAgentsView({ ...people, agents: [row] });
    assert.deepEqual(view.agents, [row]);
    assert.deepEqual(parsePeopleAndAgentsView(people).agents, []);
  });

  it("reads the agents API's errors, and no others", () => {
    assert.deepEqual(parseAgentError({ error: "not_found" }), {
      error: "not_found",
    });
    assert.deepEqual(
      parseAgentError({
        error: "invalid",
        field: "acts_for",
        problem: "acts_for_invalid",
      }),
      { error: "invalid", field: "acts_for", problem: "acts_for_invalid" },
    );
    assert.equal(
      parseAgentError({
        error: "invalid",
        field: "email",
        problem: "bad_email",
      }),
      null,
    );
    assert.equal(parseAgentError({ error: "email_taken" }), null);
    assert.equal(parseAgentError("not_found"), null);
  });

  it("gives each refused call a reason, and reads only those", () => {
    for (const code of [
      "key_refused",
      "too_many_requests",
      "person_only",
      "not_yet_for_agents",
    ] as const) {
      const reason = agentCallReason(code);
      assert.ok(reason.length > 0 && !reason.startsWith("session."), code);
      assert.deepEqual(parseAgentCallError({ error: code, reason }), {
        error: code,
        reason,
      });
    }
    assert.equal(parseAgentCallError({ error: "key_refused" }), null);
    assert.equal(
      parseAgentCallError({ error: "signed_out", reason: "x" }),
      null,
    );
  });

  it("lets the roles who manage people connect agents, at site or company level alike", () => {
    for (const role of roles)
      assert.equal(
        grant(role, "connectAgents"),
        grant(role, "managePeople"),
        role,
      );
    assert.equal(level("connectAgents"), level("managePeople"));
  });
});
