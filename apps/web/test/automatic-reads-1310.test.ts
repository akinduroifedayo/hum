import assert from "node:assert/strict";
import { it } from "node:test";
import {
  AUTOMATIC_READ_HEADER,
  MONITOR_REFRESH_MS,
  type MonitorRead,
  openingBacklogView,
} from "@hum/session";
import { automaticReads, type Fetch } from "../src/api-call.ts";
import { createConflictsApi } from "../src/conflicts-api.ts";
import { createHomeRead } from "../src/home/home-read.ts";
import { createNotificationsApi } from "../src/notifications-api.ts";
import { createSiteHomeReads } from "../src/site-performance-api.ts";

const SITE = "5d0f8f8e-6a43-4c1e-9d2a-0c7b9f3e2a11";
const settle = () => new Promise((resolve) => setImmediate(resolve));

function recording() {
  const asked: [path: string, automatic: boolean][] = [];
  const fetchImpl: Fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    asked.push([String(input), headers.get(AUTOMATIC_READ_HEADER) === "1"]);
    const pages = String(input).includes("purchase-requests");
    return Response.json(pages ? { requests: [], next: null } : {});
  };
  return { asked, fetchImpl };
}

it("marks a timer's read and keeps the rest of the request", async () => {
  const requests: (RequestInit | undefined)[] = [];
  const { signal } = new AbortController();
  await automaticReads(async (_, init) => {
    requests.push(init);
    return Response.json({});
  })("/api/sites/s/performance", {
    method: "GET",
    signal,
    headers: { accept: "application/json" },
  });
  const [sent] = requests;
  const headers = new Headers(sent?.headers);
  assert.equal(headers.get(AUTOMATIC_READ_HEADER), "1");
  assert.equal(headers.get("accept"), "application/json");
  assert.equal(sent?.signal, signal);
  assert.equal(sent?.method, "GET");
});

it("marks the Manager's figures, breakdown and approvals only for the timer", async () => {
  for (const automatic of [false, true]) {
    const { asked, fetchImpl } = recording();
    const reads = createSiteHomeReads(
      SITE,
      automatic ? automaticReads(fetchImpl) : fetchImpl,
    );
    await reads.performance();
    await reads.breakdown("backlog");
    await reads.approvals();
    assert.deepEqual(asked, [
      [`/api/sites/${SITE}/performance`, automatic],
      [`/api/sites/${SITE}/performance/backlog`, automatic],
      [`/api/sites/${SITE}/purchase-requests`, automatic],
    ]);
  }
});

it("marks the shell's own polls, not the reads a person asks for", async () => {
  const { asked, fetchImpl } = recording();
  const conflicts = createConflictsApi(fetchImpl);
  const notifications = createNotificationsApi(fetchImpl);
  await conflicts.list(SITE);
  await notifications.transport.list(SITE, "unread", null);
  await notifications.transport.waiting?.(SITE);
  const byPerson = asked.splice(0);
  await conflicts.poll(SITE);
  await notifications.automatic.list(SITE, "unread", null);
  await notifications.automatic.waiting?.(SITE);
  assert.deepEqual(
    byPerson.map(([, automatic]) => automatic),
    [false, false, false],
  );
  assert.deepEqual(
    asked,
    byPerson.map(([path]) => [path, true]),
  );
});

it("reads a Home card for the person on opening and Refresh, and for the timer in between", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const asked: string[] = [];
  let hold: Promise<void> | null = null;
  const by = (who: string) => async (): Promise<MonitorRead<string>> => {
    asked.push(who);
    await hold;
    return {
      kind: "ok",
      value: {
        site_id: SITE,
        as_of: new Date().toISOString(),
        filters: openingBacklogView.filters,
        data: who,
      },
    };
  };
  const store = createHomeRead({ read: by("person"), again: by("timer") });
  t.after(() => store.close());
  await settle();
  t.mock.timers.tick(MONITOR_REFRESH_MS);
  await settle();
  await store.refresh();
  t.mock.timers.tick(MONITOR_REFRESH_MS);
  await settle();
  assert.deepEqual(asked, ["person", "timer", "person", "timer"]);

  let release = () => {};
  hold = new Promise((resolve) => {
    release = resolve;
  });
  t.mock.timers.tick(MONITOR_REFRESH_MS);
  await store.refresh();
  t.mock.timers.tick(MONITOR_REFRESH_MS);
  release();
  await settle();
  assert.deepEqual(asked.slice(4), ["timer", "person"]);
});
