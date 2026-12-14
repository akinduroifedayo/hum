import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgentDetail } from "@hum/session";
import { createAgentsApi } from "../src/agents-api.ts";

const D02 = "00000000-0000-4000-8000-000000000d02";
const AGENT = "00000000-0000-4000-8000-00000000a601";
const KEY = "00000000-0000-4000-8000-00000000b001";

const agent: AgentDetail = {
  id: AGENT,
  name: "Plant Copilot",
  acts_for: null,
  added_by: "Priya Natarajan",
  added_at: "2026-12-02T15:00:00.000Z",
  company_role: null,
  sites: [
    {
      id: D02,
      code: "D02",
      name: "Dallas Plant 02",
      roles: ["Planner"],
      may_edit: true,
    },
  ],
  keys: [
    {
      id: KEY,
      last_four: "7Q2m",
      issued_at: "2026-12-02T15:00:00.000Z",
      issued_by_name: "Priya Natarajan",
      last_used_at: null,
    },
  ],
  revoked: null,
  may_act: true,
  may_edit_company_role: false,
  addable_sites: [],
  sign_in_sites: [],
  admins: { sites: [], hidden_sites: 0, company: false, yours: [] },
};

const issued = {
  id: KEY,
  key: "hum_sa_invented-sample-key-for-tests-only-000000",
  last_four: "0000",
  issued_at: "2026-12-02T15:00:00.000Z",
};

interface Sent {
  url: string;
  method: string;
  body: unknown;
}

function server(status: number, body?: unknown) {
  const sent: Sent[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return body === undefined
      ? new Response(null, { status })
      : Response.json(body, { status });
  };
  return { sent, fetchImpl };
}

const offline: typeof fetch = async () => {
  throw new TypeError("Failed to fetch");
};

describe("agents API client (#571)", () => {
  it("reads an agent", async () => {
    const { sent, fetchImpl } = server(200, agent);
    assert.deepEqual(await createAgentsApi(fetchImpl).detail(AGENT), {
      ok: true,
      value: agent,
    });
    assert.deepEqual(sent, [
      { url: `/api/agents/${AGENT}`, method: "GET", body: undefined },
    ]);
  });

  it("adds an agent and reads the key it answers", async () => {
    const { sent, fetchImpl } = server(201, { agent, key: issued });
    const request = {
      name: "Plant Copilot",
      acts_for_id: null,
      sites: [{ site_id: D02, roles: ["Planner" as const] }],
      company_role: null,
    };
    assert.deepEqual(await createAgentsApi(fetchImpl).add(request), {
      ok: true,
      value: { agent, key: issued },
    });
    assert.deepEqual(sent, [
      { url: "/api/agents", method: "POST", body: request },
    ]);
  });

  it("changes roles, issues and revokes keys at the agent's routes", async () => {
    const roles = server(200, { agent });
    const change = {
      scope: "site" as const,
      site_id: D02,
      roles: ["Technician" as const],
      from: ["Planner" as const],
    };
    assert.deepEqual(
      await createAgentsApi(roles.fetchImpl).changeRoles(AGENT, change),
      { ok: true, value: { agent } },
    );
    assert.deepEqual(roles.sent, [
      { url: `/api/agents/${AGENT}/roles`, method: "PATCH", body: change },
    ]);

    const issue = server(201, { agent, key: issued });
    assert.deepEqual(await createAgentsApi(issue.fetchImpl).issueKey(AGENT), {
      ok: true,
      value: { agent, key: issued },
    });
    assert.deepEqual(
      issue.sent.map((s) => [s.method, s.url]),
      [["POST", `/api/agents/${AGENT}/keys`]],
    );

    const revoke = server(200, { agent: null });
    assert.deepEqual(
      await createAgentsApi(revoke.fetchImpl).revokeKey(AGENT, KEY),
      { ok: true, value: { agent: null } },
    );
    assert.deepEqual(
      revoke.sent.map((s) => [s.method, s.url]),
      [["POST", `/api/agents/${AGENT}/keys/${KEY}/revoke`]],
    );
  });

  it("switches a grant and read-only at the agent's routes (#573)", async () => {
    const grant = server(200, { agent });
    const request = {
      site_id: D02,
      action: "planWorkOrders" as const,
      on: true,
    };
    assert.deepEqual(
      await createAgentsApi(grant.fetchImpl).setGrant(AGENT, request),
      { ok: true, value: { agent } },
    );
    assert.deepEqual(grant.sent, [
      { url: `/api/agents/${AGENT}/grants`, method: "PUT", body: request },
    ]);

    const readOnly = server(200, { agent });
    assert.deepEqual(
      await createAgentsApi(readOnly.fetchImpl).setReadOnly(AGENT, {
        on: true,
      }),
      { ok: true, value: { agent } },
    );
    assert.deepEqual(readOnly.sent, [
      {
        url: `/api/agents/${AGENT}/read-only`,
        method: "PUT",
        body: { on: true },
      },
    ]);
  });

  it("reads a grant refusal with its reason", async () => {
    const reason =
      "The agent’s role at this site can’t do this. A grant never goes past the agent’s role.";
    const refused = server(403, { error: "role_refused", reason });
    assert.deepEqual(
      await createAgentsApi(refused.fetchImpl).setGrant(AGENT, {
        site_id: D02,
        action: "overridePriority",
        on: true,
      }),
      { ok: false, error: { error: "role_refused", reason } },
    );
  });

  it("reads a refused field, a refusal and no connection", async () => {
    const invalid = server(422, {
      error: "invalid",
      field: "acts_for",
      problem: "acts_for_invalid",
    });
    assert.deepEqual(
      await createAgentsApi(invalid.fetchImpl).add({
        name: "Plant Copilot",
        acts_for_id: "nobody",
        sites: [],
        company_role: null,
      }),
      {
        ok: false,
        error: {
          error: "invalid",
          field: "acts_for",
          problem: "acts_for_invalid",
        },
      },
    );
    const refused = server(403, { error: "not_allowed" });
    assert.deepEqual(await createAgentsApi(refused.fetchImpl).issueKey(AGENT), {
      ok: false,
      error: { error: "not_allowed" },
    });
    assert.deepEqual(await createAgentsApi(offline).detail(AGENT), {
      ok: false,
      error: { error: "no_connection" },
    });
  });
});
