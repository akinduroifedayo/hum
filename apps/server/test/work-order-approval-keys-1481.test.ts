import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import type { Role } from "@hum/session";
import {
  approve,
  good,
  latest,
  REJECTED,
  reassign,
  reject,
  submit,
} from "./approval-calls.ts";
import {
  byApi,
  byMcp,
  confirm,
  DOORS,
  GRANT,
  held,
  leaves,
  program,
  proposed,
  refusalIn,
  START,
  shown,
  why,
} from "./approval-doors.ts";
import {
  as,
  at,
  call,
  cost,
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
  press,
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
} from "./approval-harness.ts";
import { dispatch, feed, phoneOf, sendPushes } from "./approval-post.ts";

// Every way #1474 lets a program move a work order meets the approval that
// waits on it, and so does a person who confirms one (#1481).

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
const WAITS = "work_order_waiting_approval";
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

it("keeps approvals from a key in every answer and the audit trail", async () => {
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
});

const reference = JSON.parse(
  readFileSync(new URL("../data/api/openapi.json", import.meta.url), "utf8"),
);
const NOTICES = [
  "approval_approved",
  "approval_reassigned",
  "approval_rejected",
  "approval_started_first",
  "approval_waiting",
];
// `work_order_approval_rejected` is the refusal of a start, which a key may get.
const EVENTS_OF_APPROVALS = new RegExp(
  `(?<!work_order_)(?:${NOTICES.join("|")})`,
);

it("lets staff hear of every approval event, and a key read none of them anywhere", async () => {
  await rule("Rule for the line");
  for (const who of ["Planner", "Technician", "Manager"] as const)
    await phoneOf(who, who);
  const REASON = "Wait for the spring shutdown";
  const order = await make();
  await good(reassign("Admin", order, id("Technician")));
  await dispatch();
  await sendPushes();
  await good(reject("Technician", order, REASON));
  await dispatch();
  await sendPushes();
  await edit(order, { title: "Refit press seal" });
  await good(submit(order, (await latest(order)).id));
  await good(approve("Manager", order));
  const urgent = await make({ urgency: "emergency" });
  await schedule(urgent);
  await ok(start(urgent));
  // Hum keeps all five, with the reason, for staff and its own readers.
  const { rows } = await h.pool.query<{ id: string; kind: string }>(
    `SELECT id::text, kind FROM hum_event
     WHERE record_id = ANY ($1::uuid[]) AND kind LIKE 'approval%'`,
    [[order, urgent]],
  );
  assert.deepEqual([...new Set(rows.map((r) => r.kind))].sort(), NOTICES);
  await dispatch();
  const heard = await feed("Planner");
  assert.ok(heard.some((row) => row.kind === "approval_rejected"));
  assert.ok(JSON.stringify(heard).includes(REASON));

  const by = await program([
    "Technician",
    "Planner",
    "Supervisor",
    "Storekeeper",
    "Manager",
    "Admin",
  ]);
  const secret = new RegExp(
    [
      EVENTS_OF_APPROVALS.source,
      REASON,
      "approval_id",
      ...rows.map((r) => r.id),
    ].join("|"),
  );
  // Staff read the pushes in the delivery log; a key's totals leave them out.
  const log = `/api/sites/${site}/delivery-log`;
  const [sent, seen] = [
    await ok(call("Admin", "GET", log)),
    await ok(send(by.key, "GET", log)),
  ];
  const pushed = listAt(sent, "entries").map((entry) => String(entry.event));
  const hidden = pushed.filter((event) => NOTICES.includes(event));
  assert.ok(hidden.includes("approval_rejected"), pushed.join());
  assert.ok(hidden.includes("approval_waiting"), pushed.join());
  for (const count of ["total", "matched"])
    assert.equal(at(seen, count), Number(at(sent, count)) - hidden.length);
  // The person's own inbox and queue are closed to it.
  const [mine] = heard;
  assert.ok(mine);
  for (const path of [
    `/api/notifications?site=${site}`,
    `/api/notifications/waiting?site=${site}`,
    `/api/notifications/${mine.id}`,
    `/api/sites/${site}/work-order-approvals`,
    `/api/work-order-approvals/${(await latest(order)).id}`,
  ]) {
    const { status, body } = await send(by.key, "GET", path);
    assert.ok(status === 401 || status === 403, `${path} ${status}`);
    assert.doesNotMatch(JSON.stringify(body), secret, path);
  }

  // Every read the reference offers a key that needs no other record's id.
  const paths: string[] = Object.entries(reference.paths).flatMap(
    ([path, how]) =>
      "get" in (how as object)
        ? [
            path
              .replace("{siteId}", site)
              .replace("/work-orders/{id}", `/work-orders/${order}`)
              .replace("/assets/{id}", `/assets/${press}`),
          ]
        : [],
  );
  const reads = paths.filter(
    (path) => !path.includes("{") && path !== "/api/mcp",
  );
  let answered = 0;
  for (const path of [
    ...reads,
    `/api/sites/${site}/audit?record=${order}&table=work_order`,
    `/api/comments?table=work_order&record=${order}`,
  ]) {
    // The reference itself, whose event names are held below.
    if (path === "/api/docs" || path === "/api/openapi.json") continue;
    const res = await h.app.request(`http://hum.test${path}`, {
      headers: by.key,
    });
    assert.ok(res.status < 500 || res.status === 503, `${path} ${res.status}`);
    if (res.status === 200) answered += 1;
    assert.doesNotMatch(await res.text(), secret, path);
  }
  assert.ok(answered > 50, `${answered} of ${reads.length} answered`);

  // A tool only makes one of those calls, and no call or tool names these: only
  // the list of what a webhook can pick, and the guide's words on it (#1490).
  for (const { name, call: one, calls } of reference["x-hum-mcp-tools"])
    for (const made of calls ?? [one]) {
      const [method = "", path = ""] = String(made).split(" ");
      const route = path.replace(/:(\w+)/g, "{$1}");
      assert.ok(method.toLowerCase() in (reference.paths[route] ?? {}), name);
    }
  const { info: _guide, "x-hum-events": _picked, ...forKeys } = reference;
  assert.doesNotMatch(JSON.stringify(forKeys), EVENTS_OF_APPROVALS);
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
