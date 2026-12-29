import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { detailIn } from "./approval-answers.ts";
import {
  approve,
  ask,
  begin,
  type Caller,
  fromRequestBy,
  good,
  latest,
  peopleTold,
  REJECTED,
  reassign,
  reject,
  said,
  someone,
  startByPhone,
  submit,
} from "./approval-calls.ts";
import {
  as,
  byKey,
  cost,
  edit,
  guestOn,
  h,
  id,
  input,
  make,
  rule,
  schedule,
  setRoles,
  site,
  writeAs,
} from "./approval-harness.ts";
import {
  choose,
  dispatch,
  feed,
  fetched,
  mails,
  one,
  opened,
  packets,
  phoneOf,
  pushes,
  retryNow,
  sendMails,
  sendPushes,
  settle,
  setUpMail,
  world,
} from "./approval-post.ts";

// What an approval's email and push say and when they go, and when a person
// counts as told of a rejection (#1488, Notifications rule 8, Approval rule 7).

const REASON = "Wait for the June shutdown, the spare is on order.";
const AUTOMATIC = { "x-hum-automatic-read": "1" };
const KNOWN = ["refused", "work_order_approval_rejected"];
const STANDS = ["applied", null];
const emailMe = {
  approval_waiting: { email: true },
  approval_rejected: { email: true },
};

let mailReady = false;
async function withMail(...people: string[]) {
  if (!mailReady) await setUpMail();
  mailReady = true;
  for (const person of people) await choose(person, emailMe);
}
afterEach(async () => {
  world.relay = true;
  world.mail = "sent";
  for (const who of ["Manager", "Supervisor", "Planner"] as const)
    await choose(id(who), {});
});
it("emails whoever chose it, with the work, what happened and a link, and no reason", async () => {
  await withMail(id("Manager"), id("Planner"));
  await rule("Big jobs");
  const order = await make();
  const { rows } = await h.pool.query<{ code: string }>(
    "SELECT code FROM work_order WHERE id = $1",
    [order],
  );
  const code = rows[0]?.code ?? "";
  await dispatch();
  assert.deepEqual(await sendMails(), ["Grace Sample"], "off unless chosen");
  const [waits] = mails;
  assert.equal(waits?.subject, `${code} Replace press seal`);
  assert.match(
    waits?.text ?? "",
    /Waiting for your approval\. Asked by Priya Sample\./,
  );
  assert.match(waits?.text ?? "", /https:\/\/hum\.example\.test\//);
  assert.equal(waits?.text.split("Priya Sample").length, 2, "named once");

  await settle();
  await good(reject("Manager", order, REASON));
  await dispatch();
  assert.deepEqual(await sendMails(), ["Priya Sample"]);
  const [came] = mails;
  assert.match(came?.text ?? "", /Rejected by Grace Sample\./);
  assert.equal(came?.text.split("Grace Sample").length, 2, "named once");
  assert.ok(!JSON.stringify(mails).includes("shutdown"));
});

it("sends no email that waited once it was decided, moved or no longer theirs, first try or later", async () => {
  await withMail(id("Manager"));
  await rule("Big jobs");
  const cases: Record<string, (order: string) => Promise<unknown>> = {
    decided: (order) => good(approve("Supervisor", order)),
    moved: (order) => good(reassign("Admin", order, id("Admin"))),
    "role lost": () => setRoles(id("Manager"), "Viewer"),
  };
  for (const [name, change] of Object.entries(cases))
    for (const tried of [false, true]) {
      const order = await make();
      await dispatch();
      if (tried) {
        world.mail = "refused";
        assert.deepEqual(await sendMails(), []);
        world.mail = "sent";
      }
      await change(order);
      await retryNow();
      assert.deepEqual(await sendMails(), [], `${name}, tried ${tried}`);
      await setRoles(id("Manager"), "Manager");
      await settle();
    }
  // One that is still theirs goes out on its next try, once.
  await make();
  await dispatch();
  world.mail = "refused";
  await sendMails();
  world.mail = "sent";
  await retryNow();
  assert.deepEqual(await sendMails(), ["Grace Sample"]);
  await retryNow();
  assert.deepEqual(await sendMails(), []);
});

it("puts no cost, reason, note or detail of a person in a push, an email, the log or the console", async (t) => {
  const lines: unknown[] = [];
  for (const kind of ["log", "info", "warn", "error"] as const)
    t.mock.method(console, kind, (...said: unknown[]) => lines.push(said));
  await withMail(id("Manager"), id("Planner"));
  await phoneOf("sealed", as("Manager"), true);
  await phoneOf("sealed too", as("Planner"), true);
  const mode = (to: string) =>
    good(ask("Admin", "PUT", "/api/push/mode", { mode: to }));
  await rule("Costly jobs", { cost_over: 1000 });
  // A short cost can also occur in a random work order UUID.
  const costPattern = /7,?316,?924,?857/;
  const seen: unknown[] = [];
  for (const how of ["fetch", "sealed"]) {
    await mode(how);
    const { person: sender } = await someone(
      `Rosa Requests ${how}`,
      "Requester",
    );
    const order = await fromRequestBy(sender);
    await edit(order, {
      description: "Call 555 0142, 12 Hidden Street",
      estimated_cost: 7_316_924_857,
    });
    const send = async () => {
      const from = packets.length;
      world.relay = { failure: "relay_unreachable" };
      world.mail = "refused";
      await dispatch();
      await sendPushes();
      await sendMails();
      world.relay = true;
      world.mail = "sent";
      await retryNow();
      await sendPushes();
      assert.ok((await sendMails()).length > 0);
      const sent = packets.slice(from);
      assert.ok(sent.length > 1);
      seen.push(...sent, ...(await Promise.all(sent.map(fetched))));
      seen.push(
        ...mails.map(({ subject, text, html }) => [subject, text, html]),
      );
      for (const packet of sent)
        if (packet.envelope.mode === "sealed") seen.push(opened(packet));
    };
    await send();
    await settle();
    await good(reject("Manager", order, REASON));
    await send();
    await settle();
  }
  await mode("fetch");
  seen.push((await good(ask("Admin", "GET", "/api/push/log"))).body);
  const all = JSON.stringify([seen, lines.map(String)]);
  assert.ok(all.includes("Rejected by Grace Sample."));
  assert.ok(all.includes("Waiting for your approval."));
  for (const secret of [
    costPattern,
    /shutdown/,
    /Seal is leaking/,
    /Rosa/i,
    /@/,
    /555 0142/,
    /Hidden Street/,
  ])
    assert.doesNotMatch(all, secret);
  // The site's delivery log names who an email went to, and never what it said.
  const { body: log } = await good(
    ask("Admin", "GET", `/api/sites/${site}/delivery-log`),
  );
  const logged = JSON.stringify(log);
  assert.ok(logged.includes("approval_rejected"));
  assert.doesNotMatch(logged, costPattern);
  assert.doesNotMatch(logged, /shutdown|Seal is|Rosa|555 0142|Hidden/);
  // The reason starts in the inbox entry, and nowhere else.
  const [row] = await feed("Planner");
  assert.equal(row?.what.params.reason, REASON);
});

/** Rejected scheduled work of the Technician's, who also raised it, with its news sent. */
async function rejectedFor(by: { person: string; by: Caller }) {
  await rule("Big jobs");
  const { what, body } = await good(
    ask(by.by, "POST", `/api/sites/${site}/work-orders`, input()),
  );
  const order = detailIn(what, body).work_order.id;
  await schedule(order);
  await edit(order, { lead_id: by.person });
  await settle();
  await good(reject("Manager", order, REASON));
  return { order, approval: (await latest(order)).id };
}
let raisers = 0;
async function raiser() {
  raisers += 1;
  const one = await someone(`Toni Told ${raisers}`, "Technician", "Planner");
  await phoneOf("toni", one.by);
  return one;
}
const newsOf = async (who: Caller, order: string) =>
  (await feed(who, {}, AUTOMATIC)).find((n) => n.record_id === order)?.id ??
  assert.fail("no news of it");

it("leaves a genuine offline start standing after a push nobody opened, and refuses it once the list was opened", async () => {
  for (const open of [false, true]) {
    const toni = await raiser();
    await withMail(toni.person);
    const { order, approval } = await rejectedFor(toni);
    assert.ok(
      (await pushes()).includes("toni: Rejected by Grace Sample."),
      "sent, and its text fetched",
    );
    await sendMails();
    assert.ok(mails.length > 0, "emailed too");
    if (open)
      assert.ok(
        (await feed(toni.by, { opened: "1" })).some(
          (n) => n.record_id === order,
        ),
      );
    assert.equal((await peopleTold(approval)).includes(toni.person), open);
    assert.deepEqual(
      await startByPhone(toni.by, order),
      open ? KNOWN : STANDS,
      open ? "they had read it" : "they couldn't know",
    );
    if (open) assert.deepEqual(await said(begin(toni.by, order)), REJECTED);
    await setRoles(toni.person);
  }
});

it("tells nobody by a badge, a background list, a fetched text or a read mark", async () => {
  const toni = await raiser();
  const { order, approval } = await rejectedFor(toni);
  await pushes();
  const news = await newsOf(toni.by, order);
  const get = (path: string, headers = {}) =>
    good(ask({ ...bearer(toni.by), ...headers }, "GET", path));
  await get(`/api/notifications/waiting?site=${site}`);
  await feed(toni.by);
  await feed(toni.by, { filter: "unread" });
  await feed(toni.by, { opened: "1" }, AUTOMATIC);
  await feed(toni.by, { opened: "0" });
  await get(`/api/notifications/${news}`, AUTOMATIC);
  for (const body of [{ ids: [news] }, { all: true, site }])
    await good(ask(toni.by, "POST", "/api/notifications/read", body));
  const manager = id("Manager");
  assert.deepEqual(
    await peopleTold(approval),
    [manager],
    "only whoever rejected it",
  );

  // Opening the entry itself is reading it.
  const entry = await one(toni.by, news);
  assert.equal(entry.what.params.reason, REASON);
  assert.deepEqual(await peopleTold(approval), [manager, toni.person]);
  // Only the one who opened it, and only of what they saw.
  await feed("Planner", { opened: "1" });
  assert.deepEqual(await peopleTold(approval), [
    manager,
    toni.person,
    id("Planner"),
  ]);
  await setRoles(toni.person);
});
const bearer = (who: Caller) => (typeof who === "string" ? as(who) : who);

it("tells of every rejection a grouped row shows, once it is opened", async () => {
  await rule("Big jobs");
  const order = await make();
  await settle();
  await good(reject("Manager", order, "Too dear this month"));
  const first = (await latest(order)).id;
  await cost(order, 90);
  await good(submit(order, first));
  await good(reject("Manager", order, REASON));
  const second = (await latest(order)).id;
  assert.notEqual(first, second);
  await dispatch();
  const told = async () => [
    (await peopleTold(first)).length,
    (await peopleTold(second)).length,
  ];
  const before = await told();
  const row = (await feed("Planner")).find((n) => n.record_id === order);
  assert.deepEqual(
    row?.items.map(({ what }) => what.params.reason),
    [REASON, "Too dear this month"],
  );
  assert.deepEqual(await told(), before);
  await feed("Planner", { opened: "1" });
  for (const approval of [first, second])
    assert.ok((await peopleTold(approval)).includes(id("Planner")));
});

it("shortens a long reason to its start", async () => {
  await rule("Big jobs");
  const order = await make();
  await settle();
  await good(reject("Manager", order, `First line\n\n${"word ".repeat(60)}`));
  await dispatch();
  const row = (await feed("Planner")).find((n) => n.record_id === order);
  const reason = row?.what.params.reason ?? "";
  assert.ok(reason.startsWith("First line word word"));
  assert.ok(reason.endsWith("…") && [...reason].length <= 120, reason);
});

it("refuses keys on every notification route, and gives a guest nothing about approvals", async () => {
  await rule("Big jobs");
  const order = await make();
  const guest = await guestOn(order);
  await dispatch();
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM notification WHERE record_id = $1 AND kind = 'approval_waiting'",
    [order],
  );
  const row = rows[0]?.id;
  // Even one an older role left behind is not a guest's to read.
  await writeAs(h.admin, (tx) =>
    tx.client.query(
      `INSERT INTO notification (organisation_id, person_id, site_id, kind, record_table, record_id, first_event_at, last_event_at)
       SELECT organisation_id, $2, site_id, 'approval_rejected', record_table, record_id, now(), now()
       FROM notification WHERE id = $1`,
      [row, guest.person],
    ),
  );
  const routes: [string, string, object?][] = [
    ["GET", "/api/notifications?opened=1"],
    ["GET", `/api/notifications?site=${site}`],
    ["GET", "/api/notifications/waiting"],
    ["GET", `/api/notifications/waiting?site=${site}`],
    ["GET", `/api/notifications/${row}`],
    ["POST", "/api/notifications/read", { all: true }],
    ["GET", "/api/notification-settings"],
    ["GET", `/api/push/wakes/${row}`],
    ["GET", "/api/push/log"],
  ];
  for (const [method, path, body] of routes) {
    const key = await ask(byKey(), method, path, body);
    assert.ok([401, 403].includes(key.status), key.what);
    const theirs = await guest.call(method, path, body);
    if (path.includes("settings")) continue;
    assert.doesNotMatch(
      JSON.stringify(theirs.body),
      /approval_|"approvals":\{/,
      path,
    );
  }
  const none = await ask({}, "GET", "/api/notifications/waiting");
  assert.equal(none.status, 401);
});
