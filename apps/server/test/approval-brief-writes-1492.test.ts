import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { type ApprovalBrief, approvalPaths } from "@hum/session";
import { errorIn } from "./approval-answers.ts";
import {
  type Answer,
  approve,
  ask,
  type Caller,
  FINE,
  good,
  item,
  latest,
  reject,
  said,
  someone,
} from "./approval-calls.ts";
import {
  briefFor,
  briefIn,
  CHOICE,
  clock,
  direct,
  evidenceFor,
  freshApp,
  fromRequest,
  movedIn,
  NOT_WAITING,
  OFF,
  openLabour,
  partNamed,
  past,
  postBrief,
  provider,
  received,
  setAi,
  stock,
  time,
  twin,
  UNWRITTEN,
  waiting,
} from "./approval-evidence-harness.ts";
import {
  cost,
  endAccess,
  h,
  id,
  line,
  press,
  rule,
  setRoles,
  site,
} from "./approval-harness.ts";

const SIMILAR = { show: [...CHOICE.show, "similar_cost"] };

function linesIn({ brief }: ApprovalBrief) {
  assert.ok(brief, "a brief was written");
  return brief.lines;
}

describe("asking for a brief (#1492)", () => {
  it("shows Hum's own sentences for the facts the AI picked, with where to read them", async () => {
    await rule("Big jobs");
    const done = await past();
    await time(done.id, 60);
    await stock(done.id, await partNamed("Shaft seal"), 25);
    const { order, approval } = await waiting({ estimated_hours: 2 });
    const request = await fromRequest(order, id("Technician"));
    provider.answers({ show: [...SIMILAR.show, "from_request"] });
    const { facts_version, work_order } = await item(order, "Manager");
    const answer = await briefFor("Manager", order);
    assert.deepEqual(
      [answer.ai_on, answer.ready, answer.brief?.facts_version],
      [true, true, facts_version],
    );
    assert.equal(answer.brief?.written_at, "2026-12-26T09:15:00.000Z");
    const [type, asked, from, spent] = linesIn(answer);
    assert.deepEqual(type, {
      part: "what",
      fact: "work_type",
      text: "The work type is Corrective.",
      sources: [
        { kind: "work_order", id: work_order.id, code: work_order.code },
      ],
    });
    assert.deepEqual(
      [asked?.fact, asked?.sources],
      ["rule_asked", [{ kind: "approval", id: approval, code: null }]],
    );
    assert.deepEqual(from, {
      part: "why",
      fact: "from_request",
      text: "The work came from a request.",
      sources: [{ kind: "request", id: request, code: null }],
    });
    assert.deepEqual(spent, {
      part: "similar",
      fact: "similar_cost",
      text: "The similar work order cost €85.",
      sources: [{ kind: "work_order", ...done }],
    });
  });

  it("sends the provider Hum's keys and counts alone, whatever people typed", async () => {
    const SENTINEL = "ZQX987";
    const typed = `${SENTINEL} pays 987 euro, isolate first`;
    const named = [
      ["person", id("Manager")],
      ["person", id("Technician")],
      ["person", id("Planner")],
      ["asset", press],
      ["asset", twin],
      ["location", line],
      ["site", site],
    ] as const;
    const names = new Map<string, string>();
    for (const [table, row] of named) {
      const { rows } = await h.pool.query<{ name: string }>(
        `SELECT name FROM ${table} WHERE id = $1`,
        [row],
      );
      names.set(row, rows[0]?.name ?? "");
      await direct(`UPDATE ${table} SET name = $2 WHERE id = $1`, [
        row,
        `${SENTINEL} ${row.slice(0, 4)}`,
      ]);
    }
    try {
      await rule(`${SENTINEL} rule`);
      const done = await past({
        title: typed,
        problem: typed,
        cause: typed,
        remedy: typed,
        parts: [{ name: typed, quantity: 2 }],
      });
      await past({ asset: twin, title: typed });
      await time(done.id, 60);
      await stock(done.id, await partNamed(`${SENTINEL} seal`), 987);
      const { order } = await waiting({ title: typed, description: typed });
      const request = await fromRequest(order, id("Technician"));
      await direct("UPDATE request SET description = $2 WHERE id = $1", [
        request,
        typed,
      ]);
      for (const owner of [order, done.id])
        await direct(
          `INSERT INTO document (id, site_id, organisation_id, title, kind, work_order_id, safety)
           SELECT $1, $2, organisation_id, $3, 'instruction', $4, true FROM site WHERE id = $2`,
          [randomUUID(), site, typed, owner],
        );
      await good(postBrief("Manager", order));
      assert.equal(received.length, 1);
      const [{ path, body } = { path: "", body: "" }] = received;
      assert.equal(path, "/hum");
      assert.equal(
        body,
        JSON.stringify({
          feature: "approval_brief",
          data: {
            work_type: "corrective",
            urgency: "high",
            finish_by: 1,
            rule_asked: 1,
            from_request: 1,
            similar_work: 2,
            similar_time: 1,
            similar_cost: 1,
          },
        }),
      );
      assert.doesNotMatch(body, /ZQX|987|isolate|[0-9a-f]{8}-|EX-|202\d/);
    } finally {
      for (const [table, row] of named)
        await direct(`UPDATE ${table} SET name = $2 WHERE id = $1`, [
          row,
          names.get(row),
        ]);
    }
  });

  it("gives the same reader the same brief without asking again, and nobody else's", async () => {
    await rule("Big jobs");
    await time((await past()).id, 60);
    const { order } = await waiting();
    provider.answers(SIMILAR);
    const first = await briefFor("Manager", order);
    const before = clock.now;
    clock.now = () => before() + 60_000;
    provider.answers(CHOICE);
    assert.deepEqual(await briefFor("Manager", order), first);
    assert.equal(received.length, 1);
    provider.answers({ show: [...CHOICE.show, "similar_work"] });
    const theirs = await briefFor("Supervisor", order);
    clock.now = before;
    assert.equal(received.length, 2, "they see no labour cost, so ask anew");
    assert.equal(
      linesIn(theirs).some((line) => line.fact === "similar_cost"),
      false,
    );
    assert.deepEqual(
      linesIn(await briefFor("Admin", order)),
      linesIn(first),
      "an Admin who sees the same facts",
    );
    assert.equal(received.length, 2);
    await cost(order, 500);
    await good(postBrief("Manager", order));
    assert.equal(received.length, 3, "changed facts are picked from again");
  });

  it("asks once when the same reader asks twice at once", async () => {
    await rule("Big jobs");
    const { order } = await waiting();
    const { arrived, release } = provider.hangs();
    const two = [briefFor("Manager", order), briefFor("Manager", order)];
    await arrived;
    release();
    const [one, other] = await Promise.all(two);
    assert.ok(one?.brief);
    assert.deepEqual(one, other);
    assert.equal(received.length, 1);
  });

  it("gives two readers at once their own brief, and no labour cost to the one who can't see it", async () => {
    await rule("Big jobs");
    await time((await past()).id, 60);
    const { order } = await waiting();
    const { arrived, release } = provider.hangs(SIMILAR);
    const asked = ["Manager", "Supervisor", "Manager", "Supervisor"] as const;
    const answers = asked.map((who) => briefFor(who, order));
    await arrived;
    while (received.length < 2) await new Promise((r) => setTimeout(r, 10));
    release();
    const [manager, supervisor, again, theirs] = await Promise.all(answers);
    assert.ok(manager?.brief);
    assert.deepEqual(again, manager);
    assert.match(JSON.stringify(manager), /cost €60/);
    assert.deepEqual([supervisor, theirs], [UNWRITTEN, UNWRITTEN]);
    assert.deepEqual(
      received.map(({ body }) => body.includes("similar_cost")).sort(),
      [false, true],
      "one request for each reader",
    );
  });

  it("writes none for a decided or ended approval, and asks nothing", async () => {
    await rule("Big jobs");
    for (const close of [approve, reject]) {
      const { order } = await waiting();
      await good(postBrief("Manager", order));
      received.length = 0;
      await good(close("Manager", order));
      assert.deepEqual(await briefFor("Manager", order), NOT_WAITING);
      assert.deepEqual(received, []);
    }
  });
  it("says AI is off, for the site or the feature, and asks nothing", async () => {
    await rule("Big jobs");
    const { order } = await waiting();
    for (const off of [
      () => setAi("off"),
      () => setAi("local", ["approval_brief"]),
    ]) {
      await off();
      assert.deepEqual(await briefFor("Manager", order), OFF);
    }
    await good(approve("Manager", order));
    assert.deepEqual(await briefFor("Manager", order), OFF);
    assert.deepEqual(received, []);
  });

  it("refuses facts that aren't the current ones with what changed, and asks nothing", async () => {
    await rule("Big jobs");
    const { order } = await waiting();
    const { facts_version } = await item(order);
    await cost(order, 500);
    const old = await postBrief("Manager", order, { facts_version });
    assert.deepEqual(movedIn(old), ["estimated_cost"]);
    const now = (await item(order)).facts_version;
    for (const body of [
      {},
      { facts_version: 1 },
      { facts_version: "made up" },
      { facts_version: now, note: "Approve it" },
      [now],
      "text",
    ])
      assert.deepEqual(
        await said(postBrief("Manager", order, body)),
        [400, "bad_request"],
        JSON.stringify(body),
      );
    assert.deepEqual(received, []);
  });
});

describe("when the provider doesn't help", () => {
  for (const [name, set] of [
    ["an error", () => provider.answers({ error: "down" }, 500)],
    ["words in place of picks", () => provider.says("Approve this one.")],
    ["a fact Hum didn't send", () => provider.answers(SIMILAR)],
    [
      "advice beside the picks",
      () => provider.answers({ ...CHOICE, advice: "approve" }),
    ],
    ["an empty choice", () => provider.answers({ show: [] })],
  ] as const)
    it(`answers no brief for ${name}, and asks again next time`, async () => {
      await rule("Big jobs");
      const { order } = await waiting();
      set();
      assert.deepEqual(await briefFor("Manager", order), UNWRITTEN);
      provider.answers(CHOICE);
      assert.equal(linesIn(await briefFor("Manager", order)).length, 2);
    });

  it("answers no brief once the wait is over", async () => {
    await rule("Big jobs");
    freshApp(50);
    const { order } = await waiting();
    const { release } = provider.hangs();
    assert.deepEqual(await briefFor("Manager", order), UNWRITTEN);
    release();
  });

  it("asks for three at most at once, and answers no brief to a fourth", async () => {
    await rule("Big jobs");
    const orders: string[] = [];
    for (let n = 0; n < 4; n += 1) orders.push((await waiting()).order);
    const { release } = provider.hangs();
    const three = orders.slice(0, 3).map((order) => briefFor("Manager", order));
    while (received.length < 3) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(await briefFor("Manager", orders[3] ?? ""), UNWRITTEN);
    release();
    for (const answer of await Promise.all(three)) assert.ok(answer.brief);
    assert.equal(received.length, 3);
  });
});

/** Acts while the provider is answering a brief, then gives the brief's answer. */
async function during(
  order: string,
  act: () => Promise<unknown>,
  { who = "Manager", picks = CHOICE }: { who?: Caller; picks?: object } = {},
): Promise<Answer> {
  const { arrived, release } = provider.hangs(picks);
  const asked = postBrief(who, order);
  await arrived;
  try {
    await act();
  } finally {
    release();
  }
  return asked;
}

describe("while the provider is answering", () => {
  it("lets a decision and a reassignment finish, holding no lock they need", async () => {
    await rule("Big jobs");
    const decided = await waiting();
    const refused = await waiting();
    const moved = await waiting();
    const { arrived, release } = provider.hangs();
    const briefs = [
      postBrief("Manager", decided.order),
      postBrief("Manager", moved.order),
      postBrief("Manager", refused.order),
    ];
    await arrived;
    while (received.length < 3) await new Promise((r) => setTimeout(r, 10));
    try {
      const { rows } = await h.pool.query<{ kind: string; mode: string }>(
        `SELECT DISTINCT coalesce(l.relation::regclass::text, l.locktype) AS kind, l.mode
         FROM pg_locks l JOIN pg_stat_activity a USING (pid)
         WHERE a.datname = current_database() AND a.state = 'idle in transaction'
           AND l.locktype IN ('relation', 'tuple', 'advisory', 'transactionid')
           AND (l.relation IS NULL OR l.relation IN (SELECT oid FROM pg_class WHERE relkind = 'r'))
         ORDER BY 1`,
      );
      assert.deepEqual(rows, [
        { kind: "advisory", mode: "ShareLock" },
        { kind: "site", mode: "AccessShareLock" },
        { kind: "site_ai_setting", mode: "AccessShareLock" },
      ]);
      assert.deepEqual(await said(approve("Manager", decided.order)), FINE);
      assert.deepEqual(await said(reject("Manager", refused.order)), FINE);
      assert.deepEqual(
        await said(
          ask("Admin", "POST", approvalPaths.reassign(moved.approval), {
            version: (await latest(moved.order)).version,
            approver_person_id: id("Technician"),
          }),
        ),
        FINE,
      );
      assert.equal((await latest(decided.order)).state, "approved");
      assert.equal((await latest(refused.order)).state, "rejected");
    } finally {
      release();
    }
    const [first, second, third] = await Promise.all(briefs);
    assert.ok(first && second && third);
    assert.deepEqual(briefIn(first), NOT_WAITING);
    assert.deepEqual(briefIn(third), NOT_WAITING);
    assert.deepEqual(
      [second.status, errorIn(second.what, second.body)],
      [403, "role_refused"],
    );
  });

  it("refuses someone whose role was taken away, or whose access ended", async () => {
    await rule("Any manager", {
      approver_person_id: null,
      approver_role: "Manager",
    });
    const { order } = await waiting();
    for (const [name, lose, expected] of [
      [
        "Lena Sample",
        (person: string) => setRoles(person, "Technician"),
        [403, "role_refused"],
      ],
      ["Lars Sample", (person: string) => setRoles(person), [404, "not_found"]],
      [
        "Lola Sample",
        (person: string) => endAccess(person),
        [404, "not_found"],
      ],
    ] as const) {
      const { person, by } = await someone(name, "Manager");
      freshApp();
      const answer = await during(order, () => lose(person), { who: by });
      assert.deepEqual(
        [answer.status, errorIn(answer.what, answer.body)],
        expected,
        name,
      );
    }
  });

  it("answers what changed when the facts were edited", async () => {
    await rule("Big jobs");
    const { order } = await waiting();
    const answer = await during(order, () => cost(order, 500));
    assert.deepEqual(movedIn(answer), ["estimated_cost"]);
  });

  it("answers no brief once labour cost is closed to the reader", async () => {
    await rule("Big jobs");
    await openLabour(true);
    await time((await past()).id, 60);
    const { order, approval } = await waiting();
    const answer = await during(order, () => openLabour(false), {
      who: "Supervisor",
      picks: SIMILAR,
    });
    assert.deepEqual(briefIn(answer), UNWRITTEN);
    const { similar } = await evidenceFor("Supervisor", approval);
    assert.equal(similar[0]?.cost.excludes_labour, true);
  });

  it("answers no brief once a switch goes off", async () => {
    await rule("Big jobs");
    const { order } = await waiting();
    for (const off of [
      () => setAi("off"),
      () => setAi("local", ["approval_brief"]),
    ]) {
      freshApp();
      await setAi("local");
      assert.deepEqual(briefIn(await during(order, off)), OFF);
    }
  });
});
