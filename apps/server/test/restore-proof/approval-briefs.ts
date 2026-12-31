import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import {
  type ApprovalBrief,
  approvalPaths,
  parseApprovalBrief,
  parseApprovalItem,
  parseApprovalPastWork,
  parseSimilarFixes,
  parseSimilarFixSummary,
  type Role,
  siteToday,
} from "@hum/session";
import type { Pool } from "pg";
import { createAiGateway } from "../../src/ai.ts";
import { createApp } from "../../src/app.ts";
import {
  createApprovalBriefs,
  readApprovalPastWork,
} from "../../src/approval-brief.ts";
import { createSimilarFixSummaries } from "../../src/similar-fixes-summary.ts";
import {
  callHeaders,
  noonZone,
  PASSWORD,
  type SyncHarness,
  services,
} from "../sync-harness.ts";
import { Answer } from "./answer.ts";
import type { LoopbackProvider } from "./first-week.ts";

/**
 * The approver's brief and the lines over Similar past fixes across a restore
 * (#1508; AI rules 8, 13 and 14; Approval rule 10; Labour and other cost rule
 * 7), at an invented dye house. The approval, the finished work and what it
 * cost are records and come back. Hum keeps the AI's words in memory alone, so
 * they don't, and nothing asks for them until a person who may opens them.
 */

const STAFF = {
  planner: ["BR Pia Holm", "Planner"],
  manager: ["BR Moss Tarn", "Manager"],
  supervisor: ["BR Sten Vale", "Supervisor"],
  fitter: ["BR Tove Lark", "Technician"],
  keeper: ["BR Kit Brand", "Storekeeper"],
} as const satisfies Record<string, readonly [string, Role]>;
/** A Manager of the company's other site, who may know of nothing here. */
const OUTSIDER = "BR Orla Fenn";
type Who = keyof typeof STAFF | "outsider";

/** Who gets a new link on the restored Hum. */
const STAYED = [
  "planner",
  "manager",
  "supervisor",
  "fitter",
  "outsider",
] as const satisfies readonly Who[];

const PERSON_ONLY = {
  error: "person_only",
  message: "A person always does this.",
  reason: "A person always does this.",
};

const TITLE = "Replace the BR vat seal";
const STOPPED = "It stopped the line twice last week.";
const WHY = `The seal weeps at full pressure. ${STOPPED}\nParts are on the shelf.`;
const OFF = { ai_on: false, ready: false, brief: null };
const NOTHING = { ai_on: true, ready: false, brief: null };
const UNWRITTEN = { ai_on: true, ready: true, brief: null };
const SAME_CAUSE =
  "The same cause was recorded on 2 of 2 work orders. Work usually took about 45 min.";
/** All that may leave Hum for each: words from a closed list, and counts. */
const BRIEF_ASKED = {
  feature: "approver_brief",
  data: {
    work_type: "corrective",
    sentences: ["replace", "weeps pressure", "stopped", ""],
  },
};
const SUMMARY_ASKED = {
  feature: "similar_fixes",
  data: {
    work_orders: 2,
    same_cause: 2,
    same_remedy: 2,
    same_part: 2,
    usual_minutes: 45,
  },
};

/** Picks for either question; each is one Hum offered. */
export const pickFor = ({ feature }: { feature: string }) =>
  feature === "approver_brief"
    ? { work: 0, why: [2] }
    : { show: ["same_cause", "usual_minutes"] };

const AT_DYE_HOUSE =
  "(SELECT id FROM site WHERE name = 'BR Dye House')" as const;
const WAITING = `(SELECT a.id FROM work_order_approval a
  WHERE a.site_id = ${AT_DYE_HOUSE} AND a.state = 'waiting')`;

/** One fault in each thing a brief or a summary reads, and every line the comparison may say. */
export const BRIEF_FAULTS: [name: string, sql: string, problems: string[]][] = [
  [
    "a site that forgot it had switched the approver's brief off",
    `UPDATE site_ai_setting SET features = features - 'approver_brief'
     WHERE site_id = ${AT_DYE_HOUSE} RETURNING id`,
    ["site_ai_setting id=$id: features"],
  ],
  [
    "a waiting approval that asks someone else",
    `UPDATE work_order_approval SET approver_person_id = backup_person_id
     WHERE id = ${WAITING} RETURNING id`,
    ["work_order_approval id=$id: approver_person_id"],
  ],
  [
    "a past fix that lost its cause",
    `UPDATE work_order_closeout SET cause = NULL WHERE id =
       (SELECT id FROM work_order WHERE title = 'BR Vat seal wept') RETURNING id`,
    ["work_order_closeout id=$id: cause"],
  ],
  [
    "a past fix on another machine",
    `UPDATE work_order SET asset_id = (SELECT id FROM asset WHERE name = 'BR Vat two')
     WHERE title = 'BR Vat seal wept' RETURNING id`,
    ["work_order id=$id: asset_id"],
  ],
  [
    "a past fix whose labour cost more",
    `UPDATE work_order_time_cost SET rate = rate + 1 WHERE work_order_id =
       (SELECT id FROM work_order WHERE title = 'BR Vat seal wept') RETURNING id`,
    ["work_order_time_cost id=$id: rate"],
  ],
  [
    "a site that shows everyone what labour cost",
    `UPDATE site_labour_setting SET labour_cost_open = true
     WHERE site_id = ${AT_DYE_HOUSE} RETURNING id`,
    ["site_labour_setting id=$id: labour_cost_open"],
  ],
];

function done<T extends object>(answer: T): Exclude<T, { error: unknown }> {
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return answer as Exclude<T, { error: unknown }>;
}

/** Hum's own routes on `pool`, with both AI features on `provider`. */
function humAt(pool: Pool, provider: LoopbackProvider) {
  const api = services(pool, undefined, undefined, undefined, provider.ai);
  const gateway = createAiGateway({ pool, ...provider.ai });
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...api,
      approvalBriefs: createApprovalBriefs({ pool, gateway }),
      similarFixSummaries: createSimilarFixSummaries({
        pool,
        gateway,
        similarFixes: api.workOrders.similarFixes,
        technicalDocuments: api.documents.technicalFor,
        pagesOf: async () => ({ problem: "no_text" }),
      }),
    },
  });
  const as =
    (token: string) =>
    async (method: string, path: string, body?: object, status?: number) => {
      const res = await app.request(`http://hum.test${path}`, {
        method,
        headers: callHeaders({ authorization: `Bearer ${token}` }),
        ...(body && { body: JSON.stringify(body) }),
      });
      const result: unknown = await res.json();
      const said = `${method} ${path}: ${res.status} ${JSON.stringify(result)}`;
      if (status) assert.equal(res.status, status, said);
      else assert.ok(res.ok, said);
      return result;
    };
  return { api, as };
}
type Call = ReturnType<ReturnType<typeof humAt>["as"]>;

const summaryPath = (order: string) =>
  `/api/work-orders/${order}/similar-fixes/summary`;
const briefOf = async (call: Call, method: "GET" | "POST", approval: string) =>
  parseApprovalBrief(await call(method, approvalPaths.brief(approval)));
const summaryOf = async (call: Call, method: "GET" | "POST", order: string) =>
  parseSimilarFixSummary(await call(method, summaryPath(order)));
const linesOf = ({ brief }: ApprovalBrief) =>
  brief?.lines.map(({ text }) => text);

/** What the audit trail holds: neither AI feature may add to it. */
async function audited(pool: Pool) {
  const { rows } = await pool.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM audit_entry",
  );
  return rows[0]?.n;
}

/**
 * Leaves one approval waiting and one approved, each with a brief written, the
 * lines over the similar work written, and the brief then switched off.
 */
export async function seedBriefs(h: SyncHarness, provider: LoopbackProvider) {
  const zone = noonZone();
  const { id: site, organisation_id } = await h.createSite(
    "BR Dye House",
    [],
    undefined,
    zone,
  );
  const hum = humAt(h.appPool, provider);
  const { api } = hum;
  const ids = {} as Record<Who, string>;
  const tokens = {} as Record<Who, string>;
  const calls = {} as Record<Who, Call>;
  for (const [key, [name, role]] of Object.entries(STAFF)) {
    const who = key as Who;
    const person_id = await h.person(name);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id,
        roles: [role],
      }),
    );
    ids[who] = person_id;
    tokens[who] = (await h.signIn(person_id)).token;
    calls[who] = hum.as(tokens[who]);
  }
  ids.outsider = await h.person(OUTSIDER);
  await h.createSite("BR Yarn Store", [ids.outsider], ["Manager"]);
  const { planner, manager, supervisor, fitter } = calls;
  const ada = hum.as((await h.signIn(h.admin)).token);
  const at = (path: string) => `/api/sites/${site}/${path}`;

  const vats = await withActor(h.pool, h.admin, async (tx) => {
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "BR Vat room",
    });
    const type = await createRecord(tx, "asset_type", {
      organisation_id,
      name: "BR Dye vat",
    });
    const made: string[] = [];
    for (const name of ["BR Vat one", "BR Vat two"])
      made.push(
        (
          await createRecord(tx, "asset", {
            site_id: site,
            location_id: place.id,
            asset_type_id: type.id,
            name,
          })
        ).id,
      );
    return made;
  });
  const [vat, twin] = vats;

  // A seal in stock at 9.00, and the fitter at 60.00 an hour.
  const { storeroom } = done(
    await api.parts.createStoreroom(ids.keeper, site, { name: "BR Store" }),
  );
  const { bin } = done(
    await api.parts.createBin(ids.keeper, site, storeroom.id, {
      name: "BR Shelf",
    }),
  );
  const { part } = done(
    await api.parts.createPart(ids.keeper, site, {
      scope: "local",
      name: "BR Lip seal",
      stock_unit: "each",
    }),
  );
  const { placement } = done(
    await api.parts.placePartInBin(ids.keeper, site, part.id, bin.id),
  );
  const { rows: posted } = done(
    await api.openingBalances.postBatch(ids.keeper, site, {
      source: "person",
      rows: [
        {
          part_id: part.id,
          bin_id: bin.id,
          quantity: 6,
          unit_cost: 9,
          note: "Counted before go-live",
        },
      ],
    }),
  );
  assert.equal(posted[0]?.status, "posted", JSON.stringify(posted));
  // The Admin keeps labour cost to those whose role shows it.
  const labour = new Answer(await ada("GET", at("labour")), "labour").get(
    "setting",
  );
  await ada("PUT", at("labour"), {
    version: labour.get("version").number(),
    labour_cost_open: false,
    categories: labour
      .get("categories")
      .list()
      .map((category) => ({
        key: category.get("key").text(),
        name: category.get("name").text(),
        multiplier: category.get("multiplier").text(),
        retired: false,
      })),
  });
  await ada("POST", at("labour-rates"), {
    target: { kind: "person", person_id: ids.fitter },
    rate: "60.00",
    from: siteToday(new Date(), zone),
  });
  const shift = new Answer(
    await ada("POST", at("shifts"), {
      name: "BR Days",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2000-01-01",
    }),
    "a new shift",
  );
  const costs = new Answer(
    await ada("GET", at("other-cost-categories")),
    "other cost categories",
  );
  const category_key = costs.get("categories").get(0).get("key").text();

  const create = async (more: object) => {
    const made = new Answer(
      await planner("POST", at("work-orders"), {
        location_id: null,
        work_type: "corrective",
        urgency: "normal",
        ...more,
      }),
      "a new work order",
    );
    return made.get("work_order").get("id").text();
  };
  const ago = (minutes: number) =>
    new Date(Date.now() - minutes * 60_000).toISOString();
  /** Finished work with its cause, its time and what it used, all through the app. */
  async function past(
    title: string,
    asset_id: string | undefined,
    [from, to]: [number, number],
    spend: (order: string) => Promise<unknown>,
  ) {
    const order = await create({ asset_id, title });
    const on = (path: string) => `/api/work-orders/${order}/${path}`;
    await planner("PATCH", `/api/work-orders/${order}`, {
      lead_id: ids.fitter,
      scheduled_day: siteToday(new Date(), zone),
      scheduled_shift_id: shift.get("id").text(),
    });
    await planner("POST", on("plan"), { from: "approved" });
    await planner("POST", on("schedule"), { from: "planned" });
    await fitter("POST", on("start"), { from: "scheduled" });
    await fitter("POST", on("time"), {
      kind: "manual",
      started_at: ago(from),
      ended_at: ago(to),
    });
    await spend(order);
    await fitter("PATCH", on("close-out"), {
      problem: { key: "leaking", text: "Leaking" },
      cause: { key: "other", text: "BR Seal fitted dry" },
      remedy: { key: "replaced", text: "Replaced" },
      parts_used: [{ name: "BR Lip seal", quantity: 2 }],
      note: "BR Greased it first",
    });
    const kept = new Answer(
      await fitter("GET", `/api/work-orders/${order}`),
      "the finished work",
    ).get("closeout");
    await fitter("POST", on("close-out/confirm"), {
      seen: Object.fromEntries(
        ["problem", "cause", "remedy", "parts_used", "note"].map((field) => [
          field,
          kept.get(field).value,
        ]),
      ),
    });
    await fitter("POST", on("complete"), { from: "in_progress" });
    await supervisor("POST", on("close"), { from: "complete" });
    return order;
  }
  const cheap = await past("BR Twin seal wept", twin, [170, 130], (order) =>
    fitter("POST", `/api/work-orders/${order}/other-costs`, {
      id: randomUUID(),
      description: "BR Crane hire",
      category_key,
      receipt_media_id: null,
      amount: "31.00",
    }),
  );
  const dear = await past("BR Vat seal wept", vat, [120, 75], async (order) =>
    done(
      await api.partMovements.write(ids.fitter, site, {
        kind: "issue",
        id: randomUUID(),
        bin: placement.id,
        order,
        checkpoint: null,
        asset: null,
        centre: null,
        reason: null,
        quantity: 2000,
        seen: null,
      }),
    ),
  );

  // Work over 1,000 waits for the manager, or for the supervisor instead.
  await ada("PATCH", at("approval-rules"), { on: true });
  await ada("POST", at("approval-rules"), {
    name: "BR Costly work",
    work_type: null,
    cost_over: 1000,
    location_id: null,
    asset_id: null,
    approver_person_id: ids.manager,
    approver_role: null,
    backup_person_id: ids.supervisor,
    forbid_own_request: false,
  });
  async function asked() {
    const order = await create({
      asset_id: vat,
      title: TITLE,
      description: WHY,
    });
    await planner("PATCH", `/api/work-orders/${order}`, {
      estimated_cost: 4850,
    });
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM work_order_approval WHERE work_order_id = $1",
      [order],
    );
    assert.equal(rows.length, 1);
    return { order, approval: rows[0]?.id ?? "" };
  }
  const approved = await asked();
  const { order, approval } = await asked();

  // A contractor on that very work order, and an agent that acts for its approver.
  const invited = new Answer(
    await planner("POST", at("guests"), {
      name: "BR Gil Rook",
      email: "br.gil.rook@example.test",
      ends_on: "2099-12-31",
    }),
    "a new guest",
  );
  const guest = invited.get("guest").get("id").text();
  const joined = await api.people.useLink(
    invited.get("link").get("token").text(),
    PASSWORD,
    "phone",
    randomUUID(),
  );
  assert.ok(joined.ok);
  await planner("PATCH", `/api/work-orders/${order}`, {
    assignee_ids: [guest],
  });
  const { agent, key } = done(
    await api.agents.add(h.admin, {
      name: "BR Dye Helper",
      acts_for_id: ids.manager,
      company_role: null,
      sites: [{ site_id: site, roles: ["Manager"] }],
    }),
  );
  /** Each works on this Hum, and is refused by name on the restored one. */
  const oldCredentials = [
    [joined.token, "signed_out"],
    [key.key, "key_refused"],
  ] as const;
  for (const [token] of oldCredentials)
    await hum.as(token)("GET", `/api/work-orders/${order}`, undefined, 200);

  // AI is off until an Admin sets it up, and every fact is there without it.
  assert.deepEqual(await briefOf(manager, "POST", approval), OFF);
  assert.equal((await summaryOf(planner, "POST", order)).ai_on, false);
  assert.equal(provider.calls(), 0);
  const profile = provider.ai.config.localServers[0];
  assert.ok(profile && api.ai);
  done(
    await api.ai.setProvider(h.admin, site, true, {
      version: 0,
      mode: "local",
      profile_id: profile.id,
    }),
  );
  assert.deepEqual(provider.sent, [], "switching AI on asks nothing");

  // Reading asks nothing. Writing asks once for each set of figures.
  const logged = await audited(h.pool);
  assert.deepEqual(await briefOf(manager, "GET", approval), UNWRITTEN);
  assert.deepEqual(provider.sent, []);
  const full = await briefOf(manager, "POST", approval);
  const partsOnly = await briefOf(supervisor, "POST", approval);
  assert.deepEqual(linesOf(full), [
    TITLE,
    STOPPED,
    "Similar work took 40 min to 45 min and cost €63 to €71 in all.",
  ]);
  assert.deepEqual(linesOf(partsOnly), [
    TITLE,
    STOPPED,
    "Similar work took 40 min to 45 min and cost €18 in parts.",
  ]);
  assert.deepEqual(provider.sent, [BRIEF_ASKED, BRIEF_ASKED]);
  const lines = await summaryOf(planner, "POST", order);
  assert.ok(lines.summary);
  assert.equal(lines.summary.text, SAME_CAUSE);
  assert.deepEqual(
    lines.summary.fixes.map(({ id }) => id),
    [dear, cheap],
  );
  assert.deepEqual(provider.sent.slice(2), [SUMMARY_ASKED]);
  assert.equal(await audited(h.pool), logged, "the AI's words are no record");

  /** What each reader may see now, with the facts the brief was written from. */
  const factsAt = async (pool: Pool, person: string, id = approval) => {
    const { item, past, ...rest } = done(
      await readApprovalPastWork(pool, person, id, Date.now()),
    );
    return { ...rest, item, past };
  };

  // A brief written before the answer stays readable after it.
  const old = await briefOf(manager, "POST", approved.approval);
  assert.ok(old.brief);
  const decide = async (call: Call, id: string) =>
    call("POST", approvalPaths.decision(id), {
      facts_version: parseApprovalItem(
        await call("GET", approvalPaths.item(id)),
      )?.facts_version,
      decision: "approved",
    });
  await decide(manager, approved.approval);
  assert.ok((await briefOf(manager, "GET", approved.approval)).brief);

  // The switch is saved: with it off, even a written brief is gone.
  done(await api.ai.setFeature(h.admin, site, "approver_brief", false));
  assert.deepEqual(await briefOf(manager, "POST", approval), OFF);
  assert.equal(provider.sent.length, 4);
  const asks = provider.calls();
  const quiet = () => assert.equal(provider.calls(), asks);

  /** The same records, costs and people in `pool` as in the plant now, before anyone signs in. */
  async function verify(pool: Pool) {
    for (const id of [approval, approved.approval])
      for (const who of ["manager", "supervisor"] as const)
        assert.deepEqual(
          await factsAt(pool, ids[who], id),
          await factsAt(h.appPool, ids[who], id),
          `${id} as the ${who} sees it`,
        );
    const all = await factsAt(pool, ids.manager);
    assert.partialDeepStrictEqual(all.item, {
      approval_id: approval,
      state: "waiting",
      work_order: { id: order, title: TITLE },
      asked_by: { kind: "person", id: ids.planner },
      asked: {
        approver: { kind: "person", id: ids.manager },
        backup: { id: ids.supervisor },
      },
      facts: { description: WHY, estimated_cost: 4850 },
    });
    assert.deepEqual(all.past, full.brief?.past);
    assert.deepEqual(
      all.past.fixes.map(({ id, cost, cause }) => [id, cost, cause]),
      [
        [dear, "63.00", "BR Seal fitted dry"],
        [cheap, "71.00", "BR Seal fitted dry"],
      ],
    );
    const some = await factsAt(pool, ids.supervisor);
    assert.deepEqual(some.past, partsOnly.brief?.past);
    assert.deepEqual(
      [some.past.excludes_labour, ...some.past.fixes.map(({ cost }) => cost)],
      [true, "18.00", null],
    );
    for (const [who, error] of [
      ["fitter", "role_refused"],
      ["outsider", "not_found"],
    ] as const)
      assert.deepEqual(
        await readApprovalPastWork(pool, ids[who], approval, Date.now()),
        { error },
        who,
      );
    quiet();
  }

  /**
   * The restored approvals in use. Neither provider is asked anything until
   * someone who may asks for the words again, and then with the same question.
   */
  async function replay(
    pool: Pool,
    password: string,
    receiver: LoopbackProvider,
  ) {
    /**
     * What the restored Hum has asked its provider so far: these questions, and
     * this many health checks, which `sent` leaves out.
     */
    const asked = (questions: unknown[], checks: number) => {
      quiet();
      assert.deepEqual(receiver.sent, questions);
      assert.equal(
        receiver.calls() - receiver.sent.length,
        checks,
        "health checks",
      );
    };
    const silent = () => asked([], 0);
    assert.equal(receiver.calls(), 0);
    const restored = humAt(pool, receiver);
    const { ai, people } = restored.api;
    assert.ok(ai);

    // Nobody's old session opens the copy.
    for (const who of ["manager", "supervisor", "planner"] as const)
      for (const path of [approvalPaths.brief(approval), summaryPath(order)])
        await restored.as(tokens[who])("POST", path, undefined, 401);
    const calls = {} as Record<Who, Call>;
    for (const who of STAYED) {
      const { link } = done(await people.issueLink(h.admin, ids[who]));
      const signed = await people.useLink(
        link.token,
        password,
        "phone",
        randomUUID(),
      );
      assert.ok(signed.ok);
      calls[who] = restored.as(signed.token);
    }
    const { planner, manager, supervisor } = calls;
    /** Nobody but the two it asks reads its brief, or has one written. */
    const refused = async () => {
      for (const [who, status] of [
        ["planner", 403],
        ["fitter", 403],
        ["outsider", 404],
      ] as const)
        for (const [method, path] of [
          ["GET", approvalPaths.item(approval)],
          ["GET", approvalPaths.pastWork(approval)],
          ["GET", approvalPaths.brief(approval)],
          ["POST", approvalPaths.brief(approval)],
        ] as const)
          await calls[who](method, path, undefined, status);
      await calls.outsider("POST", summaryPath(order), undefined, 404);
    };

    // The contractor and the agent as they are here: each with a credential
    // that this Hum gave them, and the agent switched back on by an Admin.
    const { link } = done(await people.issueLink(h.admin, guest));
    const back = await people.useLink(
      link.token,
      password,
      "phone",
      randomUUID(),
    );
    assert.ok(back.ok);
    const { agents } = restored.api;
    const { key } = done(await agents.issueKey(h.admin, agent.id));
    done(await agents.setReadOnly(h.admin, agent.id, { on: false }));
    /** The approval, its answers and its work order to the last digit, and the size of the audit trail. */
    const stored = async () => [
      await audited(pool),
      ...(
        await pool.query<{ row: string }>(
          `SELECT a::text AS row FROM work_order_approval a WHERE id = $1
           UNION ALL SELECT d::text FROM work_order_approval_decision d WHERE approval_id = $1
           UNION ALL SELECT w::text FROM work_order w WHERE id = $2`,
          [approval, order],
        )
      ).rows,
    ];
    /**
     * An old credential opens nothing. A live one opens the work order, and
     * still neither reads the approval, has a brief written nor answers it.
     */
    const peopleOnly = async () => {
      const before = await stored();
      const asks = receiver.calls();
      const { facts_version } =
        parseApprovalItem(await manager("GET", approvalPaths.item(approval))) ??
        assert.fail("no approval");
      const closed = [
        ["GET", approvalPaths.item(approval)],
        ["GET", approvalPaths.pastWork(approval)],
        ["GET", approvalPaths.brief(approval)],
        ["POST", approvalPaths.brief(approval)],
        [
          "POST",
          approvalPaths.decision(approval),
          { facts_version, decision: "approved" },
        ],
        [
          "POST",
          approvalPaths.decision(approval),
          { facts_version, decision: "rejected", reason: "BR Not now" },
        ],
      ] as const;
      const open = ["GET", `/api/work-orders/${order}`] as const;
      for (const [token, error] of oldCredentials)
        for (const [method, path, body] of [open, ...closed]) {
          const answer = new Answer(
            await restored.as(token)(method, path, body, 401),
            `${method} ${path}`,
          );
          assert.equal(answer.get("error").text(), error);
        }
      // The key has the approver's own role, so only being a key shuts it out.
      await restored.as(key.key)("GET", at("ai-acceptance"), undefined, 200);
      for (const [who, token, status, refusal] of [
        ["guest", back.token, 404, { error: "not_found" }],
        ["agent", key.key, 403, PERSON_ONLY],
      ] as const) {
        const call = restored.as(token);
        const seen = new Answer(await call(...open), who);
        assert.equal(seen.get("work_order").get("id").text(), order);
        // The whole answer: no name, cost or fact comes with the refusal.
        for (const [method, path, body] of closed)
          assert.deepEqual(
            await call(method, path, body, status),
            refusal,
            `${who}: ${method} ${path}`,
          );
      }
      assert.equal(receiver.calls(), asks);
      assert.deepEqual(await stored(), before);
    };

    // Everything the screens open with, and every retry of it.
    const facts = async () => {
      for (const [call, written] of [
        [manager, full],
        [supervisor, partsOnly],
      ] as const) {
        assert.deepEqual(
          parseApprovalPastWork(
            await call("GET", approvalPaths.pastWork(approval)),
          ),
          written.brief?.past,
        );
        const item = parseApprovalItem(
          await call("GET", approvalPaths.item(approval)),
        );
        assert.equal(item?.facts_version, written.brief?.facts_version);
      }
      assert.deepEqual(
        parseSimilarFixes(
          await planner("GET", `/api/work-orders/${order}/similar-fixes`),
        ),
        lines.summary?.fixes,
      );
    };
    await facts();
    assert.deepEqual(await briefOf(manager, "POST", approval), OFF);
    assert.deepEqual(await summaryOf(planner, "GET", order), {
      ai_on: true,
      ready: true,
      summary: null,
    });
    await refused();
    silent();

    // The opt-out came along. Only an Admin takes it back, and that asks nothing.
    assert.ok(
      "error" in
        (await ai.setFeature(ids.manager, site, "approver_brief", true)),
    );
    done(await ai.setFeature(h.admin, site, "approver_brief", true));
    for (const call of [manager, supervisor])
      assert.deepEqual(await briefOf(call, "GET", approval), UNWRITTEN);
    await refused();
    // The answered one had a brief on the old Hum; a decided approval gets no new one.
    for (const method of ["GET", "POST"] as const)
      assert.deepEqual(
        await briefOf(manager, method, approved.approval),
        NOTHING,
      );
    // Its AI is on and nothing is written yet, so one brief let through would ask.
    await peopleOnly();
    silent();

    // Asked for again: the same question, the same words and sources, a new time.
    const logged = await audited(pool);
    const again = await briefOf(manager, "POST", approval);
    assert.deepEqual(await briefOf(supervisor, "GET", approval), UNWRITTEN);
    const parts = await briefOf(supervisor, "POST", approval);
    const text = await summaryOf(planner, "POST", order);
    const words = [BRIEF_ASKED, BRIEF_ASKED, SUMMARY_ASKED];
    asked(words, 0);
    for (const [now, was] of [
      [again.brief, full.brief],
      [parts.brief, partsOnly.brief],
      [text.summary, lines.summary],
    ] as const) {
      assert.ok(now && was && now.written_at > was.written_at);
      assert.deepEqual({ ...now, written_at: "" }, { ...was, written_at: "" });
    }
    assert.equal(await audited(pool), logged);
    await facts();
    // Nor does a brief that is there to read reach them.
    await peopleOnly();

    // They still decide it, once, and what was written stays without a new call.
    await decide(manager, approval);
    assert.deepEqual(
      linesOf(await briefOf(manager, "POST", approval)),
      linesOf(full),
    );
    const { rows } = await pool.query(
      `SELECT decision, created_by FROM work_order_approval_decision
       WHERE approval_id = $1`,
      [approval],
    );
    assert.deepEqual(rows, [{ decision: "approved", created_by: ids.manager }]);

    asked(words, 0);

    // With AI off the same facts stay, without the words. Opening the settings
    // while it is on checks the provider once, and nothing after that does.
    const settings = done(await ai.view(h.admin, site));
    asked(words, 1);
    done(
      await ai.setProvider(h.admin, site, true, {
        version: settings.version,
        mode: "off",
      }),
    );
    assert.deepEqual(await briefOf(manager, "POST", approval), OFF);
    assert.equal((await summaryOf(planner, "POST", order)).summary, null);
    assert.deepEqual(
      parseSimilarFixes(
        await planner("GET", `/api/work-orders/${order}/similar-fixes`),
      ),
      lines.summary?.fixes,
    );
    asked(words, 1);
  }

  assert.ok(full.brief && partsOnly.brief);
  return {
    verify,
    replay,
    quiet,
    /** When each was written and Hum's words round the picks, which no file of a package may hold. */
    hidden: [
      full.brief.written_at,
      partsOnly.brief.written_at,
      old.brief.written_at,
      lines.summary.written_at,
      SAME_CAUSE,
      "Similar work took",
    ],
  };
}
