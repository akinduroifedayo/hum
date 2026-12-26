import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AgentDetail,
  type AgentKey,
  type AgentRow,
  type AgentWithKey,
  keyOffNote,
  type PersonRow,
} from "@hum/session";
import {
  actsForChoices,
  agentCount,
  agentFailureEffect,
  agentFilterRoles,
  agentFormReducer,
  agentPageReducer,
  agentProblemMessage,
  agentRequest,
  agentRoles,
  agentRowSubLine,
  agentSubLine,
  filterAgents,
  issueKeyBlocked,
  keyDetail,
  keyLastUsed,
  mayUseKeys,
  onlyAdminLine,
  openAgentForm,
  openAgentPage,
  programSource,
  revokedDetail,
  rowKeyEnding,
  staleRolesMessage,
} from "../src/agents-model.ts";
import { shortDay } from "../src/people-model.ts";

const D02 = "00000000-0000-4000-8000-000000000d02";
const FW1 = "00000000-0000-4000-8000-000000000f01";
const LENA = "00000000-0000-4000-8000-0000000000a1";
const TZ = "America/Chicago";
const NOW = new Date("2026-12-09T18:00:00.000Z");

const copilot: AgentRow = {
  id: "00000000-0000-4000-8000-00000000a601",
  name: "Plant Copilot",
  acts_for: null,
  company_role: null,
  roles: ["Planner"],
  key_endings: ["4KdW", "7Q2m"],
  may_act: true,
};
const assistant: AgentRow = {
  id: "00000000-0000-4000-8000-00000000a602",
  name: "Lena’s assistant",
  acts_for: { id: LENA, name: "Lena Okafor" },
  company_role: "Supervisor",
  roles: ["Supervisor", "Technician"],
  key_endings: [],
  may_act: false,
};

const usedKey: AgentKey = {
  id: "00000000-0000-4000-8000-00000000b001",
  last_four: "7Q2m",
  issued_at: "2026-12-02T12:00:00.000Z",
  issued_by_name: "Priya Natarajan",
  last_used_at: "2026-12-09T15:12:00.000Z",
};
const freshKey: AgentKey = {
  id: "00000000-0000-4000-8000-00000000b002",
  last_four: "4KdW",
  issued_at: "2026-12-09T12:00:00.000Z",
  issued_by_name: null,
  last_used_at: null,
};

const detail: AgentDetail = {
  id: copilot.id,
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
  keys: [usedKey],
  revoked: null,
  may_act: true,
  may_edit_company_role: false,
  addable_sites: [],
  sign_in_sites: [],
  admins: { sites: [], hidden_sites: 0, company: false, yours: [] },
};

describe("agents in the People list (#571)", () => {
  it("finds an agent by its name or by who it acts for", () => {
    const all = [copilot, assistant];
    const by = (query: string) =>
      filterAgents(all, { query, role: "all" }).map((a) => a.name);
    assert.deepEqual(by("copilot"), ["Plant Copilot"]);
    assert.deepEqual(by("okafor"), ["Lena’s assistant"]);
    assert.deepEqual(by(""), ["Plant Copilot", "Lena’s assistant"]);
  });

  it("keeps the agents holding a role, here or company-level, and never a guest", () => {
    const all = [copilot, assistant];
    const by = (role: "Planner" | "Supervisor" | "guest") =>
      filterAgents(all, { query: "", role }).map((a) => a.name);
    assert.deepEqual(by("Planner"), ["Plant Copilot"]);
    assert.deepEqual(by("Supervisor"), ["Lena’s assistant"]);
    assert.deepEqual(by("guest"), []);
  });

  it("offers Requester in the Role filter only when an agent holds it", () => {
    assert.equal(agentFilterRoles([copilot]).includes("Requester"), false);
    assert.equal(
      agentFilterRoles([{ ...copilot, roles: ["Requester"] }]).includes(
        "Requester",
      ),
      true,
    );
  });

  it("names a service account, or who an agent acts for", () => {
    assert.equal(agentSubLine(copilot), "Service account · acts for nobody");
    assert.equal(agentSubLine(assistant), "Acts for Lena Okafor · own key");
  });

  it("writes roles as a person row does, the company role last", () => {
    assert.equal(agentRoles(copilot), "Planner");
    assert.equal(agentRoles(assistant), "Technician · Supervisor · Every site");
    assert.equal(agentRoles({ roles: [], company_role: null }), "");
  });

  it("ends a row with its newest key, or nothing once every key is revoked", () => {
    assert.equal(rowKeyEnding(copilot), "…7Q2m");
    assert.equal(rowKeyEnding(assistant), null);
  });

  it("lets an agent act only for staff with access", () => {
    const person = (id: string, over: Partial<PersonRow>): PersonRow => ({
      id,
      name: id,
      email: `${id}@example.test`,
      initials: "XX",
      roles: [],
      company_role: null,
      access: "active",
      link: null,
      locked_until: null,
      you: false,
      may_act: true,
      ...over,
    });
    const choices = actsForChoices([
      person("staff", {}),
      person("invited", { access: "invited" }),
      person("ended", { access: "ended" }),
      person("guest", { login: "guest" } as Partial<PersonRow>),
    ]);
    assert.deepEqual(
      choices.map((p) => p.id),
      ["staff", "invited"],
    );
  });
});

describe("agent keys (#557)", () => {
  it("writes a key's line with when it was issued and last used", () => {
    assert.equal(
      keyDetail(usedKey, NOW, TZ),
      "Issued Dec 2 by Priya Natarajan · no expiry · works for the API and the MCP server · Last used 09:12",
    );
    assert.equal(
      keyDetail(freshKey, NOW, TZ),
      "Issued Dec 9 · no expiry · works for the API and the MCP server · Not used yet",
    );
  });

  it("gives the day, not the time, for a key last used on another day", () => {
    const older = { ...usedKey, last_used_at: "2026-12-05T12:12:00.000Z" };
    assert.match(keyDetail(older, NOW, TZ), /Last used Dec 5$/);
    // Days are the site's, whatever the browser's zone: Dec 5, 20:00 in Dallas.
    const evening = {
      ...usedKey,
      issued_at: "2026-12-06T02:00:00.000Z",
      last_used_at: "2026-12-06T02:00:00.000Z",
    };
    assert.match(keyDetail(evening, NOW, TZ), /^Issued Dec 5 .*used Dec 5$/);
    assert.match(
      keyDetail(evening, NOW, "Asia/Tokyo"),
      /^Issued Dec 6 .*used Dec 6$/,
    );
  });

  it("lists Key last used once per active key", () => {
    assert.deepEqual(keyLastUsed([usedKey, freshKey], NOW, TZ), [
      "…7Q2m · 09:12",
      "…4KdW · Not used yet",
    ]);
    assert.deepEqual(keyLastUsed([], NOW, TZ), []);
  });

  it("says who revoked the last key and that its calls are refused", () => {
    assert.equal(
      revokedDetail(
        { at: "2026-12-09T15:52:00.000Z", by_name: "Priya Natarajan" },
        NOW,
        TZ,
      ),
      "Priya Natarajan · 09:52 · its calls are refused.",
    );
    assert.equal(
      revokedDetail({ at: "2026-12-09T15:52:00.000Z", by_name: null }, NOW, TZ),
      "09:52 · its calls are refused.",
    );
  });
});

describe("which Admin may act on an agent (Foundation rule 10)", () => {
  const d02 = { id: D02, code: "D02", name: "Dallas Plant 02" };
  const fw1 = { id: FW1, code: "FW1", name: "Fort Worth 1" };

  it("names the sites an Admin needs, and the reader's own", () => {
    assert.equal(
      onlyAdminLine("Plant Copilot", {
        sites: [d02, fw1],
        hidden_sites: 0,
        company: false,
        yours: [d02],
      }),
      "Only an Admin at D02 and FW1 can change Plant Copilot’s key and read-only. You’re Admin at D02.",
    );
  });

  it("counts sites the reader can't see, without naming them", () => {
    assert.equal(
      onlyAdminLine("Plant Copilot", {
        sites: [d02],
        hidden_sites: 2,
        company: false,
        yours: [],
      }),
      "Only an Admin at D02 and 2 other sites can change Plant Copilot’s key and read-only.",
    );
  });

  it("asks for a company-level Admin when the agent has a company role", () => {
    assert.equal(
      onlyAdminLine("Lena’s assistant", {
        sites: [d02],
        hidden_sites: 0,
        company: true,
        yours: [d02],
      }),
      "Only a company-level Admin can change Lena’s assistant’s key and read-only. You’re Admin at D02.",
    );
  });

  it("keeps key actions to an Admin who may act, and online", () => {
    assert.equal(mayUseKeys(detail, true), true);
    assert.equal(mayUseKeys(detail, false), false);
    assert.equal(mayUseKeys({ ...detail, may_act: false }, true), false);
  });
});

describe("agents and integrations in one list (#1464)", () => {
  const watch: AgentRow = {
    ...copilot,
    name: "Line Watch",
    kind: "integration",
  };

  it("counts each kind, leaving out one with none", () => {
    assert.equal(agentCount([copilot, watch]), "1 agent, 1 integration");
    assert.equal(agentCount([copilot, assistant]), "2 agents");
    assert.equal(agentCount([watch]), "1 integration");
    assert.equal(agentCount([]), "0 agents");
  });

  it("reads a program from an older server as an agent", () => {
    assert.equal(programSource(copilot), "Agent");
    assert.equal(programSource(watch), "Integration");
  });
});

describe("add agent form", () => {
  const answer: AgentWithKey = {
    agent: detail,
    key: {
      id: usedKey.id,
      key: "hum_sa_invented-sample-key-for-tests-only-000000",
      last_four: "0000",
      issued_at: usedKey.issued_at,
    },
  };

  const picked = agentFormReducer(openAgentForm(D02), {
    type: "kind_picked",
    kind: "integration",
  });

  it("asks what it is first, choosing nothing for the Admin (#1464)", () => {
    const form = openAgentForm(D02);
    assert.equal(form.values.kind, null);
    assert.deepEqual(
      agentFormReducer(form, { type: "submitted", online: true }).status,
      {
        kind: "editing",
        problem: { field: "kind", problem: "blank" },
        note: null,
      },
    );
  });

  it("asks for a name next, then a role", () => {
    let form = picked;
    form = agentFormReducer(form, { type: "submitted", online: true });
    assert.deepEqual(form.status, {
      kind: "editing",
      problem: { field: "name", problem: "blank" },
      note: null,
    });
    form = agentFormReducer(form, { type: "named", value: "Plant Copilot" });
    form = agentFormReducer(form, { type: "submitted", online: true });
    assert.equal(form.status.kind, "editing");
    assert.equal(
      form.status.kind === "editing" && form.status.problem?.field,
      "roles",
    );
  });

  it("sends what it is, its name, who it acts for and its roles", () => {
    let form = picked;
    form = agentFormReducer(form, {
      type: "named",
      value: "  Lena’s assistant ",
    });
    form = agentFormReducer(form, { type: "acts_for_picked", personId: LENA });
    form = agentFormReducer(form, {
      type: "role_toggled",
      index: 0,
      role: "Technician",
    });
    form = agentFormReducer(form, { type: "submitted", online: true });
    assert.equal(form.status.kind, "adding");
    assert.deepEqual(agentRequest(form.values), {
      kind: "integration",
      name: "Lena’s assistant",
      acts_for_id: LENA,
      sites: [{ site_id: D02, roles: ["Technician"] }],
      company_role: null,
    });
  });

  it("holds the form offline and adds nothing", () => {
    let form = picked;
    form = agentFormReducer(form, { type: "named", value: "Plant Copilot" });
    form = agentFormReducer(form, {
      type: "role_toggled",
      index: 0,
      role: "Planner",
    });
    form = agentFormReducer(form, { type: "submitted", online: false });
    assert.deepEqual(form.status, {
      kind: "editing",
      problem: null,
      note: "no_connection",
    });
  });

  it("reads the answer: the agent with its key, or the field Hum refused", () => {
    const adding = {
      ...openAgentForm(D02),
      status: { kind: "adding" } as const,
    };
    assert.deepEqual(
      agentFormReducer(adding, {
        type: "answered",
        result: { ok: true, value: answer },
      }).status,
      { kind: "added", answer },
    );
    assert.deepEqual(
      agentFormReducer(adding, {
        type: "answered",
        result: {
          ok: false,
          error: {
            error: "invalid",
            field: "acts_for",
            problem: "acts_for_invalid",
          },
        },
      }).status,
      {
        kind: "editing",
        problem: { field: "acts_for", problem: "acts_for_invalid" },
        note: null,
      },
    );
    assert.deepEqual(
      agentFormReducer(adding, {
        type: "answered",
        result: { ok: false, error: { error: "not_allowed" } },
      }).status,
      { kind: "failed", effect: "refused" },
    );
  });

  it("words each problem", () => {
    assert.equal(agentProblemMessage("kind", "blank"), "Choose what it is.");
    assert.equal(agentProblemMessage("name", "blank"), "Give it a name.");
    assert.equal(
      agentProblemMessage("acts_for", "acts_for_invalid"),
      "Pick someone from the list.",
    );
  });

  it("treats a refused field on a page call as a server error", () => {
    assert.equal(
      agentFailureEffect({
        error: "invalid",
        field: "roles",
        problem: "no_role",
      }),
      "server_error",
    );
    assert.equal(
      agentFailureEffect({ error: "no_connection" }),
      "no_connection",
    );
  });
});

describe("agent page", () => {
  it("opens ready on the agent just added, otherwise loading", () => {
    assert.equal(openAgentPage(null).kind, "loading");
    assert.equal(openAgentPage(detail).kind, "ready");
  });

  it("asks about one active key at a time, and keeps the dialog while revoking", () => {
    let page = openAgentPage(detail);
    page = agentPageReducer(page, { type: "revoke_opened", keyId: "gone" });
    assert.equal(page.kind === "ready" && page.revoking, null);
    page = agentPageReducer(page, { type: "revoke_opened", keyId: usedKey.id });
    assert.equal(page.kind === "ready" && page.revoking, usedKey.id);
    page = agentPageReducer(page, { type: "started", action: "revoke" });
    page = agentPageReducer(page, { type: "revoke_closed" });
    assert.equal(page.kind === "ready" && page.revoking, usedKey.id);
    const revoked: AgentDetail = {
      ...detail,
      keys: [],
      revoked: { at: NOW.toISOString(), by_name: "Priya Natarajan" },
    };
    page = agentPageReducer(page, { type: "answered", agent: revoked });
    assert.deepEqual(page, {
      kind: "ready",
      agent: revoked,
      editing: null,
      busy: null,
      revoking: null,
      saving: null,
    });
  });

  it("runs one action at a time", () => {
    let page = openAgentPage(detail);
    page = agentPageReducer(page, { type: "started", action: "issue" });
    page = agentPageReducer(page, { type: "started", action: "revoke" });
    assert.equal(page.kind === "ready" && page.busy, "issue");
    page = agentPageReducer(page, { type: "refused" });
    assert.equal(page.kind === "ready" && page.busy, null);
  });

  it("saves one switch at a time, and lets go of it on Hum's answer (#573)", () => {
    const plan = {
      kind: "grant" as const,
      site_id: D02,
      action: "planWorkOrders" as const,
      on: true,
    };
    let page = agentPageReducer(openAgentPage(detail), {
      type: "switch_started",
      change: plan,
    });
    assert.equal(page.kind === "ready" && page.busy, "grant");
    page = agentPageReducer(page, {
      type: "switch_started",
      change: { ...plan, on: false },
    });
    page = agentPageReducer(page, {
      type: "switch_started",
      change: { kind: "read_only", on: true },
    });
    assert.deepEqual(page.kind === "ready" && page.saving, plan);
    page = agentPageReducer(page, { type: "refused" });
    assert.equal(page.kind === "ready" && page.saving, null);
    page = agentPageReducer(page, {
      type: "switch_started",
      change: { kind: "read_only", on: true },
    });
    page = agentPageReducer(page, { type: "answered", agent: detail });
    assert.equal(page.kind === "ready" && page.saving, null);
    assert.equal(page.kind === "ready" && page.busy, null);
  });

  it("keeps what it shows when a reload fails", () => {
    const page = agentPageReducer(openAgentPage(detail), {
      type: "loaded",
      result: { ok: false, error: { error: "no_connection" } },
    });
    assert.equal(page.kind, "ready");
    assert.equal(
      agentPageReducer(openAgentPage(null), {
        type: "loaded",
        result: { ok: false, error: { error: "no_connection" } },
      }).kind,
      "failed",
    );
  });

  it("says when a role change went stale, and stays quiet otherwise", () => {
    assert.ok(staleRolesMessage({ error: "roles_changed" }, "Plant Copilot"));
    assert.equal(
      staleRolesMessage({ error: "no_connection" }, "Plant Copilot"),
      null,
    );
  });
});

describe("an agent whose person's access ended (#1008)", () => {
  const ENDED = "2026-12-08T15:00:00.000Z";
  const lenaEnded = { id: LENA, name: "Lena Okafor", access_ended_at: ENDED };
  const offDetail = (over: Partial<AgentDetail> = {}): AgentDetail => ({
    ...detail,
    name: "Lena’s assistant",
    acts_for: lenaEnded,
    ...over,
  });
  const day = (iso: string) => shortDay(iso, NOW);

  it("says on the People row when access ended, and nothing new otherwise", () => {
    assert.equal(
      agentRowSubLine({ acts_for: lenaEnded }, NOW),
      "Acts for Lena Okafor · access ended Dec 8",
    );
    assert.equal(agentRowSubLine(assistant, NOW), agentSubLine(assistant));
    assert.equal(agentRowSubLine(copilot, NOW), agentSubLine(copilot));
    assert.equal(
      agentRowSubLine(
        { acts_for: { ...lenaEnded, access_ended_at: null } },
        NOW,
      ),
      "Acts for Lena Okafor · own key",
    );
  });

  it("writes a key as off until the person's access is restored", () => {
    assert.equal(
      keyDetail(usedKey, NOW, TZ, offDetail()),
      "Issued Dec 2 by Priya Natarajan · no expiry · off until Lena’s access is restored · Last used 09:12",
    );
    assert.equal(
      keyDetail(usedKey, NOW, TZ, detail),
      keyDetail(usedKey, NOW, TZ),
    );
  });

  it("replaces Issue new key with when it can be issued", () => {
    assert.equal(
      issueKeyBlocked(offDetail()),
      "You can issue a new key once Lena’s access is restored.",
    );
    assert.equal(issueKeyBlocked(detail), null);
    assert.equal(issueKeyBlocked({ acts_for: assistant.acts_for }), null);
  });

  it("writes the page's note for one key, many keys, a revoked key and waiting proposals", () => {
    assert.deepEqual(keyOffNote(offDetail(), day), {
      title: "Key off: Lena Okafor’s access ended Dec 8",
      body: "Calls from Lena’s assistant are refused. The same key works again if an Admin restores Lena’s access.",
    });
    assert.deepEqual(
      keyOffNote(
        offDetail({
          keys: [usedKey, freshKey],
          revoked_keys: true,
          waiting_proposals: 3,
        }),
        day,
      ),
      {
        title: "Keys off: Lena Okafor’s access ended Dec 8",
        body: "Calls from Lena’s assistant are refused. The same keys work again if an Admin restores Lena’s access. Revoked keys stay revoked. 3 proposals still wait for a person.",
      },
    );
    assert.equal(
      keyOffNote(offDetail({ waiting_proposals: 1 }), day)?.body,
      "Calls from Lena’s assistant are refused. The same key works again if an Admin restores Lena’s access. 1 proposal still waits for a person.",
    );
    assert.equal(keyOffNote(offDetail({ keys: [] }), day), null);
    assert.equal(keyOffNote(detail, day), null);
  });
});
