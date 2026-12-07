import assert from "node:assert/strict";
import { it } from "node:test";
import { requestSuggestionsApi } from "../src/requests/api.ts";

it("asks for a proposal with an authenticated JSON POST", async () => {
  const read = requestSuggestionsApi("https://hum.test", {
    fetch: async (url, init) => {
      assert.equal(
        url,
        "https://hum.test/api/sites/site/requests/request/suggestion",
      );
      assert.equal(init.method, "POST");
      const headers = new Headers(init.headers);
      assert.equal(headers.get("content-type"), "application/json");
      assert.equal(headers.get("authorization"), "Bearer planner-token");
      assert.deepEqual(JSON.parse(String(init.body)), {});
      return Response.json({ suggestion: null });
    },
  });
  assert.deepEqual(await read("planner-token", "site", "request"), {
    kind: "ok",
    value: null,
  });
});
