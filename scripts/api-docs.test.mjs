import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { ROUTE_RULES } from "../apps/server/src/permissions.ts";
import { NOTIFICATION_EVENTS } from "../packages/session/src/index.ts";
import { createAnalyzer } from "./api-docs/analyze.mjs";
import { AREAS } from "./api-docs/words.mjs";
import { buildFiles, buildReference, outOfDate } from "./api-docs.mjs";

describe("the API reference (#1468)", () => {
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
});
