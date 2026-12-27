import assert from "node:assert/strict";
import { it } from "node:test";
import { AUTOMATIC_READ_HEADER, createNotificationInbox } from "@hum/session";
import type { Fetch } from "../src/api-call.ts";
import { createNotificationsApi } from "../src/notifications-api.ts";

const SITE = "5d0f8f8e-6a43-4c1e-9d2a-0c7b9f3e2a11";

it("tells Hum that the panel was opened, and never for the badge or the timer (#1488)", async () => {
  const asked: string[] = [];
  const fetchImpl: Fetch = async (input, init) => {
    const timer = new Headers(init?.headers).get(AUTOMATIC_READ_HEADER);
    const { pathname, searchParams: query } = new URL(
      String(input),
      "http://hum.test",
    );
    if (pathname === "/api/notifications")
      asked.push(
        `${query.get("filter")} opened=${query.get("opened")} automatic=${timer}`,
      );
    return Response.json({ notifications: [], next: null });
  };
  const { transport, automatic } = createNotificationsApi(fetchImpl);
  const inbox = createNotificationInbox({ siteId: SITE, transport });
  await inbox.refresh("counts");
  await inbox.refresh("feed", automatic);
  assert.deepEqual(asked.splice(0), [
    "unread opened=null automatic=null",
    "all opened=null automatic=1",
  ]);
  await inbox.refresh("feed");
  assert.deepEqual(asked, ["all opened=1 automatic=null"]);
});
