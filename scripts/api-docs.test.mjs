import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ROUTE_RULES } from "../apps/server/src/permissions.ts";
import { NOTIFICATION_EVENTS } from "../packages/session/src/index.ts";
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
});
