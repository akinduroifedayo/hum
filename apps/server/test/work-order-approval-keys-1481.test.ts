import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import {
  AGENT_WRITES_HEADER,
  agentWrites,
  parseAgentProposalDetail,
  parseAgentWithKey,
  type Role,
} from "@hum/session";
import {
  approve,
  good,
  latest,
  REJECTED,
  reject,
  submit,
} from "./approval-calls.ts";
import {
  as,
  at,
  call,
  cost,
  detailOf,
  edit,
  errorOf,
  h,
  history,
  id,
  input,
  listAt,
  make,
  move,
  NAMES,
  objectAt,
  ok,
  outcomeOf,
  pastUndo,
  push,
  rule,
  rules,
  schedule,
  send,
  setRoles,
  site,
  start,
  statusOf,
  textAt,
  WAITING,
  type Who,
} from "./approval-harness.ts";

// Every way #1474 lets a program move a work order meets the approval that
// waits on it, and so does a person who confirms one (#1481).

interface Program {
  id: string;
  key: Record<string, string>;
}

const why = { reason: "The seal kit arrived" };
const GRANT = "moveWorkOrderStatus";
const WAITS = "work_order_waiting_approval";

let programs = 0;
async function program(roles: Role[], ...grants: string[]): Promise<Program> {
  programs += 1;
  const added = parseAgentWithKey(
    await ok(
      call("Admin", "POST", "/api/agents", {
        name: `Example Program ${programs}`,
        acts_for_id: null,
        sites: [{ site_id: site, roles }],
        company_role: null,
      }),
    ),
  );
  for (const action of grants)
    await ok(
      call("Admin", "PUT", `/api/agents/${added.agent.id}/grants`, {
        site_id: site,
        action,
        on: true,
      }),
    );
  return {
    id: added.agent.id,
    key: { authorization: `Bearer ${added.key.key}` },
  };
}

type Move = { kind: string } & Record<string, unknown>;
type Answer = { status: number; body: unknown };

/** The same move over the API and as the MCP tool, each under the request ID given. */
const byApi = (
  by: Program,
  order: string,
  { kind, ...fields }: Move,
  request: string = randomUUID(),
): Promise<Answer> =>
  send(
    { ...by.key, "x-hum-request-id": request },
    "POST",
    `/api/work-orders/${order}/${kind}`,
    { ...fields, ...why },
  );
async function byMcp(
  by: Program,
  order: string,
  { kind, ...fields }: Move,
  request: string = randomUUID(),
): Promise<Answer> {
  const res = await h.app.request("http://hum.test/api/mcp", {
    method: "POST",
    headers: {
      ...by.key,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-11-25",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "propose_work_order_status",
        arguments: {
          work_order_id: order,
          move: kind,
          ...fields,
          ...why,
          call_id: request,
        },
      },
    }),
  });
  const line = (await res.text())
    .split("\n")
    .find((sent) => sent.startsWith("data: {"));
  assert.ok(line, `no MCP answer, status ${res.status}`);
  const result = objectAt(JSON.parse(line.slice(6)), "result");
  const body: unknown = JSON.parse(textAt(result, "content", 0, "text"));
  // The tool's result has no HTTP status: only whether it was refused.
  return { status: result.isError ? 409 : 200, body };
}
const DOORS = [byApi, byMcp];

const refusalIn = ({ status, body }: Answer) => [status, errorOf(body)];
const proposed = async (sent: Promise<Answer>) => {
  const { status, body } = await sent;
  assert.ok(status < 300, `${status} ${JSON.stringify(body)}`);
  return textAt(body, "proposal", "id");
};

const reading = (who: Who) => ({
  ...as(who),
  [AGENT_WRITES_HEADER]: agentWrites.join(","),
});
const shown = async (proposal: string, who: Who) =>
  parseAgentProposalDetail(
    await ok(send(reading(who), "GET", `/api/agent-proposals/${proposal}`)),
  ).proposal;
const confirm = async (proposal: string, who: Who, body: object = {}) =>
  send(reading(who), "POST", `/api/agent-proposals/${proposal}/confirm`, {
    seen: (await shown(proposal, who)).seen,
    ...body,
  });

/** All that a move could leave behind, its proposals included; a phone's own receipt is kept. */
async function traces(order: string) {
  const { rows } = await h.pool.query(
    `SELECT 'work_order' AS part, to_jsonb(w) AS row FROM work_order w WHERE id = $1
     UNION ALL SELECT 'event', to_jsonb(e) FROM work_order_event e WHERE work_order_id = $1
     UNION ALL SELECT 'hold', to_jsonb(x) FROM work_order_hold x WHERE work_order_id = $1
     UNION ALL SELECT 'time', to_jsonb(t) FROM work_order_time t WHERE work_order_id = $1
     UNION ALL SELECT 'approval', to_jsonb(a) FROM work_order_approval a WHERE work_order_id = $1
     UNION ALL SELECT 'proposal', to_jsonb(p) FROM agent_proposal p WHERE work_order_id = $1
     UNION ALL SELECT 'told', to_jsonb(n) FROM hum_event n WHERE record_id = $1
     UNION ALL SELECT 'audit', to_jsonb(l) FROM audit_entry l WHERE record_id = $1
        AND table_name <> 'sync_change' OR after_value ->> 'work_order_id' = $1::text
     ORDER BY 1, 2`,
    [order],
  );
  return rows;
}
/** Sends it, and holds that it changed nothing. */
async function leaves<T>(order: string, sent: () => Promise<T>): Promise<T> {
  const was = await traces(order);
  const answer = await sent();
  assert.deepEqual(await traces(order), was);
  return answer;
}

/** Scheduled work with nothing to wait for yet; `cross` makes the rule ask. */
async function planned(): Promise<{
  order: string;
  cross: () => Promise<void>;
}> {
  const order = await make();
  await schedule(order);
  return {
    order,
    cross: async () => {
      await cost(order, 2600);
      assert.deepEqual(await history(order), ["Big jobs waiting"]);
    },
  };
}
const START: Move = { kind: "start", from: "scheduled" };
/** Puts it on hold before any start, and gives the move that resumes it. */
async function held(order: string): Promise<Move> {
  const { holds } = detailOf(
    await ok(
      move("Technician", order, "hold", {
        from: "scheduled",
        reason_key: "parts",
      }),
    ),
  );
  return { kind: "resume", hold_id: holds.at(-1)?.id };
}

const PLANS: Role[] = ["Planner", "Supervisor"];

const SITUATIONS = {
  "a start": async (order: string) => {
    assert.equal(await statusOf(order), "scheduled");
    return START;
  },
  "a resume before any start": held,
};
for (const [name, begin] of Object.entries(SITUATIONS)) {
  it(`refuses ${name} at every door, and changes nothing`, async () => {
    await rule("Big jobs", { cost_over: 2500 });
    const { order, cross } = await planned();
    const sent = await begin(order);
    const { kind, ...fields } = sent;
    await cross();
    for (const by of [await program(PLANS), await program(PLANS, GRANT)])
      for (const door of DOORS) {
        const refused = await leaves(order, () => door(by, order, sent));
        assert.deepEqual(refusalIn(refused), WAITING);
        const said = JSON.stringify(refused.body);
        for (const person of Object.values(NAMES))
          assert.ok(!said.includes(person), said);
        assert.ok(!said.includes("Big jobs"), said);
      }
    for (const who of ["Technician", "Supervisor"] as const)
      assert.deepEqual(
        refusalIn(await leaves(order, () => move(who, order, kind, fields))),
        WAITING,
        who,
      );
    const queued = await leaves(order, () =>
      push({
        record_id: order,
        fields: { kind, ...fields },
        made_offline: false,
      }),
    );
    assert.deepEqual(outcomeOf(queued), ["refused", WAITS]);
  });

  it(`refuses ${name} a person confirms, as proposed or edited, and keeps the proposal`, async () => {
    const big = await rule("Big jobs", { cost_over: 2500 });
    const { order, cross } = await planned();
    const sent = await begin(order);
    const from = (await statusOf(order)) ?? "";
    const target = sent.kind === "start" ? "in_progress" : "scheduled";
    const [planner, second] = [await program(PLANS), await program(PLANS)];
    const asked = await proposed(byApi(planner, order, sent));
    const other = await proposed(
      byMcp(planner, order, { kind: "cancel", from }),
    );
    // A yes given before the rule began to hold it, still inside its Undo.
    const early = await proposed(byApi(second, order, sent));
    assert.equal((await confirm(early, "Supervisor")).status, 200);
    await cross();

    assert.deepEqual(
      refusalIn(await leaves(order, () => confirm(asked, "Supervisor"))),
      WAITING,
    );
    assert.deepEqual(
      refusalIn(
        await leaves(order, () =>
          confirm(other, "Supervisor", { edits: { status: target } }),
        ),
      ),
      WAITING,
    );
    await pastUndo();
    assert.equal(await statusOf(order), from);
    assert.deepEqual(await history(order), ["Big jobs waiting"]);
    for (const proposal of [asked, early]) {
      const view = await shown(proposal, "Supervisor");
      assert.equal(view.state, "waiting");
      assert.equal(view.may_decide, true);
      assert.equal(view.move?.blocked_code, WAITS);
      assert.match(view.move?.blocked ?? "", /waiting for a person to approve/);
      assert.equal(
        view.move?.returned,
        proposal === early ? view.move?.blocked : null,
      );
    }

    // Once nobody is asked any more, the same proposal goes through.
    await rules("PATCH", `/${big}`, { enabled: false });
    assert.equal((await shown(early, "Supervisor")).move?.blocked, null);
    assert.equal((await confirm(early, "Supervisor")).status, 200);
    await pastUndo();
    assert.equal(await statusOf(order), target);
  });

  it(`refuses ${name} of rejected work at every door with its own code, and lets approved work through`, async () => {
    await rule("Big jobs", { cost_over: 2500 });
    const { order, cross } = await planned();
    const sent = await begin(order);
    const { kind, ...fields } = sent;
    const from = await statusOf(order);
    const target = kind === "start" ? "in_progress" : "scheduled";
    const [planner, trusted] = [
      await program(PLANS),
      await program(PLANS, GRANT),
    ];
    const asked = await proposed(byApi(planner, order, sent));
    await cross();
    await good(reject("Manager", order, "The pump comes first"));

    for (const by of [planner, trusted])
      for (const door of DOORS) {
        const refused = await leaves(order, () => door(by, order, sent));
        assert.deepEqual(refusalIn(refused), REJECTED);
        // The code says it was rejected, never who by or why.
        assert.doesNotMatch(
          JSON.stringify(refused.body),
          /Sample|Big jobs|The pump comes first/,
        );
      }
    for (const who of ["Technician", "Supervisor"] as const)
      assert.deepEqual(
        refusalIn(await leaves(order, () => move(who, order, kind, fields))),
        REJECTED,
        who,
      );
    const queued = await leaves(order, () =>
      push({
        record_id: order,
        fields: { kind, ...fields },
        made_offline: false,
      }),
    );
    assert.deepEqual(outcomeOf(queued), ["refused", REJECTED[1]]);
    assert.deepEqual(
      refusalIn(await leaves(order, () => confirm(asked, "Supervisor"))),
      REJECTED,
    );
    const view = await shown(asked, "Supervisor");
    assert.deepEqual(
      [view.state, view.move?.blocked_code],
      ["waiting", REJECTED[1]],
    );
    assert.equal(await statusOf(order), from);

    // Submitted again it waits, and once approved every door opens.
    await edit(order, { title: "Replace the seal only" });
    await good(submit(order, (await latest(order)).id));
    assert.deepEqual(
      refusalIn(await leaves(order, () => byApi(trusted, order, sent))),
      WAITING,
    );
    await good(approve("Manager", order));
    assert.equal((await confirm(asked, "Supervisor")).status, 200);
    await pastUndo();
    assert.equal(await statusOf(order), target);
    for (const door of DOORS) {
      const next = await planned();
      const again = await begin(next.order);
      await next.cross();
      await good(approve("Manager", next.order));
      assert.equal((await door(trusted, next.order, again)).status, 200);
      assert.equal(await statusOf(next.order), target);
      assert.deepEqual(
        await history(next.order),
        ["Big jobs approved"],
        "it didn't start before approval",
      );
    }
  });
}

it("tells whoever confirms for a program that lost its access that, not that the order was rejected", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const demoted = await program(["Technician"]);
  const { order, cross } = await planned();
  await edit(order, { lead_id: null });
  const asked = await proposed(byApi(demoted, order, START));
  await cross();
  await good(reject("Manager", order));
  await setRoles(demoted.id, "Viewer");
  assert.deepEqual(
    refusalIn(await leaves(order, () => confirm(asked, "Technician"))),
    [403, "role_refused"],
  );
});

it("gives a request sent twice its first answer, refused or started, and does it once", async () => {
  const big = await rule("Big jobs", { cost_over: 2500 });
  for (const door of DOORS) {
    const by = await program(PLANS, GRANT);
    const { order, cross } = await planned();
    await cross();
    const [asked, again] = [randomUUID(), randomUUID()];
    const refused = await door(by, order, START, asked);
    assert.deepEqual(refusalIn(refused), WAITING);
    assert.deepEqual(
      await leaves(order, () => door(by, order, START, asked)),
      refused,
    );

    // The approval ends. The old request keeps its answer; a new one starts it.
    await rules("PATCH", `/${big}`, { enabled: false });
    assert.deepEqual(
      await leaves(order, () => door(by, order, START, asked)),
      refused,
    );
    const started = await door(by, order, START, again);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(textAt(started.body, "written", "work_order_id"), order);
    assert.deepEqual(
      await leaves(order, () => door(by, order, START, again)),
      started,
    );
    assert.equal(await statusOf(order), "in_progress");
    const { rows } = await h.pool.query(
      "SELECT 1 FROM work_order_event WHERE work_order_id = $1 AND to_status = 'in_progress'",
      [order],
    );
    assert.equal(rows.length, 1);
    await rules("PATCH", `/${big}`, { enabled: true });
  }
});

it("refuses for role and assignment first, and says nothing of the approval", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const waiting = await planned();
  const free = await planned();
  await waiting.cross();
  const viewer = await program(["Viewer"]);
  const crew = await program(["Technician"]);
  for (const door of DOORS)
    for (const [by, code] of [
      [viewer, "role_refused"],
      [crew, "work_order_not_assigned"],
    ] as const) {
      const [held, unheld] = [
        await leaves(waiting.order, () => door(by, waiting.order, START)),
        await door(by, free.order, START),
      ];
      assert.deepEqual(held, unheld);
      assert.equal(errorOf(held.body), code);
    }

  // The same for one whose grant to move work has ended: it proposes again.
  const was = await program(PLANS, GRANT);
  await ok(
    call("Admin", "PUT", `/api/agents/${was.id}/grants`, {
      site_id: site,
      action: GRANT,
      on: false,
    }),
  );
  assert.equal((await byApi(was, free.order, START)).status, 202);
  assert.equal(await statusOf(free.order), "scheduled");
});

it("tells whoever confirms for a program that lost its access that, not that the order waits", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const demoted = await program(["Technician"]);
  const { order, cross } = await planned();
  // With nobody on it, any Technician may start it, a program included.
  await edit(order, { lead_id: null });
  const asked = await proposed(byApi(demoted, order, START));
  const early = await proposed(byMcp(demoted, order, START));
  const { order: paused, cross: crossPaused } = await planned();
  await edit(paused, { lead_id: null });
  const resume = await proposed(byApi(demoted, paused, await held(paused)));
  assert.equal((await confirm(early, "Technician")).status, 200);
  await cross();
  await crossPaused();

  await edit(order, { lead_id: id("Technician") });
  await edit(paused, { lead_id: id("Technician") });
  for (const [proposal, on] of [
    [asked, order],
    [resume, paused],
  ] as const)
    assert.deepEqual(
      refusalIn(await leaves(on, () => confirm(proposal, "Technician"))),
      [409, "work_order_not_assigned"],
    );
  await setRoles(demoted.id, "Viewer");
  for (const [proposal, on] of [
    [asked, order],
    [resume, paused],
  ] as const) {
    assert.deepEqual(
      refusalIn(await leaves(on, () => confirm(proposal, "Technician"))),
      [403, "role_refused"],
    );
    assert.equal(
      (await shown(proposal, "Technician")).move?.blocked_code,
      "role_refused",
    );
  }
  await pastUndo();
  const { rows } = await h.pool.query(
    "SELECT status, returned_as FROM agent_proposal WHERE id = $1",
    [early],
  );
  assert.deepEqual(rows, [{ status: "waiting", returned_as: "role_refused" }]);
  assert.equal(await statusOf(order), "scheduled");
});

it("lets a program start emergency work a person set, and never one it chose", async () => {
  await rule("Everything");
  const trusted = await program(PLANS, GRANT);
  const urgent = await make({ urgency: "emergency" });
  await schedule(urgent);
  const started = await byApi(trusted, urgent, START);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.deepEqual(await history(urgent), ["Everything waiting started"]);

  const chosen = await program(["Planner"], "planWorkOrders", "editWorkOrders");
  const proposal = await proposed(
    send(chosen.key, "POST", `/api/sites/${site}/work-orders`, {
      ...input({ urgency: "emergency" }),
      id: randomUUID(),
      ...why,
    }),
  );
  const { rows } = await h.pool.query(
    "SELECT work_order_id FROM agent_proposal WHERE id = $1",
    [proposal],
  );
  assert.deepEqual(rows, [{ work_order_id: null }], "only a person makes it");
  assert.equal(
    (await confirm(proposal, "Planner")).status,
    400,
    "and only with the urgency they picked",
  );
});

it("keeps approvals from a key in every answer, the audit trail and its events", async () => {
  await rule("Rule for the line", { cost_over: 2500 });
  const order = await make();
  await schedule(order);
  const by = await program(["Planner", "Supervisor", "Manager"]);
  await proposed(byApi(by, order, START));
  await cost(order, 2600);
  const site_ = `/api/sites/${site}`;
  const read = async (path: string) => {
    const { status, body } = await send(by.key, "GET", path);
    assert.equal(status, 200, `${path} ${JSON.stringify(body)}`);
    return body;
  };
  for (const path of [
    `/api/work-orders/${order}`,
    `/api/work-orders/${order}/agent-proposals`,
    `${site_}/work-orders`,
    `${site_}/backlog`,
    `${site_}/audit`,
    `${site_}/audit?record=${order}&table=work_order`,
  ]) {
    const said = JSON.stringify(await read(path));
    assert.doesNotMatch(said, /"approval":|work_order_approval/, path);
    // The site's trail still says the rule was added: that is a setting.
    if (path !== `${site_}/audit`)
      assert.ok(!said.includes("Rule for the line"), path);
  }
  assert.ok(!("waiting" in objectAt(await read(`${site_}/approval-rules`))));
  // A person who may read the trail still sees who was asked.
  const trail = `${site_}/audit?record=${order}&table=work_order`;
  const asked = listAt(await ok(call("Planner", "GET", trail)), "entries").find(
    (entry) => /approval/i.test(String(entry.action)),
  );
  assert.ok(asked);
  assert.ok(JSON.stringify(asked).includes(NAMES.Manager));
  // The CSV holds what the page does.
  const csv = async (headers: Record<string, string>) => {
    const res = await h.app.request(`http://hum.test${site_}/audit/exports`, {
      method: "POST",
      headers: {
        ...headers,
        "content-type": "application/json",
        "x-hum-request-id": randomUUID(),
      },
      body: JSON.stringify({ record: order }),
    });
    const text = await res.text();
    assert.equal(res.status, 200, text);
    return text;
  };
  assert.match(await csv(as("Manager")), /Asked for approval/);
  assert.doesNotMatch(await csv(by.key), /Asked for approval/);
  const { rows } = await h.pool.query(
    `SELECT 1 FROM hum_event
     WHERE record_table = 'work_order_approval' OR changes::text LIKE '%approval%'`,
  );
  assert.equal(rows.length, 0);
});

it("starts work at a site with no rules for a person, a key and a tool as before", async () => {
  await rules("PATCH", "", { on: false });
  const trusted = await program(PLANS, GRANT);
  const free = await Promise.all([planned(), planned(), planned()]);
  const [a, b, c] = free.map(({ order }) => order);
  assert.ok(a && b && c);
  assert.equal((await byApi(trusted, a, START)).status, 200);
  assert.equal((await byMcp(trusted, b, START)).status, 200);
  assert.equal((await start(c)).status, 200);
  for (const order of [a, b, c]) {
    assert.equal(await statusOf(order), "in_progress");
    assert.deepEqual(await history(order), []);
  }
  assert.equal(
    at(
      await ok(call("Planner", "GET", `/api/work-orders/${a}`)),
      "work_order",
      "approval",
    ),
    null,
  );
});
