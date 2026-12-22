import assert from "node:assert/strict";
import { it } from "node:test";
import { type HomeLayoutNames, returnToHome } from "@hum/session";
import { createHomeLayoutApi } from "../src/home-layout-api.ts";

const NIGHTS = "60000000-0000-4000-8000-000000000001";
const DAYS = "60000000-0000-4000-8000-000000000002";
const names: HomeLayoutNames = {
  layouts: [
    { id: DAYS, revision: 1, name: "Days" },
    { id: NIGHTS, revision: 1, name: "Nights" },
  ],
  starting: NIGHTS,
  phone_starting: { layout_id: DAYS },
};

it("opens web with its own preference when the phone starts elsewhere", async () => {
  const home = createHomeLayoutApi(
    async () => new Response(JSON.stringify(names)),
  );
  const answer = await home.names("s1");
  assert.ok(answer.ok);
  assert.deepEqual(answer.value, names);
  assert.equal(returnToHome(answer.value, null, "web").layout_id, NIGHTS);
});
