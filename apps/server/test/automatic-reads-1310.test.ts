import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { withActor } from "@hum/db";
import {
  AUTOMATIC_READ_HEADER,
  approvalPaths,
  openingPmComplianceView,
  pmComplianceSummaryQuery,
} from "@hum/session";
import { SESSION_COOKIE } from "../src/app.ts";
import { signedInPurchasing } from "../src/purchasing.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const TIMER = { [AUTOMATIC_READ_HEADER]: "1" };

let h: SyncHarness;
let site = "";
let session: Awaited<ReturnType<SyncHarness["signIn"]>>;

before(async () => {
  h = await startSyncHarness({ purchasing: { policy: signedInPurchasing } });
  const manager = await h.person("Sample Manager");
  const roles = ["Manager", "Requester"] as const;
  site = (await h.createSite("Example Wall Screen", [manager], roles)).id;
  session = await h.signIn(manager);
});
after(() => h?.close());

const get = (path: string, headers: Record<string, string> = {}) =>
  h.app.request(path, {
    headers: { cookie: `${SESSION_COOKIE}=${session.token}`, ...headers },
  });

const lastSeen = async () =>
  (
    await h.pool.query<{ last_seen_at: Date }>(
      "SELECT last_seen_at FROM auth_session WHERE device_id = $1",
      [session.device_id],
    )
  ).rows[0]?.last_seen_at.getTime();

async function seenAgo(ago: string) {
  await withActor(h.pool, "test:clock", (tx) =>
    tx.client.query(
      `UPDATE auth_session SET last_seen_at = now() - $2::interval
       WHERE device_id = $1`,
      [session.device_id, ago],
    ),
  );
  return lastSeen();
}

const automaticReads = (): [path: string, status: number][] => {
  const at = `/api/sites/${site}`;
  return [
    [`${at}/performance`, 200],
    [`${at}/performance/backlog`, 200],
    [`${at}/purchase-requests`, 200],
    [`${at}/purchase-allocated-orders/${randomUUID()}`, 404],
    [
      `${at}/pm-compliance?${pmComplianceSummaryQuery(openingPmComplianceView.range)}`,
      200,
    ],
    [`${at}/backlog/change`, 200],
    [`${at}/work-orders`, 200],
    [`${at}/my-requests`, 200],
    [`${at}/time-categories`, 200],
    [`${at}/hold-reasons`, 200],
    [`${at}/conflicts`, 200],
    [`/api/notifications?site=${site}&filter=unread`, 200],
    [`/api/notifications/waiting?site=${site}`, 200],
    [approvalPaths.queue(site), 200],
    [approvalPaths.item(randomUUID()), 404],
  ];
};

it("doesn't count a read as activity when a timer asked for it", async () => {
  const old = await seenAgo("2 hours");
  for (const [path, status] of automaticReads()) {
    const res = await get(path, TIMER);
    assert.equal(res.status, status, path);
    assert.equal(res.headers.get("set-cookie"), null, path);
    assert.equal(await lastSeen(), old, path);
  }
});

it("counts the same reads as activity when a person asked", async () => {
  for (const [path, status] of automaticReads()) {
    const old = await seenAgo("2 hours");
    const res = await get(path);
    assert.equal(res.status, status, path);
    assert.ok(res.headers.get("set-cookie"), path);
    assert.notEqual(await lastSeen(), old, path);
  }
});

it("counts any other read as activity, whatever it says about itself", async () => {
  for (const path of [`/api/sites/${site}/backlog`, "/api/session"]) {
    const old = await seenAgo("2 hours");
    assert.equal((await get(path, TIMER)).status, 200, path);
    assert.notEqual(await lastSeen(), old, path);
  }
  const old = await seenAgo("2 hours");
  await get(`/api/sites/${site}/performance`, { [AUTOMATIC_READ_HEADER]: "0" });
  assert.notEqual(await lastSeen(), old);
});

it("ends an unattended Manager's session at the idle limit", async () => {
  await seenAgo("31 days");
  for (const path of [
    `/api/sites/${site}/performance`,
    `/api/sites/${site}/purchase-requests`,
  ]) {
    const res = await get(path, TIMER);
    assert.equal(res.status, 401, path);
    assert.partialDeepStrictEqual(await res.json(), { error: "session_ended" });
  }
});
