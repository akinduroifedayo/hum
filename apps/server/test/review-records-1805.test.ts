import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  AGENT_WRITES_HEADER,
  type AgentProposalView,
  agentWrites,
  parseAgentProposalDetail,
  parseAgentWithKey,
  type Role,
} from "@hum/session";
import { createAgentProposalsService } from "../src/agent-proposals.ts";
import { createAgentsService } from "../src/agents.ts";
import { createAiService, loadAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { keyError } from "../src/key-errors.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// A program's assets, locations and meter readings on the reviewed path
// (#1805, decision #1792): with `reviewOutsideWrites` on, each waits for a
// person even under a live grant. OP-118, OP-119, OP-121, OP-122, OP-159,
// each through the API and its MCP tool. Two apps share one database, one
// with the option off as on every install today. Site AI is off throughout.

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;
type Sent = { status: number; body: Answer };
type App = ReturnType<typeof createApp>;
type Via = "API" | "MCP";

const ENV = { incoming: { socket: { remoteAddress: "192.0.2.10" } } };
const MINUTE = 60_000;
const KINDS = ["asset", "asset edit", "location", "location edit", "reading"];
const why = { reason: "Seen on the last round" };

describe("assets, locations and readings on the reviewed path (#1805)", () => {
  let h: SyncHarness;
  let reviewed: App;
  let today: App;
  let proposals: ReturnType<typeof createAgentProposalsService>;
  let clock = Date.now();
  let ada: Headers;
  let north: string;
  let south: string;
  let bay: string;
  let southBay: string;
  let southAsset: string;
  let southMeter: string;
  const people = new Map<string, { id: string; headers: Headers }>();
  const programs = new Map<string, { id: string; headers: Headers }>();

  const person = (name: string) => people.get(name)?.headers as Headers;
  const program = (name: string) => programs.get(name)?.headers as Headers;
  const programId = (name: string) => programs.get(name)?.id as string;

  async function call(
    app: App,
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Sent> {
    const res = await app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders(who),
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      ENV,
    );
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  async function ok(
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answer> {
    const res = await call(reviewed, who, method, path, body);
    assert.ok(res.status < 300, `${path}: ${JSON.stringify(res)}`);
    return res.body;
  }

  /** One MCP tool call; it carries no HTTP status, only whether it is an error. */
  async function tool(app: App, who: Headers, name: string, args: object) {
    const res = await app.request(
      "http://hum.test/api/mcp",
      {
        method: "POST",
        headers: {
          ...who,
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
      },
      ENV,
    );
    const text = await res.text();
    const data = text.split("\n").find((line) => line.startsWith("data: {"));
    if (!data) return { isError: true, body: JSON.parse(text) as Answer };
    const { result } = JSON.parse(data.slice(6));
    return {
      isError: result.isError as boolean,
      body: JSON.parse(result.content[0].text) as Answer,
    };
  }

  const at = () => new Date(clock - MINUTE).toISOString();
  const made = (site: string, table: "asset" | "location", fields: object) =>
    withActor(h.pool, h.admin, async (tx) => {
      const row = await createRecord(tx, table, { site_id: site, ...fields });
      return row.id as string;
    });

  /** An asset with an hour meter that read 1000 a day ago. */
  async function metered(site = north) {
    const asset = await made(site, "asset", {
      name: `Filler ${randomUUID().slice(0, 4)}`,
      location_id: site === north ? bay : southBay,
    });
    const answer = await ok(
      person("Priya"),
      "POST",
      `/api/sites/${site}/assets/${asset}/meters`,
      {
        name: "Run hours",
        kind: "hours",
        unit: "hr",
        flag_multiple: 10,
        starting_reading: {
          id: randomUUID(),
          value: 1000,
          source: "typed",
          recorded_at: new Date(clock - 1440 * MINUTE).toISOString(),
        },
      },
    );
    return { asset, meter: answer.meter.id as string };
  }

  /** One of the five writes, ready to send either way, and what it would leave. */
  interface Write {
    method: string;
    path: string;
    tool: string;
    /** What the tool takes in place of the path. */
    ids: Record<string, string>;
    body: Record<string, unknown>;
    /** Whether the record holds the write now. */
    saved: () => Promise<number>;
    /** The asset it is about, where there is one. */
    asset?: string;
  }

  const count = async (sql: string, values: unknown[]) =>
    (await h.pool.query(sql, values)).rowCount ?? 0;

  async function write(kind: string): Promise<Write> {
    const name = `Made ${randomUUID().slice(0, 8)}`;
    const named = (table: "asset" | "location") => () =>
      count(`SELECT 1 FROM ${table} WHERE name = $1`, [name]);
    switch (kind) {
      case "asset":
        return {
          method: "POST",
          path: `/api/sites/${north}/assets`,
          tool: "propose_asset",
          ids: { site_id: north },
          body: { name, location_id: bay },
          saved: named("asset"),
        };
      case "asset edit": {
        const asset = await made(north, "asset", {
          name: "Mixer",
          location_id: bay,
        });
        return {
          method: "PATCH",
          path: `/api/assets/${asset}`,
          tool: "propose_asset_changes",
          ids: { asset_id: asset },
          body: { name },
          saved: named("asset"),
          asset,
        };
      }
      case "location":
        return {
          method: "POST",
          path: `/api/sites/${north}/locations`,
          tool: "propose_location",
          ids: { site_id: north },
          body: { name, parent_id: bay },
          saved: named("location"),
        };
      case "location edit": {
        const location = await made(north, "location", {
          name: `Old ${name}`,
          parent_id: bay,
        });
        return {
          method: "PATCH",
          path: `/api/locations/${location}`,
          tool: "propose_location_changes",
          ids: { location_id: location },
          body: { name },
          saved: named("location"),
        };
      }
      default: {
        const { asset, meter } = await metered();
        return {
          method: "POST",
          path: `/api/sites/${north}/meters/${meter}/readings`,
          tool: "propose_meter_reading",
          ids: { site_id: north, meter_id: meter },
          body: { value: 1010, recorded_at: at() },
          saved: () =>
            count(
              "SELECT 1 FROM meter_reading WHERE meter_id = $1 AND source = 'api'",
              [meter],
            ),
          asset,
        };
      }
    }
  }

  /** Sends it as a program. `isError` is the MCP flag, or a 4xx. */
  async function send(
    via: Via,
    w: Write,
    {
      app = reviewed,
      who = "Grant Bot",
      id = randomUUID() as string,
      more = {},
    }: { app?: App; who?: string; id?: string; more?: object } = {},
  ): Promise<{ isError: boolean; status: number | null; body: Answer }> {
    const body = { ...why, ...w.body, ...more };
    if (via === "MCP")
      return {
        status: null,
        ...(await tool(app, program(who), w.tool, {
          call_id: id,
          ...w.ids,
          ...body,
        })),
      };
    const res = await call(
      app,
      { ...program(who), "x-hum-request-id": id },
      w.method,
      w.path,
      body,
    );
    return { isError: res.status >= 400, ...res };
  }

  const kept = () => count("SELECT 1 FROM agent_proposal", []);

  /** Sends it and expects a waiting proposal and no record; the proposal's id. */
  async function waits(
    via: Via,
    w: Write,
    options: Parameters<typeof send>[2] = {},
  ) {
    const before = await w.saved();
    const res = await send(via, w, options);
    assert.equal(res.isError, false, JSON.stringify(res.body));
    if (via === "API") assert.equal(res.status, 202);
    assert.equal("written" in res.body, false, "never said to be written");
    assert.equal(res.body.proposal.state, "waiting");
    assert.equal(await w.saved(), before, "nothing is written while it waits");
    return res.body.proposal.id as string;
  }

  async function view(id: string, who = "Mona"): Promise<AgentProposalView> {
    const headers = {
      ...person(who),
      [AGENT_WRITES_HEADER]: agentWrites.join(","),
    };
    return parseAgentProposalDetail(
      await ok(headers, "GET", `/api/agent-proposals/${id}`),
    ).proposal;
  }

  const decide = (
    id: string,
    act: "confirm" | "reject" | "undo",
    body: object = {},
    who = "Mona",
  ) =>
    call(
      reviewed,
      { ...person(who), [AGENT_WRITES_HEADER]: agentWrites.join(",") },
      "POST",
      `/api/agent-proposals/${id}/${act}`,
      body,
    );

  async function confirm(id: string, body: object = {}, who = "Mona") {
    return decide(id, "confirm", { seen: (await view(id)).seen, ...body }, who);
  }

  async function confirmed(id: string) {
    const res = await confirm(id);
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }

  const pastUndo = async () => {
    clock += REVIEW_UNDO_GRACE_MS + 1;
    return proposals.finalizeDue();
  };

  const isCreate = (kind: string) => kind === "asset" || kind === "location";

  async function add(
    name: string,
    roles: Role[],
    sites: string[],
    actions: string[],
  ) {
    const added = parseAgentWithKey(
      await ok(ada, "POST", "/api/agents", {
        name,
        kind: "integration",
        acts_for_id: null,
        sites: sites.map((site_id) => ({ site_id, roles })),
        company_role: null,
      }),
    );
    programs.set(name, {
      id: added.agent.id,
      headers: { authorization: `Bearer ${added.key.key}` },
    });
    for (const site_id of sites)
      for (const action of actions) await grant(name, action, true, site_id);
    return added.key.id;
  }

  const grant = (name: string, action: string, on: boolean, site_id = north) =>
    ok(ada, "PUT", `/api/agents/${programId(name)}/grants`, {
      site_id,
      action,
      on,
    });

  const setRoles = (who: string, roles: Role[]) =>
    withActor(h.pool, h.admin, async (tx) => {
      const { rows } = await tx.client.query(
        "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
        [who, north],
      );
      await updateRecord(tx, "site_member", rows[0].id, { roles });
    });

  const GRANTS = ["editAssetsAndLocations", "recordMeterReading"];
  const BOTH: Role[] = ["Planner", "Technician"];

  before(async () => {
    const now = () => clock;
    h = await startSyncHarness({ now });
    const { relay: _, ...rest } = services(
      h.appPool,
      undefined,
      undefined,
      now,
    );
    proposals = createAgentProposalsService({
      pool: h.appPool,
      now,
      reviewOutsideWrites: true,
    });
    const shared = {
      ...rest,
      agents: createAgentsService({ pool: h.appPool, callsPerMinute: 10_000 }),
      // Site AI off, as on an install with no HUM_AI_CONFIG.
      ai: createAiService({
        pool: h.appPool,
        config: loadAiConfig({}),
        fetch: async () => {
          throw new Error("no AI provider here");
        },
      }),
    };
    const checkDatabase = async () => ({ version: "test" });
    today = createApp({ checkDatabase, services: shared });
    reviewed = createApp({
      checkDatabase,
      services: { ...shared, agentProposals: proposals },
    });
    ada = h.bearer((await h.signIn(h.admin)).token);
    north = (await h.createSite("North Works", [])).id;
    south = (await h.createSite("South Works", [])).id;
    bay = await made(north, "location", { name: "Bay 2" });
    southBay = await made(south, "location", { name: "Bay 9" });
    for (const [name, roles] of [
      ["Mona", ["Manager", "Technician"]],
      ["Priya", ["Planner", "Technician", "Admin"]],
      ["Vic", ["Viewer"]],
    ] as [string, Role[]][]) {
      const id = await h.person(`${name} Sample`);
      people.set(name, {
        id,
        headers: h.bearer((await h.signIn(id)).token),
      });
      for (const site_id of name === "Priya" ? [north, south] : [north])
        await withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "site_member", { site_id, person_id: id, roles }),
        );
    }
    ({ asset: southAsset, meter: southMeter } = await metered(south));
    await add("Grant Bot", BOTH, [north], GRANTS);
    await add("Two Site Bot", BOTH, [north, south], GRANTS);
    await add("Report Bot", ["Viewer"], [north], []);
  });
  after(() => h?.close());

  const atSite = (w: Write, site: string): Write => ({
    ...w,
    path: w.path.replace(north, site),
    ids: { site_id: site },
  });
  const twoSites = { who: "Two Site Bot" };

  function conflict(via: Via, res: Awaited<ReturnType<typeof send>>) {
    assert.equal(res.body.error, "id_taken", JSON.stringify(res.body));
    assert.equal(res.isError, true);
    if (via === "API") assert.equal(res.status, 409);
    assert.deepEqual(res.body, keyError("id_taken"));
  }

  for (const via of ["API", "MCP"] as const)
    for (const kind of ["asset", "location"] as const)
      for (const review of [false, true])
        for (const state of ["waiting", "confirmed", "granted"] as const)
          it(`${via} ${kind}: ${state} create stays at its site with review ${review ? "on" : "off"}`, async () => {
            const w = await write(kind);
            const id = randomUUID();
            // Assets require a location. The replay lookup precedes placement
            // validation, so keep the same location in both requests.
            w.body =
              kind === "asset"
                ? { name: w.body.name, id, location_id: bay }
                : { name: w.body.name, id };
            const options = { ...twoSites, app: review ? reviewed : today };
            if (state === "granted") {
              const direct = { ...twoSites, app: today };
              const first = await send(via, w, direct);
              assert.ok(first.body.written, JSON.stringify(first.body));
              assert.deepEqual((await send(via, w, direct)).body, first.body);
            } else {
              assert.equal(await waits(via, w, twoSites), id);
              if (state === "confirmed") await confirmed(id);
              const retry = await send(via, w, options);
              assert.equal(retry.body.proposal.id, id);
              const other = await send(via, w, {
                ...options,
                more: { name: "Different fixture" },
              });
              conflict(via, other);
            }
            const snapshot = async () => ({
              proposals: (
                await h.pool.query(
                  "SELECT * FROM agent_proposal WHERE id = $1",
                  [id],
                )
              ).rows,
              records: (
                await h.pool.query(`SELECT * FROM ${kind} WHERE id = $1`, [id])
              ).rows,
              southProposals: await count(
                "SELECT 1 FROM agent_proposal WHERE site_id = $1",
                [south],
              ),
              southRecords: await count(
                `SELECT 1 FROM ${kind} WHERE site_id = $1`,
                [south],
              ),
            });
            const before = await snapshot();
            assert.deepEqual(
              before.proposals.map((row) => row.site_id),
              state === "granted" ? [] : [north],
            );
            assert.deepEqual(
              before.records.map((row) => row.site_id),
              state === "waiting" ? [] : [north],
            );
            conflict(via, await send(via, atSite(w, south), options));
            assert.deepEqual(await snapshot(), before);
          });

  it("refuses a work-order create replay at a different site", async () => {
    const id = randomUUID();
    const w: Write = {
      method: "POST",
      path: `/api/sites/${north}/work-orders`,
      tool: "propose_work_order",
      ids: { site_id: north },
      body: {
        id,
        title: "Inspect guard",
        urgency: "normal",
        accept_proposal: true,
        work_type: "corrective",
        location_id: bay,
      },
      saved: () => count("SELECT 1 FROM work_order WHERE id = $1", [id]),
    };
    assert.equal(await waits("API", w, twoSites), id);
    const stored = async () =>
      (await h.pool.query("SELECT * FROM agent_proposal WHERE id = $1", [id]))
        .rows;
    const before = await stored();
    const total = await kept();
    conflict("API", await send("API", atSite(w, south), twoSites));
    assert.deepEqual(await stored(), before);
    assert.equal(await kept(), total);
    assert.equal(await w.saved(), 0);
  });

  for (const sameSite of [true, false])
    it(`checks the site after a ${sameSite ? "same-site" : "cross-site"} proposal insert race`, async (t) => {
      const w = await write("location");
      const id = randomUUID();
      w.body = { id, name: w.body.name };
      const total = await kept();
      const query = h.appPool.query.bind(h.appPool) as (
        ...args: unknown[]
      ) => Promise<unknown>;
      let raced = false;
      t.mock.method(h.appPool, "query", async (...args: unknown[]) => {
        const result = await query(...args);
        const [sql, values] = args;
        if (
          !raced &&
          String(sql).includes("WHERE p.id = $1") &&
          Array.isArray(values) &&
          values[0] === id
        ) {
          raced = true;
          // The outer lookup saw no row. Commit a competing proposal before
          // it can insert, so it must recover from the primary-key conflict.
          assert.equal(await waits("API", w, twoSites), id);
        }
        return result;
      });
      const res = await send(
        "API",
        atSite(w, sameSite ? north : south),
        twoSites,
      );
      assert.equal(raced, true);
      if (sameSite) {
        assert.equal(res.isError, false, JSON.stringify(res.body));
        assert.equal(res.body.proposal.id, id);
      } else conflict("API", res);
      assert.equal(await kept(), total + 1);
      assert.equal(await w.saved(), 0);
    });

  for (const via of ["API", "MCP"] as const)
    for (const kind of KINDS) {
      it(`${via} ${kind}: waits under a live grant, and a person's confirm writes it once`, async () => {
        const w = await write(kind);
        const id = await waits(via, w);
        await confirmed(id);
        if (!isCreate(kind)) {
          assert.equal(await w.saved(), 0, "not before its Undo closes");
          await pastUndo();
        }
        assert.equal(await w.saved(), 1);
        const again = await decide(id, "confirm", { seen: {} });
        assert.equal(again.status, 409, JSON.stringify(again.body));
        assert.equal(again.body.error, "already_decided");
        await pastUndo();
        assert.equal(await w.saved(), 1, "a second confirm writes nothing");

        const shown = await view(id);
        assert.equal(shown.state, "confirmed");
        assert.equal(shown.decided?.by_name, "Mona Sample");
        assert.equal(shown.agent.name, "Grant Bot");
        // The record's own audit entry: a reading is the program's, the rest
        // the person's, and none says a grant was used.
        const table =
          kind === "reading" ? "meter_reading" : (kind.split(" ")[0] as string);
        const record =
          kind === "reading" || isCreate(kind)
            ? id
            : (w.ids.asset_id ?? w.ids.location_id);
        const { rows } = await h.pool.query(
          `SELECT created_by, grant_actions FROM audit_entry
           WHERE table_name = $1 AND record_id = $2 ORDER BY id DESC LIMIT 1`,
          [table, record],
        );
        assert.equal(
          rows[0].created_by,
          kind === "reading" ? programId("Grant Bot") : people.get("Mona")?.id,
        );
        assert.deepEqual(rows[0].grant_actions ?? [], []);
      });

      it(`${via} ${kind}: a reject writes nothing`, async () => {
        const w = await write(kind);
        const id = await waits(via, w);
        const res = await decide(id, "reject", { reason: "Wrong line" });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        await pastUndo();
        assert.equal((await view(id)).state, "rejected");
        assert.equal(await w.saved(), 0);
      });

      it(`${via} ${kind}: the same request gives the same proposal before and after each decision`, async () => {
        const w = await write(kind);
        const request = randomUUID();
        const id = await waits(via, w, { id: request });
        const total = await kept();
        const repeat = async (when: string, written: number) => {
          const res = await send(via, w, { id: request });
          assert.equal(res.isError, false, `${when} ${res.body}`);
          assert.equal(res.body.proposal.id, id, when);
          assert.equal("written" in res.body, false, when);
          assert.equal(await kept(), total, `${when}: no second proposal`);
          assert.equal(await w.saved(), written, `${when}: no second record`);
        };
        await repeat("waiting", 0);
        // A reject can be undone for every kind; a create's confirm can't.
        assert.equal(
          (await decide(id, "reject", { reason: "Not sure" })).status,
          200,
        );
        await repeat("rejected", 0);
        assert.equal((await decide(id, "undo")).status, 200);
        await repeat("reject undone", 0);
        if (!isCreate(kind)) {
          await confirmed(id);
          await repeat("confirm in its Undo", 0);
          assert.equal((await decide(id, "undo")).status, 200);
          await pastUndo();
          await repeat("confirm undone", 0);
        }
        await confirmed(id);
        await pastUndo();
        await repeat("confirmed", 1);

        const other = await send(via, w, {
          id: request,
          more: { reason: "Something else" },
        });
        assert.equal(other.isError, true);
        assert.equal(other.body.error, "request_id_reused");
        assert.equal(await kept(), total);
        assert.equal(await w.saved(), 1);
      });

      it(`${via} ${kind}: refuses evidence from another site or that it can't read, and keeps nothing`, async () => {
        const w = await write(kind);
        const total = await kept();
        const evidence = (source: string, id: string) => ({
          sources: [{ kind: source, id }],
        });
        for (const [who, more] of [
          // It can read South, but this is a change at North.
          ["Two Site Bot", evidence("asset", southAsset)],
          ["Two Site Bot", evidence("location", southBay)],
          ["Grant Bot", evidence("asset", southAsset)],
          ["Grant Bot", evidence("location", southBay)],
          ["Grant Bot", evidence("asset", randomUUID())],
        ] as const) {
          const res = await send(via, w, { who, more });
          assert.equal(res.isError, true, JSON.stringify(res.body));
          assert.equal(res.body.error, "source_refused", who);
        }
        assert.equal(await kept(), total);
        assert.equal(await w.saved(), 0);
        await waits(via, w, {
          who: "Two Site Bot",
          more: evidence("location", bay),
        });
      });

      it(`${via} ${kind}: a read-only program, a Viewer's and a revoked key are refused, and keep nothing`, async () => {
        const w = await write(kind);
        const name = `Ending ${via} ${kind}`;
        const key = await add(name, BOTH, [north], GRANTS);
        const total = await kept();
        const refused = async (who: string, error: string) => {
          const res = await send(via, w, { who });
          assert.equal(res.isError, true, JSON.stringify(res.body));
          assert.equal(res.body.error, error);
        };
        await refused("Report Bot", "role_refused");
        const agent = `/api/agents/${programId(name)}`;
        await ok(ada, "PUT", `${agent}/read-only`, { on: true });
        await refused(name, "agent_read_only");
        await ok(ada, "PUT", `${agent}/read-only`, { on: false });
        await ok(ada, "POST", `${agent}/keys/${key}/revoke`);
        const gone = await send(via, w, { who: name });
        assert.equal(gone.isError, true);
        if (via === "API") assert.equal(gone.status, 401);
        assert.equal(await kept(), total);
        assert.equal(await w.saved(), 0);
      });

      it(`${via} ${kind}: with the option off, a live grant still writes at once`, async () => {
        const w = await write(kind);
        const total = await kept();
        const request = randomUUID();
        const res = await send(via, w, { app: today, id: request });
        assert.equal(res.isError, false, JSON.stringify(res.body));
        if (via === "API") assert.equal(res.status, 200);
        assert.deepEqual(res.body.written.under_grants, [
          kind === "reading" ? "recordMeterReading" : "editAssetsAndLocations",
        ]);
        assert.equal(await w.saved(), 1);
        assert.equal(await kept(), total);
        // The same request after the switch: what was written is still what it
        // is told, and nothing is made twice.
        const later = await send(via, w, { id: request });
        assert.deepEqual(later.body, res.body);
        assert.equal(await w.saved(), 1);
        assert.equal(await kept(), total);
      });
    }

  for (const via of ["API", "MCP"] as const) {
    it(`${via}: refuses a target at another site, and keeps nothing`, async () => {
      const total = await kept();
      const south_ = async (kind: string, change: Partial<Write>) => ({
        ...(await write(kind)),
        ...change,
      });
      const away: [Write, string][] = [
        [
          await south_("asset edit", {
            path: `/api/assets/${southAsset}`,
            ids: { asset_id: southAsset },
          }),
          "not_found",
        ],
        [
          await south_("location edit", {
            path: `/api/locations/${southBay}`,
            ids: { location_id: southBay },
          }),
          "not_found",
        ],
        // South's meter under North's path, then under its own.
        [
          await south_("reading", {
            path: `/api/sites/${north}/meters/${southMeter}/readings`,
            ids: { site_id: north, meter_id: southMeter },
          }),
          "not_found",
        ],
        [
          await south_("reading", {
            path: `/api/sites/${south}/meters/${southMeter}/readings`,
            ids: { site_id: south, meter_id: southMeter },
          }),
          "role_refused",
        ],
        [
          await south_("asset", {
            body: { name: "Strayed", location_id: southBay },
          }),
          "asset_location_other_site",
        ],
        [
          await south_("location", {
            body: { name: "Strayed", parent_id: southBay },
          }),
          "location_parent_other_site",
        ],
      ];
      for (const [w, error] of away) {
        const res = await send(via, w);
        assert.equal(res.isError, true, JSON.stringify(res.body));
        assert.equal(res.body.error, error, w.path);
      }
      assert.equal(await kept(), total);
      assert.equal(
        await count(
          "SELECT 1 FROM meter_reading WHERE meter_id = $1 AND source = 'api'",
          [southMeter],
        ),
        0,
      );
    });

    for (const kind of ["asset", "location"]) {
      it(`${via} ${kind}: its own ID gives one proposal, and refuses other content or a record it already names`, async () => {
        const w = await write(kind);
        const own = { id: randomUUID() };
        const proposal = await waits(via, w, { more: own });
        assert.equal(proposal, own.id);
        const total = await kept();
        // A new request naming the same record, through every decision.
        const again = async (written: number) => {
          const res = await send(via, { ...w, body: { ...w.body, ...own } });
          assert.equal(res.isError, false, JSON.stringify(res.body));
          assert.equal(res.body.proposal.id, own.id);
          const other = await send(via, {
            ...w,
            body: { ...w.body, ...own, name: "Other" },
          });
          assert.equal(other.body.error, "id_taken");
          assert.equal(await kept(), total);
          assert.equal(await w.saved(), written);
        };
        await again(0);
        await confirmed(own.id);
        await again(1);

        // One written before the switch: never told a second write was saved.
        const direct = await write(kind);
        const before = {
          ...direct,
          body: { ...direct.body, id: randomUUID() },
        };
        const first = await send(via, before, { app: today });
        assert.ok(first.body.written, JSON.stringify(first.body));
        for (const name of [direct.body.name, "Other"]) {
          const res = await send(via, {
            ...before,
            body: { ...before.body, name },
          });
          assert.equal(res.isError, true, JSON.stringify(res.body));
          assert.equal(res.body.error, "id_taken");
        }
        assert.equal(await direct.saved(), 1);
        assert.equal(await kept(), total);
      });
    }

    it(`${via}: the main photo stays a person's, alone or with other fields`, async () => {
      const w = await write("asset edit");
      const total = await kept();
      for (const body of [{}, w.body]) {
        const res = await send(
          via,
          { ...w, body },
          {
            more: { main_photo: null },
          },
        );
        assert.equal(res.isError, true);
        assert.equal(res.body.error, "person_only");
      }
      assert.equal(await kept(), total);
      assert.equal(await w.saved(), 0);
    });

    it(`${via}: a retired asset takes no edit or reading, new or waiting`, async () => {
      for (const kind of ["asset edit", "reading"]) {
        const w = await write(kind);
        const id = await waits(via, w);
        await withActor(h.pool, h.admin, (tx) =>
          updateRecord(tx, "asset", w.asset as string, { state: "retired" }),
        );
        const late = await confirm(id);
        assert.equal(late.status, 409, JSON.stringify(late.body));
        assert.equal(late.body.error, "asset_retired");
        assert.equal((await view(id)).closed_as, "retired");
        const res = await send(via, w);
        assert.equal(res.body.error, "asset_retired");
        assert.equal(await w.saved(), 0);
      }
    });

    it(`${via}: a reading keeps the meter's input rules`, async () => {
      const w = await write("reading");
      const total = await kept();
      for (const more of [
        { value: "1010" },
        { recorded_at: "yesterday" },
        { source: "typed" },
        { held: true },
      ]) {
        const res = await send(via, w, { more });
        assert.equal(res.body.error, "meter_input_invalid");
      }
      assert.equal(await kept(), total);
    });

    it(`${via}: a reading that looks wrong is flagged, and only a person settles it`, async () => {
      const w = await write("reading");
      const id = await waits(via, w, { more: { value: 1054 } });
      await confirmed(id);
      await pastUndo();
      const { rows } = await h.pool.query(
        "SELECT flag, created_by FROM meter_reading WHERE id = $1",
        [id],
      );
      assert.equal(rows[0].flag, "hours_per_day");
      const settled = await call(
        reviewed,
        program("Grant Bot"),
        "POST",
        `/api/sites/${north}/meters/${w.ids.meter_id}/decisions`,
        { id: randomUUID(), kind: "confirm", reading_id: id },
      );
      assert.equal(settled.status, 403, JSON.stringify(settled.body));
    });
  }

  it("holds every kind of evidence to the site, and takes the whole company's", async () => {
    const at = async (site_id: string, asset_id: string, location_id: string) =>
      withActor(h.pool, h.admin, async (tx) => {
        const site = await tx.client.query(
          "SELECT organisation_id FROM site WHERE id = $1",
          [site_id],
        );
        const { organisation_id } = site.rows[0];
        const order = await createRecord(tx, "work_order", {
          site_id,
          location_id,
          title: "Check the guard",
          priority: 3,
          target_from: new Date(clock),
          finish_by: new Date(clock + 1440 * MINUTE),
          work_type: "corrective",
          urgency: "normal",
        });
        const request = await createRecord(tx, "request", {
          id: randomUUID(),
          site_id,
          asset_id,
          location_id,
          description: "Guard is loose",
          token_hash: randomUUID().replaceAll("-", "").repeat(2),
          device_hash: "b".repeat(64),
          ip_hash: "b".repeat(64),
        });
        const manual = await createRecord(tx, "document", {
          id: randomUUID(),
          organisation_id,
          site_id,
          asset_id,
          title: "Pump manual",
        });
        const type = await tx.client.query("SELECT id FROM asset_type LIMIT 1");
        const shared = await createRecord(tx, "document", {
          id: randomUUID(),
          organisation_id,
          asset_type_id: type.rows[0].id,
          title: "Pump standard",
        });
        return {
          own: [
            { kind: "work_order", id: order.id },
            { kind: "request", id: request.id },
            { kind: "document", id: manual.id },
            { kind: "asset", id: asset_id },
            { kind: "location", id: location_id },
          ],
          shared: { kind: "document", id: shared.id },
        };
      });
    const w = await write("asset edit");
    const here = await at(north, w.asset as string, bay);
    const away = await at(south, southAsset, southBay);
    for (const source of away.own) {
      const res = await send("API", w, {
        who: "Two Site Bot",
        more: { sources: [...here.own, source] },
      });
      assert.equal(res.body.error, "source_refused", source.kind);
      // The option off, it is still taken, as it is today.
      const open = await send("API", await write("asset edit"), {
        app: today,
        who: "Two Site Bot",
        more: { sources: [source] },
      });
      assert.ok(open.body.written, JSON.stringify(open.body));
    }
    await waits("API", w, {
      who: "Two Site Bot",
      more: { sources: [...here.own, here.shared] },
    });
  });

  it("asks a person to look again when the record or the meter's history changed", async () => {
    for (const kind of ["asset edit", "location edit", "reading"]) {
      const w = await write(kind);
      const id = await waits("API", w);
      const { seen } = await view(id);
      if (kind === "reading")
        await ok(person("Priya"), "POST", w.path, {
          id: randomUUID(),
          value: 1005,
          source: "typed",
          recorded_at: new Date(clock - 60 * MINUTE).toISOString(),
        });
      else
        await ok(person("Priya"), "PATCH", w.path, {
          name: `By hand ${randomUUID().slice(0, 8)}`,
        });
      const stale = await decide(id, "confirm", { seen });
      assert.equal(stale.status, 409, `${kind} ${JSON.stringify(stale.body)}`);
      assert.equal(stale.body.error, "proposal_changed");
      if (kind !== "reading") {
        const unchosen = await confirm(id);
        assert.equal(unchosen.status, 400, JSON.stringify(unchosen.body));
        assert.equal(unchosen.body.field, "choices");
      }
      await pastUndo();
      assert.equal(await w.saved(), 0, kind);
    }
  });

  it("leaves the decision to a person whose role allows it, still held when the Undo closes", async () => {
    for (const kind of KINDS) {
      const w = await write(kind);
      const id = await waits("API", w);
      const viewer = await confirm(id, {}, "Vic");
      assert.equal(viewer.status, 403, JSON.stringify(viewer.body));
      for (const act of ["confirm", "reject", "undo"] as const) {
        const own = await call(
          reviewed,
          program("Grant Bot"),
          "POST",
          `/api/agent-proposals/${id}/${act}`,
          { seen: {}, reason: "Mine" },
        );
        assert.equal(own.body.error, "person_only", act);
      }
      if (!isCreate(kind)) {
        const priya = people.get("Priya")?.id as string;
        assert.equal((await confirm(id, {}, "Priya")).status, 200);
        await setRoles(priya, ["Viewer"]);
        await pastUndo();
        await setRoles(priya, ["Planner", "Technician", "Admin"]);
        assert.equal((await view(id)).state, "waiting", kind);
      }
      assert.equal(await w.saved(), 0, kind);
    }
  });

  it("leaves a person's own create, edit and reading as they were, with AI off", async () => {
    const total = await kept();
    for (const kind of KINDS) {
      const w = await write(kind);
      const res = await call(reviewed, person("Priya"), w.method, w.path, {
        ...w.body,
        ...(kind === "reading" && { id: randomUUID(), source: "typed" }),
      });
      assert.ok(res.status < 300, `${kind} ${JSON.stringify(res.body)}`);
      assert.equal("proposal" in res.body, false, kind);
      if (kind === "reading") {
        const { rowCount } = await h.pool.query(
          "SELECT 1 FROM meter_reading WHERE meter_id = $1 AND value = 1010",
          [w.ids.meter_id],
        );
        assert.equal(rowCount, 1);
      } else assert.equal(await w.saved(), 1, kind);
    }
    assert.equal(await kept(), total);
  });
});

describe("the reviewed path's switch (#1805)", () => {
  it("is turned on by nothing that ships; #1807 activates it", () => {
    const src = new URL("../src/", import.meta.url);
    const naming = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts"))
      .filter((file) =>
        readFileSync(new URL(file, src), "utf8").includes(
          "reviewOutsideWrites",
        ),
      );
    assert.deepEqual(naming, ["agent-proposals.ts"]);
  });
});
