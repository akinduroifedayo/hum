import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type AiFeature,
  dayIn,
  parseAgentWithKey,
  parseSimilarFixes,
  parseSimilarFixSummary,
  type Role,
} from "@hum/session";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createSimilarFixSummaries } from "../src/similar-fixes-summary.ts";
import {
  noonZone,
  PASSWORD,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const ANSWER = "The belt had worn out both times, and a new one fixed it.";
const NONE = { ready: false, summary: null };
const UNWRITTEN = { ready: true, summary: null };

let answer: () => Promise<{ status?: number; body: string }>;
const says = (text: unknown) => async () => ({
  body: JSON.stringify({ answer: text }),
});
const requests: { path: string; body: string }[] = [];
let stub: Server;
let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let clock = Date.parse("2026-08-20T07:58:00.000Z");
const zone = noonZone();
let site = "";
let elsewhere = "";
let line = "";
let mine = "";
let twin = "";
const people = new Map<string, { id: string; token: string }>();
let codes = 0;

/** Rows a test needs in a state their own rules would take many steps to reach. */
async function direct(sql: string, values: unknown[]) {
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

async function setAi(
  mode: "local" | "off",
  off: AiFeature[] = [],
  profile = "stub",
) {
  await direct("DELETE FROM site_ai_setting", []);
  await direct(
    `INSERT INTO site_ai_setting (site_id, mode, slot_mode, profile_id, profile_label, features)
     VALUES ($1, $2, 'local', $3, 'Loopback stub', $4)`,
    [
      site,
      mode,
      profile,
      JSON.stringify(Object.fromEntries(off.map((f) => [f, false]))),
    ],
  );
}

const on = (day: number, time = "10:00") =>
  `2026-08-${String(day).padStart(2, "0")}T${time}:00.000Z`;

interface Job {
  asset?: string;
  status?: string;
  day?: number;
  title?: string;
  cause?: string | null;
  remedy?: string | null;
  parts?: { name: string; quantity: number }[];
  minutes?: number;
  assignees?: string[];
}

async function job({
  asset = mine,
  status = "closed",
  day = 1,
  title = "Belt slips",
  cause = "Worn belt",
  remedy = "Belt replaced",
  parts = [],
  minutes = 0,
  assignees = [],
}: Job = {}): Promise<string> {
  const id = randomUUID();
  await direct(
    `INSERT INTO work_order (id, site_id, code, asset_id, location_id, title, work_type,
       status, status_since, urgency, priority, target_from, finish_by, assignee_ids, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'breakdown', $7, $8, 'normal', 3, $8, $8, $9, $10)`,
    [
      id,
      site,
      `WO-${9000 + ++codes}`,
      asset,
      line,
      title,
      status,
      on(day),
      JSON.stringify(assignees),
      h.admin,
    ],
  );
  const pick = (text: string | null) =>
    text === null ? null : JSON.stringify({ key: "other", text });
  if (status === "closed")
    await direct(
      `INSERT INTO work_order_closeout (id, site_id, cause, remedy, parts_used)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, site, pick(cause), pick(remedy), JSON.stringify(parts)],
    );
  if (minutes)
    await direct(
      `INSERT INTO work_order_time (site_id, work_order_id, person_id, kind, started_at, ended_at)
       VALUES ($1, $2, $3, 'manual', $4, $4::timestamptz + make_interval(mins => $5))`,
      [site, id, people.get("Technician")?.id, on(day, "08:00"), minutes],
    );
  return id;
}

const tokenOf = (who: string) => people.get(who)?.token ?? "";
const call = (
  method: string,
  id: string,
  who = "Technician",
  path = "/summary",
) =>
  app.request(`/api/work-orders/${id}/similar-fixes${path}`, {
    method,
    headers: {
      ...h.bearer(tokenOf(who)),
      "content-type": "application/json",
    },
  });
async function read(method: string, id: string, who?: string) {
  const res = await call(method, id, who);
  assert.equal(res.status, 200, await res.clone().text());
  return parseSimilarFixSummary(await res.json());
}
const peek = (id: string, who?: string) => read("GET", id, who);
const write = (id: string, who?: string) => read("POST", id, who);
async function listed(id: string, who?: string) {
  const res = await call("GET", id, who, "");
  assert.equal(res.status, 200);
  return parseSimilarFixes(await res.json());
}
const sent = () => requests.map(({ body }) => JSON.parse(body));

async function pair() {
  const open = await job({ status: "in_progress", day: 20 });
  const older = await job({ day: 2 });
  const newer = await job({ day: 9 });
  return { open, older, newer };
}

function held(text = ANSWER) {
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
    return { body: JSON.stringify({ answer: text }) };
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
  const { relay: _, ...all } = services(
    h.appPool,
    undefined,
    undefined,
    () => clock,
  );
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...all,
      similarFixSummaries: createSimilarFixSummaries({
        pool: h.appPool,
        gateway: createAiGateway({ pool: h.appPool, config }),
        similarFixes: all.workOrders.similarFixes,
        now: () => clock,
        waitMs,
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
      requests.push({ path: req.url ?? "", body });
      const { status = 200, body: reply } = await answer();
      res.writeHead(status, { "content-type": "application/json" });
      res.end(reply);
    });
  });
  await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));

  h = await startSyncHarness();
  for (const who of ["Technician", "Manager", "Planner", "Requester"]) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
  const member = (who: string) => people.get(who)?.id ?? "";
  site = (
    await h.createSite(
      "Lakeside Plant",
      [member("Technician")],
      ["Technician"],
      zone,
    )
  ).id;
  elsewhere = (await h.createSite("Hillside Plant", [])).id;
  await withActor(h.pool, h.admin, async (tx) => {
    for (const role of ["Manager", "Planner", "Requester"] as Role[])
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: member(role),
        roles: [role],
      });
    const type = (
      await tx.client.query<{ id: string }>(
        "SELECT id FROM asset_type WHERE deleted_at IS NULL ORDER BY name LIMIT 1",
      )
    ).rows[0]?.id;
    line = (
      await createRecord(tx, "location", { site_id: site, name: "Line 3" })
    ).id;
    const asset = async (name: string) =>
      (
        await createRecord(tx, "asset", {
          site_id: site,
          name,
          location_id: line,
          asset_type_id: type,
        })
      ).id;
    mine = await asset("Conveyor C-14, $900");
    twin = await asset("Conveyor C-09, $901");
  });
});
after(async () => {
  stub.close();
  stub.closeAllConnections();
  await h.close();
});
beforeEach(async () => {
  await direct(
    `WITH time AS (DELETE FROM work_order_time), closeout AS (DELETE FROM work_order_closeout)
     DELETE FROM work_order`,
    [],
  );
  requests.length = 0;
  answer = says(ANSWER);
  freshApp();
  await setAi("local");
});

describe("what leaves Hum", () => {
  it("sends the list's own words, parts and time through the site's AI, and nothing else", async () => {
    const open = await job({
      status: "in_progress",
      day: 20,
      title: "Open now",
    });
    await job({ day: 9, minutes: 38 });
    await job({
      asset: twin,
      day: 5,
      title: "Drive noisy",
      cause: "Worn bearing",
      remedy: null,
      parts: [{ name: "Bearing 6208", quantity: 2 }],
      minutes: 200,
    });
    await job({ day: 2, minutes: 41 });
    await write(open);
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.path, "/hum");
    const belt = {
      problem: "Belt slips",
      cause: "Worn belt",
      remedy: "Belt replaced",
      parts: [],
      same_asset: true,
    };
    const { data, ...rest } = sent()[0];
    assert.deepEqual(rest, { feature: "similar_fixes" });
    assert.deepEqual(
      { ...data, fixes: data.fixes.map((fix: string) => JSON.parse(fix)) },
      {
        language: "en",
        usual_time: "40 min",
        fixes: [
          { ...belt, time: "38 min" },
          { ...belt, time: "41 min" },
          {
            problem: "Drive noisy",
            cause: "Worn bearing",
            remedy: null,
            parts: [{ name: "Bearing", quantity: 2 }],
            time: "3 h 20 min",
            same_asset: false,
          },
        ],
      },
    );
  });

  // The Manager may see costs and the Technician may not. Neither's request holds one.
  for (const who of ["Manager", "Technician"])
    it(`sends no amount typed into any field, for a ${who}`, async () => {
      const open = await job({ status: "in_progress", day: 20 });
      await job({
        asset: twin,
        title: "Belt slips, quoted $421",
        cause: "Worn belt (EUR 422)",
        remedy: "replaced belt, $423",
        parts: [
          { name: "Drive belt, 424 USD", quantity: 2 },
          { name: "$425", quantity: 1 },
        ],
        minutes: 40,
      });
      assert.ok((await write(open, who)).summary);
      assert.deepEqual(requests, [
        {
          path: "/hum",
          body: JSON.stringify({
            feature: "similar_fixes",
            data: {
              fixes: [
                JSON.stringify({
                  problem: "Belt slips",
                  cause: "Worn belt",
                  remedy: "replaced belt",
                  parts: [{ name: "Drive belt", quantity: 2 }],
                  time: "40 min",
                  same_asset: false,
                }),
              ],
              language: "en",
            },
          }),
        },
      ]);
    });

  for (const typed of [
    "Belt replaced 420",
    "belt was 420",
    "Belt set us back 420",
    "Belt replaced @ 45",
    "Belt replaced @45 each",
    "belt 1.2k",
    "Belt 420 plus VAT",
    "Belt total 420",
    "four hundred and twenty for the belt",
    "Bearing 6208",
    "Belt replaced ٤٢٠",
  ])
    it(`sends no figure of ${JSON.stringify(typed)}, whichever field holds it`, async () => {
      const open = await job({ status: "in_progress", day: 20 });
      await job({
        day: 9,
        title: typed,
        cause: typed,
        remedy: typed,
        parts: [
          { name: typed, quantity: 2 },
          { name: "Drive belt", quantity: 1 },
        ],
        minutes: 38,
      });
      await job({ day: 2, minutes: 41 });
      await write(open);
      assert.equal(requests.length, 1);
      const { data } = sent()[0];
      assert.equal(data.usual_time, "40 min");
      const fixes = data.fixes.map((fix: string) => JSON.parse(fix));
      assert.deepEqual(
        fixes.map(({ time }: { time: string }) => time),
        ["38 min", "41 min"],
      );
      const ours = /"(?:time|usual_time)":"[^"]*"|"quantity":\d+/g;
      const typedOnly = (requests[0]?.body ?? "")
        .replaceAll("\\", "")
        .replace(ours, "");
      assert.doesNotMatch(typedOnly, /\p{N}|hundred/u);
      assert.match(typedOnly, /Drive belt/);
    });

  for (const [language, amount] of [
    ["en", "one million for the line"],
    ["es", "un millón por la línea"],
    ["fr", "un million pour la ligne"],
    ["de", "eine Million für den Antrieb"],
    ["pt", "um milhão pela linha"],
    ["it", "un milione per la linea"],
    ["nl", "een miljoen voor de lijn"],
    ["pl", "milion za linię"],
    ["en, a small amount", "fifteen for the belt"],
  ] as const)
    it(`neither sends nor shows ${JSON.stringify(amount)} (${language})`, async () => {
      const open = await job({ status: "in_progress", day: 20 });
      await job({
        title: `Belt slips, ${amount}`,
        cause: `Fifteen bolts sheared, ${amount}`,
        remedy: `Belt B-52 torqued to 45 Nm, ${amount}`,
        parts: [{ name: `Drive belt, ${amount}`, quantity: 1 }],
      });
      answer = says(`Worn belt, ${amount}.`);
      assert.deepEqual(await write(open), UNWRITTEN);
      const { problem, cause, remedy, parts } = JSON.parse(
        sent()[0].data.fixes[0],
      );
      assert.deepEqual(
        [problem, cause, remedy, parts],
        [
          "Belt slips",
          "Fifteen bolts sheared",
          "Belt B-52 torqued to 45 Nm",
          [{ name: "Drive belt", quantity: 1 }],
        ],
      );
      answer = says("Fifteen bolts sheared; belt B-52 torqued to 45 Nm.");
      assert.ok((await write(open)).summary);
    });

  it("sends an Admin's request no rate, labour cost or total the site holds", async (t) => {
    const admin = (await h.signIn(h.admin)).token;
    people.set("Admin", { id: h.admin, token: admin });
    const was = clock;
    clock = Date.now();
    t.after(() => {
      clock = was;
    });
    const ok = async (who: string, path: string, body: unknown) => {
      const res = await app.request(path, {
        method: "POST",
        headers: {
          ...h.bearer(tokenOf(who)),
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      assert.ok(res.ok, `${path} ${await res.clone().text()}`);
      return res.json();
    };
    const today = dayIn(zone, new Date());
    for (const [target, rate] of [
      [{ kind: "site_default" }, "613.00"],
      [{ kind: "person", person_id: people.get("Technician")?.id }, "617.00"],
    ])
      await ok("Admin", `/api/sites/${site}/labour-rates`, {
        target,
        rate,
        from: today,
      });
    const open = await job({ status: "in_progress", day: 20 });
    const past = await job({
      status: "in_progress",
      title: "Belt slips, labour rate forty-five an hour",
      assignees: [people.get("Technician")?.id ?? ""],
    });
    await direct("UPDATE work_order SET lead_id = $2 WHERE id = $1", [
      past,
      people.get("Technician")?.id,
    ]);
    await ok("Technician", `/api/work-orders/${past}/time`, {
      kind: "manual",
      started_at: new Date(Date.now() - 62 * 60_000).toISOString(),
      ended_at: new Date(Date.now() - 60_000).toISOString(),
    });
    await ok("Technician", `/api/work-orders/${past}/other-costs`, {
      id: randomUUID(),
      description: "Crane hire",
      amount: "619.00",
      category_key: "equipment_hire",
      receipt_media_id: null,
    });
    await direct(
      `INSERT INTO work_order_closeout (id, site_id, cause, remedy, parts_used)
       VALUES ($1, $2, $3, $4, '[]')`,
      [
        past,
        site,
        JSON.stringify({ key: "other", text: "Worn belt B-52" }),
        JSON.stringify({ key: "other", text: "Tensioned to 45 Nm, 45/h" }),
      ],
    );
    await direct("UPDATE work_order SET status = 'closed' WHERE id = $1", [
      past,
    ]);
    const costs = await app.request(`/api/work-orders/${past}/labour`, {
      headers: h.bearer(admin),
    });
    assert.match(await costs.text(), /617/, "the Admin may see the rate");

    assert.ok((await write(open, "Admin")).summary);
    assert.deepEqual(requests, [
      {
        path: "/hum",
        body: JSON.stringify({
          feature: "similar_fixes",
          data: {
            fixes: [
              JSON.stringify({
                problem: "Belt slips",
                cause: "Worn belt B-52",
                remedy: "Tensioned to 45 Nm",
                parts: [],
                time: "1 h 1 min",
                same_asset: true,
              }),
            ],
            language: "en",
          },
        }),
      },
    ]);
  });

  it("refuses an answer with a figure that was only typed", async () => {
    const open = await job({ status: "in_progress", day: 20 });
    await job({ remedy: "Belt replaced 420", minutes: 38 });
    answer = says("Worn belt, replaced 420.");
    assert.deepEqual(await write(open), UNWRITTEN);
    assert.equal((await listed(open))[0]?.remedy, "Belt replaced 420");
    answer = says("Worn belt, replaced in 38 min.");
    assert.ok((await write(open)).summary);
  });

  it("leaves out words that read as a safety step", async () => {
    const open = await job({ status: "in_progress", day: 20 });
    await job({
      cause: "Worn belt",
      remedy: "Lock out, then replace the belt",
    });
    await write(open);
    assert.doesNotMatch(requests[0]?.body ?? "", /lock out/i);
    assert.match(requests[0]?.body ?? "", /Worn belt/);
  });

  it("asks nothing to read what is written, or when there is nothing to sum up", async () => {
    const { open } = await pair();
    assert.deepEqual(await peek(open), UNWRITTEN);
    const first = await job({ day: 1, asset: twin, status: "planned" });
    await direct("DELETE FROM work_order_closeout", []);
    assert.deepEqual(await write(first), NONE);
    await direct("DELETE FROM work_order WHERE status = 'closed'", []);
    assert.deepEqual(await write(open), NONE);
    assert.equal(requests.length, 0);
  });
});

describe("the summary", () => {
  it("comes with the list it was written from and when, and changes nothing", async () => {
    const { open } = await pair();
    const state = async () =>
      (
        await h.pool.query(
          `SELECT (SELECT count(*) FROM audit_entry) AS audit,
             (SELECT json_agg(w ORDER BY w.id) FROM work_order w) AS orders`,
        )
      ).rows;
    const was = await state();
    const expected = {
      ready: true,
      summary: {
        text: ANSWER,
        written_at: "2026-08-20T07:58:00.000Z",
        fixes: await listed(open),
      },
    };
    assert.deepEqual(await write(open), expected);
    assert.deepEqual(await peek(open), expected);
    assert.deepEqual(await state(), was);
  });

  it("is written again only when the list changes", async () => {
    const { open, newer } = await pair();
    await write(open);
    clock += 60 * 60_000;
    const again = await write(open, "Planner");
    assert.equal(again.summary?.written_at, "2026-08-20T07:58:00.000Z");
    assert.equal(requests.length, 1);

    await direct("UPDATE work_order_closeout SET cause = $1 WHERE id = $2", [
      JSON.stringify({ key: "other", text: "Pulley out of line" }),
      newer,
    ]);
    assert.deepEqual(await peek(open), UNWRITTEN);
    answer = says("A worn belt once, then a pulley out of line.");
    const after = await write(open);
    assert.equal(after.summary?.written_at, "2026-08-20T08:58:00.000Z");
    assert.equal(requests.length, 2);
    clock -= 60 * 60_000;
  });

  it("asks once for people who open the same list together", async () => {
    const { open } = await pair();
    const { arrived, release } = held();
    const both = [write(open), write(open, "Planner")];
    await arrived;
    await new Promise((done) => setTimeout(done, 100));
    release();
    for (const { summary } of await Promise.all(both))
      assert.equal(summary?.text, ANSWER);
    assert.equal(requests.length, 1);
  });

  for (const [what, reply] of [
    ["names an amount", says("A new belt fixed it for 420 USD.")],
    ["names a labour rate", says("A new belt, at the labour rate.")],
    ["names an amount in words", says("A new belt, forty-five in all.")],
    ["names a cost in words", says("A new belt cost four hundred.")],
    ["ends on a number", says("The belt came to fifteen")],
    [
      "holds a count the list doesn't",
      says("The belt came to fifteen overall."),
    ],
    ["counts more repairs than there are", says("Worn belt three times.")],
    ["holds a number the list doesn't", says("Three belts in 77 min.")],
    ["names a work order", says("See WO-1012 for the belt.")],
    ["holds a link", says("Read https://example.test/belt now.")],
    ["reads as a safety step", says("Lock out the drive, then fit a belt.")],
    ["is longer than two lines", says("Worn belt.\nNew belt.\nDone.")],
    ["is too long", says(`${"worn belt ".repeat(30)}`)],
    ["is empty", says("  ")],
    ["isn't text", says({ text: ANSWER })],
    [
      "adds a field",
      async () => ({
        body: JSON.stringify({ answer: ANSWER, sources: [randomUUID()] }),
      }),
    ],
    ["isn't JSON", async () => ({ body: "<html>" })],
    [
      "is an error",
      async () => ({ status: 503, body: JSON.stringify({ answer: ANSWER }) }),
    ],
  ] as const)
    it(`is left out when the answer ${what}, and the list stays`, async () => {
      const { open, older, newer } = await pair();
      answer = reply;
      assert.deepEqual(await write(open), UNWRITTEN);
      assert.deepEqual(await peek(open), UNWRITTEN);
      assert.deepEqual(
        (await listed(open)).map(({ id }) => id),
        [newer, older],
      );
    });

  it("shows the counts, parts and measurements it was sent", async () => {
    const open = await job({ status: "in_progress", day: 20 });
    for (const day of [2, 5, 9])
      await job({
        day,
        cause: "Two bolts loose",
        remedy: "Torqued to 45 Nm",
        parts: [{ name: "Drive belt B-52", quantity: 1 }],
      });
    const text =
      "Two bolts loose three times. Belt B-52, a new one for the drive, torqued to 45 Nm.";
    answer = says(text);
    assert.equal((await write(open)).summary?.text, text);
  });

  it("gives up on an AI that doesn't answer, while the list is served", async () => {
    freshApp(200);
    const { open } = await pair();
    const { arrived, release } = held();
    const waiting = write(open);
    await arrived;
    assert.equal((await listed(open)).length, 2);
    assert.deepEqual(await waiting, UNWRITTEN);
    release();
  });

  it("keeps an unanswered AI from holding every database connection", async () => {
    const opens = [];
    for (let i = 0; i < 12; i++)
      opens.push(await job({ status: "in_progress", day: 20 }));
    await job();
    const { arrived, release } = held();
    const waiting = opens.map((id) => write(id));
    await arrived;
    assert.equal((await listed(opens[0] ?? "")).length, 1);
    assert.ok(requests.length <= 3);
    release();
    await Promise.all(waiting);
  });
});

describe("who gets it", () => {
  it("is off with the site, the feature or its destination, even once written", async () => {
    const { open } = await pair();
    assert.ok((await write(open)).summary);
    for (const off of [
      () => setAi("off"),
      () => setAi("local", ["similar_fixes"]),
      () => setAi("local", [], "removed"),
    ]) {
      await off();
      assert.deepEqual(await peek(open), NONE);
      assert.deepEqual(await write(open), NONE);
      assert.equal((await listed(open)).length, 2);
    }
    assert.equal(requests.length, 1);
  });

  it("refuses whoever may not read the work order, and asks nothing", async () => {
    const { open } = await pair();
    for (const method of ["GET", "POST"]) {
      assert.equal((await call(method, open, "Requester")).status, 404);
      assert.equal((await call(method, randomUUID())).status, 404);
      assert.equal((await call(method, open, "nobody")).status, 401);
    }
    await direct("UPDATE work_order SET site_id = $1 WHERE id = $2", [
      elsewhere,
      open,
    ]);
    for (const method of ["GET", "POST"])
      assert.equal((await call(method, open)).status, 404);
    assert.equal(requests.length, 0);
  });

  it("a key reads it where it reads the list, and never has the AI write it", async () => {
    people.set("Admin", {
      id: h.admin,
      token: (await h.signIn(h.admin)).token,
    });
    const asAdmin = async (method: string, path: string, body: unknown) => {
      const res = await app.request(path, {
        method,
        headers: {
          ...h.bearer(tokenOf("Admin")),
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      assert.ok(res.ok, `${path} ${await res.clone().text()}`);
      return res;
    };
    const agent = async (name: string, at: string, role: Role) => {
      const made = parseAgentWithKey(
        await (
          await asAdmin("POST", "/api/agents", {
            name,
            acts_for_id: null,
            sites: [{ site_id: at, roles: [role] }],
            company_role: null,
          })
        ).json(),
      );
      people.set(name, { id: made.agent.id, token: made.key.key });
      return made.agent.id;
    };
    await agent("Reader Bot", site, "Technician");
    await agent("Far Bot", elsewhere, "Technician");
    const quiet = await agent("Quiet Bot", site, "Planner");
    await asAdmin("PUT", `/api/agents/${quiet}/read-only`, { on: true });

    const { open } = await pair();
    const refusal = async (res: Response) => {
      const body = (await res.json()) as { error: string; message: string };
      assert.equal(typeof body.message, "string");
      return [res.status, body.error];
    };
    for (const who of ["Reader Bot", "Quiet Bot", "Far Bot"])
      assert.deepEqual(await refusal(await call("POST", open, who)), [
        403,
        who === "Quiet Bot" ? "agent_read_only" : "not_yet_for_agents",
      ]);
    assert.equal(requests.length, 0);

    assert.deepEqual(await peek(open, "Reader Bot"), UNWRITTEN);
    const { summary } = await write(open);
    for (const who of ["Reader Bot", "Quiet Bot"]) {
      const list = await call("GET", open, who, "");
      const lines = await call("GET", open, who);
      assert.deepEqual([list.status, lines.status], [200, 200]);
      assert.equal(lines.headers.get("x-hum-api-version"), "1");
      const { fixes } = (await list.json()) as { fixes: unknown };
      assert.deepEqual(await lines.json(), {
        ready: true,
        summary: { ...summary, fixes },
      });
    }
    for (const [who, id] of [
      ["Far Bot", open],
      ["Reader Bot", randomUUID()],
      ["Reader Bot", "nonsense"],
    ] as const) {
      const list = await refusal(await call("GET", id, who, ""));
      assert.notEqual(list[0], 200);
      assert.deepEqual(await refusal(await call("GET", id, who)), list);
    }
    assert.equal(requests.length, 1);
  });

  it("is dropped when access, the switch or the list changes while the AI writes", async () => {
    const { open, older } = await pair();
    const during = async (change: () => Promise<unknown>) => {
      freshApp();
      const { arrived, release } = held();
      const waiting = call("POST", open);
      await arrived;
      await change();
      release();
      return waiting;
    };
    const removed = await during(() =>
      direct("UPDATE work_order SET deleted_at = now() WHERE id = $1", [older]),
    );
    assert.deepEqual(await removed.json(), UNWRITTEN);
    const switched = await during(() => setAi("off"));
    assert.deepEqual(await switched.json(), NONE);
    await setAi("local");
    const member = [site, people.get("Technician")?.id];
    const ended = await during(() =>
      direct(
        "UPDATE site_member SET deleted_at = now() WHERE site_id = $1 AND person_id = $2",
        member,
      ),
    );
    assert.equal(ended.status, 404);
    await direct(
      "UPDATE site_member SET deleted_at = NULL WHERE site_id = $1 AND person_id = $2",
      member,
    );
  });

  it("sums up for a guest only the work assigned to them, with their own time", async () => {
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: {
          ...h.bearer(tokenOf("Planner")),
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    const invited = (await (
      await post(`/api/sites/${site}/guests`, {
        name: "Kai Brandt",
        email: "kai.brandt@northside.example",
        ends_on: "2099-12-31",
      })
    ).json()) as { guest: { id: string }; link: { token: string } };
    const { token } = (await (
      await post(`/api/links/${invited.link.token}`, {
        password: PASSWORD,
        client: "phone",
        device_id: randomUUID(),
      })
    ).json()) as { token: string };
    const kai = invited.guest.id;
    people.set("Guest", { id: kai, token });

    const open = await job({
      status: "in_progress",
      day: 20,
      assignees: [kai],
    });
    const theirs = await job({
      day: 2,
      cause: "Theirs",
      minutes: 35,
      assignees: [kai],
    });
    await job({ day: 9, cause: "Not theirs", minutes: 50 });
    const staff = await write(open);
    assert.equal(staff.summary?.fixes.length, 2);

    assert.deepEqual(await peek(open, "Guest"), UNWRITTEN);
    const guest = await write(open, "Guest");
    assert.deepEqual(
      guest.summary?.fixes.map(({ id, worked_ms }) => [id, worked_ms]),
      [[theirs, 0]],
    );
    const body = requests[1]?.body ?? "";
    assert.match(body, /Theirs/);
    assert.doesNotMatch(body, /Not theirs|35 min|50 min/);

    await direct("UPDATE work_order SET assignee_ids = '[]' WHERE id = $1", [
      open,
    ]);
    for (const method of ["GET", "POST"])
      assert.equal((await call(method, open, "Guest")).status, 404);
  });
});
