import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agentActivityOutcome,
  parseAgentActivity,
} from "../src/agent-grants.ts";
import {
  AGENT_KEY_PREFIX,
  agentCallReason,
  agentKeyLastFour,
  endAccessAgentsLine,
  isAgentKey,
  keyOffNote,
  keysOffFor,
  parseAddAgentRequest,
  parseAgentAnswer,
  parseAgentCallError,
  parseAgentDetail,
  parseAgentError,
  parsePeopleAndAgentsView,
  revokeConfirm,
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

describe("agent key revocation copy (#1046)", () => {
  const first = "Its next call is refused, on the API and the MCP server.";
  const last = "You can issue a new key later.";

  it("uses the viewer's waiting count from the agent detail", () => {
    for (const [count, sentence] of [
      [1, "Its 1 waiting proposal stays for a person to decide."],
      [8, "Its 8 waiting proposals stay for a person to decide."],
    ] as const) {
      const agent = parseAgentDetail({ ...detail, waiting_proposals: count });
      assert.deepEqual(revokeConfirm(agent.name, agent.waiting_proposals), {
        title: "Revoke Parts Bot’s key?",
        body: `${first} ${sentence} ${last}`,
        keep: "Keep key",
        revoke: "Revoke key",
      });
    }
  });

  it("omits the waiting sentence at zero and with an older server", () => {
    for (const agent of [
      parseAgentDetail({ ...detail, waiting_proposals: 0 }),
      parseAgentDetail(detail),
    ]) {
      assert.equal(
        revokeConfirm(agent.name, agent.waiting_proposals).body,
        `${first} ${last}`,
      );
    }
  });
});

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
    // An older client sends no kind (#1464): the server makes it an agent.
    assert.equal("kind" in parseAddAgentRequest(base), false);
    assert.deepEqual(parseAddAgentRequest({ ...base, kind: "integration" }), {
      ...base,
      kind: "integration",
    });
    for (const body of [
      null,
      [],
      { ...base, kind: "robot" },
      { ...base, kind: null },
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
      "person_access_ended",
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

describe("why a proposal closed, in Last activity (#1473)", () => {
  const line = (closed_as?: string, target = "work_order") => {
    const outcome = {
      state: "closed",
      by_name: null,
      ...(closed_as ? { closed_as } : {}),
    };
    const { recent } = parseAgentActivity({
      last_change: null,
      recent: [
        {
          kind: "proposed",
          id: "p1",
          target,
          record_id: "r1",
          work_order_id: target === "work_order" ? "r1" : null,
          code: "WO-1042",
          fields: ["comment"],
          at: "2026-12-09T08:12:00.000Z",
          outcome,
        },
      ],
    });
    return recent[0] && agentActivityOutcome(recent[0]);
  };

  it("says so when the comment was withdrawn", () => {
    assert.equal(
      line("comment_withdrawn"),
      "Closed when the comment was withdrawn",
    );
  });

  it("says so when the edit ran out of time", () => {
    assert.equal(
      line("comment_edit_window"),
      "Closed when the 15 minutes to edit ran out",
    );
  });

  it("says what stopped an edit confirmed in time, never that time ran out", () => {
    assert.deepEqual(
      ["comment_changed", "role_refused", "mention_refused", "not_saved"].map(
        (closed_as) => line(closed_as),
      ),
      [
        "Closed because the comment changed",
        "Closed because who confirmed it can’t save it any more",
        "Closed because someone it mentions can’t read the work order",
        "Closed because Hum couldn’t save it",
      ],
    );
  });

  it("keeps the line of a closed or cancelled work order, and of another record", () => {
    assert.equal(line("closed"), "Closed with the work order");
    assert.equal(line("cancelled"), "Closed with the work order");
    assert.equal(line("retired", "asset"), "Closed");
    assert.equal(line("request_decided", "request"), "Closed");
  });

  it("keeps the line when the server gives no reason, or one from later", () => {
    assert.equal(line(), "Closed with the work order");
    assert.equal(line("from_a_later_hum"), "Closed with the work order");
  });
});

describe("an agent whose person's access ended (#1008)", () => {
  const ENDED = "2026-12-13T09:00:00.000Z";
  const key = detail.keys[0];
  const off = (more: object = {}) =>
    parseAgentDetail({
      ...detail,
      acts_for: { ...detail.acts_for, access_ended_at: ENDED },
      ...more,
    });
  const day = (iso: string) => `day ${iso.slice(0, 10)}`;

  it("reads when the person's access ended, and nothing from a server before #1008", () => {
    const parsed = off({ revoked_keys: true, waiting_proposals: 3 });
    assert.equal(parsed.acts_for?.access_ended_at, ENDED);
    assert.equal(parsed.revoked_keys, true);
    assert.equal(parsed.waiting_proposals, 3);
    const old = parseAgentDetail(detail);
    assert.equal(old.acts_for?.access_ended_at, undefined);
    assert.equal(old.revoked_keys, undefined);
    assert.equal(old.waiting_proposals, undefined);
    assert.equal(keysOffFor(old), null);
    assert.equal(keyOffNote(old, day), null);
    assert.equal(
      parseAgentDetail({
        ...detail,
        acts_for: { ...detail.acts_for, access_ended_at: null },
      }).acts_for?.access_ended_at,
      null,
    );
    for (const bad of [
      { acts_for: { ...detail.acts_for, access_ended_at: 3 } },
      { revoked_keys: "yes" },
      { waiting_proposals: -1 },
      { waiting_proposals: 1.5 },
    ])
      assert.throws(() => off(bad), SessionViewError, JSON.stringify(bad));
    const view = parsePeopleAndAgentsView({
      people: [],
      may_give_company_role: false,
      sign_in_sites: [],
      agents: [
        {
          id: "a1",
          name: "Parts Bot",
          acts_for: { ...detail.acts_for, access_ended_at: ENDED },
          company_role: null,
          roles: ["Planner"],
          key_endings: ["x9Q_"],
          may_act: false,
        },
      ],
    });
    assert.deepEqual(keysOffFor(view.agents[0] ?? {}), {
      name: "Tia Sample",
      ended_at: ENDED,
    });
  });

  it("says one key is off, and nothing more with no revoked key or waiting proposal", () => {
    assert.deepEqual(keyOffNote(off(), day), {
      title: "Key off: Tia Sample’s access ended day 2026-12-13",
      body: "Calls from Parts Bot are refused. The same key works again if an Admin restores Tia’s access.",
    });
  });

  it("says many keys are off, that revoked ones stay revoked, and how many proposals wait", () => {
    const keys = [key, { ...key, id: "k2", last_four: "a1B2" }];
    assert.deepEqual(
      keyOffNote(off({ keys, revoked_keys: true, waiting_proposals: 3 }), day),
      {
        title: "Keys off: Tia Sample’s access ended day 2026-12-13",
        body: "Calls from Parts Bot are refused. The same keys work again if an Admin restores Tia’s access. Revoked keys stay revoked. 3 proposals still wait for a person.",
      },
    );
    assert.equal(
      keyOffNote(off({ waiting_proposals: 1 }), day)?.body,
      "Calls from Parts Bot are refused. The same key works again if an Admin restores Tia’s access. 1 proposal still waits for a person.",
    );
    assert.equal(
      keyOffNote(off({ waiting_proposals: 0 }), day)?.body,
      "Calls from Parts Bot are refused. The same key works again if an Admin restores Tia’s access.",
    );
  });

  it("gives no note once every key is revoked, or for an agent that acts for no one", () => {
    assert.equal(
      keyOffNote(off({ keys: [], waiting_proposals: 2 }), day),
      null,
    );
    assert.equal(keyOffNote(off({ acts_for: null }), day), null);
  });

  it("names the agents that stop working when access ends", () => {
    assert.equal(endAccessAgentsLine("Tia Sample", []), null);
    assert.equal(
      endAccessAgentsLine("Tia Sample", ["Parts Bot"]),
      "Parts Bot stops working too, until access is restored.",
    );
    assert.equal(
      endAccessAgentsLine("Tia Sample", ["Parts Bot", "Shift helper"]),
      "Parts Bot and Shift helper stop working too, until access is restored.",
    );
    assert.equal(
      endAccessAgentsLine("Tia Sample", ["A bot", "B bot", "C bot"]),
      "3 agents and integrations that act for Tia stop working too, until access is restored.",
    );
  });
});
