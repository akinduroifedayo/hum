import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AgentActivityItem,
  type AgentDetail,
  agentGrantCopy,
  agentGrantToast,
  grantGroups,
} from "@hum/session";
import {
  agentRowMeta,
  fieldMarkOf,
  grantRefusal,
  grantRows,
  grantSites,
  holdsAnyRole,
  lastActivity,
  neverRows,
  notYetSummary,
  pickedGrantSite,
  readOnlyOn,
  requestMarkOf,
  siteGrantCount,
} from "../src/agent-grants-model.ts";

const D02 = "00000000-0000-4000-8000-000000000d02";
const FW1 = "00000000-0000-4000-8000-000000000f01";
const TZ = "America/Chicago";
const NOW = new Date("2026-12-09T18:00:00.000Z");

const copilot: AgentDetail = {
  id: "00000000-0000-4000-8000-00000000a601",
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
    {
      id: FW1,
      code: "FW1",
      name: "Fort Worth 1",
      roles: ["Planner"],
      may_edit: true,
    },
  ],
  keys: [
    {
      id: "active-key",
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
  read_only: null,
  grants: [
    {
      site_id: D02,
      code: "D02",
      grants: [
        {
          action: "planWorkOrders",
          given_at: "2026-12-02T15:00:00.000Z",
          given_by_name: "Priya Natarajan",
          given_by_you: true,
        },
        {
          action: "overridePriority",
          given_at: "2026-12-02T15:00:00.000Z",
          given_by_name: "Priya Natarajan",
          given_by_you: true,
        },
      ],
    },
    { site_id: FW1, code: "FW1", grants: [] },
  ],
};

const d02 = () => {
  const [site] = grantSites(copilot);
  assert.ok(site);
  return site;
};

describe("direct-write grants on the agent page (#573)", () => {
  it("lists each site the server sent, by name, with the agent's rows there", () => {
    const sites = grantSites(copilot);
    assert.deepEqual(
      sites.map((s) => [s.code, s.name]),
      [
        ["D02", "Dallas Plant 02"],
        ["FW1", "Fort Worth 1"],
      ],
    );
    assert.deepEqual(
      d02().list.grants.map((g) => g.label),
      [
        "Create, assign and schedule work orders",
        "Edit a work order’s title, work type, sub-type, description and estimate",
        "Override a work order’s priority with a reason",
        "Move a work order’s status",
        // #575's two rows.
        "Add and edit assets and locations",
        "Raise requests",
        "Triage requests and pick their urgency",
        "Record meter readings",
        "Comment on work orders",
      ],
    );
    assert.deepEqual(grantSites({ ...copilot, grants: undefined }), []);
  });

  it("keeps the picked site while it is there, else shows the first", () => {
    const sites = grantSites(copilot);
    assert.equal(pickedGrantSite(sites, FW1)?.code, "FW1");
    assert.equal(pickedGrantSite(sites, "gone")?.code, "D02");
    assert.equal(pickedGrantSite([], null), null);
  });

  it("asks what the program may do, at the picked site", () => {
    assert.equal(
      agentGrantCopy.title("Plant Copilot"),
      "What Plant Copilot may do directly",
    );
    assert.equal(
      agentGrantCopy.help("Dallas Plant 02"),
      "At Dallas Plant 02. Anything switched off still works, but waits for a person to confirm it.",
    );
  });

  it("groups the rows, and leaves an empty group out", () => {
    const groups = grantGroups(grantRows(d02(), copilot, null, NOW, TZ));
    assert.deepEqual(
      groups.map((g) => [
        agentGrantCopy.groups[g.group],
        g.rows.map((r) => r.action),
      ]),
      [
        [
          "Work orders",
          [
            "planWorkOrders",
            "editWorkOrders",
            "overridePriority",
            "moveWorkOrderStatus",
            "commentOnWorkOrders",
          ],
        ],
        ["Requests", ["sendAppRequest", "triageRequests"]],
        ["Assets and meters", ["editAssetsAndLocations", "recordMeterReading"]],
      ],
    );
    assert.deepEqual(
      grantGroups([{ action: "recordMeterReading" as const }]).map(
        (g) => g.group,
      ),
      ["assets"],
    );
  });

  it("says what a switched-on row does, with the reader's name or the Admin's", () => {
    const rows = grantRows(d02(), copilot, null, NOW, TZ);
    assert.deepEqual(
      rows.map((r) => [r.on, r.line]),
      [
        [
          true,
          "Assigns and schedules directly. New work orders are still proposals.",
        ],
        [false, "Proposals only"],
        [true, "Writes directly. Recorded with your name, 2 Dec."],
        [false, "Proposals only"],
        [false, "Proposals only"],
        [false, "Proposals only"],
        [false, "Proposals only"],
        [false, "Proposals only"],
        [false, "Proposals only"],
      ],
    );
    const theirs = grantSites({
      ...copilot,
      grants: [
        {
          site_id: D02,
          code: "D02",
          grants: [
            {
              action: "overridePriority",
              given_at: "2026-12-02T15:00:00.000Z",
              given_by_name: "Sam Kim",
              given_by_you: false,
            },
          ],
        },
      ],
    })[0];
    assert.ok(theirs);
    assert.equal(
      grantRows(theirs, copilot, null, NOW, TZ)[2]?.line,
      "Writes directly. Recorded with Sam Kim’s name, 2 Dec.",
    );
  });

  it("says what commenting directly does, for the program and once switched on (#1473)", () => {
    const rows = grantRows(
      d02(),
      copilot,
      { kind: "grant", site_id: D02, action: "commentOnWorkOrders", on: true },
      NOW,
      TZ,
    );
    assert.equal(
      rows.find((r) => r.action === "commentOnWorkOrders")?.line,
      "Posts directly, marked as written by Plant Copilot. People it mentions are told.",
    );
  });

  it("distinguishes configured from effective grants and keeps reviewed switches on", () => {
    const grants = [
      { ...d02().grants[0]!, action: "sendAppRequest" as const },
      { ...d02().grants[0]!, action: "triageRequests" as const },
    ];
    const legacy = { ...d02(), grants };
    const reviewed = {
      ...legacy,
      reviewedActions: ["sendAppRequest", "triageRequests"] as const,
    };
    const withPolicy = (actions: (typeof grants)[number]["action"][]) => ({
      ...copilot,
      grants: [
        { site_id: D02, code: "D02", grants, reviewed_actions: actions },
      ],
    });
    const rows = (site: typeof legacy) =>
      grantRows(site, copilot, null, NOW, TZ)
        .filter((row) => grants.some((grant) => grant.action === row.action))
        .map(({ on, line }) => [on, line]);

    assert.deepEqual(rows(legacy), [
      [
        true,
        "Sends them straight to triage. A person still approves each one.",
      ],
      [
        true,
        "Merges and rejects directly. Approving a request is still a proposal.",
      ],
    ]);
    assert.deepEqual(rows(reviewed), [
      [true, "Grant saved. This change still needs a person to confirm it."],
      [true, "Grant saved. This change still needs a person to confirm it."],
    ]);
    assert.deepEqual(rows({ ...reviewed, grants: [] }), [
      [false, "Proposals only"],
      [false, "Proposals only"],
    ]);
    assert.equal(siteGrantCount(withPolicy([]), D02), "2 direct-write grants");
    assert.equal(
      siteGrantCount(withPolicy(["sendAppRequest"]), D02),
      "1 direct-write grant · 2 configured grants",
    );
    assert.equal(
      siteGrantCount(withPolicy(["sendAppRequest", "triageRequests"]), D02),
      "Proposals only · 2 configured grants",
    );
    assert.equal(
      agentGrantToast(copilot.name, "sendAppRequest", "D02", true),
      "Plant Copilot now sends requests straight to triage at D02.",
    );
    assert.equal(
      agentGrantToast(copilot.name, "sendAppRequest", "D02", true, true),
      "Grant saved for Plant Copilot at D02: Raise requests. A person still confirms each change.",
    );
  });

  it("keeps grants configured when revoked keys or ended access prevent writes", () => {
    const revoked = { at: NOW.toISOString(), by_name: "Priya Natarajan" };
    const site = d02();
    for (const agent of [
      { ...copilot, keys: [], revoked },
      {
        ...copilot,
        acts_for: {
          id: "someone",
          name: "Sample Person",
          access_ended_at: NOW.toISOString(),
        },
      },
    ]) {
      for (const reviewedActions of [[], ["sendAppRequest"] as const]) {
        const rows = grantRows(
          { ...site, reviewedActions },
          agent,
          {
            kind: "grant",
            site_id: D02,
            action: "sendAppRequest",
            on: true,
          },
          NOW,
          TZ,
        );
        assert.equal(
          rows.find((row) => row.action === "sendAppRequest")?.line,
          "Grant saved. The agent cannot write while its keys are off.",
        );
        assert.equal(
          rows.find((row) => row.action === "sendAppRequest")?.on,
          true,
        );
      }
    }
    const withSpare = { ...copilot, revoked_keys: true };
    const active = grantRows(site, withSpare, null, NOW, TZ);
    assert.equal(
      active[0]?.line,
      "Assigns and schedules directly. New work orders are still proposals.",
    );
  });

  it("shows a running save in its new position on that row only", () => {
    const rows = grantRows(
      d02(),
      copilot,
      { kind: "grant", site_id: D02, action: "editWorkOrders", on: true },
      NOW,
      TZ,
    );
    assert.deepEqual(
      rows.map((r) => [r.on, r.saving]),
      [
        [true, false],
        [true, true],
        [true, false],
        [false, false],
        [false, false],
        [false, false],
        [false, false],
        [false, false],
        [false, false],
      ],
    );
    assert.equal(
      rows[1]?.line,
      "Writes work type, sub-type and estimate directly. Titles and descriptions are still proposals.",
    );
    const elsewhere = grantRows(
      d02(),
      copilot,
      { kind: "grant", site_id: FW1, action: "editWorkOrders", on: true },
      NOW,
      TZ,
    );
    assert.equal(elsewhere[1]?.on, false);
  });

  it("keeps each saved position while read-only, every row Paused", () => {
    const paused = {
      ...copilot,
      read_only: { at: NOW.toISOString(), by_name: "Sam Kim" },
    };
    const rows = grantRows(d02(), paused, null, NOW, TZ);
    assert.deepEqual(
      rows.map((r) => [r.on, r.line]),
      [
        [true, "Paused"],
        [false, "Paused"],
        [true, "Paused"],
        [false, "Paused"],
        [false, "Paused"],
        [false, "Paused"],
        [false, "Paused"],
        [false, "Paused"],
        [false, "Paused"],
      ],
    );
    assert.equal(readOnlyOn(paused, null), true);
    assert.equal(readOnlyOn(paused, { kind: "read_only", on: false }), false);
    assert.equal(
      grantRows(d02(), copilot, { kind: "read_only", on: true }, NOW, TZ)[0]
        ?.line,
      "Paused",
    );
  });

  it("counts the writes agents can't make yet, from the agent's role", () => {
    assert.match(
      notYetSummary(d02()) ?? "",
      /^\d+ more a Planner can do · not yet for agents$/,
    );
  });

  it("always lists the never-granted rows, Approve a document last", () => {
    const never = neverRows(copilot).map((r) => r.label);
    assert.equal(never.length, 9);
    assert.equal(never[0], "Approve a safety procedure");
    assert.equal(never.at(-1), "Approve a document");
  });

  it("names the work order exception only where its grant shows above (#1473)", () => {
    const line = (agent: AgentDetail) =>
      neverRows(agent).find((r) => r.action === "commentOnRecords")?.line;
    assert.equal(
      line(copilot),
      "A person always does this, except on a work order, which has its own grant above.",
    );
    const viewer = {
      ...copilot,
      sites: copilot.sites.map((s) => ({ ...s, roles: ["Viewer" as const] })),
    };
    assert.equal(line(viewer), "A person always does this");
    const others = neverRows(copilot).filter(
      (r) => r.action !== "commentOnRecords",
    );
    assert.ok(others.every((r) => r.line === "A person always does this"));
  });

  it("counts grants on the roles row only where the reader sees them", () => {
    assert.equal(siteGrantCount(copilot, D02), "2 direct-write grants");
    assert.equal(siteGrantCount(copilot, FW1), "Proposals only");
    assert.equal(siteGrantCount(copilot, "elsewhere"), null);
  });

  it("knows an agent with no roles left from one whose sites the reader can't grant at", () => {
    assert.equal(holdsAnyRole(copilot), true);
    assert.equal(holdsAnyRole({ company_role: null, sites: [] }), false);
    assert.equal(holdsAnyRole({ company_role: "Planner", sites: [] }), true);
  });

  it("says why Hum refused a grant, and nothing for other failures", () => {
    assert.equal(
      grantRefusal({ error: "role_refused", reason: "server words" }),
      "The agent’s role at this site can’t do this. A grant never goes past the agent’s role.",
    );
    assert.equal(grantRefusal({ error: "not_allowed" }), null);
  });
});

describe("an agent's People row (#573)", () => {
  const row = { key_endings: ["7Q2m"], read_only: false, grant_count: 2 };

  it("shows one pill: Key revoked, then Read-only; else its grant count", () => {
    assert.deepEqual(agentRowMeta(row, "Key revoked"), {
      kind: "text",
      text: "2 direct-write grants",
    });
    assert.deepEqual(agentRowMeta({ ...row, grant_count: 0 }, "Key revoked"), {
      kind: "text",
      text: "Proposals only",
    });
    assert.deepEqual(agentRowMeta({ ...row, read_only: true }, "Key revoked"), {
      kind: "pill",
      icon: "hold",
      text: "Read-only",
    });
    assert.deepEqual(
      agentRowMeta({ ...row, read_only: true, key_endings: [] }, "Key revoked"),
      { kind: "pill", icon: "lock", text: "Key revoked" },
    );
  });

  it("shows no count to a reader who isn't Admin at the site", () => {
    assert.equal(
      agentRowMeta({ ...row, grant_count: null }, "Key revoked"),
      null,
    );
    assert.equal(agentRowMeta({ key_endings: ["7Q2m"] }, "Key revoked"), null);
  });

  it("shows Key off or Keys off while the person's access has ended, after Key revoked and before Read-only (#1008)", () => {
    const acts_for = {
      id: "p1",
      name: "Lena Okafor",
      access_ended_at: "2026-12-08T15:00:00.000Z",
    };
    assert.deepEqual(
      agentRowMeta({ ...row, acts_for, read_only: true }, "Key revoked"),
      { kind: "pill", icon: "person", text: "Key off" },
    );
    assert.deepEqual(
      agentRowMeta(
        { ...row, acts_for, key_endings: ["7Q2m", "4KdW"] },
        "Key revoked",
      ),
      { kind: "pill", icon: "person", text: "Keys off" },
    );
    assert.deepEqual(
      agentRowMeta({ ...row, acts_for, key_endings: [] }, "Key revoked"),
      { kind: "pill", icon: "lock", text: "Key revoked" },
    );
    assert.deepEqual(
      agentRowMeta(
        { ...row, acts_for: { ...acts_for, access_ended_at: null } },
        "Key revoked",
      ),
      { kind: "text", text: "2 direct-write grants" },
    );
  });
});

describe("Last activity (#553, #573)", () => {
  const wrote: AgentActivityItem = {
    kind: "wrote",
    id: "e1",
    work_order_id: "w1",
    code: "WO-1051",
    fields: ["scheduled_day"],
    at: "2026-12-09T15:12:00.000Z",
    outcome: null,
  };
  const proposed: AgentActivityItem = {
    kind: "proposed",
    id: "p1",
    work_order_id: "w2",
    code: "WO-1042",
    fields: ["estimated_hours", "scheduled_day", "lead_id"],
    at: "2026-12-09T14:12:00.000Z",
    outcome: { state: "confirmed", by_name: "Priya Nair" },
  };

  it("reads the last change and the recent entries with their outcomes", () => {
    const view = lastActivity(
      { activity: { last_change: wrote, recent: [wrote, proposed] } },
      NOW,
      TZ,
    );
    assert.equal(view.lastChange, "Wrote a change to WO-1051 · 09:12");
    assert.deepEqual(view.recent, [
      {
        id: "e1",
        line: "Wrote · Scheduled · WO-1051 · 09:12",
        outcome: null,
      },
      {
        id: "p1",
        line: "Proposed · 3 fields · WO-1042 · 08:12",
        outcome: "Confirmed by Priya Nair",
      },
    ]);
  });

  it("has no last change yet for an agent that only reads", () => {
    assert.deepEqual(lastActivity({}, NOW, TZ), {
      lastChange: null,
      recent: [],
    });
  });
});

describe("a work order field an agent set (#573)", () => {
  const granted = [
    {
      field: "estimated_hours",
      agent_id: "a1",
      agent_name: "Plant Copilot",
      at: "2026-12-09T15:12:00.000Z",
    },
  ];

  it("reads Written by … under grant, with the time apart", () => {
    assert.deepEqual(
      fieldMarkOf(undefined, granted, ["estimated_hours"], NOW, TZ),
      { text: "Written by Plant Copilot under grant · ", time: "09:12" },
    );
    assert.equal(fieldMarkOf(undefined, granted, ["title"], NOW, TZ), null);
  });

  it("keeps a confirmed proposal's line where a proposal set the field", () => {
    const mark = fieldMarkOf(
      [
        {
          field: "scheduled_day",
          proposal_id: "p1",
          agent_name: "Plant Copilot",
          by_name: "Priya Nair",
          edited: false,
          proposed: { value: "2026-12-11", names: [] },
        },
      ],
      granted,
      ["scheduled_day", "estimated_hours"],
      NOW,
      TZ,
    );
    assert.equal(mark?.time, null);
    assert.match(mark?.text ?? "", /Plant Copilot/);
    assert.doesNotMatch(mark?.text ?? "", /under grant/);
  });
});

describe("a request an agent decided (#575)", () => {
  const decided = {
    state: "merged" as const,
    decided_at: "2026-12-09T15:12:00.000Z",
  };
  const agent = { agent_id: "a1", agent_name: "Plant Copilot" };

  it("names who confirmed the agent's proposal", () => {
    assert.deepEqual(
      requestMarkOf(
        {
          ...decided,
          agent_decision: {
            ...agent,
            proposal_id: "p1",
            confirmed_by_name: "Priya Nair",
          },
        },
        NOW,
        TZ,
      ),
      {
        text: "Proposed by Plant Copilot · confirmed by Priya Nair",
        time: null,
      },
    );
  });

  it("reads Written by … under grant for a granted merge or reject", () => {
    assert.deepEqual(
      requestMarkOf(
        {
          ...decided,
          agent_decision: {
            ...agent,
            proposal_id: null,
            confirmed_by_name: null,
          },
        },
        NOW,
        TZ,
      ),
      { text: "Written by Plant Copilot under grant · ", time: "09:12" },
    );
  });

  it("has no mark when a person decided, or the request still waits", () => {
    assert.equal(requestMarkOf(decided, NOW, TZ), null);
    assert.equal(
      requestMarkOf(
        {
          state: "sent",
          decided_at: null,
          agent_decision: {
            ...agent,
            proposal_id: null,
            confirmed_by_name: null,
          },
        },
        NOW,
        TZ,
      ),
      null,
    );
  });
});
