import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  dayIn,
  labelToken,
  newReportChart,
  parseAgentWithKey,
  type Role,
} from "@hum/session";
import { mediaDigest, sha256, sha256Hex } from "@hum/sync";
import { createAgentsService } from "../src/agents.ts";
import { createAiGateway, createAiService, loadAiConfig } from "../src/ai.ts";
import { createAiAcceptance } from "../src/ai-acceptance.ts";
import { createApp } from "../src/app.ts";
import { createAssetTypesService } from "../src/asset-types.ts";
import { PAGE_SIZE } from "../src/audit.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { MCP_READS } from "../src/mcp-reads.ts";
import { ROUTE_RULES } from "../src/permissions.ts";
import { createPmDraftsService } from "../src/pm-ai-draft.ts";
import { createPmIntervalProposalsService } from "../src/pm-interval-proposal.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import { createTimeSheetExports } from "../src/time-sheet-exports.ts";
import { createWeekDrafts } from "../src/week-draft.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";
import { callHeaders, services } from "./sync-harness.ts";

// Every read a key is offered, called for real (#1467, API and MCP rules 2
// and 7). `agentCall` alone can't show a read is open: a handler or a service
// may still refuse every agent, as purchasing and part transfers once did.

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;

const STAFF: Role[] = [
  "Technician",
  "Planner",
  "Supervisor",
  "Storekeeper",
  "Manager",
  "Admin",
];

/**
 * Reads whose record this fixture doesn't make. The person must be told
 * `not_found` too, so an entry here can't hide a refusal of the key alone.
 */
const NO_RECORD = new Set([
  "get_allocated_held_amendment",
  "get_allocated_order",
  "get_held_amendment",
  "get_home_default",
  "get_media_peaks",
  "get_part_issue",
  "get_part_transfer",
  "get_pm_draft",
  "get_proposal",
  "get_serial_spare_cycle",
  "get_stock_alert",
  "list_media_parts",
]);

describe("every read a key is offered is open to it (#1467)", () => {
  let data: Awaited<ReturnType<typeof purchasePhoneData>>;
  let app: ReturnType<typeof createApp>;
  let person: Headers;
  let key: Headers;
  let ada: Headers;
  let companyKey: Headers;
  let reader: string;
  let args: Record<string, string>;
  /** Arguments for the tools whose `request_id` or `order_id` is another record's. */
  let own: Record<string, Record<string, string>>;

  async function call(
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: Answer }> {
    const res = await app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: {
          accept: "application/json, text/event-stream",
          ...callHeaders(who),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
    const text = await res.text();
    const json = text.match(/^data: (.+)$/m)?.[1] ?? text;
    return { status: res.status, body: JSON.parse(json) };
  }

  async function made(
    who: Headers,
    path: string,
    body: unknown,
    method = "POST",
  ): Promise<Answer> {
    const res = await call(who, method, path, body);
    assert.ok(res.status < 300, `${path}: ${JSON.stringify(res)}`);
    return res.body;
  }

  async function tool(who: Headers, name: string, input: unknown) {
    const { status, body } = await call(who, "POST", "/api/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: input },
    });
    if (status !== 200) return { status, isError: true, body };
    const { isError, content } = body.result;
    return {
      status,
      isError: isError === true,
      body: JSON.parse(content[0].text),
    };
  }

  async function addAgent(
    name: string,
    sites: AddAgentRequest["sites"],
    actsFor: string | null = null,
    company_role: AddAgentRequest["company_role"] = null,
  ) {
    const added = parseAgentWithKey(
      await made(ada, "/api/agents", {
        name,
        acts_for_id: actsFor,
        sites,
        company_role,
      }),
    );
    return {
      id: added.agent.id,
      keyId: added.key.id,
      headers: { authorization: `Bearer ${added.key.key}` },
    };
  }

  /** A tool's arguments and the same call's path, both from its route. */
  function callOf({ name, path, id, required = [] }: (typeof MCP_READS)[0]) {
    const input: Record<string, string> = {};
    const value = (arg: string) => {
      const known = own[name]?.[arg] ?? args[arg];
      assert.ok(known, `${name} needs a value for ${arg}`);
      input[arg] = known;
      return known;
    };
    const route = path.replace(/:(\w+)/g, (_, param: string) =>
      value(
        param === "id" && id
          ? id
          : param.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`),
      ),
    );
    const extra = name === "get_part_costs" ? ["asset_id"] : [];
    const query = new URLSearchParams(
      [...required, ...extra].map((arg): [string, string] => [
        name === "list_people" ? "site" : arg,
        value(arg),
      ]),
    ).toString();
    return { input, url: query ? `${route}?${query}` : route };
  }

  before(async () => {
    data = await purchasePhoneData();
    const { h, site, buyer, reviewer, fixture } = data;
    const pool = h.appPool;
    const purchasing = createPurchasingService({
      pool,
      policy: signedInPurchasing,
    });
    const clock = Date.now();
    const svc = services(
      pool,
      undefined,
      undefined,
      () => clock,
      undefined,
      purchasing,
    );
    const config = loadAiConfig({});
    const gateway = createAiGateway({ pool, config });
    const noFetch = async () => {
      throw new Error("no AI provider here");
    };
    app = createApp({
      // Compare the same first page of audit entries.
      pageSizes: { size: PAGE_SIZE, max: 500 },
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...svc,
        purchasing,
        agents: createAgentsService({ pool, callsPerMinute: 10_000 }),
        ai: createAiService({ pool, config, fetch: noFetch }),
        aiAcceptance: createAiAcceptance(pool, gateway),
        assetTypes: createAssetTypesService({ pool }),
        mailSetup: createMailSetup({
          pool,
          secretKey: null,
          sendTest: async () => {
            throw new Error("no mail here");
          },
        }),
        pmDrafts: createPmDraftsService({
          pool,
          gateway,
          pms: svc.pms,
          pagesOf: async () => {
            throw new Error("no documents to read here");
          },
        }),
        pmIntervalProposals: createPmIntervalProposalsService({
          pool,
          gateway,
          pms: svc.pms,
        }),
        timeSheetExports: createTimeSheetExports({ pool }),
        weekDrafts: createWeekDrafts({ pool, gateway }),
      },
    });
    ada = h.bearer((await h.signIn(h.admin)).token);
    reader = await h.person("Rhea Sands");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: reader,
        roles: STAFF,
      }),
    );
    person = h.bearer((await h.signIn(reader)).token);
    const agent = await addAgent("All Roles Reader", [
      { site_id: site.id, roles: STAFF },
    ]);
    key = agent.headers;
    companyKey = (await addAgent("Company Admin", [], null, "Admin")).headers;
    const other = await addAgent("Idle Reader", [
      { site_id: site.id, roles: ["Viewer"] },
    ]);

    const root = `/api/sites/${site.id}`;
    const today = dayIn("UTC", new Date(clock));
    const records = await withActor(h.pool, h.admin, async (tx) => {
      const type = await createRecord(tx, "asset_type", {
        organisation_id: site.organisation_id,
        name: "Seal press",
      });
      const location = await createRecord(tx, "location", {
        site_id: site.id,
        name: "Press Bay",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site.id,
        name: "Press P-2",
        location_id: location.id,
        asset_type_id: type.id,
      });
      const offer = await tx.client.query<{ vendor_id: string }>(
        "SELECT vendor_id FROM part_vendor WHERE id = $1",
        [fixture.first.id],
      );
      return { type, location, asset, vendor: offer.rows[0]?.vendor_id };
    });
    const bytes = Buffer.from("%PDF-1.7 press guide");
    const document = await made(person, "/api/documents", {
      owner: { kind: "asset", id: records.asset.id },
      title: "Press guide",
      file: {
        mime_type: "application/pdf",
        version_id: randomUUID(),
        byte_size: bytes.length,
        part_size: 64 * 1024,
        part_count: 1,
        digest: mediaDigest([sha256(bytes)]),
        file_name: "press-guide.pdf",
      },
    });
    const upload = await app.request(
      `/api/document-versions/${document.version_id}/parts/0`,
      {
        method: "PUT",
        headers: {
          ...person,
          "content-type": "application/octet-stream",
          "x-hum-part-sha256": sha256Hex(bytes),
        },
        body: bytes,
      },
    );
    assert.ok(upload.ok, await upload.text());
    const meter = await made(
      person,
      `${root}/assets/${records.asset.id}/meters`,
      { name: "Press hours", kind: "hours", unit: "hr" },
    );
    const pm = await made(person, `${root}/pms`, {
      asset_id: records.asset.id,
      title: "Check press seals",
      interval_days: 14,
      start_on: today,
      lead_days: 3,
    });
    const route = await made(person, `${root}/routes`, {
      location_id: records.location.id,
      title: "Press round",
      checkpoints: [{ asset_id: records.asset.id }],
      interval_days: 7,
      start_on: today,
      lead_days: 2,
    });
    const requestId = randomUUID();
    await made(person, "/api/requester/requests", {
      id: requestId,
      label: labelToken({ kind: "asset", id: records.asset.id }),
      description: "Press leaks at the seal",
      photos: [],
    });
    const report = randomUUID();
    await made(
      ada,
      `${root}/reports/${report}`,
      {
        revision: 0,
        name: "Press backlog",
        definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
      },
      "PUT",
    );
    await made(
      ada,
      `${root}/reports/${report}/audiences`,
      { audience: { kind: "site" }, access: "viewer" },
      "PUT",
    );

    const submitted = await purchasing.submit(buyer, site.id, {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
      units: 8,
      jobs: [],
    });
    assert.ok("request" in submitted, JSON.stringify(submitted));
    const approved = await purchasing.decideRequest(
      reviewer,
      site.id,
      submitted.request.id,
      submitted.request.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in approved);
    const ordered = await purchasing.createOrder(
      buyer,
      site.id,
      submitted.request.id,
      approved.request.version,
    );
    assert.ok("request" in ordered && ordered.request.order);

    const none = randomUUID();
    args = {
      site_id: site.id,
      token: labelToken({ kind: "asset", id: records.asset.id }),
      work_order_id: fixture.job.id,
      order_id: fixture.job.id,
      asset_id: records.asset.id,
      asset_type_id: records.type.id,
      location_id: records.location.id,
      request_id: requestId,
      meter_id: meter.meter.id,
      pm_id: pm.pm.id,
      number: "1",
      route_id: route.pm.id,
      from: today,
      to: today,
      measure: "backlog",
      report_id: report,
      person_id: buyer,
      agent_id: other.id,
      week_start: "2026-12-21",
      part_id: fixture.part.id,
      storeroom_id: fixture.room.id,
      document_id: document.document_id,
      version_id: document.version_id,
      bin_id: fixture.placement.id,
      vendor_id: records.vendor as string,
      draft_id: none,
      proposal_id: none,
      media_id: none,
      cycle_id: none,
      issue_id: none,
      alert_id: none,
      receipt_id: none,
      line_id: none,
      transfer_id: none,
      default_id: none,
    };
    const purchase = {
      request_id: submitted.request.id,
      order_id: ordered.request.order.id,
    };
    const interval = {
      from: new Date(clock - 86400000).toISOString(),
      to: new Date(clock).toISOString(),
    };
    own = {
      get_part_usage: { from: interval.from, until: interval.to },
      get_backlog_change: interval,
      get_purchase_request: purchase,
      get_purchase_order: purchase,
      get_allocated_order: purchase,
      get_held_amendment: purchase,
      get_allocated_held_amendment: purchase,
    };
  });
  after(() => data?.h.close());

  it("answers the key and its tool as it answers a person with the same roles", async (t) => {
    // A stock suggestion includes the time it was observed.
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const wrong: string[] = [];
    const absent: string[] = [];
    /** What the API names differently for a key (#1453), and its page field. */
    const asPerson = (body: Answer, hand: Answer) => {
      if (body === null) return null;
      const { next_cursor: _, ...rest } = body;
      return JSON.parse(
        JSON.stringify("next_cursor" in hand ? body : rest).replaceAll(
          '"to_plan"',
          '"approved"',
        ),
      );
    };
    const check = async (read: (typeof MCP_READS)[0]) => {
      const { input, url } = callOf(read);
      const company =
        read.name === "get_push_mode" || read.name === "list_push_log";
      const caller = company ? companyKey : key;
      const byHand = await call(company ? ada : person, "GET", url);
      const byKey = await call(caller, "GET", url);
      const byTool = await tool(caller, read.name, input);
      const say = (why: string) =>
        wrong.push(
          `${read.name} ${why}: person ${byHand.status}, key ${byKey.status} ${JSON.stringify(byKey.body).slice(0, 160)}`,
        );
      if (read.name === "list_my_proposals") {
        assert.deepEqual(byHand, {
          status: 403,
          body: { error: "role_refused" },
        });
        assert.deepEqual(byKey, {
          status: 200,
          body: { proposals: [], next: null, next_cursor: null },
        });
        assert.deepEqual(byTool, {
          status: 200,
          isError: false,
          body: byKey.body,
        });
        return;
      }
      if (byHand.status === 404) absent.push(read.name);
      else if (byHand.status !== 200)
        return say("needs a call a person can make");
      if (byKey.status !== byHand.status) return say("refuses the key");
      if (byTool.status !== 200 || byTool.isError !== byKey.status >= 400)
        return say("answers its tool otherwise");
      try {
        assert.deepEqual(byTool.body, byKey.body);
        if (byHand.status === 200) {
          // Check caller-specific fields exactly for both identities.
          const expected = structuredClone(byHand.body);
          if (read.name === "list_people") {
            assert.deepEqual(
              byHand.body.people
                .filter((p: Answer) => p.you)
                .map((p: Answer) => p.id),
              [reader],
            );
            for (const p of expected.people) {
              assert.equal(p.you, p.id === reader);
              p.you = false;
            }
          }
          if (read.name === "get_mail_service") {
            assert.equal(byHand.body.recipient, "rhea.sands@example.test");
            expected.recipient = null;
          }
          assert.deepEqual(asPerson(byKey.body, expected), expected);
        } else assert.equal(byKey.body.error, byHand.body.error);
      } catch (error) {
        say(`differs: ${(error as Error).message.slice(0, 400)}`);
      }
    };
    for (let i = 0; i < MCP_READS.length; i += 4)
      await Promise.all(MCP_READS.slice(i, i + 4).map(check));
    assert.deepEqual(wrong, []);
    assert.deepEqual(absent.sort(), [...NO_RECORD].sort());
  });

  it("refuses the key every purchasing and transfer write, and changes nothing", async () => {
    const mark = async () =>
      (await data.h.pool.query("SELECT count(*) AS n FROM audit_entry")).rows;
    const before = await mark();
    const writes = Object.keys(ROUTE_RULES).filter((route) =>
      /^(POST|PUT|PATCH|DELETE) .*\/(purchase-|part-transfers)/.test(route),
    );
    assert.ok(writes.length > 15);
    for (const route of writes) {
      const [method = "", path = ""] = route.split(" ");
      const url = path.replace(/:(\w+)/g, (_, param: string) =>
        param === "siteId" ? (args.site_id as string) : randomUUID(),
      );
      const refused = await call(key, method, url, {});
      assert.deepEqual(
        [refused.status, refused.body.error],
        [403, "not_yet_for_agents"],
        route,
      );
    }
    assert.deepEqual(await mark(), before);
  });

  it("keeps the new reads for a read-only agent and ends them with its person's access or key (#571)", async () => {
    const { h, site } = data;
    const sites = [{ site_id: site.id, roles: ["Manager"] as Role[] }];
    const sponsor = await h.person("Omar Lind");
    const reads = [
      ["list_purchase_requests", `purchase-requests`, {}],
      ["list_part_transfers", `part-transfers`, {}],
      [
        "get_report_numbers",
        `reports/${args.report_id}/numbers`,
        { report_id: args.report_id },
      ],
    ] as const;
    const answers = async (who: Headers) => {
      const seen = [];
      for (const [name, path, more] of reads) {
        const byKey = await call(who, "GET", `/api/sites/${site.id}/${path}`);
        const byTool = await tool(who, name, { site_id: site.id, ...more });
        if (byKey.status === 200)
          assert.deepEqual([byTool.isError, byTool.body], [false, byKey.body]);
        seen.push(byKey.body.error ?? byKey.status);
        seen.push(byTool.body.error ?? byTool.status);
      }
      return new Set(seen);
    };

    const quiet = await addAgent("Quiet Reader", sites);
    await made(ada, `/api/agents/${quiet.id}/read-only`, { on: true }, "PUT");
    assert.deepEqual(await answers(quiet.headers), new Set([200]));

    const helper = await addAgent("Omar's Helper", sites, sponsor);
    assert.deepEqual(await answers(helper.headers), new Set([200]));
    await made(ada, `/api/people/${sponsor}/end-access`, {});
    assert.deepEqual(
      await answers(helper.headers),
      new Set(["person_access_ended"]),
    );

    const gone = await addAgent("Retired Reader", sites);
    await made(ada, `/api/agents/${gone.id}/keys/${gone.keyId}/revoke`, {});
    assert.deepEqual(await answers(gone.headers), new Set(["key_refused"]));
  });
});
