import assert from "node:assert/strict";
import { it } from "node:test";
import { notificationsTransport } from "../src/inbox/notifications-api.ts";

it("says that the person opened the list only when it is told so (#1488)", async () => {
  const asked: string[] = [];
  const { list } = notificationsTransport("https://hum.example", "t", {
    fetch: async (input) => {
      asked.push(new URL(String(input)).search);
      return Response.json({ notifications: [], next: null });
    },
  });
  await list("s1", "all", null);
  await list("s1", "all", null, true);
  await list("s1", "all", "cursor", true);
  assert.deepEqual(asked, [
    "?filter=all&site=s1",
    "?filter=all&site=s1&opened=1",
    "?filter=all&site=s1&before=cursor&opened=1",
  ]);
});
