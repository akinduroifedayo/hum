import assert from "node:assert/strict";
import { it } from "node:test";
import { apiCaller } from "../src/auth/api.ts";

const SERVER = "https://hum.example.test";

async function sent(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  body?: unknown,
) {
  let init: RequestInit = {};
  const call = apiCaller(SERVER, () => null, {
    fetch: async (_, given) => {
      init = given;
      return new Response("{}");
    },
  });
  await call("/api/x", { method, secret: false, body }, () => undefined);
  return {
    type: new Headers(init.headers).get("content-type"),
    body: init.body,
  };
}

it("sends every write as JSON, with an empty object when it has nothing to say", async () => {
  for (const method of ["POST", "PATCH", "PUT", "DELETE"] as const) {
    assert.deepEqual(
      await sent(method),
      { type: "application/json", body: "{}" },
      method,
    );
    assert.deepEqual(
      await sent(method, { on: true }),
      { type: "application/json", body: '{"on":true}' },
      method,
    );
  }
});

it("sends a read without a body", async () => {
  assert.deepEqual(await sent("GET"), { type: null, body: undefined });
});
