import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import type { WebhookLogQuery, WebhookResult } from "@hum/session";
import { createApp } from "../src/app.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";
import { webhookFixture } from "./webhook-fixture.ts";

// `2 events skipped` on a webhook's row opens exactly those 2 (DESIGN.md ›
// Webhooks, Skipped events). So do its other two counts.

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

async function fixture() {
  const f = await webhookFixture(h);
  const { log, setup, site, view, by, advance } = f;
  /** Every ID the list has, read a page at a time. */
  const pages = async (
    query: WebhookLogQuery,
    { limit = 2, between = async () => {} } = {},
  ) => {
    const ids: string[] = [];
    let page = await log({ ...query, limit });
    const { total, off_since } = page;
    for (;;) {
      ids.push(...page.deliveries.map(({ id }) => id));
      if (!page.next) break;
      await between();
      page = await log({ ...query, limit, before: page.next });
      assert.equal(page.off_since, off_since);
    }
    assert.equal(new Set(ids).size, ids.length, "no row twice");
    return { ids, total, off_since };
  };
  const sinceOff = (webhook_id: string, reading = {}) =>
    pages({ webhook_id, skipped_since_off: true }, reading);
  const allSkipped = async (webhook_id: string) =>
    (await pages({ webhook_id, result: ["skipped"] })).ids;
  /** The row's own number, held to the list it opens. */
  const counted = async (id: string) => {
    const { skipped_count: count, off } = await view(id);
    const list = await sinceOff(id);
    assert.equal(list.ids.length, count);
    assert.equal(list.total, count);
    assert.equal(list.off_since, off?.since);
    return list.ids;
  };
  const change = async (id: string, action: "pause" | "resume") => {
    const { version } = await view(id);
    const saved = await setup.changeState(
      h.admin,
      site,
      id,
      by(version),
      action,
    );
    assert.ok("webhook" in saved, JSON.stringify(saved));
    advance(1);
  };
  /** One more event, filed at once. Returns its delivery to this webhook. */
  const heard = async (id: string) => {
    const before = new Set((await pages({ webhook_id: id })).ids);
    await f.emit();
    await setup.drain();
    advance(1);
    const added = (await pages({ webhook_id: id })).ids.filter(
      (row) => !before.has(row),
    );
    const [row, ...more] = added;
    assert.ok(row && more.length === 0);
    return row;
  };
  /** A delivery written as an earlier pass left it, at a time PostgreSQL reads. */
  const past = async (
    webhook: string,
    state: "waiting" | WebhookResult,
    at: Date | string,
  ) => {
    const { rows } = await h.pool.query<{ id: string }>(
      `INSERT INTO webhook_delivery(webhook_id,created_at,test_epoch,state,skipped,due_at)
       SELECT $1,$2::timestamptz,id,$3::text,
         CASE WHEN $3='skipped' THEN 'off' END,
         CASE WHEN $3 IN ('waiting','retry') THEN $2::timestamptz + interval '90 days' END
       FROM sync_epoch RETURNING id`,
      [webhook, at, state],
    );
    assert.ok(rows[0]);
    return rows[0].id;
  };
  const ago = (ms: number) => new Date(f.now().getTime() - ms);
  return {
    ...f,
    pages,
    sinceOff,
    allSkipped,
    counted,
    change,
    heard,
    past,
    ago,
  };
}

const same = (a: readonly string[], b: readonly string[]) =>
  assert.deepEqual([...a].sort(), [...b].sort());

test("only what this pause skipped is counted and opened, not an earlier pause's or a queued retry", async () => {
  const f = await fixture();
  const id = await f.add();
  await f.change(id, "pause");
  const first = [await f.heard(id), await f.heard(id)];
  same(await f.counted(id), first);
  await f.change(id, "resume");

  f.delivery.send = async () => ({ outcome: "not_accepted", status: 503 });
  const retried = await f.heard(id);
  assert.equal((await f.view(id)).retrying?.count, 1);
  await f.change(id, "pause");
  assert.deepEqual(await f.counted(id), []);

  const now = [await f.heard(id), await f.heard(id)];
  same(await f.counted(id), now);
  same(await f.allSkipped(id), [...first, retried, ...now]);
});

test("a send in flight at the pause is counted by neither", async () => {
  const f = await fixture();
  const id = await f.add();
  f.delivery.send = async () => {
    f.advance(1);
    await f.change(id, "pause");
    return { outcome: "not_accepted", status: 503 };
  };
  const inFlight = await f.heard(id);
  assert.deepEqual(await f.counted(id), []);
  assert.deepEqual(await f.allSkipped(id), [inFlight]);
  const later = await f.heard(id);
  assert.deepEqual(await f.counted(id), [later]);
});

test("an event counts from when it is filed, whichever pause it was made in", async () => {
  const f = await fixture();
  const id = await f.add();
  await f.change(id, "pause");
  await f.emit();
  await f.change(id, "resume");
  await f.setup.drain();
  // Made in the pause and filed after it.
  const [late] = await f.allSkipped(id);
  assert.ok(late);
  f.advance(1);
  await f.change(id, "pause");
  assert.deepEqual(await f.counted(id), []);

  await f.emit();
  await f.change(id, "resume");
  await f.change(id, "pause");
  await f.setup.drain();
  // Made in the pause before, and filed in this one.
  const next = (await f.allSkipped(id)).filter((row) => row !== late);
  assert.equal(next.length, 1);
  assert.deepEqual(await f.counted(id), next);
});

test("one switched off after failures counts from then", async () => {
  const f = await fixture();
  const id = await f.add();
  await f.change(id, "pause");
  const earlier = await f.heard(id);
  await f.change(id, "resume");
  f.delivery.send = async () => ({ outcome: "not_accepted", status: 503 });
  await f.emit();
  for (let i = 0; i < 11; i++) {
    await f.setup.drain();
    f.advance(2 * DAY);
  }
  assert.equal((await f.view(id)).off?.reason, "failures");
  const now = [await f.heard(id), await f.heard(id), await f.heard(id)];
  same(await f.counted(id), now);
  same(await f.allSkipped(id), [earlier, ...now]);
});

test("after a restore the split is exact below a millisecond, and no page drops a row", async () => {
  const f = await fixture();
  const id = await f.add();
  const second = f.ago(MINUTE).toISOString().slice(0, 19);
  const at = (micros: number) => `${second}.${micros}Z`;
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "webhook", id, {
      off_reason: "restore",
      off_since: at(123456),
    }),
  );
  const before = [await f.past(id, "skipped", at(123455))];
  const since: string[] = [];
  for (const micros of [123456, 123457, 123800, 123999, 124000, 124001])
    since.push(await f.past(id, "skipped", at(micros)));
  same(await f.counted(id), since);
  same(await f.allSkipped(id), [...before, ...since]);
});

test("a row leaves the count and the list together at 30 days", async () => {
  const f = await fixture();
  const id = await f.add();
  await f.change(id, "pause");
  const first = await f.past(id, "skipped", f.now());
  const second = await f.past(id, "skipped", new Date(f.now().getTime() + 2));
  f.advance(30 * DAY - 1);
  same(await f.counted(id), [first, second]);
  f.advance(1);
  assert.deepEqual(await f.counted(id), [second]);
  f.advance(2);
  assert.deepEqual(await f.counted(id), []);
});

test("new skips between pages don't change what the pages hold", async () => {
  const f = await fixture();
  const id = await f.add();
  await f.past(id, "skipped", f.ago(MINUTE));
  await f.change(id, "pause");
  const shown: string[] = [];
  for (let i = 0; i < 7; i++) {
    shown.push(await f.past(id, "skipped", f.now()));
    // Two of them share a time.
    if (i !== 3) f.advance(1);
  }
  const { skipped_count: count } = await f.view(id);
  const arrived: string[] = [];
  const list = await f.sinceOff(id, {
    between: async () => {
      arrived.push(await f.past(id, "skipped", f.now()));
      f.advance(1);
    },
  });
  assert.equal(count, 7);
  same(list.ids, shown);
  assert.equal(arrived.length, 3);
  same(await f.counted(id), [...shown, ...arrived]);
});

test("each webhook has its own, and another site's Admin gets neither its rows nor when it went off", async () => {
  const f = await fixture();
  const id = await f.add();
  const other = await f.add("https://oven.example.test/in", "Oven");
  await f.change(id, "pause");
  const ovens = await f.past(other, "skipped", f.now());
  const mine = await f.past(id, "skipped", f.now());
  f.advance(1);
  await f.change(other, "pause");
  const later = await f.past(other, "skipped", f.now());
  assert.deepEqual(await f.counted(id), [mine]);
  assert.deepEqual(await f.counted(other), [later]);
  same(await f.allSkipped(other), [ovens, later]);

  const cedar = await h.person("Cora Sample");
  const elsewhere = (await h.createSite("Cedar", [cedar], ["Admin"])).id;
  const asked = { webhook_id: id, skipped_since_off: true } as const;
  assert.deepEqual(await f.setup.deliveries(cedar, elsewhere, asked), {
    deliveries: [],
    total: 0,
    skipped_count: 0,
    off_since: null,
    next: null,
  });
  assert.deepEqual(await f.setup.deliveries(cedar, f.site, asked), {
    error: "not_found",
  });
});

test("one that is on, or removed, has no pause to count from, so its list is every skipped one", async () => {
  const f = await fixture();
  const id = await f.add();
  const earlier = await f.past(id, "skipped", f.ago(MINUTE));
  await f.change(id, "pause");
  const since = await f.past(id, "skipped", f.now());
  const paused = await f.log({ webhook_id: id, skipped_since_off: true });
  assert.equal(paused.total, 1);
  await f.change(id, "resume");
  const on = await f.sinceOff(id);
  same(on.ids, [earlier, since]);
  assert.equal(on.off_since, null);
  // Another pause is another list, and says so.
  f.advance(1);
  await f.change(id, "pause");
  const again = await f.log({ webhook_id: id, skipped_since_off: true });
  assert.equal(again.total, 0);
  assert.notEqual(again.off_since, paused.off_since);
  await f.setup.remove(h.admin, f.site, id, { intent: randomUUID() });
  const removed = await f.sinceOff(id);
  same(removed.ids, [earlier, since]);
  assert.equal(removed.off_since, null);
});

test("what is tried again and what can be sent by hand open exactly what they count", async () => {
  const f = await fixture();
  const id = await f.add();
  const other = await f.add("https://oven.example.test/in", "Oven");
  f.delivery.send = async () => ({ outcome: "not_accepted", status: 503 });
  await f.emit();
  await f.setup.drain();
  for (const webhook of [id, other])
    for (const state of [
      "waiting",
      "retry",
      "retry",
      "failed",
      "failed",
      "skipped",
      "skipped",
      "accepted",
    ] as const) {
      await f.past(webhook, state, f.now());
      await f.past(webhook, state, f.ago(30 * DAY));
    }
  const row = await f.view(id);
  const retrying = await f.pages({ webhook_id: id, result: ["retry"] });
  assert.equal(row.retrying?.count, 4);
  assert.equal(retrying.ids.length, 4);
  const byHand = await f.pages({
    webhook_id: id,
    result: ["failed", "skipped"],
  });
  assert.equal(row.resendable_count, 4);
  assert.equal(byHand.ids.length, 4);
});

test("the list takes the narrowing for one webhook alone, and no time or other word", async () => {
  const f = await fixture();
  const id = await f.add();
  await f.change(id, "pause");
  const mine = await f.past(id, "skipped", f.now());
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: { ...services(h.appPool), webhookSetup: f.setup },
  });
  const admin = h.bearer((await h.signIn(h.admin)).token);
  const ask = (query: string) =>
    app.request(
      `http://hum.test/api/sites/${f.site}/webhooks/deliveries?${query}`,
      { headers: callHeaders(admin) },
    );
  const good = await ask(`webhook_id=${id}&skipped_since_off=true`);
  assert.equal(good.status, 200);
  assert.deepEqual(
    ((await good.json()) as { deliveries: { id: string }[] }).deliveries.map(
      (row) => row.id,
    ),
    [mine],
  );
  for (const query of [
    "skipped_since_off=true",
    `webhook_id=${id}&skipped_since_off=false`,
    `webhook_id=${id}&skipped_since_off=`,
    `webhook_id=${id}&skipped_since_off=2026-12-24T07:00:00.000Z`,
    `webhook_id=${id}&skipped_since_off=true&skipped_since_off=true`,
    `webhook_id=${id}&skipped_since_off=true&result=failed`,
    `webhook_id=${id}&off_since=2026-12-24T07:00:00.000Z`,
    `webhook_id=${id}&since=2026-12-24T07:00:00.000Z`,
  ]) {
    const refused = await ask(query);
    assert.equal(refused.status, 400, query);
    assert.deepEqual(await refused.json(), { error: "bad_request" });
  }
});
