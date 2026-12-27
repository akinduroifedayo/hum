import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { parseAgentWithKey, workOrderApprovalOf } from "@hum/session";
import { firstApprovalRule } from "../src/approval-rules.ts";
import {
  activity,
  approve,
  begin,
  FINE,
  good,
  item,
  latest,
  orderAs,
  REJECTED,
  reject,
  said,
  submit,
} from "./approval-calls.ts";
import {
  as,
  at,
  call,
  cost,
  detailOf,
  edit,
  guestOn,
  h,
  history,
  id,
  line,
  listAt,
  make,
  move,
  NAMES,
  objectAt,
  ok,
  press,
  push,
  rule,
  rules,
  schedule,
  send,
  site,
  start,
  statusOf,
  textAt,
} from "./approval-harness.ts";

// Which edits ask (#1481), decisions (#1488) and why work was asked about
// again (#1491), together: Approval rules 1, 3, 4, 8 and 9. Invented data.

const BIG = { cost_over: 2500 };
const SAFETY = { work_type: "safety" };
const FIRST = ["Asked for approval", null];

/** How a Planner's edit reaches Hum: from the web, or from a phone. */
const WAYS = {
  web: async (order: string, fields: object) => {
    await edit(order, fields);
  },
  phone: async (order: string, fields: object) => {
    const { rows } = await h.pool.query<{ seen: Record<string, number> }>(
      "SELECT field_versions AS seen FROM work_order WHERE id = $1",
      [order],
    );
    const base = Object.fromEntries(
      Object.keys(fields).map((field) => [field, rows[0]?.seen[field] ?? 0]),
    );
    const receipt = await push(
      { op: "update", record_id: order, fields: { ...fields }, base },
      "Planner",
    );
    assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  },
};
const ways = Object.entries(WAYS);

const read = (order: string) =>
  ok(call("Planner", "GET", `/api/work-orders/${order}`));
const asksOn = async (order: string) =>
  at(await read(order), "approval_asks_on");
/** Why its approval was asked again, exactly as sent; null for no reason. */
const reason = async (order: string) =>
  objectAt(await read(order), "work_order", "approval").asked_again ?? null;
/** Every ask Activity shows, newest first, with its reason. */
const asks = async (order: string) =>
  (await activity(order)).flatMap(({ action, fields }) =>
    /^(asked|submitted) /i.test(action)
      ? [[action, fields.find((f) => f.name === "Why")?.after ?? null]]
      : [],
  );
/** The whole stored row of its latest approval, version and all. */
const row = async (order: string) => {
  const { rows } = await h.pool.query(
    "SELECT to_jsonb(a) AS row FROM work_order_approval a WHERE id = $1",
    [(await latest(order)).id],
  );
  return rows[0]?.row;
};
/** Puts these rules first, in this order, and the rest after them. */
async function first(...names: string[]) {
  const { rules: now } = await rules("GET");
  const from = now.map((one) => one.id);
  const named = names.map(
    (name) =>
      now.find((one) => one.name === name)?.id ?? assert.fail(`no ${name}`),
  );
  await rules("PUT", "/order", {
    from,
    to: [...named, ...from.filter((one) => !named.includes(one))],
  });
}
const decided = async (sent: ReturnType<typeof approve>) =>
  assert.deepEqual(await said(sent), FINE);

/** Work that waits under Big jobs at 4,000: asked for the first time, or again. */
const WAITS: Record<string, () => Promise<{ order: string; was: string[] }>> = {
  "asked about once": async () => {
    await rule("Big jobs", BIG);
    const order = await make();
    await cost(order, 4000);
    return { order, was: [] };
  },
  "asked about again": async () => {
    await rule("Big jobs", BIG);
    const order = await make();
    await cost(order, 3000);
    await decided(approve("Manager", order));
    await cost(order, 2400);
    await cost(order, 4000);
    assert.deepEqual(await reason(order), {
      estimated_cost: { from: 2400, to: 4000 },
    });
    return { order, was: ["Big jobs approved"] };
  },
};

for (const [what, waits] of Object.entries(WAITS))
  for (const [way, save] of ways) {
    it(`leaves the approval of work ${what} alone when a rule goes above it, or they move, and the ${way} edits it`, async () => {
      const { order, was } = await waits();
      const kept = await row(order);
      const stays = async (after: string) => {
        assert.deepEqual(await row(order), kept, after);
        assert.deepEqual(
          await history(order),
          [...was, "Big jobs waiting"],
          after,
        );
      };
      await rule("Line work", { location_id: line });
      await first("Line work");
      await stays("a rule that matches too, added above it");
      await save(order, { estimated_cost: 4100 });
      await stays("$4,000 to $4,100");
      await save(order, { title: "Replace the seal and gasket" });
      await stays("a new title");
      await save(order, { estimated_cost: 100 });
      await stays("under the limit");

      await rule("Any press work", { asset_id: press });
      await first("Any press work", "Big jobs", "Line work");
      await save(order, { estimated_cost: 200 });
      await stays("the rules in another order");
      assert.equal(await asksOn(order), "crossing");
    });

    it(`asks the first rule that matches when the ${way} crosses a lower one, for work ${what}`, async () => {
      const { order, was } = await waits();
      // The edit crosses Safety work, the last. Line work, now the first, matched already.
      await rule("Line work", { location_id: line });
      await rule("Safety work", SAFETY);
      await first("Line work");
      await save(order, SAFETY);
      assert.deepEqual(await history(order), [
        ...was,
        "Big jobs ended replaced",
        "Line work waiting",
      ]);
      const why = { work_type: { from: "corrective", to: "safety" } };
      assert.deepEqual(await reason(order), was.length > 0 ? why : null);
      assert.deepEqual((await asks(order))[0], [
        was.length > 0 ? "Asked again" : "Asked for approval",
        was.length > 0
          ? "Asked again because the work type changed from Corrective to Safety."
          : null,
      ]);
    });

    it(`asks the rule the ${way} crosses when it is the first, for work ${what}`, async () => {
      const { order, was } = await waits();
      await rule("Safety work", SAFETY);
      await first("Safety work");
      await save(order, SAFETY);
      assert.deepEqual(await history(order), [
        ...was,
        "Big jobs ended replaced",
        "Safety work waiting",
      ]);
      assert.deepEqual(
        await reason(order),
        was.length > 0
          ? { work_type: { from: "corrective", to: "safety" } }
          : null,
      );
    });
  }

it("always reads what crossed from the work as it was, and needs it only for a crossing", async () => {
  await rule("Big jobs", BIG);
  const work = (estimated_cost: number) => ({
    work_type: "corrective" as const,
    estimated_cost,
    location_id: line,
    asset_id: press,
  });
  const asked = async (
    from: number,
    to: number,
    asks_on: "change" | "crossing",
  ) => {
    const found = await firstApprovalRule(h.pool, site, work(to), {
      before: work(from),
      asks_on,
    });
    return found && [found.rule.name, found.crossed];
  };
  const crossed = ["Big jobs", ["estimated_cost"]];
  assert.deepEqual(await asked(2400, 4850, "crossing"), crossed);
  assert.deepEqual(await asked(2400, 4850, "change"), crossed);
  assert.deepEqual(await asked(3000, 4000, "change"), ["Big jobs", []]);
  assert.equal(await asked(3000, 4000, "crossing"), null);
});

/** What ends a wait, and leaves a rule for the next edit. */
const ENDS: Record<string, (big: string) => Promise<unknown>> = {
  rule_off: async (big) => {
    await rules("PATCH", `/${big}`, { enabled: false });
    await rules("PATCH", `/${big}`, { enabled: true });
  },
  rule_removed: async (big) => {
    await rules("DELETE", `/${big}`);
    await rule("Big jobs", BIG);
  },
  site_off: async () => {
    await rules("PATCH", "", { on: false });
    await rules("PATCH", "", { on: true });
  },
};
for (const [cause, end] of Object.entries(ENDS))
  for (const [what, waits] of Object.entries(WAITS))
    for (const [way, save] of ways)
      it(`asks plainly after ${cause} ended the wait of work ${what}, from the ${way}`, async () => {
        const { order, was } = await waits();
        const big = (await rules("GET")).rules[0]?.id ?? "";
        const asked = await asks(order);
        await end(big);
        const ended = [...was, `Big jobs ended ${cause}`];
        assert.equal(await asksOn(order), "change");
        await save(order, { title: "Replace the seal and gasket" });
        assert.deepEqual(await history(order), ended, "a title asks nobody");
        await save(order, { estimated_cost: 4100 });
        assert.deepEqual(await history(order), [...ended, "Big jobs waiting"]);
        assert.equal(await reason(order), null);
        assert.deepEqual(await asks(order), [FIRST, ...asked]);
        assert.equal(await asksOn(order), "crossing");
      });

it("keeps a reason after an ended wait only when the edit crosses, for work someone had decided", async () => {
  const { order } = await (WAITS["asked about again"] ?? assert.fail())();
  await ENDS.site_off?.("");
  await cost(order, 2000);
  assert.equal((await latest(order)).state, "ended", "no rule matches");
  await cost(order, 3000);
  assert.deepEqual(await reason(order), {
    estimated_cost: { from: 2000, to: 3000 },
  });
});

for (const [way, save] of ways) {
  it(`holds an approval until the ${way} crosses the limit, and keeps the two figures`, async () => {
    await rule("Big jobs", BIG);
    await rule("Safety work", SAFETY);
    const low = await make(SAFETY);
    await save(low, { estimated_cost: 2400 });
    await decided(approve("Manager", low));
    assert.equal(await asksOn(low), "crossing");
    await save(low, { estimated_cost: 4850 });
    assert.deepEqual(await history(low), [
      "Safety work approved",
      "Big jobs waiting",
    ]);
    assert.deepEqual(await reason(low), {
      estimated_cost: { from: 2400, to: 4850 },
    });
    assert.deepEqual((await asks(low))[0], [
      "Asked again",
      "Asked again because the estimated cost went from €2,400 to €4,850.",
    ]);

    const high = await make();
    await save(high, { estimated_cost: 4850 });
    await decided(approve("Manager", high));
    const stands = await row(high);
    for (const estimated_cost of [5000, 2000]) {
      await save(high, { estimated_cost });
      assert.deepEqual(await row(high), stands, String(estimated_cost));
      assert.deepEqual(await history(high), ["Big jobs approved"]);
    }
    await save(high, { estimated_cost: 3000 });
    assert.deepEqual(await history(high), [
      "Big jobs approved",
      "Big jobs waiting",
    ]);
    assert.deepEqual(await reason(high), {
      estimated_cost: { from: 2000, to: 3000 },
    });
  });

  it(`leaves work rejected before a start to Submit again, whatever the ${way} edits`, async () => {
    await rule("Safety work", SAFETY);
    await rule("Big jobs", BIG);
    const order = await make();
    await cost(order, 3000);
    await schedule(order);
    await decided(reject("Manager", order));
    for (const fields of [
      { estimated_cost: 100 },
      { estimated_cost: 9000 },
      SAFETY,
    ]) {
      await save(order, fields);
      assert.deepEqual(await history(order), ["Big jobs rejected"]);
      assert.deepEqual(await said(begin("Technician", order)), REJECTED);
    }
    await good(submit(order, (await latest(order)).id));
    assert.deepEqual(await history(order), [
      "Big jobs rejected",
      "Safety work waiting",
    ]);
    assert.equal(await reason(order), null, "submitting isn't an edit");
    assert.deepEqual((await asks(order))[0], ["Submitted again", null]);
  });

  it(`asks about work rejected after its start when the ${way} crosses a rule, and never stops it`, async () => {
    await rule("Safety work", SAFETY);
    await rule("Big jobs", BIG);
    const order = await make({ urgency: "emergency" });
    await cost(order, 3000);
    await schedule(order);
    await ok(start(order));
    await decided(reject("Manager", order));
    await save(order, { estimated_cost: 4000 });
    assert.deepEqual(await history(order), ["Big jobs rejected started"]);
    await save(order, SAFETY);
    assert.deepEqual(await history(order), [
      "Big jobs rejected started",
      "Safety work waiting started",
    ]);
    assert.deepEqual(await reason(order), {
      work_type: { from: "corrective", to: "safety" },
    });
    assert.equal(await statusOf(order), "in_progress");
    const { holds } = detailOf(
      await ok(
        move("Technician", order, "hold", {
          from: "in_progress",
          reason_key: "parts",
        }),
      ),
    );
    await ok(
      move("Technician", order, "resume", { hold_id: holds.at(-1)?.id }),
    );
    assert.equal(await statusOf(order), "in_progress");
  });
}

const auditOf = (order: string) =>
  `/api/sites/${site}/audit?${new URLSearchParams({ table: "work_order", record: order })}`;
async function csv(headers: Record<string, string>, order: string) {
  const res = await h.app.request(
    `http://hum.test/api/sites/${site}/audit/exports`,
    {
      method: "POST",
      headers: {
        ...headers,
        "content-type": "application/json",
        "x-hum-request-id": randomUUID(),
      },
      body: JSON.stringify({ record: order }),
    },
  );
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return text;
}

it("gives a first ask no reason in the check, the approver's view, Activity or the audit export", async () => {
  const [crossed, already] = [await make(), await make()];
  await cost(crossed, 2400);
  await cost(already, 3000);
  await rule("Big jobs", BIG);
  await cost(crossed, 4850);
  await cost(already, 4000);
  for (const order of [crossed, already]) {
    assert.equal((await latest(order)).state, "waiting");
    assert.equal(await reason(order), null);
    assert.ok(!JSON.stringify(await item(order)).includes("asked_again"));
    assert.deepEqual((await asks(order))[0], FIRST);
    const file = await csv(as("Manager"), order);
    assert.match(file, /"Asked for approval"/);
    assert.doesNotMatch(file, /Asked again/);
    const { matched } = await row(order);
    assert.ok(!("asked_again" in matched), "nor in what the full export holds");
  }
});

/** The same approval in its three lasting states, one work order each. */
async function everyState() {
  await rule("Rule for the line", BIG);
  const [approved, again, rejected] = [
    await make(),
    await make(),
    await make(),
  ];
  for (const order of [approved, again, rejected]) await cost(order, 4850);
  await decided(approve("Manager", approved));
  await decided(approve("Manager", again));
  await cost(again, 2400);
  await cost(again, 4850);
  await decided(reject("Manager", rejected, "The pump comes first"));
  return { approved, again, rejected };
}
/** Whatever says an approval exists, who decides or why. */
const SAYS =
  /"approval"|approval_asks_on|asked_again|submit_again|started_before|decided_as|work_order_approval|Asked again|Asked for approval|The pump comes first|"(Approved|Rejected)/;

it("gives a key nothing of approvals, over the API, MCP and the audit export", async () => {
  const orders = Object.values(await everyState());
  const added = parseAgentWithKey(
    await ok(
      call("Admin", "POST", "/api/agents", {
        name: "Example Reader",
        acts_for_id: null,
        sites: [{ site_id: site, roles: ["Planner", "Supervisor", "Manager"] }],
        company_role: null,
      }),
    ),
  );
  const key = { authorization: `Bearer ${added.key.key}` };
  const reads = async (path: string) => {
    const { status, body } = await send(key, "GET", path);
    assert.equal(status, 200, `${path} ${JSON.stringify(body)}`);
    return body;
  };
  const lists = [
    `/api/sites/${site}/work-orders`,
    `/api/assets/${press}/work-orders`,
    `/api/sites/${site}/audit`,
  ];
  for (const path of lists)
    assert.doesNotMatch(JSON.stringify(await reads(path)), SAYS, path);
  const tool = async (name: string, args: object) => {
    const res = await h.app.request("http://hum.test/api/mcp", {
      method: "POST",
      headers: {
        ...key,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-11-25",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const sent = (await res.text())
      .split("\n")
      .find((one) => one.startsWith("data: {"));
    const result = objectAt(JSON.parse(sent?.slice(6) ?? "null"), "result");
    const text = textAt(result, "content", 0, "text");
    assert.ok(!result.isError, `${name} ${text}`);
    return text;
  };
  for (const order of orders) {
    const paths = [`/api/work-orders/${order}`, auditOf(order)];
    for (const path of paths)
      assert.doesNotMatch(JSON.stringify(await reads(path)), SAYS, path);
    // The edits themselves are still its to read.
    const entries = listAt(await reads(auditOf(order)), "entries");
    assert.ok(JSON.stringify(entries).includes("Estimated cost"));
    assert.doesNotMatch(await csv(key, order), SAYS);
    assert.doesNotMatch(
      await tool("get_work_order", { work_order_id: order }),
      SAYS,
    );
    const { id: approval } = await latest(order);
    for (const [method, path] of [
      ["GET", `/api/work-order-approvals/${approval}`],
      ["GET", `/api/sites/${site}/work-order-approvals`],
      ["POST", `/api/work-order-approvals/${approval}/decision`],
      ["POST", `/api/work-order-approvals/${approval}/reassign`],
      ["POST", `/api/work-orders/${order}/submit-approval`],
    ] as const) {
      const { status, body } = await send(
        key,
        method,
        path,
        method === "POST" ? {} : undefined,
      );
      assert.equal(status, 403, `${method} ${path}`);
      assert.doesNotMatch(JSON.stringify(body), SAYS);
    }
  }
  for (const [name, args] of [
    ["list_work_orders", { site_id: site }],
    ["list_asset_work_orders", { asset_id: press }],
    ["list_audit_entries", { site_id: site }],
  ] as const)
    assert.doesNotMatch(await tool(name, args), SAYS, name);
});

it("tells a guest only that a start is held, and a phone's records nothing", async () => {
  const { approved, again, rejected } = await everyState();
  for (const [order, held] of [
    [approved, null],
    [again, { state: "held" }],
    [rejected, { state: "held" }],
  ] as const) {
    const guest = await guestOn(order);
    const { status, body } = await guest.call(
      "GET",
      `/api/work-orders/${order}`,
    );
    assert.equal(status, 200, JSON.stringify(body));
    const { approval, ...rest } = objectAt(body, "work_order");
    assert.deepEqual(approval, held);
    assert.doesNotMatch(
      JSON.stringify({ ...objectAt(body), work_order: rest }),
      SAYS,
    );
    assert.ok(!("approval_asks_on" in objectAt(body)));
  }
  for (const who of ["Planner", "Technician"] as const) {
    const pulled = await ok(
      call(who, "POST", "/api/sync/pull", { cursors: {} }),
    );
    const text = JSON.stringify(pulled);
    assert.ok(text.includes(again), "the work orders themselves arrive");
    assert.doesNotMatch(text, SAYS, who);
  }
});

it("tells staff which edits ask, and who decided what", async () => {
  const { approved, again, rejected } = await everyState();
  const states = [];
  for (const order of [approved, again, rejected]) {
    const body = await read(order);
    const { approval } = await orderAs("Technician", order);
    states.push([at(body, "approval_asks_on"), approval?.state]);
  }
  assert.deepEqual(states, [
    ["crossing", "approved"],
    ["crossing", "waiting"],
    ["crossing", "rejected"],
  ]);
  const { approval } = await orderAs("Planner", rejected);
  assert.ok(approval?.state === "rejected");
  assert.deepEqual(
    [approval.decided.by.name, approval.decided.reason, approval.submit_again],
    [
      NAMES.Manager,
      "The pump comes first",
      { allowed: false, locked: "nothing_changed" },
    ],
  );
  assert.equal(approval.decided.by.id, id("Manager"));
  // One a reader can't make out still holds the start.
  assert.deepEqual(workOrderApprovalOf({ ...approval, state: "paused" }), {
    state: "held",
  });
});
