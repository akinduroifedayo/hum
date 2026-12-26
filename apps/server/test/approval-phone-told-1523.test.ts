import assert from "node:assert/strict";
import { it } from "node:test";
import type {
  InboxShelf,
  InboxTransport,
  NotificationView,
  SavedNotifications,
} from "@hum/session";
import { createPhoneInbox } from "../../mobile/src/inbox/phone-inbox.ts";
import { detailIn } from "./approval-answers.ts";
import {
  approve,
  ask,
  type Caller,
  good,
  latest,
  orderAs,
  peopleTold,
  reject,
  someone,
  startByPhone,
} from "./approval-calls.ts";
import {
  as,
  edit,
  h,
  input,
  make,
  NAMES,
  rule,
  schedule,
  setRoles,
  site,
} from "./approval-harness.ts";
import { dispatch, pushes, settle, waiting } from "./approval-post.ts";

// The phone's own inbox against Hum's real routes (#1488, #1523): what it
// reads by itself tells Hum nothing, so a start made with no signal stands;
// once the person opens the feed, that start is refused.

// The phone checks its types with its own globals, so the server's leave it out.
const transport = "../../mobile/src/inbox/notifications-api.ts";
const words = "../../mobile/src/inbox/notifications.ts";
const { rowText } = (await import(words)) as {
  rowText: (
    row: NotificationView,
    now: Date,
    timeZone: string,
  ) => { what: string; who: string | null };
};
const { notificationsTransport } = (await import(transport)) as {
  notificationsTransport: (
    server: string,
    token: string,
    options: { fetch: (url: string, init: RequestInit) => Promise<Response> },
  ) => InboxTransport;
};
const STANDS = ["applied", null];
const REFUSED = ["refused", "work_order_approval_rejected"];

/** The inbox of a phone signed in as `who`, over its real transport. */
function phoneOf(who: Caller) {
  const token = (typeof who === "string" ? as(who) : who).authorization
    ?.split(" ")
    .at(-1);
  assert.ok(token);
  const shelf = new Map<string, SavedNotifications>();
  const kept: InboxShelf = {
    read: (at) => shelf.get(at) ?? null,
    write: (saved) => void shelf.set(saved.siteId, saved),
  };
  const waits: Promise<unknown>[] = [];
  const asked: string[] = [];
  const inbox = createPhoneInbox({
    siteId: site,
    shelf: kept,
    transport: notificationsTransport("https://hum.test", token, {
      fetch: (url, init) => {
        asked.push(url);
        const answer = Promise.resolve(h.app.request(url, init));
        waits.push(answer);
        return answer;
      },
    }),
  });
  inbox.setOnline(true);
  return {
    inbox,
    asked,
    /** Waits for every answer, and for what each one leads to. */
    async heard() {
      for (;;) {
        for (let i = 0; i < 10; i++)
          await new Promise((done) => setImmediate(done));
        const now = waits.splice(0);
        if (now.length === 0) return;
        await Promise.all(now);
      }
    },
  };
}

/** A technician who raised, planned and leads work that is then rejected. */
let raisers = 0;
async function rejectedFor() {
  raisers += 1;
  const { person, by } = await someone(
    `Remy Raiser ${raisers}`,
    "Technician",
    "Planner",
  );
  await rule("Big jobs");
  const { what, body } = await good(
    ask(by, "POST", `/api/sites/${site}/work-orders`, input()),
  );
  const order = detailIn(what, body).work_order.id;
  await schedule(order);
  await edit(order, { lead_id: person });
  return { person, by, order };
}
const no = (order: string) =>
  good(reject("Manager", order, "The spare is on order."));

it("lets a late start stand after every read the phone makes by itself, and refuses it after an opening", async () => {
  const elsewhere = (await h.createSite("Example Quarry", [])).id;
  for (const opens of [false, true]) {
    const { person, by, order } = await rejectedFor();
    await settle();
    await no(order);
    await dispatch();
    const { inbox, asked, heard } = phoneOf(by);
    // App start, sync, a site switch and back, a reconnect, the counts, and
    // an opening made with no signal.
    inbox.refresh();
    await heard();
    inbox.setSite(elsewhere);
    inbox.refresh();
    await heard();
    inbox.setSite(site);
    inbox.setOnline(false);
    inbox.open();
    inbox.setOnline(true);
    inbox.refresh();
    inbox.recount();
    await heard();
    const shown = inbox.snapshot().rows.find((r) => r.record_id === order);
    assert.equal(shown?.kind, "approval_rejected", "the phone holds the news");
    inbox.markRead([shown.id]);
    await heard();
    assert.ok(!asked.some((url) => url.includes("opened")));
    const approval = (await latest(order)).id;
    assert.ok(!(await peopleTold(approval)).includes(person));

    if (opens) {
      inbox.open();
      await heard();
      assert.equal(asked.filter((url) => url.includes("opened=1")).length, 1);
    }
    assert.equal((await peopleTold(approval)).includes(person), opens);
    assert.deepEqual(await startByPhone(by, order), opens ? REFUSED : STANDS);
    const now = await orderAs(by, order);
    assert.equal(now.status, opens ? "scheduled" : "in_progress");
    assert.ok(now.approval?.state === "rejected");
    // Which reads `Started before approval`.
    assert.equal(now.approval.started_before, !opens);
    inbox.dispose();
    await setRoles(person);
  }
});

it("counts what waits as Hum does, before and after a decision", async () => {
  const { inbox, heard } = phoneOf("Manager");
  inbox.recount();
  await heard();
  assert.equal(inbox.approvals()?.count ?? 0, 0);
  await rule("Big jobs");
  const orders = [await make(), await make()];
  for (const left of [2, 1]) {
    inbox.recount();
    await heard();
    const count = await waiting("Manager");
    assert.equal(count?.count, left);
    assert.equal(inbox.approvals()?.count, left);
    assert.equal(inbox.approvals()?.oldest_at, count?.oldest_at);
    await good(approve("Manager", orders[2 - left] ?? ""));
  }
  inbox.dispose();
});

it("shows a rejection and an update made within 2 minutes as one row, naming each person once", async () => {
  const { person, by, order } = await rejectedFor();
  await no(order);
  await pushes();
  const { inbox, heard } = phoneOf(by);
  inbox.refresh();
  await heard();
  const rows = inbox.snapshot().rows.filter((r) => r.record_id === order);
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.ok(row && row.update_count > 1);
  const text = rowText(row, new Date(), "UTC");
  const all = `${text.what} ${text.who}`;
  assert.equal(all.split(NAMES.Manager).length, 2, all);
  assert.ok(!inbox.snapshot().rows.some((r) => r.kind === "approval_waiting"));
  inbox.dispose();
  await setRoles(person);
});
