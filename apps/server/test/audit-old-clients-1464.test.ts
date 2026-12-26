import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  type AuditContext,
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  AUDIT_SOURCES_HEADER,
  type AuditExport,
  type AuditPage,
  type AuditSource,
  auditSources,
  parseAgentWithKey,
} from "@hum/session";
import * as newPhone from "../../mobile/src/audit/types.ts";
import { createApp } from "../src/app.ts";
import { createAuditService, PAGE_SIZE } from "../src/audit.ts";
import * as oldPhone from "./audit-clients-82f440b6b/phone.ts";
import { auditSources as oldSources } from "./audit-clients-82f440b6b/session.ts";
import * as oldWeb from "./audit-clients-82f440b6b/web.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

type Client = "old" | "new";
type Filter = Record<string, string>;

const ROUNDS = 12;
const IMPORT = "line-3-assets.csv";
const HUM = "system:sample-sweep";
const RULE = "Hot bearing on Line 3";

const parsers = {
  old: { web: oldWeb, phone: oldPhone },
  // The web parsers of today need browser types; `audit-api.test.ts` covers them.
  new: { web: newPhone, phone: newPhone },
} as const;

const sentAs = (source: AuditSource): AuditSource =>
  source === "Integration"
    ? "Agent"
    : source === "Automation rule"
      ? "Hum"
      : source;

describe("the audit trail for a client from before a source was added (#1464)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let background: ReturnType<typeof createApp>;
  let backgroundAudit: ReturnType<typeof createAuditService>;
  let token = "";
  let priyaToken = "";
  let viewerToken = "";
  let strangerToken = "";
  let integration = "";
  let rule: AuditContext = {};
  let priya = "";
  let site = "";
  let bay = "";
  let asset = "";

  interface Sent {
    body?: Filter;
    on?: typeof app;
    as?: string;
    requestId?: string;
  }

  async function send(
    client: Client,
    path: string,
    { body, on = app, as = token, requestId }: Sent = {},
  ) {
    const res = await on.request(`http://hum.test/api/sites/${site}${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        ...callHeaders(h.bearer(as)),
        ...(requestId ? { "x-hum-request-id": requestId } : {}),
        ...(client === "new"
          ? { [AUDIT_SOURCES_HEADER]: auditSources.join(",") }
          : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    const json = res.headers.get("content-type")?.includes("json");
    const answer: unknown = json ? JSON.parse(text) : text;
    return { status: res.status, text, answer };
  }

  async function call(...sent: Parameters<typeof send>) {
    const { status, answer } = await send(...sent);
    return { status, answer };
  }

  async function page(
    client: Client,
    filter: Filter,
    as?: string,
  ): Promise<AuditPage> {
    const { status, answer } = await call(
      client,
      `/audit?${new URLSearchParams(filter)}`,
      { as },
    );
    assert.equal(status, 200, JSON.stringify(answer));
    parsers[client].phone.parseAuditPage(answer);
    return parsers[client].web.parseAuditPage(answer);
  }

  async function every(client: Client, filter: Filter, as?: string) {
    const first = await page(client, filter, as);
    const entries = [...first.entries];
    for (let next = first.nextCursor; next !== null; ) {
      const more = await page(client, { ...filter, cursor: next }, as);
      assert.equal(more.total, first.total);
      entries.push(...more.entries);
      next = more.nextCursor;
    }
    assert.equal(entries.length, first.total, JSON.stringify(filter));
    assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
    return { ...first, entries };
  }

  const ids = (from: { entries: { id: string }[] }) =>
    from.entries.map((e) => e.id);
  const activityOf = () => ({ record: asset, table: "asset" });

  const job = (client: Client, answer: unknown): AuditExport => {
    parsers[client].phone.parseAuditExport(answer);
    return parsers[client].web.parseAuditExport(answer);
  };
  const latest = async (client: Client) =>
    job(client, (await call(client, "/audit/exports")).answer);

  const csvRows = (csv: unknown) => {
    assert.equal(typeof csv, "string");
    const [head = [], ...rows] = String(csv)
      .replace(/^\uFEFF/, "")
      .trim()
      .split("\r\n")
      .map((line) => line.slice(1, -1).split('","'));
    return rows.map((row) =>
      ["Source", "Run", "Who", "Role"].map(
        (name) => row[head.indexOf(name)] ?? "",
      ),
    );
  };
  const tally = (names: string[]) =>
    Object.fromEntries(
      [...new Set(names)]
        .sort()
        .map((n) => [n, names.filter((x) => x === n).length]),
    );

  before(async () => {
    h = await startSyncHarness({});
    const { relay: _, ...rest } = services(h.appPool);
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: rest,
    });
    backgroundAudit = createAuditService({
      pool: h.appPool,
      backgroundAbove: 0,
    });
    background = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: { ...rest, audit: backgroundAudit },
    });
    token = (await h.signIn(h.admin)).token;
    site = (await h.createSite("North Works", [])).id;
    priya = await h.person("Priya Nair");
    const viewer = await h.person("Omar Reed");
    const stranger = await h.person("Lena Ortiz");
    const programs = { agent: "", integration: "" };
    await withActor(h.pool, h.admin, async (tx) => {
      const { rows } = await tx.client.query<{ organisation_id: string }>(
        "SELECT organisation_id FROM site WHERE id = $1",
        [site],
      );
      const organisation_id = rows[0]?.organisation_id;
      for (const [kind, name] of [
        ["agent", "Plant Copilot"],
        ["integration", "Line Watch"],
      ] as const) {
        const { id } = await createRecord(tx, "person", {
          organisation_id,
          name,
        });
        await createRecord(tx, "agent", { id, organisation_id, kind });
        programs[kind] = id;
      }
      for (const [person_id, role] of [
        [priya, "Planner"],
        [viewer, "Viewer"],
      ])
        await createRecord(tx, "site_member", {
          site_id: site,
          person_id,
          roles: [role],
        });
      bay = (
        await createRecord(tx, "location", { site_id: site, name: "Bay 2" })
      ).id;
      asset = (
        await createRecord(tx, "asset", {
          site_id: site,
          name: "Filler F-12",
          location_id: bay,
        })
      ).id;
    });
    priyaToken = (await h.signIn(priya)).token;
    viewerToken = (await h.signIn(viewer)).token;
    strangerToken = (await h.signIn(stranger)).token;
    integration = programs.integration;
    const by = {
      personId: priya,
      role: { role: "Planner", company: false },
    } as const;
    rule = {
      source: { kind: "automation_rule", id: randomUUID(), name: RULE, by },
    };
    const writers: [actor: string, context: AuditContext][] = [
      [priya, { role: { role: "Planner", company: false } }],
      [programs.agent, {}],
      [programs.integration, {}],
      ["system:sample-rules", rule],
      [
        priya,
        { source: { kind: "import", id: randomUUID(), name: IMPORT, by } },
      ],
      [HUM, {}],
    ];
    let name = 0;
    for (let round = 0; round < ROUNDS; round++)
      for (const [actor, context] of writers)
        await withActor(h.pool, actor, async (tx) => {
          await setAuditContext(tx, context);
          if (actor === HUM)
            await tx.client.query(
              "SELECT set_config('hum.source', 'hum', true)",
            );
          await updateRecord(tx, "asset", asset, { name: `Filler ${++name}` });
        });
  });
  after(() => h.close());

  for (const [place, filterOf] of [
    ["the site trail", (): Filter => ({})],
    ["a record's Activity", activityOf],
  ] as const)
    it(`sends an old client every row of ${place}, in sources it can read`, async () => {
      const exact = await every("new", filterOf());
      const old = await every("old", filterOf());
      assert.ok(exact.total > PAGE_SIZE, "the rows run past one page");
      assert.deepEqual(ids(old), ids(exact));
      assert.equal(old.total, exact.total);
      assert.deepEqual(
        old.entries.map((e) => e.source),
        exact.entries.map((e) => sentAs(e.source)),
      );
      assert.ok(new Set(exact.entries.map((e) => e.source)).size >= 6);
    });

  it("gives a new client the exact source, name and role", async () => {
    const { entries } = await page("new", activityOf());
    const seen = entries
      .slice(0, 6)
      .reverse()
      .map((e) => [e.source, e.actorName, e.actorRole, e.sourceBy]);
    const by = { name: "Priya Nair", role: "Planner", company: false };
    assert.deepEqual(seen, [
      ["Person", "Priya Nair", "Planner", undefined],
      ["Agent", "Plant Copilot", null, undefined],
      ["Integration", "Line Watch", null, undefined],
      ["Automation rule", RULE, null, by],
      ["Import", IMPORT, null, by],
      ["Hum", "Hum", null, undefined],
    ]);
  });

  it("never credits a program's, rule's or import's change to a person on an old client", async () => {
    const { answer } = await call(
      "old",
      `/audit?${new URLSearchParams(activityOf())}`,
    );
    for (const said of [
      oldWeb.parseAuditPage(answer).entries.map(oldWeb.whoText),
      oldPhone.parseAuditPage(answer).entries.map(oldPhone.entryWho),
    ])
      assert.deepEqual(said.slice(0, 6).reverse(), [
        "Priya Nair, Planner",
        "Agent · Plant Copilot",
        "Agent · Line Watch",
        "Hum",
        `Import · ${IMPORT}`,
        "Hum",
      ]);
  });

  it("counts for each source exactly the rows its filter finds", async () => {
    for (const client of ["old", "new"] as const) {
      const sources: readonly AuditSource[] =
        client === "old" ? oldSources : auditSources;
      const { activityCounts, total } = await page(client, {});
      assert.deepEqual(
        auditSources.filter((s) => s in activityCounts),
        [...sources],
        client,
      );
      let all = 0;
      for (const source of sources) {
        const found = await every(client, { source });
        assert.ok(found.entries.every((e) => e.source === source));
        assert.equal(
          found.total,
          activityCounts[source],
          `${client} ${source}`,
        );
        all += found.total;
      }
      assert.equal(all, total);
    }
    const agents = await every("new", { source: "Agent" });
    assert.equal(agents.total, ROUNDS);
    assert.ok(agents.entries.every((e) => e.actorName === "Plant Copilot"));
    const programs = await every("old", { source: "Agent" });
    assert.deepEqual(tally(programs.entries.map((e) => e.actorName)), {
      "Line Watch": ROUNDS,
      "Plant Copilot": ROUNDS,
    });
    assert.deepEqual(
      ids(await every("old", { source: "Hum,Agent" })),
      ids(
        await every("new", {
          source: "Hum,Automation rule,Agent,Integration",
        }),
      ),
    );
  });

  it("refuses a source the client hasn't said it can read, as the old server did", async () => {
    for (const source of ["Integration", "Agent,Automation rule"])
      assert.deepEqual(
        await call("old", `/audit?${new URLSearchParams({ source })}`),
        { status: 400, answer: { error: "bad_request" } },
      );
  });

  it("writes the exact source, name and role to the file, whoever asks", async () => {
    const files = [];
    for (const [client, source] of [
      ["old", "Agent,Hum,Import"],
      ["new", "Agent,Integration,Hum,Automation rule,Import"],
    ] as const) {
      const sent = await call(client, "/audit/exports", { body: { source } });
      assert.equal(sent.status, 200);
      const rows = csvRows(sent.answer);
      files.push(sent.answer);
      for (const row of [
        ["Agent", "", "Plant Copilot", ""],
        ["Integration", "", "Line Watch", ""],
        ["Automation rule", RULE, "Rule by Priya Nair", "Planner"],
        ["Import", IMPORT, "Started by Priya Nair", "Planner"],
      ])
        assert.equal(
          rows.filter((r) => r.join("|") === row.join("|")).length,
          ROUNDS,
          `${client} ${row.join(" ")}`,
        );
    }
    assert.equal(files[0], files[1]);
  });

  it("keeps a background export's exact sources and says them in the reader's own", async () => {
    const kept = async (id: string) => {
      const { rows } = await h.pool.query<{ filter: Filter }>(
        "SELECT filter FROM audit_export WHERE id = $1",
        [id],
      );
      return rows[0]?.filter.source;
    };
    for (const [client, source, exact, forOld, forNew] of [
      [
        "old",
        "Agent,Hum",
        "Agent,Integration,Automation rule,Hum",
        "Agent,Hum",
        "Agent,Integration,Automation rule,Hum",
      ],
      [
        "new",
        "Integration,Agent",
        "Integration,Agent",
        "Agent",
        "Integration,Agent",
      ],
    ] as const) {
      const begun = await call(client, "/audit/exports", {
        body: { source },
        on: background,
      });
      assert.equal(begun.status, 202, JSON.stringify(begun.answer));
      const started = job(client, begun.answer);
      assert.equal(started.filter?.source, client === "old" ? forOld : forNew);
      assert.equal(started.count, (await page(client, { source })).total);

      await backgroundAudit.idle();
      assert.equal(await kept(started.id), exact);
      assert.equal((await latest("old")).filter?.source, forOld);
      assert.equal((await latest("new")).filter?.source, forNew);
      const files = [];
      for (const reader of ["old", "new"] as const)
        files.push((await call(reader, `/audit/exports/${started.id}`)).answer);
      assert.equal(files[0], files[1]);
      assert.deepEqual(
        Object.keys(tally(csvRows(files[0]).map(([source = ""]) => source))),
        [...exact.split(",")].sort(),
      );
    }
  });

  it("says a running export's filter in the reader's own sources", async () => {
    const id = randomUUID();
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "audit_export", {
        id,
        site_id: site,
        person_id: h.admin,
        filter: JSON.stringify({ source: "Automation rule,Hum,Integration" }),
        with_emails: true,
        with_company_document_notes: true,
        entry_count: 3,
      }),
    );
    for (const [client, source] of [
      ["old", "Hum,Agent"],
      ["new", "Automation rule,Hum,Integration"],
    ] as const) {
      const busy = await call(client, "/audit/exports", { body: {} });
      assert.equal(busy.status, 409);
      const said = parsers[client].phone.parseAuditError(busy.answer);
      assert.equal(said?.error, "export_running");
      assert.equal(said?.export?.id, id);
      assert.equal(said?.export?.filter?.source, source);
      assert.equal((await latest(client)).filter?.source, source);
    }
  });

  it("repeats a key's export answer as first sent, whichever sources the repeat can read", async () => {
    const jobs = async (agent: string) =>
      (
        await h.pool.query<{ id: string; filter: Filter }>(
          "SELECT id, filter FROM audit_export WHERE person_id = $1 ORDER BY created_at",
          [agent],
        )
      ).rows;
    const exact = "Agent,Integration";
    for (const [client, other, name, source, busySource] of [
      ["old", "new", "Night Export", "Agent", "Agent,Hum"],
      ["new", "old", "Day Export", exact, `${exact},Hum`],
    ] as const) {
      const added = await app.request("http://hum.test/api/agents", {
        method: "POST",
        headers: callHeaders(h.bearer(token)),
        body: JSON.stringify({
          name,
          acts_for_id: null,
          sites: [{ site_id: site, roles: ["Admin"] }],
          company_role: null,
        }),
      });
      const { agent, key } = parseAgentWithKey(await added.json());
      const start = (as: Client, requestId?: string, body: Filter = {}) =>
        send(as, "/audit/exports", {
          body: { source, ...body },
          on: background,
          as: key.key,
          requestId,
        });

      const id = randomUUID();
      const [first, twin] = await Promise.all([
        start(client, id),
        start(client, id),
      ]);
      assert.equal(first.status, 202, first.text);
      assert.equal(job(client, first.answer).filter?.source, source);
      assert.deepEqual(twin, first);
      await backgroundAudit.idle();
      for (const reader of [client, other])
        assert.deepEqual(await start(reader, id), first);
      assert.deepEqual(
        (await jobs(agent.id)).map((row) => row.filter.source),
        [exact],
      );

      const next = await start(client);
      assert.equal(next.status, 202, next.text);
      assert.notEqual(
        job(client, next.answer).id,
        job(client, first.answer).id,
      );
      await backgroundAudit.idle();
      assert.equal((await jobs(agent.id)).length, 2);

      const running = randomUUID();
      await withActor(h.pool, agent.id, (tx) =>
        createRecord(tx, "audit_export", {
          id: running,
          site_id: site,
          person_id: agent.id,
          filter: JSON.stringify({ source: `${exact},Hum` }),
          with_emails: true,
          with_company_document_notes: false,
          entry_count: 3,
        }),
      );
      const refusedId = randomUUID();
      const refused = await start(client, refusedId);
      assert.equal(refused.status, 409);
      const said = parsers[client].phone.parseAuditError(refused.answer);
      assert.equal(said?.error, "export_running");
      assert.equal(said?.export?.id, running);
      assert.equal(said?.export?.filter?.source, busySource);
      assert.match(refused.text, /"message":"An export is already/);
      await withActor(h.pool, agent.id, (tx) =>
        updateRecord(tx, "audit_export", running, {
          state: "failed",
          finished_at: new Date(),
        }),
      );
      for (const reader of [client, other])
        assert.deepEqual(await start(reader, refusedId), refused);
      assert.equal((await jobs(agent.id)).length, 3);
    }
  });

  it("refuses whoever was refused before, the same way with the header", async () => {
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM audit_export WHERE person_id = $1 AND state = 'ready' LIMIT 1",
      [h.admin],
    );
    const file = `/audit/exports/${rows[0]?.id}`;
    const own = `/audit?${new URLSearchParams(activityOf())}`;
    const planner = [
      ["/audit"],
      ["/audit?source=Agent"],
      ["/audit/exports"],
      ["/audit/exports", {}],
      [file],
    ] as const;
    for (const [as, status, asked] of [
      ["not-a-session", 401, [...planner, [own]]],
      [strangerToken, 404, [...planner, [own]]],
      [priyaToken, 403, planner],
    ] as const)
      for (const [path, body] of asked) {
        const without = await call("old", path, { as, body });
        assert.equal(without.status, status, `${path} ${status}`);
        assert.deepEqual(await call("new", path, { as, body }), without);
      }
  });

  it("tells a viewer nothing of an entry they can't see, in rows or counts", async () => {
    const read = async (as: string) => ({
      old: await every("old", activityOf(), as),
      new: await every("new", activityOf(), as),
    });
    const before = {
      viewer: await read(viewerToken),
      planner: await read(priyaToken),
    };
    for (const [actor, context] of [
      [integration, {}],
      ["system:sample-rules", rule],
    ] as [string, AuditContext][])
      await withActor(h.pool, actor, async (tx) => {
        await setAuditContext(tx, context);
        await createRecord(tx, "equipment_flag", {
          site_id: site,
          name: "Loose guard",
          location_id: bay,
          near_asset_id: asset,
        });
      });
    assert.deepEqual(await read(viewerToken), before.viewer);
    const planner = await read(priyaToken);
    for (const client of ["old", "new"] as const)
      assert.equal(planner[client].total, before.planner[client].total + 2);
    assert.deepEqual(ids(planner.old), ids(planner.new));
  });
});
