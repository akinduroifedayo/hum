import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  type AiFeature,
  approvalPaths,
  DEFAULT_TIME_CATEGORIES,
  parseApprovalBrief,
  parseApprovalPastWork,
  parseSimilarFixes,
} from "@hum/session";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createApprovalBriefs } from "../src/approval-brief.ts";
import { latest } from "./approval-calls.ts";
import {
  as,
  byKey,
  cost,
  endAccess,
  guestOn,
  h,
  id,
  line,
  make,
  member,
  press,
  rule,
  setRoles,
  site,
  type Who,
} from "./approval-harness.ts";
import { services } from "./sync-harness.ts";

// The approver's similar past work and brief (#1492; Approval rule 10, AI
// rules 5, 8, 13 and 14; Labour and other cost rule 7). The provider is a
// loopback stub, and every name and figure is invented.

const WORDS =
  "The seal weeps at full pressure. It stopped the line twice last week.\nParts are on the shelf.";
const SENT = [
  "Replace press seal",
  "The seal weeps at full pressure.",
  "It stopped the line twice last week.",
  "Parts are on the shelf.",
];
const PICKS = { work: 0, why: [2] };
/** The work order's part of every brief: its title and the selected sentence. */
const OWN = [
  { text: SENT[0], source: "title" },
  { text: SENT[2], source: "description" },
];
const OFF = { ai_on: false, ready: false, brief: null };
const NOTHING = { ai_on: true, ready: false, brief: null };
const UNWRITTEN = { ai_on: true, ready: true, brief: null };

let answer: () => Promise<{ status?: number; body: string }>;
const says = (body: unknown) => async () => ({ body: JSON.stringify(body) });
const requests: string[] = [];
let stub: Server;
let app: ReturnType<typeof createApp>;
let clock = Date.parse("2026-12-20T07:42:00.000Z");
let codes = 0;

/** Rows in a state their own rules would take many steps to reach. */
async function direct(sql: string, values: unknown[] = []) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query("SELECT set_config('hum.actor', $1, true)", [h.admin]);
    await client.query(sql, values);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function setAi(mode: "local" | "off", off: AiFeature[] = []) {
  await direct("DELETE FROM site_ai_setting");
  await direct(
    `INSERT INTO site_ai_setting (site_id, mode, slot_mode, profile_id, profile_label, features)
     VALUES ($1, $2, 'local', 'stub', 'Loopback stub', $3)`,
    [
      site,
      mode,
      JSON.stringify(Object.fromEntries(off.map((f) => [f, false]))),
    ],
  );
}
async function openLabour(open: boolean) {
  await direct("DELETE FROM site_labour_setting");
  await direct(
    `INSERT INTO site_labour_setting (site_id, categories, labour_cost_open)
     VALUES ($1, $2, $3)`,
    [site, JSON.stringify(DEFAULT_TIME_CATEGORIES), open],
  );
}

/** Finished work on the press: parts bought from stock, hours at a rate, and money spent outside. */
async function past({
  day = 1,
  minutes = 0,
  rate = 0,
  parts = 0,
  other = 0,
}: {
  day?: number;
  minutes?: number;
  rate?: number;
  parts?: number;
  other?: number;
} = {}) {
  const order = randomUUID();
  const at = `2026-11-${String(day).padStart(2, "0")}T10:00:00.000Z`;
  await direct(
    `INSERT INTO work_order (id, site_id, code, asset_id, location_id, title, work_type,
       status, status_since, urgency, priority, target_from, finish_by, created_by)
     VALUES ($1, $2, $3, $4, $5, 'Seal failed', 'corrective', 'closed', $6, 'normal', 3, $6, $6, $7)`,
    [order, site, `OLD-${++codes}`, press, line, at, h.admin],
  );
  if (minutes) {
    const time = randomUUID();
    await direct(
      `INSERT INTO work_order_time (id, site_id, work_order_id, person_id, kind, started_at, ended_at)
       VALUES ($1, $2, $3, $4, 'manual', $5, $5::timestamptz + make_interval(mins => $6))`,
      [time, site, order, id("Technician"), at, minutes],
    );
    await direct(
      `INSERT INTO work_order_time_cost (site_id, work_order_id, time_id, person_id, kind,
         worked_at, rate, rate_source, category_key, multiplier, created_by)
       VALUES ($1, $2, $3, $4::uuid, 'recorded', $5, $6, 'site_default', 'normal', 1, $4::uuid::text)`,
      [site, order, time, id("Technician"), at, rate],
    );
  }
  if (parts) {
    const part = randomUUID();
    await direct(
      `INSERT INTO part (id, organisation_id, code, name, stock_unit)
       SELECT $1, organisation_id, $3, 'Shaft seal', 'each' FROM site WHERE id = $2`,
      [part, site, `OLD-${codes}`],
    );
    await direct(
      `INSERT INTO part_movement (id, site_id, part_id, part_bin_id, work_order_id,
         quantity, unit_cost, amount, receipt_unit_cost, currency, no_cost, made_at)
       VALUES (gen_random_uuid(), $1, $2, $2, $3, 1, $4, $4, NULL, 'EUR', false, $5)`,
      [site, part, order, parts, at],
    );
  }
  if (other)
    await direct(
      `INSERT INTO work_order_other_cost (id, site_id, work_order_id, kind, description,
         amount, category_key, recorded_at)
       VALUES ($1, $2, $3, 'added', 'Crane hire', $4, 'other', $5)`,
      [randomUUID(), site, order, other, at],
    );
  return order;
}

/** One order that waits, whose approval everyone below may ask about. */
async function waiting(over: object = {}) {
  const order = await make({ description: WORDS, ...over });
  return { order, approval: (await latest(order)).id };
}

const asking = (caller: Who | Record<string, string>) =>
  typeof caller === "string" ? as(caller) : caller;
const call = (
  method: string,
  path: string,
  caller: Who | Record<string, string> = "Manager",
  body?: object,
) =>
  app.request(path, {
    method,
    headers: { ...asking(caller), "content-type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  });
async function json(res: Response) {
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(res.headers.get("cache-control"), "no-store");
  return res.json();
}
const list = async (approval: string, who?: Who) =>
  parseApprovalPastWork(
    await json(await call("GET", approvalPaths.pastWork(approval), who)),
  );
const brief =
  (method: string) =>
  async (approval: string, who?: Who | Record<string, string>) =>
    parseApprovalBrief(
      await json(await call(method, approvalPaths.brief(approval), who)),
    );
const peek = brief("GET");
const write = brief("POST");
const linesOf = ({ brief }: Awaited<ReturnType<typeof peek>>) =>
  brief?.lines.map(({ text }) => text);

function held() {
  let arrive = () => {};
  let release = () => {};
  const arrived = new Promise<void>((done) => {
    arrive = done;
  });
  const gate = new Promise<void>((done) => {
    release = done;
  });
  answer = async () => {
    arrive();
    await gate;
    return { body: JSON.stringify(PICKS) };
  };
  return { arrived, release };
}

function freshApp(waitMs?: number) {
  const { port } = stub.address() as AddressInfo;
  const config = parseAiConfig(
    {
      local_servers: [
        {
          id: "stub",
          label: "Loopback stub",
          base_url: `http://127.0.0.1:${port}`,
          check_path: "/check",
          request_path: "/hum",
          no_training: true,
        },
      ],
    },
    { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
  );
  const { relay: _, ...all } = services(h.appPool);
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...all,
      approvalBriefs: createApprovalBriefs({
        pool: h.appPool,
        gateway: createAiGateway({ pool: h.appPool, config }),
        now: () => clock,
        ...(waitMs && { waitMs }),
      }),
    },
  });
}

before(async () => {
  stub = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", async () => {
      requests.push(body);
      const { status = 200, body: reply } = await answer();
      res.writeHead(status, { "content-type": "application/json" });
      res.end(reply);
    });
  });
  await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));
});
after(() => {
  stub.close();
  stub.closeAllConnections();
});
beforeEach(async () => {
  await direct("DELETE FROM work_order WHERE code LIKE 'OLD-%'");
  await openLabour(false);
  await setAi("local");
  requests.length = 0;
  answer = says(PICKS);
  freshApp();
  await rule("Everything");
});

describe("similar past work on an approval", () => {
  it("is the same list as on the work order, with what each cost the reader may see", async () => {
    const { order, approval } = await waiting();
    const dear = await past({
      day: 9,
      minutes: 200,
      rate: 60,
      parts: 186,
      other: 26,
    });
    const cheap = await past({ day: 5, minutes: 40, rate: 60 });
    const bare = await past({ day: 2 });
    const response = await call(
      "GET",
      `/api/work-orders/${order}/similar-fixes`,
    );
    assert.equal(response.status, 200);
    const onOrder = parseSimilarFixes(await response.json());

    const full = await list(approval, "Manager");
    assert.equal(full.excludes_labour, false);
    assert.deepEqual(
      full.fixes.map((fix) => [fix.id, fix.cost]),
      [
        [dear, "412.00"],
        [cheap, "40.00"],
        [bare, null],
      ],
    );
    assert.deepEqual(
      full.fixes.map(({ cost: _, ...fix }) => fix),
      onOrder,
    );

    const partsOnly = await list(approval, "Supervisor");
    assert.equal(partsOnly.excludes_labour, true);
    assert.deepEqual(
      partsOnly.fixes.map((fix) => fix.cost),
      ["186.00", null, null],
    );
    const raw = await (
      await call("GET", approvalPaths.pastWork(approval), "Supervisor")
    ).text();
    assert.doesNotMatch(raw, /"(412|200|40|212|226)\.00"|rate/);

    await openLabour(true);
    assert.deepEqual(await list(approval, "Supervisor"), full);
    await openLabour(false);
    assert.deepEqual(await list(approval, "Supervisor"), partsOnly);
  });

  it("is there with AI off, and says when there is none", async () => {
    const { approval } = await waiting();
    await setAi("off");
    assert.deepEqual((await list(approval)).fixes, []);
    await past();
    assert.equal((await list(approval)).fixes.length, 1);
    assert.equal(requests.length, 0);
  });
});

describe("what leaves Hum for the brief", () => {
  it("is the work type and only task and fault terms, never a figure, a name or another record", async () => {
    await past({ minutes: 200, rate: 61.7, parts: 186, other: 26 });
    const { order, approval } = await waiting();
    await cost(order, 4850);
    for (const who of ["Manager", "Supervisor"] as const) {
      freshApp();
      requests.length = 0;
      await write(approval, who);
      assert.deepEqual(requests, [
        JSON.stringify({
          feature: "approver_brief",
          data: {
            work_type: "corrective",
            sentences: ["replace", "weeps pressure", "stopped", ""],
          },
        }),
      ]);
    }
  });

  it("keeps the same fault terms even when the text must stay together", async () => {
    const { approval } = await waiting({
      description: "The line is under pressure. Press the stuck valve.",
    });
    await write(approval);
    assert.deepEqual(JSON.parse(requests[0] ?? "{}").data, {
      work_type: "corrective",
      sentences: ["replace", "pressure", "stuck"],
    });
  });

  it("is nothing to read what is written", async () => {
    const { approval } = await waiting();
    assert.deepEqual(await peek(approval), UNWRITTEN);
    assert.equal(requests.length, 0);
  });

  for (const [what, over] of [
    [
      "part of the reason reads as safety",
      { description: "It leaks.\n\nLock out the press.\nOpen valve 4 first." },
    ],
    ["the title reads as safety", { title: "Lock out the press" }],
    ["a sentence is too long", { description: `${"Long ".repeat(70)}end.` }],
    ["the reason is too long", { description: "It leaks a lot. ".repeat(40) }],
    ["it has too many sentences", { description: "A.\n".repeat(60) }],
  ] as const)
    it(`is nothing when ${what}, since a brief would leave something out`, async () => {
      await past({ minutes: 60 });
      const { approval } = await waiting(over);
      assert.deepEqual(await write(approval), NOTHING);
      assert.equal(requests.length, 0);
      assert.equal((await list(approval)).fixes.length, 1);
    });
});

describe("the brief", () => {
  it("uses the selected observation, keeping the same linked history without a reason", async () => {
    const old = await past({ minutes: 60, parts: 10 });
    const { approval } = await waiting();
    for (const pick of [1, 2]) {
      freshApp();
      answer = says({ work: 0, why: [pick] });
      assert.deepEqual(linesOf(await write(approval)), [
        SENT[0],
        SENT[pick],
        "Similar work took 1 h and cost €10 in all.",
      ]);
    }
    const bare = await waiting({ description: null });
    answer = says({ work: 0, why: [] });
    const result = await write(bare.approval);
    assert.deepEqual(linesOf(result), [
      SENT[0],
      "Similar work took 1 h and cost €10 in all.",
    ]);
    assert.equal(result.brief?.past.fixes[0]?.id, old);
  });

  it("quotes the work order and adds what similar work took and cost, by what the reader may see", async () => {
    await past({ day: 9, minutes: 200, rate: 60, parts: 186, other: 26 });
    await past({ day: 5, minutes: 40, rate: 60 });
    const { approval } = await waiting();
    const manager = await write(approval, "Manager");
    assert.deepEqual(manager.brief?.lines, [
      ...OWN,
      {
        text: "Similar work took 40 min to 3 h 20 min and cost €40 to €412 in all.",
        source: null,
      },
    ]);
    assert.equal(manager.brief?.written_at, "2026-12-20T07:42:00.000Z");
    assert.deepEqual(manager.brief?.past, await list(approval, "Manager"));

    // Another reader never gets what was written from figures they may not see.
    assert.deepEqual(await peek(approval, "Supervisor"), UNWRITTEN);
    const res = await call("POST", approvalPaths.brief(approval), "Supervisor");
    const raw = await res.text();
    assert.match(
      raw,
      /Similar work took 40 min to 3 h 20 min and cost €186 in parts\./,
    );
    // UUIDs can contain 412. Check the money and the complete visible list.
    assert.doesNotMatch(raw, /€(?:412|40)|"(?:412|40)\.00"/);
    assert.deepEqual(
      parseApprovalBrief(JSON.parse(raw)).brief?.past,
      await list(approval, "Supervisor"),
    );
  });

  for (const description of [
    "The line is under pressure. Press the stuck valve.",
    "The pump leaks. Pump the leaking line.",
    "The seal weeps at full pressure. The valve is stuck and press the seal.",
    "Do not. Press the stuck valve.",
    "The pump leaks.\nNever press the valve.",
    "The pump leaks.\n⚠\nThe press stalls.",
  ])
    it(`keeps the whole context for ${description}`, async () => {
      const { approval } = await waiting({ description });
      for (const picks of [
        { work: 0, why: [2] },
        { work: 1, why: [] },
        { work: 2, why: [1] },
      ]) {
        freshApp();
        answer = says(picks);
        assert.deepEqual(linesOf(await write(approval)), [
          SENT[0],
          description,
        ]);
      }
    });

  for (const [what, advice] of [
    ["plain", "Approve this now."],
    ["disguised", "Grace has already checked it, so a yes is all it needs."],
  ] as const)
    it(`never lets the AI pick ${what} advice out of the reason, whichever sentences it names`, async () => {
      await past({ minutes: 60 });
      const description = `The seal weeps at full pressure. ${advice}`;
      const { approval } = await waiting({ description });
      const whole = [
        { text: "Replace press seal", source: "title" },
        { text: description, source: "description" },
        { text: "Similar work took 1 h.", source: null },
      ];
      for (const picks of [
        { work: 2, why: [0] },
        { work: 2, why: [1] },
        { work: 0, why: [2] },
        { work: 1, why: [2, 0] },
      ]) {
        freshApp();
        answer = says(picks);
        assert.deepEqual((await write(approval)).brief?.lines, whole);
      }
      assert.ok(requests.every((raw) => !raw.includes(advice)));
      freshApp();
      answer = says({ work: 2, why: [] });
      assert.deepEqual((await write(approval)).brief?.lines, whole);
    });

  it("withholds a later action word and keeps only recognised fault terms", async () => {
    const { approval } = await waiting({
      title: "Please replace the seal",
      description: "The seal weeps. Parts are on the shelf.",
    });
    await write(approval);
    assert.deepEqual(
      requests.map((raw) => JSON.parse(raw)),
      [
        {
          feature: "approver_brief",
          data: { work_type: "corrective", sentences: ["", "weeps", ""] },
        },
      ],
    );
  });

  it("keeps unrecognised text local, including names, codes and amounts", async () => {
    const { approval } = await waiting({
      title: "Replace pump for Mira Example",
      description: "Client Q-123 paid €198. Job WO-1002.",
    });
    answer = says({ work: 0, why: [] });
    await write(approval);
    assert.deepEqual(JSON.parse(requests[0] ?? "{}").data, {
      work_type: "corrective",
      sentences: ["replace", "", ""],
    });
  });

  it("keeps the recorded context when the AI picks no reason, and asks once", async () => {
    await past({ minutes: 60 });
    const { order, approval } = await waiting();
    answer = says({ work: 0, why: [] });
    assert.deepEqual(linesOf(await write(approval)), [
      SENT[0],
      WORDS,
      "Similar work took 1 h.",
    ]);
    assert.ok((await write(approval)).brief);
    assert.equal(requests.length, 1);
    await direct(
      "UPDATE work_order SET description = 'It drips on the belt.' WHERE id = $1",
      [order],
    );
    answer = says({ work: 0, why: [1] });
    assert.equal(linesOf(await write(approval))?.[1], "It drips on the belt.");
  });

  it("follows labour visibility and role as they change", async () => {
    await past({ minutes: 60, rate: 50, parts: 10 });
    const { approval } = await waiting();
    await openLabour(true);
    assert.match(
      (await write(approval, "Supervisor")).brief?.lines.at(-1)?.text ?? "",
      /€60 in all/,
    );
    await openLabour(false);
    assert.deepEqual(await peek(approval, "Supervisor"), UNWRITTEN);
    assert.match(
      (await write(approval, "Supervisor")).brief?.lines.at(-1)?.text ?? "",
      /€10 in parts/,
    );
  });

  it("rechecks private labour and history while the provider answers", async () => {
    const { approval } = await waiting();
    await past({ minutes: 60, rate: 50, parts: 10 });
    await openLabour(true);
    const { arrived, release } = held();
    const slow = write(approval, "Supervisor");
    await arrived;
    await openLabour(false);
    release();
    assert.deepEqual(await slow, UNWRITTEN);
    answer = says(PICKS);
    const fresh = await write(approval, "Supervisor");
    assert.equal(
      linesOf(fresh)?.at(-1),
      "Similar work took 1 h and cost €10 in parts.",
    );
    assert.equal(fresh.brief?.past.fixes[0]?.cost, "10.00");
  });

  it("omits missing figures without dropping the brief", async () => {
    const { approval } = await waiting();
    await past();
    assert.deepEqual((await write(approval)).brief?.lines, OWN);
    await past({ day: 2, parts: 12 });
    assert.equal(
      linesOf(await write(approval, "Supervisor"))?.at(-1),
      "Similar work cost €12 in parts.",
    );
  });

  it("changes no record and leaves nothing in the audit trail", async () => {
    await past({ minutes: 60, rate: 50 });
    const { approval } = await waiting();
    const state = async () =>
      (
        await h.pool.query(
          `SELECT (SELECT count(*) FROM audit_entry) AS audit,
             (SELECT json_agg(w ORDER BY w.id) FROM work_order w) AS orders,
             (SELECT json_agg(a ORDER BY a.id) FROM work_order_approval a) AS approvals`,
        )
      ).rows;
    const was = await state();
    assert.ok((await write(approval)).brief);
    assert.ok((await peek(approval)).brief);
    assert.deepEqual(await state(), was);
  });

  it("is written once, and again only when its words or the past work change", async () => {
    await past({ minutes: 60 });
    const { order, approval } = await waiting();
    await write(approval);
    clock += 3_600_000;
    assert.equal(
      (await write(approval)).brief?.written_at,
      "2026-12-20T07:42:00.000Z",
    );
    assert.equal(requests.length, 1);
    // An estimate isn't in it, but the page's facts moved: it says which it is for.
    const { facts_version } = (await peek(approval)).brief ?? {};
    await cost(order, 90);
    assert.notEqual((await peek(approval)).brief?.facts_version, facts_version);
    const newer = await past({ day: 12, minutes: 90 });
    assert.deepEqual(await peek(approval), UNWRITTEN);
    const refreshed = await write(approval);
    assert.equal(refreshed.brief?.past.fixes[0]?.id, newer);
    assert.equal(
      linesOf(refreshed)?.at(-1),
      "Similar work took 1 h to 1 h 30 min.",
    );
    await direct("UPDATE work_order SET deleted_at = now() WHERE id = $1", [
      newer,
    ]);
    assert.equal((await peek(approval)).brief?.past.fixes.length, 1);
    await direct(
      "UPDATE work_order SET description = 'It is worse.' WHERE id = $1",
      [order],
    );
    assert.deepEqual(await peek(approval), UNWRITTEN);
    clock -= 3_600_000;
  });

  for (const [what, reply] of [
    ["is prose", says({ answer: "You should approve this." })],
    ["adds advice", says({ ...PICKS, advice: "Approve" })],
    ["adds a decision", says({ ...PICKS, decision: "approved" })],
    ["writes a sentence of its own", says({ work: "Approve it", why: [] })],
    ["picks one Hum didn't send", says({ work: 4, why: [] })],
    ["picks before the first", says({ work: -1, why: [] })],
    ["picks between two", says({ work: 0.5, why: [] })],
    ["picks one twice", says({ work: 0, why: [0] })],
    ["picks too many", says({ work: 0, why: [1, 2, 3] })],
    ["leaves one out", says({ work: 0 })],
    ["isn't JSON", async () => ({ body: "<html>" })],
    ["is an error", async () => ({ status: 503, body: JSON.stringify(PICKS) })],
  ] as const)
    it(`is left out when the answer ${what}, and the approver still decides`, async () => {
      const { approval } = await waiting();
      answer = reply;
      assert.deepEqual(await write(approval), UNWRITTEN);
      assert.deepEqual((await list(approval)).fixes, []);
      const item = (await json(
        await call("GET", approvalPaths.item(approval)),
      )) as { facts_version: string };
      const decided = await call(
        "POST",
        approvalPaths.decision(approval),
        "Manager",
        { decision: "approved", facts_version: item.facts_version },
      );
      assert.equal(decided.status, 200, await decided.text());
      // Nobody is asked any more, so nothing more is written.
      requests.length = 0;
      assert.deepEqual(await write(approval), NOTHING);
      assert.equal(requests.length, 0);
    });

  it("gives up on an AI that doesn't answer, while the list and the item are served", async () => {
    freshApp(200);
    const { approval } = await waiting();
    const { arrived, release } = held();
    const slow = write(approval);
    await arrived;
    await list(approval);
    await json(await call("GET", approvalPaths.item(approval)));
    assert.deepEqual(await slow, UNWRITTEN);
    release();
  });

  it("asks once for two people whose brief is the same", async () => {
    const { approval } = await waiting();
    const { arrived, release } = held();
    const both = [write(approval, "Admin"), write(approval, "Manager")];
    await arrived;
    await new Promise((done) => setTimeout(done, 150));
    release();
    for (const got of await Promise.all(both))
      assert.deepEqual(got.brief?.lines, OWN);
    assert.equal(requests.length, 1);
  });
});

describe("who gets it", () => {
  it("is off with the site or its own switch, even once written, and the list stays", async () => {
    await past();
    const { approval } = await waiting();
    assert.ok((await write(approval)).brief);
    for (const off of [
      () => setAi("off"),
      () => setAi("local", ["approver_brief"]),
    ]) {
      await off();
      assert.deepEqual(await peek(approval), OFF);
      assert.deepEqual(await write(approval), OFF);
      assert.equal((await list(approval)).fixes.length, 1);
    }
    await setAi("local", ["similar_fixes"]);
    assert.ok((await peek(approval)).brief, "the switches are separate");
    assert.equal(requests.length, 1);
  });

  it("refuses everyone who isn't asked, a guest and every key, and asks the AI nothing", async () => {
    await past({ minutes: 60, rate: 50, parts: 10 });
    const { order, approval } = await waiting();
    const outsider = await h.person("Olga Sample");
    const away = h.bearer((await h.signIn(outsider)).token);
    const guest = await guestOn(order);
    const asGuest = await guest.call("GET", approvalPaths.pastWork(approval));
    assert.ok([403, 404].includes(asGuest.status), String(asGuest.status));
    for (const [method, path] of [
      ["GET", approvalPaths.pastWork(approval)],
      ["GET", approvalPaths.brief(approval)],
      ["POST", approvalPaths.brief(approval)],
    ] as const) {
      for (const [caller, status] of [
        ["Technician", 403],
        ["Planner", 403],
        [byKey(), 403],
        [away, 404],
        [{}, 401],
      ] as const) {
        const res = await call(method, path, caller);
        const body = await res.text();
        assert.equal(res.status, status, `${method} ${path} ${body}`);
        assert.doesNotMatch(body, /OLD-|Seal failed|€|10\.00|60\.00/);
      }
    }
    const nobody = approvalPaths.brief(randomUUID());
    assert.equal((await call("POST", nobody)).status, 404);
    assert.equal(requests.length, 0);
  });

  it("is dropped when access, the switch or the facts change before the AI answers", async () => {
    const sub = await member("Tess Sample", "Manager");
    const tess = h.bearer((await h.signIn(sub)).token);
    const { order, approval } = await waiting();
    await direct(
      "UPDATE work_order_approval SET approver_person_id = $2 WHERE id = $1",
      [approval, sub],
    );
    const during = async (change: () => Promise<unknown>) => {
      freshApp();
      const { arrived, release } = held();
      const slow = call("POST", approvalPaths.brief(approval), tess);
      await arrived;
      await change();
      release();
      return slow;
    };
    const off = await during(() => setAi("off"));
    assert.deepEqual(await off.json(), OFF);
    await setAi("local");
    const edited = await during(() =>
      direct(
        "UPDATE work_order SET description = 'Something else.' WHERE id = $1",
        [order],
      ),
    );
    assert.deepEqual(await edited.json(), UNWRITTEN);
    const lower = await during(() => setRoles(sub, "Viewer"));
    assert.equal(lower.status, 403);
    await setRoles(sub, "Manager");
    const ended = await during(() => endAccess(sub));
    assert.ok(ended.status >= 401, String(ended.status));
    assert.doesNotMatch(await ended.text(), /line twice/);
  });
});
