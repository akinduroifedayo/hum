import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import {
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AddAgentRequest,
  dayIn,
  labelToken,
  newReportChart,
  parseAgentWithKey,
  parseAutomationRules,
  type ReportCombination,
  type Role,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { createAgentsService } from "../src/agents.ts";
import { createAiGateway, createAiService, loadAiConfig } from "../src/ai.ts";
import { createAiAcceptance } from "../src/ai-acceptance.ts";
import { createApp } from "../src/app.ts";
import { createAssetTypesService } from "../src/asset-types.ts";
import { createBacklogService } from "../src/backlog.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { MCP_READS } from "../src/mcp-reads.ts";
import { ROUTE_RULES } from "../src/permissions.ts";
import { createPmDraftsService } from "../src/pm-ai-draft.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createPmIntervalProposalsService } from "../src/pm-interval-proposal.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import { createReportRelationshipsService } from "../src/report-relationships.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { createSimilarFixSummaries } from "../src/similar-fixes-summary.ts";
import { createTimeSheetExports } from "../src/time-sheet-exports.ts";
import { createWeekDrafts } from "../src/week-draft.ts";
import {
  draftedRecords,
  heldPurchases,
  movedStock,
} from "./key-read-records.ts";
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
 * Where a work order's stored status `approved` reads `to_plan` for a key
 * (#1453), written out here rather than taken from the code under test. The
 * rest of an answer must match the person's exactly. `*` is each list item.
 */
const TO_PLAN_AT: Readonly<Record<string, readonly string[]>> = {
  list_work_orders: ["work_orders.*.status"],
  get_work_order: ["work_order.status", "events.*.to_status"],
  list_asset_work_orders: ["work_orders.*.status"],
  get_backlog: ["orders.*.status"],
  get_backlog_change: ["after.orders.*.status"],
  list_work_movement_jobs: ["jobs.*.status"],
  list_work_movement_moves: ["moves.*.status"],
  get_proposal: ["proposal.record.status"],
  list_work_order_proposals: ["proposals.*.record.status"],
  list_reports: ["reports.*.definition.combined.0.report.filters.0.is.0"],
  get_report: ["definition.combined.0.report.filters.0.is.0"],
  get_report_numbers: ["results.0.figures.groups.*.key"],
};

/** What is about the caller or the moment of the call, so two callers differ. */
const PER_CALL: Readonly<Record<string, readonly string[]>> = {
  get_backlog: ["as_of"],
  get_work_movement: [
    "as_of",
    "dates.as_of",
    "dates.current.end",
    "dates.previous.end",
    "now.as_of",
  ],
  list_work_movement_jobs: ["as_of", "dates.as_of", "dates.current.end"],
  list_work_movement_moves: ["as_of", "dates.as_of", "dates.current.end"],
  get_performance: ["as_of"],
  get_performance_measure: ["as_of"],
  get_pm_coverage: ["as_of.at"],
  list_repeat_breakdowns: ["as_of"],
  get_stock_target_suggestion: ["observed_at"],
  get_report_numbers: ["combined.*.as_of"],
  get_agent: ["keys.*.last_used_at"],
  list_people: ["people.*.you"],
  list_automation_rules: ["choices"],
  get_mail_service: ["recipient"],
  get_proposal: ["proposal.may_decide"],
  list_work_order_proposals: ["proposals.*.may_decide"],
};

const combination: Omit<ReportCombination, "id"> = {
  title: null,
  chart: "table",
  dates: { kind: "days", days: 7 },
  report: {
    activity: "all",
    filters: [],
    group: null,
    measures: [{ kind: "count", record: "work_order" }],
  },
  credit: null,
};

const OWN_PROPOSALS = "/api/agent-proposals/mine";

/** Reads for company Admins, which a site's roles don't open. */
const COMPANY_READS = new Set(["get_push_mode", "list_push_log"]);

/** The optional arguments a read needs here, beside its required ones. */
const ALSO_ASKED: Readonly<Record<string, readonly string[]>> = {
  get_part_costs: ["asset_id"],
  // Without a filter a person's page is shorter than a key's.
  list_audit_entries: ["record"],
};

const ESTIMATE = 1250.5;
const SUMMARY = "The same remedy was recorded on 2 of 2 work orders.";

/** Replaces the values at one path; answers what they were. */
function changeAt(
  value: Answer,
  [step = "", ...rest]: string[],
  change: (was: unknown) => unknown,
): unknown[] {
  if (value === null || typeof value !== "object") return [];
  const steps = step === "*" ? Object.keys(value) : [step];
  return steps.flatMap((at) => {
    if (rest.length > 0) return changeAt(value[at], rest, change);
    const was = value[at];
    value[at] = change(was);
    return [was];
  });
}

/** An answer without what differs between any two calls. */
function lasting(tool: string, answer: Answer): Answer {
  const copy = structuredClone(answer);
  for (const path of PER_CALL[tool] ?? [])
    assert.ok(
      changeAt(copy, path.split("."), () => "differs by call").length > 0,
      `${tool} has nothing at ${path}`,
    );
  return copy;
}

/** An answer without its page mark, once that says nothing was left off. */
function wholeAnswer(answer: Answer): Answer {
  if (answer === null) return null;
  const { next_cursor, ...rest } = answer;
  assert.equal(next_cursor ?? null, null);
  return rest;
}

/** What a key doesn't read: approvals and their decisions are people's (#1481, #1488). */
const NOT_FOR_KEYS: Record<string, (answer: Answer) => void> = {
  get_work_order: (answer) => {
    delete answer.work_order.approval;
    delete answer.approval_asks_on;
  },
  list_work_orders: withoutApprovals,
  list_asset_work_orders: withoutApprovals,
  get_proposal: (answer) => delete answer.effective_grant_count,
  list_approval_rules: (answer) => delete answer.waiting,
  get_notification_defaults: (answer) => {
    answer.events = answer.events?.filter(
      (event: Answer) => !event.kind.startsWith("approval_"),
    );
  },
};
function withoutApprovals(answer: Answer) {
  for (const order of answer.work_orders) delete order.approval;
}

/** A person's answer as a key with the same roles must read it. */
function asKeyReads(tool: string, answer: Answer): Answer {
  const expected = structuredClone(answer);
  for (const path of TO_PLAN_AT[tool] ?? [])
    changeAt(expected, path.split("."), (status) =>
      status === "approved" ? "to_plan" : status,
    );
  NOT_FOR_KEYS[tool]?.(expected);
  return expected;
}

describe("every read a key is offered is open to it (#1467)", () => {
  let data: Awaited<ReturnType<typeof purchasePhoneData>>;
  let app: ReturnType<typeof createApp>;
  let person: Headers;
  let key: Headers;
  let companyKey: Headers;
  let technician: { person: Headers; key: Headers };
  let planner: { person: Headers; key: Headers };
  let reader: string;
  let agentId: string;
  let author: Headers;
  let combined: ReportCombination[];
  let summariesAsked = 0;
  let ada: Headers;
  /** A work order whose own words are the two status names. */
  let literal: { id: string };
  let args: Record<string, string>;
  /** Values that replace `args` for one tool, by tool name. */
  let argsByTool: Record<string, Record<string, string>>;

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
    const json = /^[{[]/.test(text) ? text : text.match(/^data: (.+)$/m)?.[1];
    return { status: res.status, body: JSON.parse(json ?? "null") };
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

  async function uploadOnePart(who: Headers, file: string, bytes: Buffer) {
    const res = await app.request(`http://hum.test${file}/parts/0`, {
      method: "PUT",
      headers: {
        ...callHeaders(who),
        "x-hum-part-sha256": createHash("sha256").update(bytes).digest("hex"),
      },
      body: bytes,
    });
    assert.equal(res.status, 200, await res.text());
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
    companyRole: Role | null = null,
    kind: AddAgentRequest["kind"] = "agent",
  ) {
    const added = parseAgentWithKey(
      await made(ada, "/api/agents", {
        kind,
        name,
        acts_for_id: actsFor,
        sites,
        company_role: companyRole,
      }),
    );
    return {
      id: added.agent.id,
      keyId: added.key.id,
      headers: { authorization: `Bearer ${added.key.key}` },
    };
  }

  async function pairOf(
    name: string,
    role: Role,
    kind: AddAgentRequest["kind"],
  ) {
    const { h, site } = data;
    const someone = await h.person(name);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: someone,
        roles: [role],
      }),
    );
    const sites = [{ site_id: site.id, roles: [role] }];
    return {
      person: h.bearer((await h.signIn(someone)).token),
      key: (await addAgent(`${role} Reader`, sites, null, null, kind)).headers,
    };
  }

  /** One read as an MCP call's arguments and as the API address it stands for. */
  function toolInputAndUrl({
    name,
    path,
    id,
    required = [],
  }: (typeof MCP_READS)[0]) {
    const input: Record<string, string> = {};
    const value = (arg: string) => {
      const known = argsByTool[name]?.[arg] ?? args[arg];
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
    const query = new URLSearchParams();
    for (const arg of [...required, ...(ALSO_ASKED[name] ?? [])])
      query.set(name === "list_people" ? "site" : arg, value(arg));
    return { input, url: query.size ? `${route}?${query}` : route };
  }

  before(async () => {
    data = await purchasePhoneData();
    const { h, site, fixture } = data;
    const pool = h.appPool;
    const purchasing = createPurchasingService({
      pool,
      policy: signedInPurchasing,
    });
    const svc = services(
      pool,
      undefined,
      undefined,
      Date.now,
      undefined,
      purchasing,
    );
    const config = loadAiConfig({});
    const gateway = createAiGateway({ pool, config });
    const noFetch = async () => {
      throw new Error("no AI provider here");
    };
    app = createApp({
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
          // A draft is read only where AI is on.
          gateway: { ready: async () => true, send: gateway.send },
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
        similarFixSummaries: createSimilarFixSummaries({
          pool,
          gateway: {
            ready: async () => true,
            send: async () => {
              summariesAsked += 1;
              return {
                sent: true,
                status: 200,
                body: { show: ["same_remedy"] },
              };
            },
          },
          similarFixes: svc.workOrders.similarFixes,
          technicalDocuments: svc.documents.technicalFor,
          pagesOf: async () => ({ problem: "no_text" }),
        }),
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
    agentId = agent.id;
    companyKey = (await addAgent("Company Reader", [], null, "Admin")).headers;
    const colleague = await h.person("Noor Vale");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: colleague,
        roles: STAFF,
      }),
    );
    technician = await pairOf("Tess Marsh", "Technician", "integration");
    planner = await pairOf("Pia Holt", "Planner", "agent");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: data.other.id,
        person_id: colleague,
        roles: ["Viewer"],
      }),
    );
    author = h.bearer((await h.signIn(colleague)).token);

    const root = `/api/sites/${site.id}`;
    const today = dayIn("UTC", new Date());
    const types = createAssetTypesService({ pool });
    const named = await types.create(h.admin, site.id, {
      name: "approved",
      drawing: null,
    });
    assert.ok("type" in named, JSON.stringify(named));
    const fielded = await types.change(h.admin, site.id, named.type.id, {
      version: named.type.version,
      command: {
        kind: "add-field",
        field: { name: "Finish", kind: "text", required: false },
      },
    });
    assert.ok("type" in fielded, JSON.stringify(fielded));
    const { type } = fielded;
    const finish = type.fields[0]?.id;
    assert.ok(finish);
    const records = await withActor(h.pool, h.admin, async (tx) => {
      const location = await createRecord(tx, "location", {
        site_id: site.id,
        name: "approved",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site.id,
        name: "approved",
        location_id: location.id,
        asset_type_id: type.id,
        field_values: JSON.stringify({ [finish]: "approved" }),
      });
      const offer = await tx.client.query<{ vendor_id: string }>(
        "SELECT vendor_id FROM part_vendor WHERE id = $1",
        [fixture.first.id],
      );
      return { location, asset, vendor: offer.rows[0]?.vendor_id };
    });
    literal = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "work_order", {
        site_id: site.id,
        asset_id: records.asset.id,
        title: "approved",
        description: "to_plan",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: "2028-02-28T12:00:00Z",
        finish_by: "2028-03-06T12:00:00Z",
        estimated_cost: ESTIMATE,
      }),
    );
    const finishOne = () =>
      withActor(h.pool, h.admin, async (tx) => {
        const finished = await createRecord(tx, "work_order", {
          site_id: site.id,
          asset_id: records.asset.id,
          title: "approved",
          work_type: "corrective",
          urgency: "normal",
          priority: 3,
          target_from: "2028-02-28T12:00:00Z",
          finish_by: "2028-03-06T12:00:00Z",
        });
        // Straight to closed, past the rules on moving status.
        await tx.client.query("SET LOCAL session_replication_role = replica");
        await tx.client.query(
          "UPDATE work_order SET status = 'closed' WHERE id = $1",
          [finished.id],
        );
        await tx.client.query(
          "INSERT INTO work_order_closeout (id, site_id, cause, remedy) VALUES ($1, $2, $3, $4)",
          [
            finished.id,
            site.id,
            JSON.stringify({ key: "other", text: "Worn belt" }),
            JSON.stringify({ key: "other", text: "Belt replaced" }),
          ],
        );
      });
    await finishOne();
    await finishOne();
    for (const body of ["approved", "to_plan"])
      await made(person, "/api/comments", {
        id: randomUUID(),
        table: "work_order",
        record: literal.id,
        body,
        mentions: [],
        photos: [],
      });
    const bytes = Buffer.from("%PDF-1.7 press guide");
    const document = await made(person, "/api/documents", {
      owner: { kind: "asset", id: records.asset.id },
      title: "Press guide",
      file: {
        version_id: randomUUID(),
        file_name: "press-guide.pdf",
        mime_type: "application/pdf",
        byte_size: bytes.length,
        part_size: 64 * 1024,
        part_count: 1,
        digest: mediaDigest([sha256(bytes)]),
      },
    });
    await uploadOnePart(
      person,
      `/api/document-versions/${document.version_id}`,
      bytes,
    );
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
    const request = randomUUID();
    await made(person, "/api/requester/requests", {
      id: request,
      label: labelToken({ kind: "asset", id: records.asset.id }),
      description: "Press leaks at the seal",
      photos: [],
    });
    combined = [
      {
        ...combination,
        id: randomUUID(),
        title: "approved",
        report: {
          activity: "all",
          filters: [
            { field: "work_order.status", is: ["approved"] },
            { field: finish, is: ["approved"] },
          ],
          group: "asset.type",
          measures: [
            { kind: "count", record: "work_order" },
            { kind: "parts_cost" },
          ],
        },
        credit: "lead",
      },
      {
        ...combination,
        id: randomUUID(),
        report: { ...combination.report, group: "work_order.status" },
      },
      {
        ...combination,
        id: randomUUID(),
        report: { ...combination.report, activity: "without_work_orders" },
      },
      {
        ...combination,
        id: randomUUID(),
        report: {
          ...combination.report,
          filters: [{ field: "removed", is: ["approved"] }],
        },
      },
    ];
    const report = randomUUID();
    await made(
      author,
      `${root}/reports/${report}`,
      {
        revision: 0,
        name: "Press backlog",
        definition: {
          charts: [
            {
              ...newReportChart(randomUUID(), "backlog_count"),
              group: "status",
            },
            {
              ...newReportChart(randomUUID(), "backlog_count"),
              group: "location",
            },
          ],
          combined,
        },
      },
      "PUT",
    );
    await made(
      author,
      `${root}/reports/${report}/audiences`,
      { audience: { kind: "site" }, access: "viewer" },
      "PUT",
    );

    const rule = {
      name: "approved",
      work_type: "corrective",
      cost_over: ESTIMATE,
      location_id: null,
      asset_id: records.asset.id,
      approver_person_id: null,
      approver_role: "Manager",
      backup_person_id: colleague,
      forbid_own_request: true,
    };
    for (const name of [rule.name, "to_plan"])
      await made(ada, `${root}/approval-rules`, { ...rule, name });
    await made(ada, `${root}/approval-rules`, { on: true }, "PATCH");
    const ruleIds = { to_plan: randomUUID(), approved: randomUUID() };
    for (const [name, id] of Object.entries(ruleIds))
      await made(ada, `${root}/automation-rules`, {
        id,
        name,
        event: "work_order_created",
        conditions: [{ kind: "asset", value: records.asset.id }],
        actions: [
          {
            kind: "notify",
            people: [colleague],
            roles: ["Manager"],
            crews: [],
          },
        ],
      });
    const ran = await withActor(data.h.pool, data.h.admin, async (tx) => {
      await setAuditContext(tx, {
        source: {
          kind: "automation_rule",
          id: ruleIds.approved,
          name: "approved",
          by: {
            personId: data.h.admin,
            role: { role: "Admin", company: false },
          },
        },
      });
      return createRecord(tx, "automation_rule_run", {
        site_id: site.id,
        rule_id: ruleIds.approved,
        rule_version: 1,
        event_id: randomUUID(),
        event: "work_order_created",
        record_table: "work_order",
        record_id: literal.id,
        did: JSON.stringify([
          { kind: "notify" },
          { kind: "suggest_purchase", part_id: fixture.part.id, units: 4 },
        ]),
      });
    });

    const { single, combined: many } = await heldPurchases(data);
    const makeAs =
      (who: Headers) =>
      (path: string, body: unknown, method = "POST") =>
        made(who, path, body, method);
    const stock = await movedStock(data, makeAs(author), {
      asset: records.asset.id,
      repair: literal.id,
    });
    const recording = Buffer.from("press recording");
    const drafted = await draftedRecords(
      data,
      colleague,
      makeAs(ada),
      svc.pms,
      {
        asset: records.asset.id,
        work_order: literal.id,
        recording,
      },
    );
    await uploadOnePart(author, `/api/media/${drafted.media_id}`, recording);
    const proposed = await tool(key, "propose_work_order_changes", {
      call_id: randomUUID(),
      work_order_id: literal.id,
      title: "to_plan",
      reason: "approved",
    });
    assert.equal(proposed.isError, false, JSON.stringify(proposed));

    args = {
      site_id: site.id,
      token: labelToken({ kind: "asset", id: records.asset.id }),
      work_order_id: fixture.job.id,
      order_id: fixture.job.id,
      asset_id: records.asset.id,
      asset_type_id: type.id,
      location_id: records.location.id,
      request_id: request,
      meter_id: meter.meter.id,
      pm_id: pm.pm.id,
      number: "1",
      route_id: route.pm.id,
      from: today,
      to: today,
      until: today,
      measure: "backlog",
      report_id: report,
      rule_id: ruleIds.approved,
      suggestion_id: ran.id,
      person_id: colleague,
      agent_id: agent.id,
      week_start: "2026-12-21",
      part_id: fixture.part.id,
      storeroom_id: fixture.room.id,
      document_id: document.document_id,
      version_id: document.version_id,
      bin_id: fixture.placement.id,
      vendor_id: records.vendor as string,
      proposal_id: proposed.body.proposal?.id ?? proposed.body.id,
      ...stock,
      ...drafted,
      record: literal.id,
    };
    const instant = (days: number) =>
      new Date(Date.now() + days * 86_400_000).toISOString();
    argsByTool = {
      get_backlog_change: { from: instant(-2), to: instant(0) },
      get_part_usage: { from: instant(-7), until: instant(0) },
      get_work_order: { work_order_id: literal.id },
      get_serial_repair: { work_order_id: literal.id },
      get_similar_fixes: { work_order_id: literal.id },
      get_similar_fixes_summary: { work_order_id: literal.id },
      list_serial_spares: { part_id: stock.spare_part_id },
      get_purchase_request: single,
      get_purchase_order: single,
      get_allocated_order: many,
      get_held_amendment: single,
      get_allocated_held_amendment: many,
      list_work_order_proposals: { work_order_id: literal.id },
    };
    await made(
      person,
      `/api/work-orders/${literal.id}/similar-fixes/summary`,
      {},
    );
  });
  after(() => data?.h.close());

  /**
   * Makes each read as a person, as a key with the same roles and as its MCP
   * tool. Answers what differs, and the status the person got from each read.
   */
  async function compareReads(
    pairFor: (tool: string) => { person: Headers; key: Headers },
    reads = MCP_READS.filter((read) => read.path !== OWN_PROPOSALS),
  ) {
    const wrong: string[] = [];
    const statuses = new Map<string, number>();
    const compare = async (read: (typeof MCP_READS)[0]) => {
      const { name } = read;
      const { input, url } = toolInputAndUrl(read);
      const pair = pairFor(name);
      const byHand = await call(pair.person, "GET", url);
      const byKey = await call(pair.key, "GET", url);
      const byTool = await tool(pair.key, name, input);
      statuses.set(name, byHand.status);
      try {
        assert.equal(byKey.status, byHand.status);
        assert.deepEqual(
          [byTool.status, byTool.isError],
          [200, byKey.status !== 200],
        );
        if (byHand.status !== 200) {
          assert.equal(byKey.body.error, byHand.body.error);
          assert.deepEqual(byTool.body, byKey.body);
          return;
        }
        const keyAnswer = lasting(name, byKey.body);
        assert.deepEqual(lasting(name, byTool.body), keyAnswer);
        assert.deepEqual(
          wholeAnswer(keyAnswer),
          asKeyReads(name, wholeAnswer(lasting(name, byHand.body))),
        );
      } catch (error) {
        wrong.push(
          `${name}: person ${byHand.status}, key ${byKey.status}: ${(error as Error).message.slice(0, 600)}`,
        );
      }
    };
    for (let i = 0; i < reads.length; i += 4)
      await Promise.all(reads.slice(i, i + 4).map(compare));
    const got = (status: number) =>
      [...statuses].flatMap(([name, was]) => (was === status ? [name] : []));
    return { wrong, got };
  }

  it("answers the key and its tool as it answers a person with every role", async () => {
    const { wrong, got } = await compareReads((name) =>
      COMPANY_READS.has(name)
        ? { person: ada, key: companyKey }
        : { person, key },
    );
    assert.deepEqual(wrong, []);
    assert.equal(got(200).length, MCP_READS.length - 1);
  });

  it("holds back from a Technician integration's key what it holds back from a Technician", async () => {
    const { wrong, got } = await compareReads(() => technician);
    assert.deepEqual(wrong, []);
    assert.ok(got(200).includes("list_assets"));
    assert.ok(got(403).includes("get_mail_service"));
  });

  it("meets a To plan work order at each place a key's answer renames one", async () => {
    for (const [name, paths] of Object.entries(TO_PLAN_AT)) {
      const read = MCP_READS.find((tool) => tool.name === name);
      assert.ok(read, name);
      const { body } = await call(person, "GET", toolInputAndUrl(read).url);
      for (const path of paths)
        assert.ok(
          changeAt(body, path.split("."), (was) => was).includes("approved"),
          `${name} ${path}`,
        );
    }
  });

  it("gives an agent its own proposals, which a person has none of", async () => {
    assert.equal((await call(person, "GET", OWN_PROPOSALS)).status, 403);
    const { status, body } = await call(key, "GET", OWN_PROPOSALS);
    assert.deepEqual(
      [status, body.proposals.map((mine: Answer) => mine.id)],
      [200, [args.proposal_id]],
    );
    const url = `/api/agent-proposals/${args.proposal_id}`;
    const detail = await call(key, "GET", url);
    assert.equal(detail.body.proposal.may_decide, false);
    assert.equal(Object.hasOwn(detail.body, "effective_grant_count"), false);
  });

  it("answers not found to a key, its tool and a person alike for an id no record has", async () => {
    const given = { args, argsByTool };
    const none = Object.fromEntries(
      [args, ...Object.values(argsByTool)]
        .flatMap(Object.keys)
        .filter((arg) => arg.endsWith("_id") && arg !== "site_id")
        .map((arg) => [arg, randomUUID()]),
    );
    args = { ...args, ...none };
    argsByTool = { get_part_usage: argsByTool.get_part_usage ?? {} };
    try {
      const byId = MCP_READS.filter((read) =>
        /:(?!siteId)\w*[iI]d\b/.test(read.path),
      );
      const { wrong, got } = await compareReads(() => ({ person, key }), byId);
      assert.deepEqual(wrong, []);
      // A bin nobody has holds no serial numbers, which is an answer.
      assert.deepEqual(got(200), ["list_available_serials"]);
      assert.equal(got(404).length, byId.length - 1);
    } finally {
      ({ args, argsByTool } = given);
    }
  });

  it("gives a key a stored estimate and leaves words that look like a status alone", async () => {
    const url = `/api/work-orders/${literal.id}`;
    const byHand = (await call(person, "GET", url)).body.work_order;
    const byKey = (await call(key, "GET", url)).body.work_order;
    const words = (order: Answer) => [
      order.title,
      order.description,
      order.status,
      order.estimated_cost,
    ];
    assert.deepEqual(words(byHand), [
      "approved",
      "to_plan",
      "approved",
      ESTIMATE,
    ]);
    assert.deepEqual(words(byKey), [
      "approved",
      "to_plan",
      "to_plan",
      ESTIMATE,
    ]);
    const suggestion = await call(
      key,
      "GET",
      `${url}/estimated-cost-suggestion`,
    );
    assert.deepEqual(
      [suggestion.status, suggestion.body.error],
      [403, "person_only"],
    );
    const sources = await call(key, "GET", `${url}/part-shortage-fills`);
    assert.deepEqual(
      [sources.status, sources.body.error],
      [403, "person_only"],
    );
    const fits = await call(
      key,
      "GET",
      `/api/sites/${data.site.id}/weeks/2027-01-04/ready-alternatives`,
    );
    assert.deepEqual([fits.status, fits.body.error], [403, "person_only"]);
  });

  it("shows a key a site's approval rules in order, and what an Admin picks from only to an Admin", async () => {
    const url = `/api/sites/${data.site.id}/approval-rules`;
    const input = { site_id: data.site.id };
    for (const [who, admin] of [
      [key, true],
      [technician.key, false],
    ] as const) {
      const { status, isError, body } = await tool(
        who,
        "list_approval_rules",
        input,
      );
      assert.deepEqual([status, isError, body.on], [200, false, true]);
      assert.deepEqual(
        body.rules.map((rule: Answer) => [
          rule.name,
          rule.cost_over,
          rule.place.name,
          rule.approver.role,
        ]),
        [
          ["approved", ESTIMATE, "approved", "Manager"],
          ["to_plan", ESTIMATE, "approved", "Manager"],
        ],
      );
      assert.equal("choices" in body, admin);
      const change = await call(who, "PATCH", url, { on: false });
      assert.equal(change.status, 403);
    }
    const elsewhere = await tool(technician.key, "list_approval_rules", {
      site_id: data.other.id,
    });
    assert.deepEqual(
      [elsewhere.isError, elsewhere.body.error],
      [true, "not_found"],
    );
  });

  it("shows a key a site's automation rules in order where its agent may build them, and takes no change from it", async () => {
    const url = `/api/sites/${data.site.id}/automation-rules`;
    const input = { site_id: data.site.id };
    const byHand = await call(planner.person, "GET", url);
    const { rules, choices } = parseAutomationRules(byHand.body);
    assert.ok(choices);
    const [first] = rules;
    assert.ok(first);
    assert.deepEqual(Object.keys(byHand.body.rules[0]).sort(), [
      "actions",
      "author",
      "conditions",
      "event",
      "id",
      "name",
      "needs_preview",
      "refs",
      "runs",
      "state",
      "version",
    ]);
    const { name, event, conditions, actions, version } = first;
    const rule = { name, event, conditions, actions };
    const ids = rules.map((each) => each.id);
    assert.deepEqual(
      rules.map((each) => [
        each.name,
        each.refs.find((ref) => ref.kind === "asset")?.name,
      ]),
      [
        ["to_plan", "approved"],
        ["approved", "approved"],
      ],
    );
    for (const who of [key, planner.key]) {
      const read = await tool(who, "list_automation_rules", input);
      assert.deepEqual(
        [read.status, read.isError, read.body],
        [200, false, { rules: byHand.body.rules, next_cursor: null }],
      );
      for (const [method, path, body] of [
        ["POST", "", { id: randomUUID(), ...rule }],
        ["POST", "/preview", rule],
        ["PUT", "/order", { from: ids, to: [...ids].reverse() }],
        ["PUT", `/${first.id}`, { version, ...rule, name: "Taken over" }],
        ["POST", `/${first.id}/pause`, { version }],
        ["POST", `/${first.id}/switch-on`, { version }],
        ["DELETE", `/${first.id}?version=${version}`, undefined],
      ] as const) {
        const { status, body: answer } = await call(
          who,
          method,
          url + path,
          body,
        );
        assert.deepEqual(
          [status, answer.error],
          [403, "not_yet_for_agents"],
          `${method} ${path}`,
        );
      }
    }
    assert.deepEqual(
      (await call(planner.person, "GET", url)).body,
      byHand.body,
    );
    const ran = { ...input, rule_id: args.rule_id };
    const { body: did } = await tool(
      planner.key,
      "list_automation_rule_runs",
      ran,
    );
    assert.deepEqual(
      did.runs.map((run: Answer) => [run.record_id, run.name, run.did]),
      [[literal.id, "approved", "Notice raised, Purchase request suggested"]],
    );
    for (const [who, site, error] of [
      [technician.key, data.site.id, "role_refused"],
      [planner.key, data.other.id, "not_found"],
    ] as const)
      for (const name of [
        "list_automation_rules",
        "list_automation_rule_runs",
      ]) {
        const read = await tool(who, name, {
          site_id: site,
          ...(name === "list_automation_rules"
            ? {}
            : { rule_id: args.rule_id }),
        });
        assert.deepEqual([read.isError, read.body.error], [true, error], name);
      }
  });

  it("shows a key the similar past fixes on a work order, over MCP too", async () => {
    const url = `/api/work-orders/${literal.id}/similar-fixes`;
    const byKey = await call(key, "GET", url);
    const byTool = await tool(key, "get_similar_fixes", {
      work_order_id: literal.id,
    });
    assert.deepEqual(
      byKey.body.fixes.map((fix: Answer) => fix.problem),
      ["approved", "approved"],
    );
    assert.deepEqual(byTool.body, byKey.body);
  });

  it("shows a key the AI's lines over them, which only a person has the AI write", async () => {
    const url = `/api/work-orders/${literal.id}/similar-fixes`;
    const readBy = async (who: Headers) => {
      const byKey = await call(who, "GET", `${url}/summary`);
      const byTool = await tool(who, "get_similar_fixes_summary", {
        work_order_id: literal.id,
      });
      const head = await call(who, "HEAD", `${url}/summary`);
      assert.deepEqual(
        [byKey.status, byTool.status, byTool.isError, head.status, head.body],
        [200, 200, false, 200, null],
      );
      assert.deepEqual(byTool.body, byKey.body);
      return byKey.body;
    };
    const { fixes } = (await call(key, "GET", url)).body;
    const { summary } = await readBy(key);
    assert.deepEqual([summary.text, summary.fixes], [SUMMARY, fixes]);

    // A changed list has no lines until a person asks for them.
    await withActor(data.h.pool, data.h.admin, async (tx) => {
      // Past the lock on a closed work order.
      await tx.client.query("SET LOCAL session_replication_role = replica");
      await tx.client.query(
        "UPDATE work_order_closeout SET cause = $1 WHERE id = $2",
        [JSON.stringify({ key: "other", text: "Belt split" }), fixes[0].id],
      );
    });
    const asked = summariesAsked;
    for (const who of [key, technician.key, planner.key]) {
      assert.deepEqual(await readBy(who), {
        ai_on: true,
        ready: true,
        summary: null,
      });
      const post = await call(who, "POST", `${url}/summary`, {});
      assert.deepEqual(
        [post.status, post.body.error],
        [403, "not_yet_for_agents"],
      );
    }
    assert.equal(summariesAsked, asked);

    const written = await call(technician.person, "POST", `${url}/summary`, {});
    assert.deepEqual(
      [written.status, written.body.summary.text, summariesAsked],
      [200, SUMMARY, asked + 1],
    );
    for (const who of [key, technician.key, planner.key])
      assert.deepEqual(await readBy(who), written.body);
    assert.equal(summariesAsked, asked + 1);
    assert.deepEqual(Object.keys(written.body.summary), [
      "text",
      "written_at",
      "fixes",
    ]);

    // Its sources are another answer, had only by asking for it (#1695).
    const cited = `${url}/summary?sources=1`;
    const citedBy = async (who: Headers) => {
      const byKey = await call(who, "GET", cited);
      const byTool = await tool(who, "get_similar_fixes_summary", {
        work_order_id: literal.id,
        sources: "1",
      });
      assert.deepEqual(byTool.body, byKey.body);
      return byKey.body;
    };
    assert.equal((await citedBy(key)).summary, null);
    const withSources = await call(technician.person, "POST", cited, {});
    assert.equal(summariesAsked, asked + 2);
    const both = fixes.map((fix: Answer) => fix.id);
    assert.deepEqual(withSources.body.summary.counted, both);
    for (const who of [key, technician.key, planner.key]) {
      assert.deepEqual(await citedBy(who), withSources.body);
      assert.deepEqual(await readBy(who), written.body);
    }
  });

  it("gives a key each combined record its reader sees on the report page", async () => {
    const root = `/api/sites/${args.site_id}`;
    const url = `${root}/reports/${args.report_id}/numbers`;
    for (const pair of [{ person, key }, planner, technician]) {
      const shown = [];
      for (const each of combined) {
        const page = await call(
          pair.person,
          "POST",
          `${root}/report-combinations`,
          each,
        );
        const { as_of: _, ...answer } = page.body;
        shown.push({ id: each.id, ...answer });
      }
      const [waiting, byStatus, , removed] = shown;
      assert.equal(waiting?.figures.totals[0].value, 2);
      assert.deepEqual(
        waiting?.figures.groups.map((group: Answer) => group.label),
        ["approved"],
      );
      assert.ok(
        byStatus?.figures.groups.some(
          (group: Answer) => group.label === "To plan",
        ),
      );
      assert.equal(removed?.problem, "unknown_field");

      for (const who of [pair.person, pair.key]) {
        const { status, body } = await call(who, "GET", url);
        assert.equal(status, 200);
        assert.deepEqual(
          body.combined.map(({ as_of: _, ...answer }: Answer) => answer),
          shown,
        );
      }
      const byTool = await tool(pair.key, "get_report_numbers", {
        site_id: args.site_id,
        report_id: args.report_id,
      });
      assert.deepEqual(
        byTool.body.combined.map(({ as_of: _, ...answer }: Answer) => answer),
        shown,
      );
    }
  });

  it("changes a To plan filter for a key, never the same word in another field", async () => {
    const url = `/api/sites/${args.site_id}/reports/${args.report_id}`;
    const filters = async (who: Headers) => {
      const { definition } = (await call(who, "GET", url)).body;
      const [first] = definition.combined;
      return [first.title, ...first.report.filters.map((on: Answer) => on.is)];
    };
    assert.deepEqual(await filters(person), [
      "approved",
      ["approved"],
      ["approved"],
    ]);
    assert.deepEqual(await filters(key), [
      "approved",
      ["to_plan"],
      ["approved"],
    ]);

    const { results } = (await call(key, "GET", `${url}/numbers`)).body;
    const groups = results.map(({ figures }: Answer) =>
      figures.groups.map(({ key: id, label }: Answer) => [id, label]),
    );
    assert.ok(
      groups[0].some(([id]: string[]) => id === "to_plan"),
      "the status group",
    );
    assert.ok(
      groups[1].some(
        ([id, label]: string[]) =>
          id === args.location_id && label === "approved",
      ),
      "the group of the location named approved",
    );
  });

  it("keeps a report shared with one role, or closed to one agent, from every other key", async () => {
    const { h, site } = data;
    const root = `/api/sites/${site.id}/reports`;
    const id = randomUUID();
    await made(
      author,
      `${root}/${id}`,
      {
        revision: 0,
        name: "Planner figures",
        definition: {
          charts: [newReportChart(randomUUID(), "backlog_count")],
          combined,
        },
      },
      "PUT",
    );
    await made(
      author,
      `${root}/${id}/audiences`,
      { audience: { kind: "role", role: "Planner" }, access: "viewer" },
      "PUT",
    );
    const statuses = async (who: Headers) =>
      Promise.all(
        ["", "/numbers"].map(
          async (part) =>
            (await call(who, "GET", `${root}/${id}${part}`)).status,
        ),
      );
    assert.deepEqual(await statuses(planner.person), [200, 200]);
    assert.deepEqual(await statuses(planner.key), [200, 200]);
    assert.deepEqual(await statuses(technician.person), [404, 404]);
    assert.deepEqual(await statuses(technician.key), [404, 404]);

    const block = (person_id: string) =>
      withActor(h.pool, args.person_id as string, (tx) =>
        createRecord(tx, "report_block", {
          site_id: site.id,
          report_id: id,
          person_id,
        }),
      );
    await block(reader);
    assert.deepEqual(await statuses(person), [404, 404]);
    assert.deepEqual(await statuses(key), [200, 200]);
    await block(agentId);
    assert.deepEqual(await statuses(key), [404, 404]);
    assert.deepEqual(await statuses(planner.key), [200, 200]);
  });

  /** Publishes a report and shares it, answering its address. */
  async function sharedReport(
    definition: unknown,
    audience: { kind: "site" } | { kind: "role"; role: Role },
  ) {
    const id = randomUUID();
    const url = `/api/sites/${data.site.id}/reports/${id}`;
    const share = (access: "viewer" | null) =>
      made(author, `${url}/audiences`, { audience, access }, "PUT");
    await made(
      author,
      url,
      { revision: 0, name: `Press ${id}`, definition },
      "PUT",
    );
    await share("viewer");
    return { id, url, share };
  }

  const backlogOf = (id: string, assignee: string) => {
    const chart = newReportChart(id, "backlog_count");
    return { ...chart, filters: { ...chart.filters, assignee } };
  };
  const countOf = (figures: Answer) => figures.totals[0].value;

  it("keeps a report's other cards when one chart's filter names someone no longer at the site", async () => {
    const { h, site } = data;
    const manager = await h.person("Mara Quill", "Manager");
    const [open, stale] = [randomUUID(), randomUUID()];
    const count = { ...combination, id: randomUUID() };
    const removed = {
      ...count,
      id: randomUUID(),
      report: { ...count.report, filters: [{ field: "removed", is: ["x"] }] },
    };
    const definition = {
      charts: [
        newReportChart(open, "backlog_count"),
        backlogOf(stale, manager),
      ],
      combined: [count, removed],
    };
    const { id, url } = await sharedReport(definition, {
      kind: "role",
      role: "Planner",
    });
    const pairs = [{ person, key }, planner];
    const numbers = async (pair: typeof planner) => {
      const input = { site_id: site.id, report_id: id };
      const byTool = await tool(pair.key, "get_report_numbers", input);
      return [
        await call(pair.person, "GET", `${url}/numbers`),
        await call(pair.key, "GET", `${url}/numbers`),
        { status: byTool.isError ? 404 : 200, body: byTool.body },
      ];
    };
    const before = await call(planner.person, "GET", `${url}/numbers`);
    assert.equal(before.body.results[1].figures.total.value, 0);
    const reference = JSON.parse(
      readFileSync(
        new URL("../data/api/openapi.json", import.meta.url),
        "utf8",
      ),
    );
    const example =
      reference.paths["/api/sites/{siteId}/reports/{id}/numbers"].get
        .responses[200].content["application/json"].example;

    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "person", manager, { company_role: null }),
    );

    const run = await call(
      planner.person,
      "POST",
      `/api/sites/${site.id}/report-runs`,
      {
        id: randomUUID(),
        source: { kind: "report", report_id: id, view_id: null },
      },
    );
    assert.deepEqual([run.status, run.body.error], [409, "record_not_here"]);
    for (const pair of pairs) {
      const card = await call(
        pair.person,
        "POST",
        `/api/sites/${site.id}/report-combinations`,
        count,
      );
      assert.ok(countOf(card.body.figures) > 0);
      for (const { status, body } of await numbers(pair)) {
        assert.equal(status, 200, JSON.stringify(body));
        assert.equal(
          body.results[0].figures.calculation,
          example.results[0].figures.calculation,
        );
        assert.deepEqual(body.results, [
          before.body.results[0],
          {
            id: stale,
            measure: "backlog_count",
            error: "record_not_here",
            message: example.results[1].message,
          },
        ]);
        assert.deepEqual(
          body.combined.map((each: Answer) => each.id),
          [count.id, removed.id],
        );
        assert.deepEqual(body.combined[0].figures, card.body.figures);
        assert.equal(body.combined[1].problem, "unknown_field");
      }
    }
    for (const { status, body } of await numbers(technician))
      assert.deepEqual([status, body.error], [404, "not_found"]);
  });

  it("holds back a report with a stale chart once its access, revision or labour view changes mid-read", async () => {
    const { h, site } = data;
    const pool = h.appPool;
    const gone = await h.person("Ines Rowe", "Manager");
    const definition = {
      charts: [
        newReportChart(randomUUID(), "cost_labour"),
        backlogOf(randomUUID(), gone),
      ],
      combined: [{ ...combination, id: randomUUID() }],
    };
    const everyone = { kind: "site" } as const;
    const revoked = await sharedReport(definition, everyone);
    const revised = await sharedReport(definition, everyone);
    const deleted = await sharedReport(definition, everyone);
    const lowered = await sharedReport(definition, everyone);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "person", gone, { company_role: null }),
    );
    const member = await h.person("Owen Lark");
    const membership = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: member,
        roles: ["Manager"],
      }),
    );
    const relationships = createReportRelationshipsService({ pool });
    /** The numbers, with `change` made after the charts are read. */
    const during = (report: string, change: () => Promise<unknown>) =>
      createReportRuns({
        pool,
        backlog: createBacklogService({ pool }),
        pmCompliance: createPmComplianceService({ pool }),
        relationships: {
          answer: async (...asked) => {
            const found = await relationships.answer(...asked);
            await change();
            return found;
          },
        },
      }).numbers(member, site.id, report);

    const labourGap = (answer: Answer) => [
      answer.labour,
      answer.results[0].figures.gaps.some(
        (gap: Answer) => gap.kind === "excludes_labour",
      ),
      answer.results[1].error,
      countOf(answer.combined[0].figures) > 0,
    ];
    const whole = await during(lowered.id, async () => {});
    assert.deepEqual(labourGap(whole), [
      "cost",
      false,
      "record_not_here",
      true,
    ]);

    const notFound = { error: "not_found" };
    assert.deepEqual(
      await during(revoked.id, () => revoked.share(null)),
      notFound,
    );
    assert.deepEqual(
      await during(revised.id, () =>
        withActor(h.pool, args.person_id as string, (tx) =>
          updateRecord(tx, "report", revised.id, { name: "Press renamed" }),
        ),
      ),
      notFound,
    );
    assert.deepEqual(
      await during(deleted.id, () =>
        made(author, `${deleted.url}/trash`, { revision: 1, choices: [] }),
      ),
      notFound,
    );
    const asPlanner = await during(lowered.id, () =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", membership.id, {
          roles: ["Planner"],
        }),
      ),
    );
    assert.deepEqual(labourGap(asPlanner), [
      "none",
      true,
      "record_not_here",
      true,
    ]);
  });

  it("lists a record's comments for a key and its tool word for word", async () => {
    const url = `/api/comments?table=work_order&record=${literal.id}`;
    const byHand = await call(person, "GET", url);
    const byKey = await call(key, "GET", url);
    const byTool = await tool(key, "list_comments", {
      record_type: "work_order",
      record_id: literal.id,
    });
    assert.equal(byHand.status, 200);
    assert.deepEqual(
      byHand.body.versions.map((version: Answer) => version.body).sort(),
      ["approved", "to_plan"],
    );
    assert.equal(byKey.status, 200);
    assert.deepEqual(wholeAnswer(byKey.body), byHand.body);
    assert.deepEqual(byTool.body, byKey.body);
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
          assert.deepEqual(
            [byTool.isError, lasting(name, byTool.body)],
            [false, lasting(name, byKey.body)],
          );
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
