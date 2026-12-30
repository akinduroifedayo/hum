import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  AGENT_WRITES_HEADER,
  agentWrites,
  can,
  type LaterWrite,
  parseAgentProposalDecision,
  parseAgentProposalDetail,
  parseAgentProposalQueue,
  parseAgentWithKey,
  parseGuestInvited,
  parsePhoneSignIn,
  parseWaitingCounts,
  type Role,
  roles,
} from "@hum/session";
import { createAgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";
import {
  type Answer,
  commentIn,
  errorOf,
  objectOf,
  proposalIn,
  read,
  workOrderIn,
} from "./answers.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// What a program may write and what a person may confirm, where the two kinds
// M6 added meet: comments (#1473) and meter readings (#1472). Every expected
// answer is written down from the Role table and the API, MCP and Comments
// rules (`specs/hum-v1.md`). Invented sample data only.

type Headers = Record<string, string>;
type Place = "north" | "south";
/** What a write did, or the code it was refused with. */
type Got = "written" | "proposal" | "role_refused" | "not_found";

const COMMENTS = "commentOnWorkOrders";
const READINGS = "recordMeterReading";
const reason = "The run log shows the same fault twice";

/** Two sites, each with a work order and a meter, and nobody at them yet. */
async function start() {
  const h = await startSyncHarness();
  const { relay: _, ...rest } = services(h.appPool);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...rest,
      agents: createAgentsService({ pool: h.appPool, callsPerMinute: 10_000 }),
    },
  });
  const ada = h.bearer((await h.signIn(h.admin)).token);
  const callers = new Map<string, { id: string; headers: Headers }>();
  const site = {
    north: (await h.createSite("North Works", [])).id,
    south: (await h.createSite("South Works", [])).id,
  };
  const order = { north: "", south: "" };
  const meter = { north: "", south: "" };
  let readings = 0;

  async function call(
    headers: Headers,
    method: string,
    path: string,
    body?: object,
  ): Promise<Answer> {
    const res = await app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders(headers),
        ...(body && { body: JSON.stringify(body) }),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
    return {
      from: `${method} ${path}`,
      status: res.status,
      body: await res.json(),
    };
  }
  async function tool(
    headers: Headers,
    name: string,
    args: object,
  ): Promise<Answer> {
    const res = await app.request(
      "http://hum.test/api/mcp",
      {
        method: "POST",
        headers: {
          ...headers,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-11-25",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: { call_id: randomUUID(), ...args } },
        }),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
    const data = (await res.text())
      .split("\n")
      .find((line) => line.startsWith("data: {"));
    const { result } = JSON.parse(data?.slice(6) as string);
    return {
      from: `MCP ${name}`,
      status: res.status,
      body: JSON.parse(result.content[0].text),
    };
  }

  const as = (name: string) => callers.get(name)?.headers as Headers;
  const idOf = (name: string) => callers.get(name)?.id as string;

  /** A person with a role at each site named, or one for the whole company. */
  async function person(
    name: string,
    at: Partial<Record<Place, Role>>,
    company?: Role,
  ) {
    const id = await h.person(`${name} Sample`, company);
    for (const [place, role] of Object.entries(at))
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: site[place as Place],
          person_id: id,
          roles: [role],
        }),
      );
    callers.set(name, {
      id,
      headers: h.bearer((await h.signIn(id)).token),
    });
  }
  /** A contractor guest at North Works, assigned to `work`. */
  async function guest(name: string, work: string) {
    const invited = await call(ada, "POST", `/api/sites/${site.north}/guests`, {
      name: `${name} Sample`,
      email: `${name.toLowerCase()}.guest@example.test`,
      ends_on: "2099-12-31",
    });
    assert.equal(invited.status, 201, JSON.stringify(invited.body));
    const joined = await call(
      {},
      "POST",
      `/api/links/${read(invited, parseGuestInvited).link.token}`,
      {
        device_id: randomUUID(),
        client: "phone",
        password: "sample password for guests",
      },
    );
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    const { session, token } = read(joined, parsePhoneSignIn);
    const { id } = session.person;
    callers.set(name, { id, headers: h.bearer(token) });
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "work_order", work, {
        assignee_ids: JSON.stringify([id]),
      }),
    );
  }
  async function program(name: string, at: Partial<Record<Place, Role>>) {
    const added = await call(ada, "POST", "/api/agents", {
      name,
      kind: "agent",
      acts_for_id: null,
      sites: Object.entries(at).map(([place, role]) => ({
        site_id: site[place as Place],
        roles: [role],
      })),
      company_role: null,
    } satisfies AddAgentRequest);
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const { agent, key } = read(added, parseAgentWithKey);
    callers.set(name, {
      id: agent.id,
      headers: { authorization: `Bearer ${key.key}` },
    });
  }
  const grant = (name: string, action: string, on = true) =>
    call(ada, "PUT", `/api/agents/${idOf(name)}/grants`, {
      site_id: site.north,
      action,
      on,
    });
  async function makeOrder(place: Place, title: string): Promise<string> {
    const location = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: site[place], name: "Bay 2" }),
    );
    const made = await call(
      as("Priya"),
      "POST",
      `/api/sites/${site[place]}/work-orders`,
      {
        asset_id: null,
        location_id: location.id,
        title,
        work_type: "corrective",
        urgency: "normal",
      },
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return workOrderIn(made);
  }

  const newComment = (name: string, place: Place, body: string, more = {}) =>
    call(as(name), "POST", `/api/work-orders/${order[place]}/comments`, {
      body,
      reason,
      ...more,
    });
  const reading = () => ({
    value: 1000 + ++readings,
    recorded_at: new Date(
      Date.now() - 3_600_000 + readings * 1000,
    ).toISOString(),
    reason,
  });
  const newReading = (name: string, place: Place) =>
    call(
      as(name),
      "POST",
      `/api/sites/${site[place]}/meters/${meter[place]}/readings`,
      reading(),
    );

  await person("Priya", { north: "Planner", south: "Planner" });
  for (const place of ["north", "south"] as const) {
    order[place] = await makeOrder(place, "Belt slips at speed");
    const asset = await withActor(h.pool, h.admin, async (tx) =>
      createRecord(tx, "asset", {
        site_id: site[place],
        location_id: (
          await createRecord(tx, "location", {
            site_id: site[place],
            name: "Pump room",
          })
        ).id,
        name: "Feed pump P-101",
      }),
    );
    const made = await call(
      ada,
      "POST",
      `/api/sites/${site[place]}/assets/${asset.id}/meters`,
      { name: "Run hours", kind: "hours", unit: "hr", flag_multiple: 10 },
    );
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const { id } = objectOf(objectOf(made.body, made.from).meter, made.from);
    assert.ok(typeof id === "string", `${made.from}: no meter.id`);
    meter[place] = id;
  }
  return {
    h: h as SyncHarness,
    ada,
    site,
    order,
    meter,
    call,
    tool,
    as,
    idOf,
    person,
    guest,
    program,
    grant,
    makeOrder,
    newComment,
    newReading,
    reading,
  };
}
type Plant = Awaited<ReturnType<typeof start>>;

/** An answer over the API or MCP: what was done, or the code it was refused with. */
const got = ({ from, body }: Answer): unknown => {
  const { written, proposal, error } = objectOf(body, from);
  return written ? "written" : proposal ? "proposal" : error;
};

describe("the roles that comment and the roles that record readings (#1473)", () => {
  it("are such that no built-in role records readings and can't comment", () => {
    const only = (yes: Parameters<typeof can>[1], no: typeof yes) =>
      roles.filter((r) => can(r, yes) && !can(r, no));
    assert.deepEqual(only("recordMeterReading", "commentOnRecords"), []);
    assert.deepEqual(only("commentOnRecords", "recordMeterReading"), [
      "Storekeeper",
      "Manager",
      "Admin",
    ]);
  });
});

describe("what a program gets for its role, its site and its grants (#1473)", () => {
  /**
   * `grants` are given at North Works only. Each answer is for North Works,
   * then South Works. An edit is of a comment of its own at North Works: it
   * waits or is written as a new comment is, and a withdrawal needs no grant.
   */
  const CASES: {
    north: Role;
    south?: Role;
    grants?: string[];
    /** The role at North Works after the grants were given. */
    since?: Role;
    comment: [Got, Got];
    reading: [Got, Got];
    edit?: Got;
  }[] = [
    // Technician: both. Storekeeper: comments only. Viewer: neither.
    {
      north: "Technician",
      south: "Storekeeper",
      comment: ["proposal", "proposal"],
      reading: ["proposal", "role_refused"],
      edit: "proposal",
    },
    {
      north: "Technician",
      south: "Storekeeper",
      grants: [COMMENTS],
      comment: ["written", "proposal"],
      reading: ["proposal", "role_refused"],
      edit: "written",
    },
    {
      north: "Technician",
      south: "Technician",
      grants: [READINGS],
      comment: ["proposal", "proposal"],
      reading: ["written", "proposal"],
      edit: "proposal",
    },
    {
      north: "Technician",
      south: "Viewer",
      grants: [COMMENTS, READINGS],
      comment: ["written", "role_refused"],
      reading: ["written", "role_refused"],
      edit: "written",
    },
    {
      north: "Storekeeper",
      south: "Technician",
      comment: ["proposal", "proposal"],
      reading: ["role_refused", "proposal"],
      edit: "proposal",
    },
    {
      north: "Storekeeper",
      south: "Technician",
      grants: [COMMENTS],
      comment: ["written", "proposal"],
      reading: ["role_refused", "proposal"],
      edit: "written",
    },
    {
      north: "Viewer",
      south: "Technician",
      comment: ["role_refused", "proposal"],
      reading: ["role_refused", "proposal"],
    },
    // With no role at the other site it reads no work order there, so none is
    // found; a reading's address names the site itself, which refuses the role.
    {
      north: "Supervisor",
      grants: [COMMENTS, READINGS],
      comment: ["written", "not_found"],
      reading: ["written", "role_refused"],
      edit: "written",
    },
    // A grant never gives more than the role has now.
    {
      north: "Technician",
      south: "Technician",
      grants: [COMMENTS, READINGS],
      since: "Storekeeper",
      comment: ["written", "proposal"],
      reading: ["role_refused", "proposal"],
      edit: "written",
    },
    {
      north: "Technician",
      south: "Technician",
      grants: [COMMENTS, READINGS],
      since: "Viewer",
      comment: ["role_refused", "proposal"],
      reading: ["role_refused", "proposal"],
      edit: "role_refused",
    },
  ];
  let p: Plant;
  before(async () => {
    p = await start();
  });
  after(() => p?.h.close());

  for (const [index, c] of CASES.entries()) {
    const role = c.since ? `${c.north}, then ${c.since}` : c.north;
    const grants = c.grants?.join(" and ") ?? "no grant";
    it(`${role} with ${grants}; ${c.south ?? "no role"} at the other site`, async () => {
      const name = `Bot ${index}`;
      const { north, south, grants = [], since } = c;
      await p.program(name, { north, ...(south && { south }) });
      let own = "";
      if (c.edit) {
        assert.equal((await p.grant(name, COMMENTS)).status, 200);
        const first = await p.newComment(name, "north", "First words");
        own = commentIn(first);
        assert.equal((await p.grant(name, COMMENTS, false)).status, 200);
      }
      for (const action of grants)
        assert.equal((await p.grant(name, action)).status, 200);
      if (since)
        await withActor(p.h.pool, p.h.admin, async (tx) => {
          const { rows } = await tx.client.query<{ id: string }>(
            "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
            [p.idOf(name), p.site.north],
          );
          await updateRecord(tx, "site_member", rows[0]?.id as string, {
            roles: [since],
          });
        });

      const places = ["north", "south"] as const;
      const words = (how: string) => ({
        body: `Seen again, by ${how}`,
        reason,
      });
      for (const [i, place] of places.entries()) {
        assert.equal(
          got(await p.newComment(name, place, "Seen again, by the API")),
          c.comment[i],
          `comment at ${place}`,
        );
        assert.equal(
          got(
            await p.tool(p.as(name), "propose_work_order_comment", {
              work_order_id: p.order[place],
              ...words("MCP"),
            }),
          ),
          c.comment[i],
          `comment at ${place}, MCP`,
        );
        assert.equal(
          got(await p.newReading(name, place)),
          c.reading[i],
          `reading at ${place}`,
        );
        assert.equal(
          got(
            await p.tool(p.as(name), "propose_meter_reading", {
              site_id: p.site[place],
              meter_id: p.meter[place],
              ...p.reading(),
            }),
          ),
          c.reading[i],
          `reading at ${place}, MCP`,
        );
      }
      if (!c.edit) return;
      const at = `/api/work-orders/${p.order.north}/comments/${own}`;
      const edit = await p.call(p.as(name), "PATCH", at, words("the API"));
      assert.equal(got(edit), c.edit, "edit");
      const byTool = await p.tool(
        p.as(name),
        "propose_work_order_comment_edit",
        { work_order_id: p.order.north, comment_id: own, ...words("MCP") },
      );
      assert.equal(got(byTool), c.edit, "edit, MCP");
      const withdrawn = await p.call(p.as(name), "POST", `${at}/withdraw`);
      assert.equal(
        got(withdrawn),
        c.edit === "role_refused" ? "role_refused" : "written",
        "withdrawal",
      );
    });
  }

  it("a grant is refused where the role lacks the row, and each covers its own kind", async () => {
    await p.program("Store Bot", { north: "Storekeeper" });
    await p.program("Report Bot", { north: "Viewer" });
    for (const [name, action, status] of [
      ["Store Bot", COMMENTS, 200],
      ["Store Bot", READINGS, 403],
      ["Report Bot", COMMENTS, 403],
      ["Report Bot", READINGS, 403],
    ] as const) {
      const res = await p.grant(name, action);
      assert.equal(res.status, status, `${name}: ${action}`);
      if (status === 403) assert.equal(errorOf(res), "role_refused");
    }
  });
});

describe("what a person sees, counts and may confirm (#1473)", () => {
  /** The kinds a person may confirm at each site, and what any other answers there. */
  const PEOPLE: {
    name: string;
    who: string;
    north: LaterWrite[];
    south: LaterWrite[];
    other: Record<Place, "role_refused" | "not_found">;
  }[] = [
    {
      name: "Tess",
      who: "a Technician here",
      north: ["comment", "comment_edit", "meter_reading"],
      south: [],
      other: { north: "role_refused", south: "not_found" },
    },
    {
      name: "Stan",
      who: "a Storekeeper here, who records no readings",
      north: ["comment", "comment_edit"],
      south: [],
      other: { north: "role_refused", south: "not_found" },
    },
    {
      name: "Vic",
      who: "a Viewer here",
      north: [],
      south: [],
      other: { north: "role_refused", south: "not_found" },
    },
    {
      name: "Sue",
      who: "a Technician at the other site only",
      north: [],
      south: ["comment", "meter_reading"],
      other: { north: "not_found", south: "role_refused" },
    },
    {
      name: "Bo",
      who: "a Storekeeper here and a Technician there",
      north: ["comment", "comment_edit"],
      south: ["comment", "meter_reading"],
      other: { north: "role_refused", south: "role_refused" },
    },
    {
      name: "Mona",
      who: "a Manager of the whole company",
      north: ["comment", "comment_edit"],
      south: ["comment"],
      other: { north: "role_refused", south: "role_refused" },
    },
    {
      name: "Remy",
      who: "a Requester, who reads no work order",
      north: [],
      south: [],
      other: { north: "not_found", south: "not_found" },
    },
    {
      name: "Gus",
      who: "a guest assigned to that work order",
      north: [],
      south: [],
      other: { north: "not_found", south: "not_found" },
    },
  ];
  /** What a client says it reads, and so may be shown. */
  const CLIENTS: [string, string | null, LaterWrite[]][] = [
    [
      "every kind",
      agentWrites.join(),
      ["comment", "comment_edit", "meter_reading"],
    ],
    ["readings", "meter_reading", ["meter_reading"]],
    ["comments", "comment", ["comment"]],
    ["edits", "comment_edit", ["comment_edit"]],
    ["comments and edits", "comment,comment_edit", ["comment", "comment_edit"]],
    ["none of them", null, []],
  ];
  let p: Plant;
  const proposals = new Map<
    string,
    { place: Place; kind: LaterWrite; seen: object }
  >();

  before(async () => {
    p = await start();
    await p.person("Tess", { north: "Technician" });
    await p.person("Stan", { north: "Storekeeper" });
    await p.person("Vic", { north: "Viewer" });
    await p.person("Sue", { south: "Technician" });
    await p.person("Bo", { north: "Storekeeper", south: "Technician" });
    await p.person("Mona", {}, "Manager");
    await p.person("Remy", { north: "Requester" });
    await p.guest("Gus", p.order.north);
    await p.guest("Hal", await p.makeOrder("north", "Guard rattles"));
    await p.program("Line Watch", { north: "Technician", south: "Technician" });
    await p.grant("Line Watch", COMMENTS);
    const own = commentIn(
      await p.newComment("Line Watch", "north", "First words"),
    );
    await p.grant("Line Watch", COMMENTS, false);
    const waits = async (
      place: Place,
      kind: LaterWrite,
      seenBy: string,
      sent: Answer,
    ) => {
      assert.equal(sent.status, 202, JSON.stringify(sent.body));
      const id = proposalIn(sent);
      const page = await p.call(
        { ...p.as(seenBy), [AGENT_WRITES_HEADER]: agentWrites.join() },
        "GET",
        `/api/agent-proposals/${id}`,
      );
      proposals.set(id, {
        place,
        kind,
        seen: read(page, parseAgentProposalDetail).proposal.seen,
      });
    };
    for (const [place, seenBy] of [
      ["north", "Tess"],
      ["south", "Sue"],
    ] as const) {
      await waits(
        place,
        "comment",
        seenBy,
        await p.newComment("Line Watch", place, "Seen again"),
      );
      await waits(
        place,
        "meter_reading",
        seenBy,
        await p.newReading("Line Watch", place),
      );
    }
    await waits(
      "north",
      "comment_edit",
      "Tess",
      await p.call(
        p.as("Line Watch"),
        "PATCH",
        `/api/work-orders/${p.order.north}/comments/${own}`,
        { body: "Better words", reason },
      ),
    );
  });
  after(() => p?.h.close());

  for (const person of PEOPLE)
    it(`${person.name}, ${person.who}`, async () => {
      for (const [client, header, reads] of CLIENTS) {
        const headers = {
          ...p.as(person.name),
          ...(header && { [AGENT_WRITES_HEADER]: header }),
        };
        const label = `a client that reads ${client}`;
        let listed = 0;
        for (const place of ["north", "south"] as const) {
          const queue = await p.call(
            headers,
            "GET",
            `/api/sites/${p.site[place]}/agent-proposals`,
          );
          const shown =
            queue.status === 200
              ? read(queue, parseAgentProposalQueue).proposals.map(
                  (q) => q.kind,
                )
              : [];
          const expected = person[place].filter((kind) => reads.includes(kind));
          assert.deepEqual(shown.sort(), expected.sort(), `${label}, ${place}`);
          if (person.other[place] === "not_found")
            assert.equal(queue.status, 404, label);
          listed += expected.length;
        }
        const counts = await p.call(
          headers,
          "GET",
          "/api/notifications/waiting",
        );
        assert.equal(
          read(counts, parseWaitingCounts).agent_proposals?.count ?? 0,
          listed,
          `${label}, the count`,
        );

        // What a client reads is what it is shown, never what its person may do.
        for (const [id, waiting] of proposals) {
          const { place, kind, seen } = waiting;
          const at = `/api/agent-proposals/${id}`;
          const confirm = await p.call(headers, "POST", `${at}/confirm`, {
            seen,
          });
          const may = person[place].includes(kind);
          assert.equal(
            confirm.status === 200 ? "confirmed" : errorOf(confirm),
            may ? "confirmed" : person.other[place],
            `${label} confirms ${kind} at ${place}`,
          );
          if (may) {
            // The next confirm is a new one, so it sends what this Undo gave.
            const undone = await p.call(headers, "POST", `${at}/undo`);
            assert.equal(undone.status, 200);
            waiting.seen = read(
              undone,
              parseAgentProposalDecision,
            ).proposal.seen;
          }
        }
      }
    });

  // Comments rule 3: anyone who can read the record, and nobody else.
  for (const [name, who, may] of [
    ["Tess", "a Technician here", true],
    ["Vic", "a Viewer here", true],
    ["Mona", "a Manager of the whole company", true],
    ["Gus", "a guest assigned to it", true],
    ["Hal", "a guest on other work", false],
    ["Sue", "a Technician at the other site only", false],
    ["Remy", "a Requester", false],
  ] as const)
    it(`${may ? "mentions" : "refuses a mention of"} ${name}, ${who}`, async () => {
      const mention = (text: string) => ({
        mentions: [
          {
            kind: "person",
            id: p.idOf(name),
            label: `${name} Sample`,
            at: text.indexOf("@"),
          },
        ],
      });
      const words = `Ask @${name} Sample first`;
      const refused = "mention_refused";
      const send = async () => {
        const res = await p.newComment(
          "Line Watch",
          "north",
          words,
          mention(words),
        );
        return got(res);
      };
      assert.equal(await send(), may ? "proposal" : refused);
      await p.grant("Line Watch", COMMENTS);
      assert.equal(await send(), may ? "written" : refused);
      await p.grant("Line Watch", COMMENTS, false);

      const plain = await p.newComment("Line Watch", "north", "Ask first");
      const confirm = await p.call(
        { ...p.as("Tess"), [AGENT_WRITES_HEADER]: agentWrites.join() },
        "POST",
        `/api/agent-proposals/${proposalIn(plain)}/confirm`,
        { seen: {}, edits: { comment: words }, ...mention(words) },
      );
      assert.equal(
        confirm.status === 200 ? "confirmed" : errorOf(confirm),
        may ? "confirmed" : refused,
      );
    });
});
