import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { ROUTE_RULES } from "../apps/server/src/permissions.ts";
import {
  additionalAiFeatures,
  NOTIFICATION_EVENTS,
  permissions,
} from "../packages/session/src/index.ts";
import { createAnalyzer } from "./api-docs/analyze.mjs";
import { AREAS, EVENTS } from "./api-docs/words.mjs";
import { buildFiles, buildReference, outOfDate } from "./api-docs.mjs";

/**
 * What one call in the reference answers, by status. A refusal every call
 * shares is only a `$ref`.
 * @typedef {object} Reply
 * @property {string} [$ref]
 * @property {Record<string, { schema: object, example?: unknown }>} [content]
 * @property {{ code: string, fields?: string[] }[]} [x-hum-errors]
 *
 * @typedef {{ responses: Record<string, Reply> }} Call
 */

describe("the API reference (#1468)", () => {
  it("maps one status tool to the ten move calls and their own roles, grants and fields (#1474)", async () => {
    const reference = await buildReference();
    const status = reference["x-hum-mcp-tools"].find(
      (t) => t.name === "propose_work_order_status",
    );
    const actions = {
      plan: ["planWorkOrders"],
      schedule: ["planWorkOrders"],
      start: ["startAndCompleteWork"],
      complete: ["startAndCompleteWork"],
      close: ["closeWorkOrders"],
      reopen: ["closeWorkOrders"],
      back: ["moveBackOrCancelWorkOrders"],
      cancel: ["moveBackOrCancelWorkOrders"],
      hold: ["planWorkOrders", "startAndCompleteWork"],
      resume: ["planWorkOrders", "startAndCompleteWork"],
    };
    assert.equal(status.calls.length, 10);
    for (const [move, expected] of Object.entries(actions)) {
      assert.ok(status.calls.includes(`POST /api/work-orders/:id/${move}`));
      const op = reference.paths[`/api/work-orders/{id}/${move}`].post;
      assert.deepEqual(op["x-hum-mcp-tools"], [status.name]);
      assert.deepEqual(op["x-hum-access"].actions, expected);
      assert.deepEqual(op["x-hum-access"].grants, ["moveWorkOrderStatus"]);
      const body = op.requestBody.content["application/json"].schema;
      assert.deepEqual(
        body.required,
        move === "hold"
          ? ["from", "reason_key", "reason"]
          : move === "resume"
            ? ["hold_id", "reason"]
            : ["from", "reason"],
      );
      assert.equal("note" in body.properties, move === "hold");
      assert.equal(body.properties.accept_proposal.type, "boolean");
      assert.ok(
        op.responses[406]["x-hum-errors"].some(
          (error) => error.code === "proposal_client_required",
        ),
      );
      assert.ok(op.responses[202] && op.responses[200]);
      const errors = op.responses[409]["x-hum-errors"].map((e) => e.code);
      assert.equal(
        errors.includes("work_order_permit_not_met"),
        move === "start",
      );
      for (const code of [
        "work_order_waiting_approval",
        "work_order_approval_rejected",
      ])
        assert.equal(
          errors.includes(code),
          ["start", "resume"].includes(move),
          code,
        );
      assert.equal(
        errors.includes("checklist_not_signed"),
        ["complete", "close"].includes(move),
      );
    }
  });
  it("words the approval refusals, and describes no approval a key doesn't read (#1481, #1488)", async () => {
    const reference = await buildReference();
    for (const [code, words] of [
      ["work_order_waiting_approval", /waiting for a person to approve it/],
      ["work_order_approval_rejected", /A person rejected the work order/],
    ]) {
      const error = reference["x-hum-errors"].find((e) => e.code === code);
      assert.match(error.message, words);
      const refusing = Object.entries(reference.paths).flatMap(([at, calls]) =>
        Object.entries(calls)
          .filter(([, op]) =>
            op.responses[409]?.["x-hum-errors"]?.some((e) => e.code === code),
          )
          .map(([method]) => `${method} ${at}`),
      );
      assert.deepEqual(refusing.sort(), [
        // A move's own view says why it can't be confirmed.
        "get /api/agent-proposals/{id}",
        "post /api/work-orders/{id}/resume",
        "post /api/work-orders/{id}/start",
      ]);
    }
    const { schemas } = reference.components;
    assert.ok(schemas.WorkOrder.properties.status);
    assert.ok(!("approval" in schemas.WorkOrder.properties));
    assert.ok(!("waiting" in schemas.ApprovalRulesView.properties));
    assert.ok(!JSON.stringify(schemas).includes("approval_asks_on"));
    for (const name of Object.keys(schemas))
      assert.doesNotMatch(
        name,
        /Approval.*Wait|Wait.*Approval|(Held|Decided)Approval|ApprovalDecision|AskedAgain/,
      );
    assert.doesNotMatch(
      JSON.stringify(schemas),
      /asked_again|submit_again|decided_as/,
    );
  });
  it("ties work order direct-write grants to the fields in the request", async () => {
    const { paths } = await buildReference();
    const access = paths["/api/work-orders/{id}"].patch["x-hum-access"];
    assert.ok(
      access.words.includes(
        `“${permissions.editWorkOrders.specLabel}” (Planner) to change`,
      ),
    );
    assert.match(access.words, /`estimated_hours`\./);
    assert.ok(
      access.words.includes(
        `“${permissions.planWorkOrders.specLabel}” (Planner) to change`,
      ),
    );
    assert.match(
      access.write,
      /Each changed field needs the grant named for it under Role/,
    );
    assert.doesNotMatch(access.write, /granted this agent “.*” and “.*”/);
  });
  it("is what the code says now", async () => {
    assert.deepEqual(
      outOfDate(await buildFiles()),
      [],
      "The API reference is out of date. Run: node scripts/api-docs.mjs",
    );
  });

  it("refuses a call it has no words for, and names the fix", async () => {
    const key = "GET /api/sites/:siteId/new-records";
    await assert.rejects(
      buildReference({ rules: { ...ROUTE_RULES, [key]: { kind: "public" } } }),
      (err) =>
        err.message.includes(key) &&
        err.message.includes("node scripts/api-docs.mjs"),
    );
  });

  it("refuses words for a call that is gone", async () => {
    const { "GET /api/sites": _, ...rules } = ROUTE_RULES;
    await assert.rejects(buildReference({ rules }), /gone: GET \/api\/sites\./);
  });

  it("refuses a query value the code reads and the words leave out", async () => {
    const { "Planning and performance": planning } = AREAS;
    const { query: _, ...unsaid } = planning["GET /api/sites/:siteId/backlog"];
    await assert.rejects(
      buildReference({
        areas: {
          ...AREAS,
          "Planning and performance": {
            ...planning,
            "GET /api/sites/:siteId/backlog": unsaid,
          },
        },
      }),
      /query values of GET \/api\/sites\/:siteId\/backlog: at\./,
    );
  });

  it("refuses an event it has no words for", async () => {
    await assert.rejects(
      buildReference({
        events: { ...NOTIFICATION_EVENTS, new_event: { record: "asset" } },
      }),
      /no words for events: new_event\./,
    );
  });

  it("publishes the registered names and record kinds for the new record events", async () => {
    const names = {
      work_order_created: "work_order",
      work_order_status_moved: "work_order",
      asset_created: "asset",
      asset_changed: "asset",
      location_created: "location",
      location_changed: "location",
      pm_created: "pm",
      pm_changed: "pm",
    };
    const files = await buildFiles();
    const reference = JSON.parse(files["openapi.json"]);
    const events = reference["x-hum-events"];
    // No webhook is offered the upgrade's summary (#1490), or what an
    // automation rule tells the people it names (#1503).
    const registeredNames = Object.keys(NOTIFICATION_EVENTS).filter(
      (name) =>
        ![
          "approval_upgrade_summary",
          "automation_rule_notice",
          "automation_rule_paused",
          "purchase_suggested",
        ].includes(name),
    );
    assert.doesNotMatch(
      files["openapi.json"] + files["reference.html"],
      /approval_(?:upgrade_summary|started)/,
    );
    assert.deepEqual(
      events.map(({ name }) => name),
      registeredNames,
    );
    assert.deepEqual(
      [...files["reference.html"].matchAll(/id="event-([^"]+)"/g)].map(
        ([, name]) => name,
      ),
      registeredNames,
    );
    for (const [name, record] of Object.entries(names)) {
      const event = events.find((entry) => entry.name === name);
      assert.deepEqual(event.record, [record]);
      assert.doesNotMatch(
        event.description,
        /\bapproved\b|session\.notifications|_/i,
      );
    }
    const { work_order_status_moved: _, ...incomplete } = EVENTS;
    await assert.rejects(
      buildReference({ eventWords: incomplete }),
      /no words for events: work_order_status_moved\./,
    );
  });

  it("names the four approval events for webhooks only (#1490)", async () => {
    const files = await buildFiles();
    const { info, ...reference } = JSON.parse(files["openapi.json"]);
    const names = [
      "approval_waiting",
      "approval_approved",
      "approval_rejected",
      "approval_reassigned",
    ];
    const { "x-hum-events": events, ...forKeys } = reference;
    const only = events.filter((event) => event.webhook_only);
    assert.deepEqual(
      only.map(({ name }) => name),
      names,
    );
    for (const { name, record } of only) {
      assert.deepEqual(record, ["work_order"]);
      assert.ok(info.description.includes(`\`${name}\``), name);
      assert.match(
        files["reference.html"],
        new RegExp(`id="event-${name}".*?For webhooks only`),
      );
    }
    // No call, answer or tool a key uses names one (#1481, #1488).
    assert.doesNotMatch(
      JSON.stringify(forKeys),
      new RegExp(`(?<!work_order_)(?:${names.join("|")})`),
    );
  });

  it("names every AI feature the acceptance call takes, and no other", async () => {
    const reference = await buildReference();
    const { parameters } =
      reference.paths["/api/sites/{siteId}/ai-acceptance"].get;
    const { description } = parameters.find(({ name }) => name === "features");
    assert.deepEqual(
      [...description.matchAll(/`([^`]+)`/g)].map(([, name]) => name),
      [...additionalAiFeatures],
    );
  });

  it("documents audit source negotiation and key-visible estimates", async () => {
    const { paths, components, info } = await buildReference();
    const audit = "/api/sites/{siteId}/audit";
    const exports = paths[`${audit}/exports`];
    for (const call of [
      paths[audit].get,
      exports.get,
      exports.post,
      paths[`${audit}/exports/{id}`].get,
    ]) {
      assert.ok(
        call.parameters.some(
          ({ name, in: where, required }) =>
            name === "X-Hum-Audit-Sources" && where === "header" && !required,
        ),
      );
    }
    assert.match(info.description, /The CSV always gives the exact source/);
    assert.deepEqual(Object.keys(exports.post.responses[200].content), [
      "text/csv",
    ]);
    assert.equal(
      exports.post.responses[202].content["application/json"].schema.$ref,
      "#/components/schemas/AuditExport",
    );
    assert.ok(
      components.schemas.AuditEntryView.properties.source.enum.includes(
        "Integration",
      ),
    );
    assert.deepEqual(
      components.schemas.WorkOrder.properties.estimated_cost.type,
      ["null", "number"],
    );
    assert.equal(
      paths["/api/work-orders/{id}/estimated-cost-suggestion"],
      undefined,
    );
    assert.equal(
      paths["/api/work-orders/{id}"].patch.requestBody.content[
        "application/json"
      ].schema.properties.estimated_cost,
      undefined,
    );
  });

  it("keeps GET answers separate from maintenance and caught write refusals", () => {
    const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
    const file = path.join(root, "apps/server/src/reference-test.ts");
    const source = `
      interface Context {
        req: { method: string };
        json(body: object, status: number): Response;
      }
      interface Hono {
        get(path: string, handler: (c: Context) => Promise<Response>): void;
        post(path: string, handler: (c: Context) => Promise<Response>): void;
      }
      declare const app: Hono;
      async function finishPendingWork() {
        return { error: "maintenance_conflict" } as const;
      }
      function refusalOf(err: unknown) {
        return { error: "write_conflict" } as const;
      }
      async function load(): Promise<{
        error: "not_found" | "maintenance_conflict" | "write_conflict";
      }> {
        await finishPendingWork();
        try {
          return { error: "not_found" };
        } catch (err) {
          return refusalOf(err);
        }
      }
      const handler = async (c: Context) => {
        if (c.req.method === "GET") return c.json(await load(), 404);
        return c.json(await load(), 409);
      };
      app.get("/api/sample", handler);
      app.post("/api/sample", handler);
    `;
    const options = { target: ts.ScriptTarget.ESNext, types: [] };
    const host = ts.createCompilerHost(options);
    const getSourceFile = host.getSourceFile.bind(host);
    host.getSourceFile = (name, version, ...rest) =>
      name === file
        ? ts.createSourceFile(name, source, version, true)
        : getSourceFile(name, version, ...rest);
    const analyzer = createAnalyzer(
      ts.createProgram([file], options, host),
      root,
    );
    const routes = analyzer.routes();
    const response = (method) => {
      const route = routes.get(`${method} /api/sample`);
      const { answers } = analyzer.answers(route.handler, route.env, method);
      return answers.map((answer) => ({
        status: answer.status("not_found"),
        errors: answer.codes().sort(),
      }));
    };
    assert.deepEqual(response("POST"), [
      {
        status: [409],
        errors: ["maintenance_conflict", "not_found", "write_conflict"],
      },
    ]);
    assert.deepEqual(response("GET"), [
      { status: [404], errors: ["not_found"] },
    ]);
  });

  it("describes similar fixes, nullable mail recipients and public refusals", async () => {
    const { paths } = await buildReference();
    const fixes = paths["/api/work-orders/{id}/similar-fixes"].get;
    assert.deepEqual(fixes["x-hum-mcp-tools"], ["get_similar_fixes"]);
    assert.equal(
      fixes.responses[200].headers["X-Hum-Api-Version"].$ref,
      "#/components/headers/X-Hum-Api-Version",
    );
    const mail = paths["/api/sites/{siteId}/mail-service"].get;
    const states = mail.responses[200].content["application/json"].schema.anyOf;
    assert.equal(states.length, 2);
    for (const state of states)
      assert.ok(state.properties.recipient.type.includes("null"));
    const request = paths["/api/public/requests/{token}"].get;
    assert.deepEqual(request.security, [{}, { key: [] }]);
    const envelope = request.responses[404].content["application/json"].schema;
    assert.deepEqual(envelope.anyOf[1].required, ["error"]);
  });

  it("describes the similar fixes summary a key can read but not have written", async () => {
    const { paths } = await buildReference();
    const address = paths["/api/work-orders/{id}/similar-fixes/summary"];
    assert.deepEqual(Object.keys(address), ["get"]);
    const { get } = address;
    assert.deepEqual(get["x-hum-mcp-tools"], ["get_similar_fixes_summary"]);
    const fixes = paths["/api/work-orders/{id}/similar-fixes"].get;
    assert.deepEqual(get["x-hum-access"], fixes["x-hum-access"]);
    const answer = get.responses[200].content["application/json"].schema;
    const is = (/** @type {boolean} */ value) => ({
      type: "boolean",
      enum: [value],
    });
    const [none, may, ...more] = answer.allOf[0].anyOf;
    assert.deepEqual(more, []);
    const { same_problem, ...rest } = none.properties;
    assert.deepEqual(rest, {
      ai_on: { type: "boolean" },
      ready: is(false),
      summary: { type: "null" },
    });
    // Hum's own evidence comes with or without lines, and is never required.
    assert.equal(same_problem.$ref, "#/components/schemas/SameProblemEvidence");
    assert.deepEqual(may.properties.same_problem.$ref, same_problem.$ref);
    assert.deepEqual(may.properties.ai_on, is(true));
    assert.deepEqual(may.properties.ready, is(true));
    assert.deepEqual(may.properties.summary.type, ["object", "null"]);
    // What only `sources` asks for is never promised without it.
    assert.deepEqual(may.properties.summary.required, [
      "text",
      "written_at",
      "fixes",
    ]);
    const sources = get.parameters.find(
      (/** @type {{ name: string }} */ { name }) => name === "sources",
    );
    assert.deepEqual([sources.required, sources.schema.enum], [false, ["1"]]);
    for (const state of [none, may])
      assert.deepEqual(state.required, ["ai_on", "ready", "summary"]);
  });

  it("describes combined report results and key-facing status values", async () => {
    const { paths } = await buildReference();
    const report = "/api/sites/{siteId}/reports/{id}";
    const numbers = paths[`${report}/numbers`].get;
    assert.deepEqual(numbers["x-hum-mcp-tools"], ["get_report_numbers"]);
    assert.equal(numbers.responses[409], undefined);
    assert.match(numbers.description, /status group uses the key `to_plan`/);
    assert.match(
      paths[report].get.description,
      /`work_order.status` uses `to_plan`/,
    );
    const result = numbers.responses[200].content["application/json"].schema;
    const { results, labour } = result.allOf[0].properties;
    const stale = results.items.anyOf.find((entry) => entry.properties.error);
    assert.deepEqual(stale.properties.error.enum, ["record_not_here"]);
    assert.deepEqual(stale.required, ["id", "measure", "error", "message"]);
    assert.equal(stale.properties.figures, undefined);
    assert.ok(
      results.items.anyOf.some(({ required }) => required.includes("figures")),
    );
    assert.ok(labour.type.includes("null"));
    const example = numbers.responses[200].content["application/json"].example;
    assert.match(
      example.results[0].figures.calculation,
      /Backlog counts To plan/,
    );
    assert.equal(example.results[0].figures.groups[0].key, "to_plan");
    assert.equal(example.results[1].error, "record_not_here");
    assert.equal(example.results[1].figures, undefined);
    assert.equal(example.next_cursor, null);
    const cases = result.allOf[0].properties.combined.items.anyOf;
    assert.ok(
      cases.some(
        ({ required }) =>
          required.includes("id") && required.includes("figures"),
      ),
    );
    assert.ok(
      cases.some(
        ({ required, properties }) =>
          required.includes("id") &&
          required.includes("error") &&
          properties.problem?.enum.includes("unknown_field"),
      ),
    );
  });

  it("documents a key's comments: a proposal or written, its own grant, and every refusal (#1473)", async () => {
    const { paths } = await buildReference();
    const comments = "/api/work-orders/{id}/comments";
    const post = paths[comments].post;
    const edit = paths[`${comments}/{commentId}`].patch;
    const withdraw = paths[`${comments}/{commentId}/withdraw`].post;
    const refs = (/** @type {Call} */ call, /** @type {number} */ status) =>
      [
        ...JSON.stringify(call.responses[status]?.content ?? "").matchAll(
          /"(written|proposal)":\{"\$ref":"#\/components\/schemas\/(\w+)"/g,
        ),
      ].map(([, name, type]) => `${name}: ${type}`);
    const codes = (/** @type {Call} */ call) =>
      Object.values(call.responses)
        .flatMap((r) => r["x-hum-errors"] ?? [])
        .map((e) => e.code)
        .filter((c) => /comment|mention|grant|read_only/.test(c))
        .sort();
    for (const call of [post, edit]) {
      assert.deepEqual(refs(call, 202), ["proposal: AgentOwnProposal"]);
      assert.ok(refs(call, 200).includes("written: AgentWritten"));
      assert.deepEqual(call["x-hum-access"].grants, ["commentOnWorkOrders"]);
      assert.match(
        call["x-hum-access"].write,
        /needs the “Comment on work orders” grant/,
      );
      assert.ok(!JSON.stringify(call.responses).includes("AgentProposalView"));
    }
    const posts = [
      "agent_read_only",
      "comment_input_invalid",
      "grant_ended",
      "mention_refused",
    ];
    assert.deepEqual(codes(post), posts);
    assert.deepEqual(
      codes(edit),
      [
        ...posts,
        "comment_edit_window",
        "comment_not_author",
        "comment_withdrawn",
      ].sort(),
    );
    assert.deepEqual(refs(withdraw, 200), ["written: AgentWritten"]);
    assert.deepEqual(refs(withdraw, 202), ["proposal: AgentOwnProposal"]);
    assert.deepEqual(codes(withdraw), [
      "agent_read_only",
      "comment_edit_window",
      "comment_not_author",
      "comment_withdrawn",
    ]);
    const reading = paths["/api/sites/{siteId}/meters/{id}/readings"].post;
    assert.deepEqual(reading["x-hum-access"].grants, ["recordMeterReading"]);
    const { oneOf } = reading.requestBody.content["application/json"].schema;
    assert.deepEqual(
      oneOf.map((form) => [...form.required].sort()),
      [
        ["reason", "recorded_at", "value"],
        ["approval_id", "event_id", "recorded_at", "signature", "value"],
      ],
    );
    assert.ok(oneOf.every((form) => form.additionalProperties === false));
    assert.equal(oneOf[1].properties.signature.minLength, 86);
  });
});
