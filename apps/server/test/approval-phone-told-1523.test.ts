import assert from "node:assert/strict";
import { it } from "node:test";
import type {
  InboxShelf,
  InboxTransport,
  NotificationView,
  SavedNotifications,
  WorkOrderApproval,
  WorkOrderMove,
} from "@hum/session";
import { moveFrom, openingBacklogView } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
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
  submit,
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
  statusOf,
} from "./approval-harness.ts";
import { dispatch, pushes, settle, waiting } from "./approval-post.ts";

// The phone's own inbox against Hum's real routes (#1488, #1523): what it
// reads by itself tells Hum nothing, so a start made with no signal stands;
// once the person opens the feed, that start is refused.

// The phone checks its types with its own globals, so the server's leave it out.
const transport = "../../mobile/src/inbox/notifications-api.ts";
const words = "../../mobile/src/inbox/notifications.ts";
const WORK = "../../mobile/src/work-orders";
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
type Net = {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
};
type Read<T> = Promise<{ kind: string; value: T }>;
const { approvalsApi } = (await import(`${WORK}/approvals-saved.ts`)) as {
  approvalsApi: (
    server: string,
    token: string,
    siteId: string,
    options: Net,
  ) => () => Read<ReadonlyMap<string, WorkOrderApproval | null>>;
};
const { approvalApi } = (await import(
  "../../mobile/src/approvals/api.ts" as string
)) as {
  approvalApi: (server: string, token: string, options: Net) => ApprovalApi;
};
interface ApprovalApi {
  item(id: string, automatic?: boolean): Read<{ state: string }>;
}
const { approvalStore } = (await import(
  "../../mobile/src/approvals/store.ts" as string
)) as {
  approvalStore: (
    api: ApprovalApi,
    site: string,
    person: string,
  ) => {
    state(): { item: { state: string } | null };
    activate(): () => void;
    setRoles(roles: readonly string[]): void;
    connect(online: boolean): void;
    open(id: string): void;
    load(): Promise<void>;
  };
};
interface Shown {
  id: string;
  site_id: string;
  status: string;
}
const { moveWorkOrder, putOnHold, resumeWork, workOrdersOf } = (await import(
  `${WORK}/store.ts`
)) as {
  moveWorkOrder: (
    store: DeviceStore,
    id: string,
    move: WorkOrderMove,
    approval?: WorkOrderApproval | null,
  ) => { ok: boolean };
  putOnHold: (
    store: DeviceStore,
    order: Shown,
    reason: string,
    note: null,
  ) => { ok: boolean };
  resumeWork: (store: DeviceStore, id: string, hold: string) => string;
  workOrdersOf: (
    store: DeviceStore,
    siteId: string,
    actor: { id: string; name: string; role: string },
    assets: [],
  ) => { orders: Shown[] };
};
const { refusedCardOf } = (await import(`${WORK}/model.ts`)) as {
  refusedCardOf: (
    order: Shown,
    clashes: [],
    decided: null,
    timeZone: string,
  ) => { card: { body: string } | null };
};
const { inboxOf } = (await import(
  "../../mobile/src/inbox/model.ts" as string
)) as {
  inboxOf: (
    store: DeviceStore,
    site: string,
    roles: readonly string[],
  ) => { items: { kind: string; refusal: unknown }[] };
};
const { notAppliedReason } = (await import(
  "../../mobile/src/inbox/copy.ts" as string
)) as { notAppliedReason: (refusal: unknown) => string };

const STANDS = ["applied", null];
const REFUSED = ["refused", "work_order_approval_rejected"];
const REJECTED_WORDS =
  "This work order was rejected. A planner has to submit it again before work can start.";
const WAITING_WORDS =
  "It was waiting for approval when it reached Hum. Someone must approve it before work starts.";

function tokenOf(who: Caller): string {
  const token = (typeof who === "string" ? as(who) : who).authorization
    ?.split(" ")
    .at(-1);
  assert.ok(token);
  return token;
}
const net: Net = {
  fetch: async (url, init) => h.app.request(url, init),
};

/** The inbox of a phone signed in as `who`, over its real transport. */
function phoneOf(who: Caller) {
  const token = tokenOf(who);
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

const { auditApi, recordActivityApi } = await import(
  "../../mobile/src/audit/api.ts" as string
);
const { homeMonitorReads } = await import(
  "../../mobile/src/home/monitor-api.ts" as string
);

for (const preview of ["Home", "Activity"])
  it(`${preview} leaves a stale Waiting card untold and its offline start stands`, async () => {
    const { person, by, order } = await rejectedFor();
    const at = ["https://hum.test", tokenOf(by), site, net] as const;
    const waiting = await approvalsApi(...at)();
    assert.equal(waiting.value.get(order)?.state, "waiting");
    await no(order);
    const approval = (await latest(order)).id;
    const told = async () => (await peopleTold(approval)).includes(person);
    assert.equal(await told(), false);
    if (preview === "Home") {
      const { monitor } = homeMonitorReads(...at);
      for (const widget of ["recent_activity", "assigned_work"]) {
        const reply = await monitor.widget(
          widget,
          openingBacklogView.filters,
          new AbortController().signal,
        );
        assert.equal(reply.kind, "ok");
        assert.ok(JSON.stringify(reply.value).includes(order), widget);
        assert.equal(await told(), false, widget);
      }
    } else {
      const activity = recordActivityApi(auditApi(...at));
      const reply = await activity.page({ table: "work_order", record: order });
      assert.equal(reply.kind, "ok");
      assert.ok(
        JSON.stringify(reply.value.entries).includes("The spare is on order."),
      );
      assert.equal(await told(), false);
    }
    assert.deepEqual(await startByPhone(by, order), STANDS);
    assert.equal(await statusOf(order), "in_progress");
    await setRoles(person);
  });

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

/** The phone's own store and sync engine, signed in as this person, and what its screens say. */
async function workPhone(person: string) {
  let signal = true;
  const {
    id: device,
    store,
    engine,
  } = await h.device(
    person,
    `work-${person}`,
    undefined,
    undefined,
    () => !signal,
  );
  const actor = { id: person, name: "Remy Raiser", role: "Technician" };
  const shown = (order: string) => {
    const found = workOrdersOf(store, site, actor, []).orders.find(
      ({ id }) => id === order,
    );
    assert.ok(found);
    return found;
  };
  await engine.syncUntilDrained();
  return {
    store,
    shown,
    sync: () => engine.syncUntilDrained(),
    async noSignal(change: () => unknown) {
      signal = false;
      change();
      signal = true;
      await engine.syncUntilDrained();
    },
    /** Each refusal Hum gave this phone for the order. */
    refusals: async (order: string) =>
      (
        await h.pool.query<{ reason: string; detail: string }>(
          `SELECT response ->> 'reason' AS reason, response ->> 'detail' AS detail
           FROM sync_change
           WHERE record_id = $1 AND device_id = $2 AND outcome = 'refused'`,
          [order, device],
        )
      ).rows,
    card: (order: string) =>
      refusedCardOf(shown(order), [], null, "UTC").card?.body ?? "",
    inbox: () =>
      inboxOf(store, site, ["Technician"]).items.flatMap((item) =>
        item.kind === "not_applied" ? [notAppliedReason(item.refusal)] : [],
      ),
  };
}
const start = moveFrom("scheduled", "start");
const refusedFor = (detail: string) => [{ reason: "invalid", detail }];

for (const held of [false, true])
  it(`says the approved words when ${held ? "work held before any start is resumed" : "work is started"} with no signal after the person was told`, async () => {
    const { person, by, order } = await rejectedFor();
    const phone = await workPhone(person);
    if (held) {
      assert.ok(putOnHold(phone.store, phone.shown(order), "parts", null).ok);
      await phone.sync();
      assert.equal(await statusOf(order), "on_hold");
    }
    await settle();
    await no(order);
    await dispatch();
    const { inbox, heard } = phoneOf(by);
    inbox.open();
    await heard();
    assert.ok((await peopleTold((await latest(order)).id)).includes(person));

    const hold = phone.store
      .records("work_order_hold")
      .find((row) => row.data.work_order_id === order);
    await phone.noSignal(() => {
      if (held) resumeWork(phone.store, order, hold?.id ?? "");
      else assert.ok(moveWorkOrder(phone.store, order, start).ok);
    });
    assert.deepEqual(await phone.refusals(order), refusedFor(REFUSED[1] ?? ""));
    const status = held ? "on_hold" : "scheduled";
    assert.equal(await statusOf(order), status);
    assert.equal(phone.shown(order).status, status);
    assert.ok(phone.card(order).includes(` ${REJECTED_WORDS} `));
    assert.deepEqual(phone.inbox(), [REJECTED_WORDS]);
    inbox.dispose();
    await setRoles(person);
  });

it("keeps the waiting words for a start that waits, and starts a waiting Emergency", async () => {
  const { person, by, order } = await rejectedFor();
  const urgent = await make({ urgency: "emergency" });
  await schedule(urgent);
  await edit(urgent, { lead_id: person });
  const phone = await workPhone(person);
  const read = await approvalsApi("https://hum.test", tokenOf(by), site, net)();
  assert.equal(read.kind, "ok");
  const approval = read.value.get(urgent);
  assert.equal(approval?.state, "waiting");
  assert.ok(moveWorkOrder(phone.store, urgent, start, approval).ok);
  // This phone hasn't read yet that the other one waits.
  assert.ok(moveWorkOrder(phone.store, order, start).ok);
  await phone.sync();
  assert.deepEqual(
    await phone.refusals(order),
    refusedFor("work_order_waiting_approval"),
  );
  assert.ok(phone.card(order).includes(` ${WAITING_WORDS} `));
  assert.deepEqual(phone.inbox(), [WAITING_WORDS]);
  assert.deepEqual(await phone.refusals(urgent), []);
  assert.equal(await statusOf(urgent), "in_progress");
  await setRoles(person);
});

it("tells nobody by the list read after each sync or an open approval read again, and tells who opens one", async () => {
  const { person, by, order } = await rejectedFor();
  await setRoles(person, "Technician", "Admin");
  await no(order);
  const approval = (await latest(order)).id;
  const told = async () => (await peopleTold(approval)).includes(person);
  const token = tokenOf(by);
  const list = await approvalsApi("https://hum.test", token, site, net)();
  assert.equal(list.kind, "ok");
  assert.equal(list.value.get(order)?.state, "rejected");
  assert.ok(!(await told()));

  const api = approvalApi("https://hum.test", token, net);
  const automatic: boolean[] = [];
  const store = approvalStore(
    {
      ...api,
      item(id, again = false) {
        automatic.push(again);
        return api.item(id, again);
      },
    },
    site,
    person,
  );
  const again = await api.item(approval, true);
  assert.equal(again.kind, "ok", JSON.stringify(again));
  assert.equal(again.value.state, "rejected");
  assert.ok(!(await told()));
  store.activate();
  store.setRoles(["Technician", "Admin"]);
  store.connect(true);
  store.open(approval);
  await store.load();
  await store.load();
  assert.equal(store.state().item?.state, "rejected");
  assert.deepEqual(automatic, [false, false, true]);
  assert.ok(await told());
  await setRoles(person);
});

// Use the shipped cache codec. Reopening gets only the bytes the old reader wrote.
const { approvalsReader, approvalsShelf, seenApi } = await import(
  `${WORK}/approvals-saved.ts`
);
async function cardReader(person: string, by: Caller, store: DeviceStore) {
  const scope = { server: "https://hum.test", personId: person, siteId: site };
  const data = new Map<string, string>();
  const shelf = approvalsShelf(() => ({
    get: (key: string) => data.get(key) ?? null,
    set: (key: string, value: string) => data.set(key, value),
    clear: () => data.clear(),
  }));
  const read = approvalsApi(scope.server, tokenOf(by), site, net);
  const attempts: string[] = [];
  const responses: number[] = [];
  const send = seenApi(scope, tokenOf(by), {
    fetch: async (url: string, init: RequestInit) => {
      attempts.push(url);
      const status = responses.shift();
      if (status === 0) throw Error("offline");
      if (status)
        return Response.json(
          { error: status === 401 ? "session_ended" : "not_found" },
          { status },
        );
      return net.fetch(url, init);
    },
  });
  const open = () =>
    approvalsReader({
      cache: shelf.cache(scope),
      read,
      now: () => new Date(),
      onChange: () => {},
      reports: { store: () => store, send },
    });
  return {
    open,
    attempts,
    responses,
    scope,
    shelf,
    async refresh() {
      const ready = pause();
      const loader = approvalsReader({
        cache: shelf.cache(scope),
        read,
        now: () => new Date(),
        onChange: ready.resolve,
      });
      loader.load();
      await ready.promise;
      loader.close();
    },
  };
}

for (const held of [false, true])
  it(`a look offline survives restart once and stops a second phone's ${held ? "resume" : "start"}`, async () => {
    const { person, by, order } = await rejectedFor();
    const second = await workPhone(person);
    if (held) {
      assert.ok(putOnHold(second.store, second.shown(order), "parts", null).ok);
      await second.sync();
    }
    const first = await h.device(person, `card-${person}`);
    await first.engine.syncUntilDrained();
    await no(order);
    const approval = (await latest(order)).id;
    const card = await cardReader(person, by, first.store);
    await card.refresh();
    const reader = card.open();
    await reader.connect(true);
    assert.equal(card.attempts.length, 0);
    await reader.connect(false);
    reader.seen(order, approval);
    reader.close();
    await reader.connect(true);
    await card.refresh();
    assert.ok(!(await peopleTold(approval)).includes(person));
    assert.deepEqual(card.attempts, []);
    const restart = card.open();
    card.responses.push(0, 401, 503);
    for (let n = 1; n <= 3; n++) {
      await restart.connect(true);
      assert.equal(card.attempts.length, n);
      assert.ok(!(await peopleTold(approval)).includes(person));
    }
    await Promise.all([restart.connect(true), restart.connect(true)]);
    restart.seen(order, approval);
    restart.close();
    await card.open().connect(true);
    assert.equal(card.attempts.length, 4);
    assert.equal(
      (await peopleTold(approval)).filter((p) => p === person).length,
      1,
    );
    await second.noSignal(() => {
      if (held) {
        const hold = second.store
          .records("work_order_hold")
          .find((row) => row.data.work_order_id === order);
        assert.ok(hold);
        resumeWork(second.store, order, hold.id);
      } else assert.ok(moveWorkOrder(second.store, order, start).ok);
    });
    assert.deepEqual(
      await second.refusals(order),
      refusedFor("work_order_approval_rejected"),
    );
    assert.ok(second.card(order).includes(REJECTED_WORDS));
    assert.deepEqual(second.inbox(), [REJECTED_WORDS]);
  });

for (const lose of [false, true])
  it(`a queued start goes before a look, including while uploading (lost reply: ${lose})`, async () => {
    const { person, by, order } = await rejectedFor();
    let offline = false;
    let loseNext = lose;
    const pushing = pause();
    const release = pause();
    const phone = await h.device(
      person,
      `start-${person}`,
      (t) => ({
        pull: (body, signal) => t.pull(body, signal),
        async push(body, signal) {
          pushing.resolve();
          await release.promise;
          const reply = await t.push(body, signal);
          if (loseNext) {
            loseNext = false;
            throw Error("lost answer");
          }
          return reply;
        },
      }),
      undefined,
      () => offline,
    );
    await phone.engine.syncUntilDrained();
    offline = true;
    assert.ok(moveWorkOrder(phone.store, order, start).ok);
    offline = false;
    await no(order);
    const approval = (await latest(order)).id;
    const card = await cardReader(person, by, phone.store);
    await card.refresh();
    const reader = card.open();
    // Even a stale rendered panel callback which has not yet seen the local start.
    reader.seen(order, approval);
    await reader.connect(true);
    assert.deepEqual(card.attempts, []);
    phone.store.queueSaved();
    const sent = phone.engine.push();
    await pushing.promise;
    await reader.connect(true);
    assert.deepEqual(card.attempts, []);
    assert.ok(!(await peopleTold(approval)).includes(person));
    release.resolve();
    assert.equal(await sent, !lose);
    if (lose) {
      await reader.connect(true);
      assert.deepEqual(card.attempts, []);
    }
    await phone.engine.syncUntilDrained();
    await reader.connect(true);
    assert.equal(card.attempts.length, 1);
    assert.equal(await statusOf(order), "in_progress");
    assert.ok(!(await peopleTold(approval)).includes(person));
    const shown = workOrdersOf(
      phone.store,
      site,
      { id: person, name: "Remy Raiser", role: "Technician" },
      [],
    ).orders.find((o) => o.id === order);
    assert.ok(shown && putOnHold(phone.store, shown, "parts", null).ok);
    await phone.engine.syncUntilDrained();
    const hold = phone.store
      .records("work_order_hold")
      .find((row) => row.data.work_order_id === order);
    assert.ok(hold);
    resumeWork(phone.store, order, hold.id);
    await phone.engine.syncUntilDrained();
    assert.equal(await statusOf(order), "in_progress");
  });

it("forgets a look on replacement, permanent refusal and sign-out", async () => {
  const { person, by, order } = await rejectedFor();
  await no(order);
  const phone = await workPhone(person);
  const card = await cardReader(person, by, phone.store);
  await card.refresh();
  const old = (await latest(order)).id;
  const first = card.open();
  first.seen(order, old);
  first.close();
  await edit(order, { title: "Use a smaller bearing" });
  await good(submit(order, old));
  await no(order);
  await card.refresh();
  const next = (await latest(order)).id;
  const reader = card.open();
  reader.seen(order, old);
  await reader.connect(true);
  assert.deepEqual(card.attempts, []);
  await reader.connect(false);
  reader.seen(order, next);
  card.responses.push(404);
  await reader.connect(true);
  await reader.connect(true);
  assert.equal(card.attempts.length, 1);
  assert.ok(!(await peopleTold(next)).includes(person));
  reader.close();
  card.shelf.clear(card.scope.server, person);
  assert.equal(card.open().known().size, 0);
});

function pause() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
