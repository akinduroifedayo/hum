import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  AGENT_KEY_PREFIX,
  type AuditExport,
  type AuditPage,
  dayIn,
  labelToken,
  parseAgentWithKey,
  type Role,
  type RoleChange,
} from "@hum/session";
import { createAiService, loadAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import {
  dispatchEvents,
  type NotificationMail,
  peopleWhoMay,
} from "../src/notifications.ts";
import { createTimeSheetExports } from "../src/time-sheet-exports.ts";
import {
  callHeaders,
  noonZone,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// What an outside agent reads with its key (#571, AI rule 7), beside what a
// person with the same roles reads, and what it is never part of.

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const zone = noonZone();
const today = () => dayIn(zone, new Date());
const period = () => `from=${today()}&to=${today()}`;
const minutesAgo = (n: number) =>
  new Date(Date.now() - n * 60_000).toISOString();

describe("what an outside agent reads with its key (#571, AI rule 7)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let audit: ReturnType<typeof services>["audit"];
  let aiCalls = 0;
  let organisation: string;
  let ada: Headers;
  let north: string;
  let south: string;
  let west: string;
  let dock: string;
  const people = new Map<string, string>();
  const tokens = new Map<string, Headers>();
  const assets = new Map<string, string>();
  const orders = new Map<string, string>();

  const id = (who: string) => people.get(who) as string;
  const as = (who: string) => tokens.get(who) as Headers;
  const key = (k: string) => ({ authorization: `Bearer ${k}` });

  function call(method: string, path: string, who: Headers, body?: unknown) {
    return app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders(who),
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
  }

  /**
   * An answer without what only a key is told (#1456): the words of an error,
   * and the next page's cursor under its one name. A key reads the trail at a
   * person's page size, to compare the two.
   */
  async function read(who: Headers, path: string) {
    const trail =
      path.endsWith("/audit") && who.authorization?.includes(AGENT_KEY_PREFIX);
    const res = await call("GET", trail ? `${path}?limit=50` : path, who);
    const text = await res.text();
    const body = (text ? JSON.parse(text) : null) as Answer;
    if (body?.error) delete body.message;
    if (body?.next_cursor === null || body?.nextCursor !== undefined)
      delete body.next_cursor;
    return { status: res.status, body };
  }

  async function added(over: Partial<AddAgentRequest>, who = ada) {
    const res = await call("POST", "/api/agents", who, {
      name: "Reader Bot",
      acts_for_id: null,
      sites: [],
      company_role: null,
      ...over,
    });
    assert.equal(res.status, 201, await res.clone().text());
    return parseAgentWithKey(await res.json());
  }

  async function member(site: string, who: string, roles: Role[]) {
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: id(who),
        roles,
      }),
    );
  }

  async function newOrder(site: string, title: string, urgency = "normal") {
    const made = await call(
      "POST",
      `/api/sites/${site}/work-orders`,
      as("Lena"),
      {
        asset_id: assets.get(site),
        location_id: null,
        title,
        work_type: "corrective",
        urgency,
      },
    );
    const body = (await made.json()) as Answer;
    assert.equal(made.status, 201, JSON.stringify(body));
    return body.work_order.id as string;
  }

  before(async () => {
    h = await startSyncHarness();
    const svc = services(h.appPool);
    audit = svc.audit;
    const { relay: _, ...rest } = svc;
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...rest,
        timeSheetExports: createTimeSheetExports({ pool: h.appPool }),
        // AI off, as on an install with no HUM_AI_CONFIG, and no provider.
        ai: createAiService({
          pool: h.appPool,
          config: loadAiConfig({}),
          fetch: async () => {
            aiCalls++;
            throw new Error("no AI provider here");
          },
        }),
      },
    });
    ada = h.bearer((await h.signIn(h.admin)).token);
    organisation = (
      await h.pool.query<{ organisation_id: string }>(
        "SELECT organisation_id FROM person WHERE id = $1",
        [h.admin],
      )
    ).rows[0]?.organisation_id as string;
    north = (await h.createSite("North Works", [], undefined, zone)).id;
    south = (await h.createSite("South Works", [], undefined, zone)).id;
    west = (await h.createSite("West Works", [], undefined, zone)).id;
    dock = (await h.createSite("Dock Works", [], undefined, zone)).id;
    for (const site of [north, south, west, dock])
      await withActor(h.pool, h.admin, async (tx) => {
        const bay = await createRecord(tx, "location", {
          site_id: site,
          name: "Bay 2",
        });
        const asset = await createRecord(tx, "asset", {
          site_id: site,
          name: "Filler F-12",
          location_id: bay.id,
        });
        assets.set(site, asset.id);
      });
    const staff: [string, string, Role | null][] = [
      ["Lena", "Lena Ward", null],
      ["Dan", "Dan Field", null],
      ["Noor", "Noor Haddad", null],
      ["Sam", "Sam Okoro", null],
      ["Mona", "Mona Pell", null],
      ["Bea", "Bea Stone", null],
      ["Cam", "Cam Reyes", "Viewer"],
    ];
    for (const [who, name, company] of staff) {
      people.set(who, await h.person(name, company ?? undefined));
      tokens.set(who, h.bearer((await h.signIn(id(who))).token));
    }
    for (const site of [north, south, west, dock]) {
      await member(site, "Lena", ["Planner"]);
      await member(site, "Dan", ["Technician"]);
    }
    await member(north, "Noor", ["Manager"]);
    await member(south, "Noor", ["Technician"]);
    for (const site of [north, south, dock])
      await member(site, "Sam", ["Supervisor"]);
    await member(north, "Mona", ["Manager"]);
    await member(north, "Bea", ["Admin"]);

    // A site default rate at North and South, then two minutes of Dan's time on each.
    for (const site of [north, south, west]) {
      const rate = await call("POST", `/api/sites/${site}/labour-rates`, ada, {
        target: { kind: "site_default" },
        rate: "40",
        from: today(),
      });
      assert.equal(rate.status, 200, await rate.text());
      const order = await newOrder(site, "Reseat filler valve");
      orders.set(site, order);
      const planned = await call(
        "PATCH",
        `/api/work-orders/${order}`,
        as("Lena"),
        {
          lead_id: id("Dan"),
          assignee_ids: [],
        },
      );
      assert.equal(planned.status, 200, await planned.text());
      const time = await call(
        "POST",
        `/api/work-orders/${order}/time`,
        as("Dan"),
        {
          kind: "manual",
          started_at: minutesAgo(3),
          ended_at: minutesAgo(1),
        },
      );
      assert.equal(time.status, 201, await time.text());
    }
    // Labour cost open at North only (Labour rule 7).
    const setting = (await read(ada, `/api/sites/${north}/labour`)).body
      .setting;
    const opened = await call("PUT", `/api/sites/${north}/labour`, ada, {
      version: setting.version,
      labour_cost_open: true,
      categories: setting.categories.map((c: Answer) => ({
        key: c.key,
        name: c.name,
        multiplier: c.multiplier,
        retired: c.retired_at !== null,
      })),
    });
    assert.equal(opened.status, 200, await opened.text());
  });
  after(() => h.close());

  /** The main reads at a site, and of its records. */
  const readsAt = (site: string) => [
    `/api/sites/${site}/locations`,
    `/api/sites/${site}/assets`,
    `/api/sites/${site}/work-orders`,
    `/api/sites/${site}/requests`,
    `/api/sites/${site}/flags`,
    `/api/sites/${site}/schedule-setup`,
    `/api/sites/${site}/time-categories`,
    `/api/sites/${site}/hold-reasons`,
    `/api/sites/${site}/audit`,
    `/api/people?site=${site}`,
    `/api/assets/${assets.get(site)}`,
    `/api/work-orders/${orders.get(site)}`,
    `/api/work-orders/${orders.get(site)}/labour`,
    `/api/work-orders/${orders.get(site)}/cost`,
    `/api/sites/${site}/time-sheet/people?${period()}`,
  ];

  /** What a person reads, with a work order's stored `approved` as the `to_plan` a key reads (#1453), and without the null approval and which edits ask, which only people are told (#1481). */
  const asKeyReads = <T>(path: string, seen: T): T =>
    path.includes("/work-orders")
      ? JSON.parse(
          JSON.stringify(seen).replace(
            /"((?:from_|to_)?status)":"approved"/g,
            '"$1":"to_plan"',
          ),
          (name, value) =>
            name === "approval_asks_on" ||
            (name === "approval" && value === null)
              ? undefined
              : value,
        )
      : seen;

  it("reads each site in the roles it holds there, as a person with the same roles does, and is refused where it has none", async () => {
    const { key: issued } = await added({
      name: "Two Role Bot",
      sites: [
        { site_id: north, roles: ["Manager"] },
        { site_id: south, roles: ["Technician"] },
      ],
    });
    const bot = key(issued.key);
    const sites = await read(bot, "/api/sites");
    assert.deepEqual(sites, await read(as("Noor"), "/api/sites"));
    assert.deepEqual(
      sites.body.sites.map((s: Answer) => s.id).sort(),
      [north, south].sort(),
    );
    for (const site of [north, south])
      for (const path of readsAt(site)) {
        const agent = await read(bot, path);
        assert.deepEqual(
          agent,
          asKeyReads(path, await read(as("Noor"), path)),
          path,
        );
      }
    // The roles differ by site, so the answers do: a Manager reads the time sheet, a Technician doesn't.
    const sheet = (site: string) =>
      read(bot, `/api/sites/${site}/time-sheet/people?${period()}`);
    assert.equal((await sheet(north)).status, 200);
    assert.deepEqual(await sheet(south), {
      status: 403,
      body: { error: "role_refused" },
    });
    for (const path of readsAt(west)) {
      const agent = await read(bot, path);
      assert.ok([403, 404].includes(agent.status), `${path} ${agent.status}`);
      assert.deepEqual(
        agent,
        asKeyReads(path, await read(as("Noor"), path)),
        path,
      );
    }
  });

  it("sees labour money where the site opens it and only a total that excludes labour where it doesn't (Labour rule 7)", async () => {
    const { key: issued } = await added({
      name: "Cost Bot",
      sites: [
        { site_id: north, roles: ["Supervisor"] },
        { site_id: south, roles: ["Supervisor"] },
      ],
    });
    const bot = key(issued.key);
    const open = await read(
      bot,
      `/api/work-orders/${orders.get(north)}/labour`,
    );
    assert.equal(open.status, 200);
    assert.deepEqual(
      open,
      await read(as("Sam"), `/api/work-orders/${orders.get(north)}/labour`),
    );
    assert.equal(open.body.excludes_labour, false);
    assert.equal(open.body.total_cost, "1.33");
    assert.ok(open.body.lines.every((l: Answer) => l.cost && !l.rate));

    const closed = await read(
      bot,
      `/api/work-orders/${orders.get(south)}/labour`,
    );
    assert.equal(closed.status, 200);
    assert.deepEqual(
      closed,
      await read(as("Sam"), `/api/work-orders/${orders.get(south)}/labour`),
    );
    assert.equal(closed.body.excludes_labour, true);
    assert.equal(closed.body.total_cost, undefined);
    assert.ok(closed.body.lines.length > 0);
    for (const line of closed.body.lines) {
      assert.equal(line.cost, undefined);
      assert.equal(line.rate, undefined);
    }
    for (const site of [north, south]) {
      const path = `/api/work-orders/${orders.get(site)}/cost`;
      assert.deepEqual(await read(bot, path), await read(as("Sam"), path));
    }
  });

  it("sees people's emails only in an Admin role", async () => {
    const manager = key(
      (
        await added({
          name: "Manager Bot",
          sites: [{ site_id: north, roles: ["Manager"] }],
        })
      ).key.key,
    );
    const admin = key(
      (
        await added({
          name: "Admin Bot",
          sites: [{ site_id: north, roles: ["Admin"] }],
        })
      ).key.key,
    );
    const paths = [
      `/api/people?site=${north}`,
      `/api/people/${id("Dan")}`,
      `/api/sites/${north}/audit`,
      `/api/sites/${north}/time-sheet/people?${period()}`,
    ];
    for (const path of paths) {
      const asManager = await read(manager, path);
      assert.deepEqual(asManager, await read(as("Mona"), path), path);
      const wire = JSON.stringify(asManager.body);
      assert.doesNotMatch(wire, /@example\.test/, path);
    }

    const list = await read(admin, `/api/people?site=${north}`);
    assert.equal(list.status, 200);
    assert.equal(
      list.body.people.find((p: Answer) => p.id === id("Dan"))?.email,
      "dan.field@example.test",
    );
    const one = await read(admin, `/api/people/${id("Dan")}`);
    assert.equal(one.status, 200);
    assert.match(JSON.stringify(one.body), /dan\.field@example\.test/);
    const trail = (await read(admin, `/api/sites/${north}/audit`))
      .body as AuditPage;
    assert.ok(
      trail.entries.some((e) => e.actorEmail === "ada@example.test"),
      "the audit trail names who by email",
    );
    const sheet = await read(
      admin,
      `/api/sites/${north}/time-sheet/people?${period()}`,
    );
    assert.equal(sheet.status, 200);
    assert.equal(
      sheet.body.people.find((p: Answer) => p.person_id === id("Dan"))?.email,
      "dan.field@example.test",
    );
    // As Bea, an Admin at North, sees them.
    for (const path of [
      `/api/people/${id("Dan")}`,
      `/api/sites/${north}/audit`,
      `/api/sites/${north}/time-sheet/people?${period()}`,
    ])
      assert.deepEqual(await read(admin, path), await read(as("Bea"), path));
    // And the agents Bea sees, itself among them.
    const agents = list.body.agents as Answer[];
    assert.ok(agents.some((a) => a.name === "Manager Bot"));
    assert.deepEqual(
      agents,
      (await read(as("Bea"), `/api/people?site=${north}`)).body.agents,
    );
    for (const agent of agents)
      assert.deepEqual(
        await read(admin, `/api/agents/${agent.id}`),
        await read(as("Bea"), `/api/agents/${agent.id}`),
      );
  });

  it("in a Supervisor or Planner role, is told nothing, given no work and asked to confirm nothing", async () => {
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_mail_setting", {
        site_id: dock,
        host: "smtp.example.test",
        port: 25,
        security: "none",
        from_name: "Dock Works Maintenance",
        from_address: "maintenance@example.test",
      });
      await createRecord(tx, "site_notification_setting", {
        site_id: dock,
        defaults: {
          priority_one_created: { push: true, email: true },
          request_waiting: { push: true, email: true },
        },
      });
    });
    const supervisor = (
      await added({
        name: "Supervisor Bot",
        sites: [{ site_id: dock, roles: ["Supervisor"] }],
      })
    ).agent.id;
    const plannerBot = await added({
      name: "Planner Bot",
      sites: [{ site_id: dock, roles: ["Planner"] }],
    });
    const planner = plannerBot.agent.id;
    const plannerKey = plannerBot.key.key;
    const bots = [supervisor, planner];
    await dispatchEvents(h.appPool);

    const urgent = await newOrder(dock, "Filler leaking product", "emergency");
    const request = randomUUID();
    const sent = await call("POST", "/api/requester/requests", as("Dan"), {
      id: request,
      label: labelToken({ kind: "asset", id: assets.get(dock) as string }),
      description: "Guard on the capper is cracked",
      photos: [],
    });
    assert.equal(sent.status, 201, await sent.text());
    const mails: NotificationMail[] = [];
    const pushed = await dispatchEvents(h.appPool, {
      mailer: {
        async enqueue(_, mail) {
          mails.push(mail);
        },
        async enqueueRequester() {},
      },
    });
    const told = async (record: string, kind: string) =>
      (
        await h.pool.query<{ person_id: string }>(
          "SELECT person_id FROM notification WHERE record_id = $1 AND kind = $2",
          [record, kind],
        )
      ).rows.map((r) => r.person_id);
    // A person in the same role is told on every channel the site sets.
    assert.deepEqual(await told(urgent, "priority_one_created"), [id("Sam")]);
    assert.deepEqual(
      pushed.filter((p) => p.record_id === urgent).map((p) => p.person_id),
      [id("Sam")],
    );
    assert.deepEqual(
      mails.filter((m) => m.record.id === urgent).map((m) => m.personId),
      [id("Sam")],
    );
    // Triage makes no row for anyone (Notifications rule 3): the Planner sees
    // it in Waiting for you, a person's own read an agent's key can't make.
    assert.deepEqual(await told(request, "request_waiting"), []);
    const waiting = await read(
      as("Lena"),
      `/api/notifications/waiting?site=${dock}`,
    );
    assert.equal(waiting.body.requests.count, 1);
    const botWaiting = await read(
      key(plannerKey),
      `/api/notifications/waiting?site=${dock}`,
    );
    assert.deepEqual(
      [botWaiting.status, botWaiting.body.error],
      [403, "person_only"],
    );
    for (const bot of bots) {
      assert.ok(!pushed.some((p) => p.person_id === bot));
      assert.ok(!mails.some((m) => m.personId === bot));
      assert.equal(
        (
          await h.pool.query(
            "SELECT 1 FROM notification WHERE person_id = $1",
            [bot],
          )
        ).rowCount,
        0,
      );
    }

    // Not among the people work can be given to, and refused if named.
    for (const path of [
      `/api/sites/${dock}/work-orders`,
      `/api/sites/${dock}/schedule-setup`,
    ]) {
      const choices = (await read(as("Lena"), path)).body.people.map(
        (p: Answer) => p.id,
      );
      assert.ok(choices.includes(id("Sam")) && choices.includes(id("Lena")));
      assert.ok(!choices.some((p: string) => bots.includes(p)), path);
    }
    for (const plan of [
      { lead_id: supervisor },
      { lead_id: id("Dan"), assignee_ids: [planner] },
    ]) {
      const refused = await call(
        "PATCH",
        `/api/work-orders/${urgent}`,
        as("Lena"),
        plan,
      );
      const body = (await refused.json()) as Answer;
      assert.equal(
        body.error,
        "work_order_person_invalid",
        JSON.stringify(plan),
      );
    }
    const crew = await call("POST", `/api/sites/${dock}/crews`, ada, {
      name: "Night crew",
      member_ids: [planner],
    });
    assert.deepEqual(
      [crew.status, ((await crew.json()) as Answer).error],
      [400, "site_crew_member_invalid"],
    );

    // Never asked to confirm a close-out proposal.
    const confirmers = await peopleWhoMay(
      h.appPool,
      organisation,
      dock,
      "confirmCloseOutForTechnician",
    );
    assert.ok(
      confirmers.includes(id("Sam")) && confirmers.includes(id("Lena")),
    );
    assert.ok(!confirmers.some((p) => bots.includes(p)));
  });

  it("a single-site Admin changes an agent's roles at their site only; keys and the rest are a company Admin's", async () => {
    const one = await added({
      name: "North Bot",
      sites: [{ site_id: north, roles: ["Viewer"] }],
    });
    const two = await added({
      name: "Both Bot",
      sites: [
        { site_id: north, roles: ["Viewer"] },
        { site_id: south, roles: ["Viewer"] },
      ],
    });
    const change = (who: Headers, agent: string, body: RoleChange) =>
      call("PATCH", `/api/agents/${agent}/roles`, who, body);
    const bea = as("Bea");

    for (const agent of [one.agent.id, two.agent.id]) {
      const own = await change(bea, agent, {
        scope: "site",
        site_id: north,
        roles: ["Planner"],
        from: ["Viewer"],
      });
      assert.equal(own.status, 200, await own.text());
    }
    // Refused as Bea is for a person with the same roles: South is a site
    // she can't see, and a company role is a company Admin's.
    people.set("Rik", await h.person("Rik Hale"));
    await member(north, "Rik", ["Viewer"]);
    for (const [body, status] of [
      [{ scope: "site", site_id: south, roles: ["Viewer"], from: [] }, 404],
      [{ scope: "company", role: "Viewer", from: null }, 403],
    ] as const) {
      const agent = await change(bea, one.agent.id, body as RoleChange);
      const person = await call(
        "PATCH",
        `/api/people/${id("Rik")}/roles`,
        bea,
        body,
      );
      assert.deepEqual(
        [agent.status, await agent.json()],
        [person.status, await person.json()],
        body.scope,
      );
      assert.equal(agent.status, status, body.scope);
    }
    const issue = await call("POST", `/api/agents/${two.agent.id}/keys`, bea);
    assert.equal(issue.status, 403);
    const revoke = await call(
      "POST",
      `/api/agents/${two.agent.id}/keys/${two.key.id}/revoke`,
      bea,
    );
    assert.equal(revoke.status, 403);
    // Bea takes the agent's last role; with none left it is a company Admin's.
    const none = await change(bea, one.agent.id, {
      scope: "site",
      site_id: north,
      roles: [],
      from: ["Planner"],
    });
    assert.equal(none.status, 200, await none.text());
    // Bea no longer sees it, as with a person left with no roles.
    assert.equal(
      (await call("POST", `/api/agents/${one.agent.id}/keys`, bea)).status,
      404,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/agents/${one.agent.id}/keys/${one.key.id}/revoke`,
          bea,
        )
      ).status,
      404,
    );
    const roles = await h.pool.query<{ n: string }>(
      "SELECT count(*) AS n FROM agent_key WHERE agent_id = ANY($1::uuid[]) AND revoked_at IS NULL",
      [[one.agent.id, two.agent.id]],
    );
    assert.equal(roles.rows[0]?.n, "2", "Bea issued and revoked nothing");

    // A company Admin may do each.
    for (const [agent, keyId] of [
      [one.agent.id, one.key.id],
      [two.agent.id, two.key.id],
    ] as const) {
      const issued = await call("POST", `/api/agents/${agent}/keys`, ada);
      assert.equal(issued.status, 201);
      const revoked = await call(
        "POST",
        `/api/agents/${agent}/keys/${keyId}/revoke`,
        ada,
      );
      assert.equal(revoked.status, 200);
    }
    const southRole = await change(ada, two.agent.id, {
      scope: "site",
      site_id: dock,
      roles: ["Viewer"],
      from: [],
    });
    assert.equal(southRole.status, 200, await southRole.text());
    const companyRole = await change(ada, one.agent.id, {
      scope: "company",
      role: "Viewer",
      from: null,
    });
    assert.equal(companyRole.status, 200, await companyRole.text());
  });

  it("in a company role, reads every site", async () => {
    const { key: issued } = await added({
      name: "Company Bot",
      company_role: "Viewer",
    });
    const bot = key(issued.key);
    const all = (await read(ada, "/api/sites")).body.sites.map(
      (s: Answer) => s.id,
    );
    const seen = await read(bot, "/api/sites");
    assert.deepEqual(seen, await read(as("Cam"), "/api/sites"));
    assert.deepEqual(
      seen.body.sites.map((s: Answer) => s.id).sort(),
      [...all].sort(),
    );
    for (const site of all)
      for (const path of [
        `/api/sites/${site}/locations`,
        `/api/sites/${site}/work-orders`,
      ]) {
        const agent = await read(bot, path);
        assert.equal(agent.status, 200, path);
        assert.deepEqual(
          agent,
          asKeyReads(path, await read(as("Cam"), path)),
          path,
        );
      }
  });

  it("exports 5,000 audit entries straight away, recording nothing, and 5,001 as a job of its own it polls and downloads", async () => {
    const ledger = (await h.createSite("Ledger Works", [], undefined, zone)).id;
    const { agent, key: issued } = await added({
      name: "Ledger Bot",
      sites: [{ site_id: ledger, roles: ["Manager"] }],
    });
    const bot = key(issued.key);
    const total = async () => {
      const page = await read(bot, `/api/sites/${ledger}/audit`);
      assert.equal(page.status, 200);
      return (page.body as AuditPage).total;
    };
    const bays = (from: number, to: number) =>
      withActor(h.pool, h.admin, (tx) =>
        tx.client.query(
          "INSERT INTO location (site_id, name) SELECT $1, 'Rack ' || g FROM generate_series($2::int, $3::int) g",
          [ledger, from, to],
        ),
      );
    const already = await total();
    await bays(1, 5000 - already);
    assert.equal(await total(), 5000);

    const trail = () =>
      h.pool.query<{ n: string; last: string | null }>(
        "SELECT count(*) AS n, max(id)::text AS last FROM audit_entry",
      );
    const lastUsed = async () =>
      (
        await h.pool.query<{ at: Date }>(
          "SELECT last_used_at AS at FROM agent_key WHERE id = $1",
          [issued.id],
        )
      ).rows[0]?.at as Date;
    const before = { trail: (await trail()).rows[0], used: await lastUsed() };
    const direct = await call(
      "POST",
      `/api/sites/${ledger}/audit/exports`,
      bot,
      {},
    );
    assert.equal(direct.status, 200);
    assert.match(direct.headers.get("content-type") ?? "", /text\/csv/);
    assert.match(await direct.text(), /Rack 4/);
    assert.deepEqual((await trail()).rows[0], before.trail);
    assert.ok((await lastUsed()) > before.used, "only last used moves");
    const jobs = () =>
      h.pool.query<{ source: string }>(
        `SELECT e.source FROM audit_export x
         JOIN audit_entry e ON e.table_name = 'audit_export' AND e.record_id = x.id
         WHERE x.person_id = $1`,
        [agent.id],
      );
    assert.deepEqual((await jobs()).rows, []);

    await bays(5001 - already, 5001 - already);
    assert.equal(await total(), 5001);
    const start = await call(
      "POST",
      `/api/sites/${ledger}/audit/exports`,
      bot,
      {},
    );
    assert.equal(start.status, 202);
    const job = (await start.json()) as AuditExport;
    await audit.idle();
    const polled = await read(bot, `/api/sites/${ledger}/audit/exports`);
    assert.equal(polled.status, 200);
    assert.equal((polled.body as AuditExport).id, job.id);
    assert.equal((polled.body as AuditExport).state, "ready");
    const file = await call(
      "GET",
      `/api/sites/${ledger}/audit/exports/${job.id}`,
      bot,
    );
    assert.equal(file.status, 200);
    assert.match(await file.text(), /Rack 4/);
    assert.deepEqual(
      [...new Set((await jobs()).rows.map((r) => r.source))],
      ["agent"],
    );
  });

  it("connects and reads with AI off and no provider", async () => {
    const { key: issued } = await added({
      name: "Offline Bot",
      sites: [{ site_id: west, roles: ["Admin"] }],
    });
    const bot = key(issued.key);
    const ai = await read(bot, `/api/sites/${west}/ai`);
    assert.equal(ai.status, 200);
    assert.deepEqual(ai.body.status, { kind: "off" });
    for (const path of [
      "/api/sites",
      `/api/sites/${west}/work-orders`,
      `/api/work-orders/${orders.get(west)}`,
    ])
      assert.equal((await read(bot, path)).status, 200, path);
    assert.equal(aiCalls, 0);
    assert.equal(
      (
        await h.pool.query("SELECT 1 FROM site_ai_setting WHERE site_id = $1", [
          west,
        ])
      ).rowCount,
      0,
    );
  });

  it("refuses an agent acting for a person whose access has ended", async () => {
    people.set("Ivo", await h.person("Ivo Tan"));
    const gone = id("Ivo");
    await member(north, "Ivo", ["Technician"]);
    // While Ivo has access, an agent may act for him.
    await added({
      name: "Ivo Bot",
      acts_for_id: gone,
      sites: [{ site_id: north, roles: ["Viewer"] }],
    });
    const ended = await call("POST", `/api/people/${gone}/end-access`, ada);
    assert.equal(ended.status, 200, await ended.text());
    const before = await h.pool.query("SELECT 1 FROM agent");
    const res = await call("POST", "/api/agents", ada, {
      name: "Proxy Bot",
      acts_for_id: gone,
      sites: [{ site_id: north, roles: ["Viewer"] }],
      company_role: null,
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), {
      error: "invalid",
      field: "acts_for",
      problem: "acts_for_invalid",
    });
    assert.equal(
      (await h.pool.query("SELECT 1 FROM agent")).rowCount,
      before.rowCount,
    );
  });

  it("never writes a key to the audit trail, its export, an event or the server log", async () => {
    const written: string[] = [];
    const text = (args: unknown[]) =>
      args.map((a) => (typeof a === "string" ? a : String(a))).join(" ");
    const consoles = ["log", "info", "warn", "error", "debug"] as const;
    const kept = consoles.map((m) => console[m]);
    const writes = [process.stdout.write, process.stderr.write];
    for (const m of consoles)
      console[m] = (...args: unknown[]) => {
        written.push(text(args));
      };
    for (const stream of [process.stdout, process.stderr]) {
      const write = stream.write.bind(stream);
      stream.write = ((chunk: unknown, ...rest: unknown[]) => {
        written.push(String(chunk));
        return (write as (...a: unknown[]) => boolean)(chunk, ...rest);
      }) as typeof stream.write;
    }
    const keys: string[] = [];
    try {
      console.error("capture check");
      const { agent, key: first } = await added({
        name: "Secret Bot",
        sites: [{ site_id: north, roles: ["Manager"] }],
      });
      keys.push(first.key);
      const second = parseAgentWithKey(
        await (await call("POST", `/api/agents/${agent.id}/keys`, ada)).json(),
      ).key;
      keys.push(second.key);
      for (const k of keys) {
        assert.equal((await read(key(k), "/api/sites")).status, 200);
        assert.equal(
          (
            await call("POST", `/api/sites/${north}/asset-types`, key(k), {
              name: "Agent type",
            })
          ).status,
          403,
        );
      }
      const revoked = await call(
        "POST",
        `/api/agents/${agent.id}/keys/${first.id}/revoke`,
        ada,
      );
      assert.equal(revoked.status, 200);
      assert.equal((await read(key(first.key), "/api/sites")).status, 401);
      await dispatchEvents(h.appPool);
    } finally {
      consoles.forEach((m, i) => {
        console[m] = kept[i] as (typeof console)[typeof m];
      });
      process.stdout.write = writes[0] as typeof process.stdout.write;
      process.stderr.write = writes[1] as typeof process.stderr.write;
    }

    const trail = await call("GET", `/api/sites/${north}/audit`, ada);
    const exported = await call(
      "POST",
      `/api/sites/${north}/audit/exports`,
      ada,
      {},
    );
    assert.equal(exported.status, 200);
    assert.ok(written.includes("capture check"), "the log was captured");
    const sinks = {
      log: written.join("\n"),
      trail: await trail.text(),
      csv: await exported.text(),
    };
    for (const k of keys) {
      for (const [sink, body] of Object.entries(sinks)) {
        assert.ok(!body.includes(k), sink);
        assert.ok(!body.includes(sha256(k)), sink);
      }
      for (const table of ["audit_entry", "hum_event"]) {
        const found = await h.pool.query(
          `SELECT 1 FROM ${table} t WHERE row_to_json(t)::text LIKE '%' || $1 || '%' OR row_to_json(t)::text LIKE '%' || $2 || '%'`,
          [k, sha256(k)],
        );
        assert.equal(found.rowCount, 0, table);
      }
    }
  });

  it("answers the push mode and time sheet export reads with a key, changing nothing", async () => {
    const company = key(
      (await added({ name: "Mode Bot", company_role: "Admin" })).key.key,
    );
    const manager = key(
      (
        await added({
          name: "Sheet Bot",
          sites: [{ site_id: north, roles: ["Manager"] }],
        })
      ).key.key,
    );
    const state = async () =>
      (
        await h.pool.query(
          `SELECT (SELECT count(*) FROM audit_entry) AS entries,
                  (SELECT count(*) FROM hum_event) AS events,
                  (SELECT count(*) FROM time_sheet_export) AS exports,
                  (SELECT version FROM organisation WHERE id = $1) AS version`,
          [organisation],
        )
      ).rows[0];
    const was = await state();
    const mode = await read(company, "/api/push/mode");
    assert.equal(mode.status, 200);
    assert.deepEqual(mode, await read(ada, "/api/push/mode"));
    const latest = await read(
      manager,
      `/api/sites/${north}/time-sheet/exports`,
    );
    assert.equal(latest.status, 200);
    assert.deepEqual(
      latest,
      await read(as("Mona"), `/api/sites/${north}/time-sheet/exports`),
    );
    const missing = await read(
      manager,
      `/api/sites/${north}/time-sheet/exports/${randomUUID()}`,
    );
    assert.equal(missing.status, 404);
    assert.deepEqual(await state(), was);
  });
});
