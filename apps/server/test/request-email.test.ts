import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import { labelToken, type Role } from "@hum/session";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import {
  createNotificationMailer,
  mayEmail,
} from "../src/notification-mail.ts";
import {
  dispatchEvents,
  type NotificationMailer,
} from "../src/notifications.ts";
import { createSmtpSender, createSmtpTestSender } from "../src/smtp-test.ts";
import { readMessage, smtpStub } from "./smtp-stub.ts";
import { startSyncHarness } from "./sync-harness.ts";

// Request updates by email (#288): anyone who sends a request from a public
// label, signed in or not, may leave an address, and hears by email when the request is decided
// or a Planner writes them a `To requester` message. The address stays private:
// only the site's Admin reads it, in Request triage. Everything here is
// invented: Example Foods Ltd, Dallas Plant 02 (which has mail), Fort Worth
// Plant 05 (which doesn't), a loopback SMTP server and example.com addresses.

const PUBLIC_URL = "https://hum.example.test";
const SMTP_HOST = "smtp.example.test";
const ADDRESS = "jo.tanner@example.com";
const resolveTarget = async (name: string) =>
  name === SMTP_HOST ? "127.0.0.1" : null;

type Who =
  | "admin"
  | "manager"
  | "planner"
  | "supervisor"
  | "tech"
  | "viewer"
  | "requester";

const MEMBERS: Array<[Exclude<Who, "admin">, string, Role]> = [
  ["manager", "Mara Lindqvist", "Manager"],
  ["planner", "Priya Nair", "Planner"],
  ["supervisor", "Sam Kim", "Supervisor"],
  ["tech", "Dana Reyes", "Technician"],
  ["viewer", "Vic Moreno", "Viewer"],
  ["requester", "Rosa Diaz", "Requester"],
];

// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;

async function setUp(t: { after: (fn: () => unknown) => void }) {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = await h.createSite("Dallas Plant 02", []);
  const quietSite = await h.createSite("Fort Worth Plant 05", []);
  const ids = new Map<Who, string>([["admin", h.admin]]);
  for (const [who, name] of MEMBERS) ids.set(who, await h.person(name));
  const id = (who: Who) => ids.get(who) as string;
  const motors = await withActor(h.pool, h.admin, async (tx) => {
    const out = new Map<string, string>();
    for (const at of [site.id, quietSite.id]) {
      for (const [who, , role] of MEMBERS)
        await createRecord(tx, "site_member", {
          site_id: at,
          person_id: id(who),
          roles: [role],
        });
      const line = await createRecord(tx, "location", {
        site_id: at,
        name: "Line 3",
      });
      const motor = await createRecord<RecordFields & { id: string }>(
        tx,
        "asset",
        { site_id: at, name: "Drive Motor M-304", location_id: line.id },
      );
      out.set(at, motor.id);
    }
    return out;
  });

  const secretKey = Buffer.alloc(32, 41);
  const saved = await createMailSetup({
    pool: h.appPool,
    secretKey,
    sendTest: createSmtpTestSender(resolveTarget),
  }).save(h.admin, site.id, {
    host: SMTP_HOST,
    port: smtp.port,
    security: "none",
    from_name: "Northfield Maintenance",
    from_address: "maintenance@example.test",
    username: "mailer",
    password: "fake-smtp-password",
  });
  assert.ok("status" in saved && saved.status === "on");
  const mailer = createNotificationMailer({ secretKey, publicUrl: PUBLIC_URL });
  const sender = createMailDispatcher({
    pool: h.appPool,
    secretKey,
    maySend: mayEmail,
    send: createSmtpSender(resolveTarget),
  });

  const tokens = new Map<Who, string>();
  for (const who of ids.keys())
    tokens.set(who, (await h.signIn(id(who))).token);
  let addresses = 0;
  const request = async (
    method: string,
    path: string,
    body: unknown,
    who: Who | null,
  ) => {
    const res = await h.app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: {
          ...(who ? h.bearer(tokens.get(who) ?? "") : {}),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { incoming: { socket: { remoteAddress: `192.0.2.${++addresses}` } } },
    );
    const text = await res.text();
    return {
      status: res.status,
      text,
      body: (text ? JSON.parse(text) : null) as Answer,
    };
  };
  const call = (who: Who, method: string, path: string, body?: unknown) =>
    request(method, path, body, who);
  /** Someone sends from the motor's label: with no account unless `who` says. */
  const send = (
    fields: { email?: unknown; id?: string } = {},
    at = site.id,
    who: Who | null = null,
  ) =>
    request(
      "POST",
      "/api/public/requests",
      {
        id: fields.id ?? randomUUID(),
        label: labelToken({ kind: "asset", id: motors.get(at) as string }),
        description: "Squeal from the drive end\nHousing is hot",
        photos: [],
        ...("email" in fields ? { email: fields.email } : {}),
      },
      who,
    );
  const sent = async (email: string | null = ADDRESS, at = site.id) => {
    const requestId = randomUUID();
    const res = await send(
      email === null ? { id: requestId } : { id: requestId, email },
      at,
    );
    assert.equal(res.status, 201, res.text);
    return { id: requestId, token: res.body.token as string, answer: res.text };
  };
  const status = (token: string) =>
    request("GET", `/api/public/requests/${token}`, undefined, null);
  const stop = (token: string) =>
    request("POST", `/api/public/requests/${token}/stop-emails`, {}, null);
  const decide = async (requestId: string, body: Record<string, unknown>) => {
    const res = await call(
      "planner",
      "POST",
      `/api/requests/${requestId}/decision`,
      body,
    );
    assert.equal(res.status, 200, res.text);
  };
  const approve = (requestId: string) =>
    decide(requestId, {
      kind: "approve",
      work_order_id: randomUUID(),
      title: "Replace drive-end bearing",
      work_type: "corrective",
      urgency: "high",
    });
  const comment = async (
    requestId: string,
    body: string,
    toRequester = true,
  ) => {
    const commentId = randomUUID();
    const res = await call("planner", "POST", "/api/comments", {
      id: commentId,
      table: "request",
      record: requestId,
      body,
      to_requester: toRequester,
    });
    assert.equal(res.status, 201, res.text);
    return commentId;
  };
  const version = async (
    commentId: string,
    kind: "edit" | "withdraw",
    body?: string,
  ) => {
    const res = await call(
      "planner",
      "POST",
      `/api/comments/${commentId}/versions`,
      { id: randomUUID(), kind, ...(body === undefined ? {} : { body }) },
    );
    assert.equal(res.status, 201, res.text);
  };
  const dispatch = () => dispatchEvents(h.appPool, { mailer });
  /** The requester mail Hum queued, oldest first. */
  const queued = async () =>
    (
      await h.pool.query<{
        id: string;
        event: string;
        recipient_address: string;
        record_id: string;
      }>(
        `SELECT id, event, recipient_address, record_id FROM mail_delivery
         WHERE recipient_person_id IS NULL ORDER BY created_at, id`,
      )
    ).rows;
  const delivery = async (deliveryId: string) =>
    (
      await h.pool.query(
        `SELECT d.outcome, d.attempt_count, d.failure_code,
                q.next_attempt_at IS NOT NULL AS waiting
         FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id
         WHERE d.id = $1`,
        [deliveryId],
      )
    ).rows[0];
  const stored = async () =>
    (
      await h.pool.query<{ request_id: string; address: string }>(
        "SELECT request_id::text, address FROM request_email ORDER BY created_at",
      )
    ).rows;
  const statusUrl = (token: string) => `${PUBLIC_URL}/r/${token}`;

  return {
    h,
    smtp,
    site,
    quietSite,
    motors,
    id,
    call,
    send,
    sent,
    status,
    stop,
    decide,
    approve,
    comment,
    version,
    dispatch,
    mailer,
    sender,
    queued,
    delivery,
    stored,
    statusUrl,
  };
}

test("a blank email changes nothing, a bad one is refused, and only the public form at a site with mail keeps one, from any sender (acceptance 1)", async (t) => {
  const s = await setUp(t);
  const label = (at: string) =>
    `/api/public/labels/${labelToken({ kind: "asset", id: s.motors.get(at) as string })}`;
  const withMail = await s.call("requester", "GET", label(s.site.id));
  assert.equal(withMail.status, 200, withMail.text);
  // Signed in or not, the public form's sender may leave an email.
  assert.equal(withMail.body.form?.emails, true);
  const anonymous = await s.h.app.request(`http://hum.test${label(s.site.id)}`);
  assert.equal(((await anonymous.json()) as Answer).form.emails, true);
  const quiet = await s.h.app.request(
    `http://hum.test${label(s.quietSite.id)}`,
  );
  assert.equal(((await quiet.json()) as Answer).form.emails, false);

  const blank = await s.sent("   ");
  const none = await s.sent(null);
  assert.deepEqual(await s.stored(), []);
  assert.equal((await s.status(blank.token)).body.email_updates, "none");
  assert.equal((await s.status(none.token)).body.email_updates, "none");
  await s.approve(blank.id);
  await s.dispatch();
  assert.deepEqual(await s.queued(), []);

  for (const email of ["jo.tanner", "jo tanner@example.com", 42]) {
    const refused = await s.send({ email });
    assert.deepEqual(
      [refused.status, refused.body],
      [400, { error: "invalid", field: "email", problem: "bad_email" }],
    );
  }
  assert.equal(
    await s.h.pool
      .query("SELECT count(*)::int AS n FROM request")
      .then((r) => r.rows[0].n),
    2,
  );

  // A site with no mail service stores nothing, and the answer is the same.
  const quietSent = await s.sent(ADDRESS, s.quietSite.id);
  assert.deepEqual(await s.stored(), []);
  assert.equal((await s.status(quietSent.token)).body.email_updates, "none");

  // The signed-in app sends as the person and takes no email at all.
  const app = await s.call("requester", "POST", "/api/requester/requests", {
    id: randomUUID(),
    label: labelToken({
      kind: "asset",
      id: s.motors.get(s.site.id) as string,
    }),
    description: "Belt slipping on the infeed",
    photos: [],
    email: ADDRESS,
  });
  assert.deepEqual(
    [app.status, app.body],
    [400, { error: "invalid", field: "email", problem: "bad_email" }],
  );

  // Kept trimmed, once: a replay of the same id adds nothing.
  const kept = randomUUID();
  const first = await s.send({ id: kept, email: `  ${ADDRESS} ` });
  assert.equal(first.status, 201, first.text);
  const again = await s.send({ id: kept, email: "other@example.com" });
  assert.equal(again.status, 201, again.text);
  assert.deepEqual(await s.stored(), [{ request_id: kept, address: ADDRESS }]);
  assert.doesNotMatch(first.text, /example\.com/);
  assert.doesNotMatch(again.text, /example\.com/);
});

test("a decision emails the requester its state and a status page link, once per decision (acceptance 2, 3)", async (t) => {
  const s = await setUp(t);
  const approved = await s.sent();
  const rejected = await s.sent();
  const merged = await s.sent();
  await s.approve(approved.id);
  await s.decide(rejected.id, {
    kind: "reject",
    reason: "Guard rubbing, not the motor.\nWe tightened it.",
  });
  const order = await s.call(
    "planner",
    "POST",
    `/api/sites/${s.site.id}/work-orders`,
    {
      asset_id: s.motors.get(s.site.id),
      location_id: null,
      title: "Bearing check",
      work_type: "inspection",
      urgency: "normal",
    },
  );
  assert.equal(order.status, 201, order.text);
  await s.decide(merged.id, {
    kind: "merge",
    work_order_id: order.body.work_order.id,
  });
  await s.dispatch();
  await s.dispatch();
  const rows = await s.queued();
  assert.deepEqual(
    rows.map((r) => [r.event, r.recipient_address, r.record_id]).sort(),
    [
      ["request_decided", ADDRESS, approved.id],
      ["request_decided", ADDRESS, merged.id],
      ["request_decided", ADDRESS, rejected.id],
    ].sort(),
  );
  // The email keeps its event's id.
  const events = await s.h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE kind = 'request_decided' ORDER BY id",
  );
  assert.deepEqual(
    rows.map((r) => r.id).sort(),
    events.rows.map((r) => r.id),
  );

  await s.sender.dispatch();
  assert.equal(s.smtp.messages.length, 3);
  const mails = new Map(
    s.smtp.messages.map((m) => {
      const mail = readMessage(m.raw);
      assert.match(m.recipient, /jo\.tanner@example\.com/);
      return [mail.subject, mail];
    }),
  );
  const yes = mails.get("Your request about Drive Motor M-304 was approved");
  assert.ok(yes, [...mails.keys()].join(" | "));
  const link = s.statusUrl(approved.token);
  assert.ok(yes.text.includes(`See your request: ${link}`), yes.text);
  assert.ok(
    yes.text.includes(`Stop emails about this request: ${link}#stop-emails`),
  );
  assert.ok(yes.html.includes(`href="${link}"`));
  assert.ok(yes.html.includes(`href="${link}#stop-emails"`));
  const motorCode = (
    await s.h.pool.query<{ code: string }>(
      "SELECT code FROM asset WHERE id = $1",
      [s.motors.get(s.site.id)],
    )
  ).rows[0]?.code;
  assert.ok(
    yes.text.includes(
      `Your request about\nDrive Motor M-304 ${motorCode}\n“Squeal from the drive end\nHousing is hot”`,
    ),
    yes.text,
  );
  assert.ok(yes.text.includes("Example Foods Ltd · Dallas Plant 02"));

  const no = mails.get("Your request about Drive Motor M-304 was rejected");
  assert.ok(no);
  assert.ok(
    no.text.includes(
      "A planner rejected your request, with this reason:\n“Guard rubbing, not the motor.\nWe tightened it.”",
    ),
    no.text,
  );
  assert.ok(
    no.html.includes("“Guard rubbing, not the motor.<br>\nWe tightened it.”"),
  );
  assert.ok(no.text.includes(s.statusUrl(rejected.token)));
  assert.ok(mails.get("Your request about Drive Motor M-304 was merged"));
  // Nothing internal: no work order title, no planner's name.
  for (const mail of mails.values()) {
    assert.doesNotMatch(mail.text, /Replace drive-end bearing|Bearing check/);
    assert.doesNotMatch(mail.text, /Priya/);
  }
});

test("a To requester message emails its words exactly, escaped, and an internal comment, edit or withdrawal does not (acceptance 2, 3, 4)", async (t) => {
  const s = await setUp(t);
  const req = await s.sent();
  const words = `We'll check it <today> & tomorrow.\n\nBring the "M-304" key.\n  Indented line.`;
  await s.comment(req.id, words);
  await s.comment(req.id, "Internal: the supplier is late again.", false);
  await s.dispatch();
  let rows = await s.queued();
  assert.deepEqual(
    rows.map((r) => [r.event, r.record_id]),
    [["requester_message", req.id]],
  );

  await s.sender.dispatch();
  assert.equal(s.smtp.messages.length, 1);
  const mail = readMessage(s.smtp.messages[0]?.raw ?? "");
  assert.equal(
    mail.subject,
    "Your request about Drive Motor M-304 · a message from the maintenance team",
  );
  assert.ok(mail.text.includes(`\n${words}\n`), mail.text);
  assert.ok(mail.text.includes("Priya Nair, Planner, wrote:"));
  assert.ok(mail.text.includes("Status: Sent"));
  assert.ok(mail.text.includes(s.statusUrl(req.token)));
  assert.ok(
    mail.html.includes(
      "We&#39;ll check it &lt;today&gt; &amp; tomorrow.<br>\n<br>\nBring the &quot;M-304&quot; key.<br>\n  Indented line.",
    ),
    mail.html,
  );
  assert.doesNotMatch(mail.html, /<today>/);
  assert.doesNotMatch(mail.text + mail.html, /supplier/);

  // An edit superseded before the dispatcher runs sends only the newest
  // words; a withdrawn message sends nothing, even one already queued.
  const edited = await s.comment(req.id, "First words");
  await s.version(edited, "edit", "Second words");
  await s.version(edited, "edit", "Third words");
  const withdrawn = await s.comment(req.id, "Words taken back");
  await s.dispatch();
  rows = await s.queued();
  assert.equal(rows.length, 3, JSON.stringify(rows));
  await s.version(withdrawn, "withdraw");
  await s.dispatch();
  assert.equal((await s.queued()).length, 3);
  await s.sender.dispatch();
  const later = s.smtp.messages.slice(1).map((m) => readMessage(m.raw).text);
  assert.equal(later.length, 1, later.join("\n----\n"));
  assert.ok(later[0]?.includes("\nThird words\n"));
  const taken = (
    await s.h.pool.query<{ id: string }>(
      `SELECT ev.id FROM hum_event ev
       JOIN comment_version v ON v.id::text = ev.payload->>'version_id'
       WHERE v.comment_id = $1`,
      [withdrawn],
    )
  ).rows[0]?.id as string;
  assert.ok(rows.some((r) => r.id === taken));
  assert.equal((await s.delivery(taken))?.outcome, null);
  assert.equal((await s.delivery(taken))?.waiting, false);
});

test("a signed-in Requester leaves an email on the public form at a site that requires sign-in, and a decision emails it", async (t) => {
  const s = await setUp(t);
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "site", s.site.id, { request_sign_in_required: true }),
  );
  const label = `/api/public/labels/${labelToken({ kind: "asset", id: s.motors.get(s.site.id) as string })}`;
  const form = await s.call("requester", "GET", label);
  assert.equal(form.status, 200, form.text);
  assert.equal(form.body.form?.emails, true, form.text);
  const anonymous = await s.send({ email: ADDRESS });
  assert.equal(anonymous.body.error, "sign_in_required");

  const requestId = randomUUID();
  const res = await s.send(
    { id: requestId, email: ADDRESS },
    s.site.id,
    "requester",
  );
  assert.equal(res.status, 201, res.text);
  assert.doesNotMatch(res.text, /example\.com/);
  assert.deepEqual(await s.stored(), [
    { request_id: requestId, address: ADDRESS },
  ]);
  const owner = await s.h.pool.query(
    "SELECT created_by FROM request WHERE id = $1",
    [requestId],
  );
  assert.equal(owner.rows[0]?.created_by, s.id("requester"));

  // The state comes from the address row, whoever sent the request.
  const app = await s.call("requester", "POST", "/api/requester/requests", {
    id: randomUUID(),
    label: labelToken({
      kind: "asset",
      id: s.motors.get(s.site.id) as string,
    }),
    description: "Belt slipping on the infeed",
    photos: [],
  });
  assert.equal(app.status, 201, app.text);
  const list = await s.call(
    "planner",
    "GET",
    `/api/sites/${s.site.id}/requests`,
  );
  const states = Object.fromEntries(
    (list.body.requests as Answer[]).map((r) => [r.id, r.email_updates]),
  );
  assert.deepEqual(Object.values(states).sort(), ["none", "on"]);
  assert.equal(states[requestId], "on");
  const thread = await s.call(
    "planner",
    "GET",
    `/api/comments?table=request&record=${requestId}`,
  );
  assert.equal(thread.body.requester?.email_updates, "on", thread.text);

  await s.approve(requestId);
  await s.dispatch();
  await s.sender.dispatch();
  assert.equal(s.smtp.messages.length, 1);
  const mail = readMessage(s.smtp.messages[0]?.raw ?? "");
  assert.match(s.smtp.messages[0]?.recipient ?? "", /jo\.tanner@example\.com/);
  assert.equal(
    mail.subject,
    "Your request about Drive Motor M-304 was approved",
  );
  assert.ok(
    mail.text.includes(`See your request: ${s.statusUrl(res.body.token)}`),
  );
});

test("a To requester message whose first send failed, then edited, sends only its new words", async (t) => {
  const s = await setUp(t);
  const req = await s.sent();
  const message = await s.comment(req.id, "Old words: we come Monday.");
  await s.dispatch();
  const [first] = await s.queued();
  assert.ok(first);
  s.smtp.refuseSignIn(true);
  await s.sender.dispatch();
  assert.equal((await s.delivery(first.id))?.outcome, "failed");
  assert.equal((await s.delivery(first.id))?.waiting, true);

  s.smtp.refuseSignIn(false);
  await s.version(message, "edit", "New words: we come Tuesday.");
  await s.dispatch();
  assert.equal((await s.queued()).length, 2);
  await s.h.pool.query(
    "UPDATE mail_queue SET next_attempt_at = now() WHERE delivery_id = $1",
    [first.id],
  );
  await s.sender.dispatch();
  const texts = s.smtp.messages.map((m) => readMessage(m.raw).text);
  assert.equal(texts.length, 1, texts.join("\n----\n"));
  assert.ok(texts[0]?.includes("\nNew words: we come Tuesday.\n"));
  assert.doesNotMatch(texts.join("\n"), /Old words/);
  assert.equal((await s.delivery(first.id))?.waiting, false);
});

test("opening the status page stops nothing; Stop emails stops them once, drops waiting mail and never shows the address", async (t) => {
  const s = await setUp(t);
  const req = await s.sent();
  await s.approve(req.id);
  await s.dispatch();
  const [waiting] = await s.queued();
  assert.ok(waiting);

  for (let i = 0; i < 2; i++) {
    const page = await s.status(req.token);
    assert.equal(page.status, 200);
    assert.equal(page.body.email_updates, "on");
    assert.doesNotMatch(page.text, /example\.com/);
  }
  const first = await s.stop(req.token);
  assert.deepEqual(
    [first.status, first.body],
    [200, { email_updates: "stopped" }],
  );
  const second = await s.stop(req.token);
  assert.deepEqual(
    [second.status, second.body],
    [200, { email_updates: "stopped" }],
  );
  assert.equal((await s.status(req.token)).body.email_updates, "stopped");
  assert.equal((await s.delivery(waiting.id))?.outcome, "not_sent");
  await s.sender.dispatch();
  assert.equal(s.smtp.messages.length, 0);

  // Nothing after a stop is queued, and the stop was the requester's.
  await s.comment(req.id, "We replaced the bearing.");
  await s.dispatch();
  assert.equal((await s.queued()).length, 1);
  const audit = await s.h.pool.query(
    `SELECT action, created_by AS actor, after_value->>'address' AS address,
            after_value->>'stopped_at' IS NOT NULL AS stopped
     FROM audit_entry WHERE table_name = 'request_email' ORDER BY id`,
  );
  assert.deepEqual(
    audit.rows.map((r) => [r.action, r.actor, r.address, r.stopped]),
    [
      ["create", `request:${req.id}`, "[redacted]", false],
      ["update", `request:${req.id}`, "[redacted]", true],
    ],
  );
  assert.doesNotMatch(
    JSON.stringify(
      (
        await s.h.pool.query(
          "SELECT * FROM audit_entry WHERE table_name = 'request_email'",
        )
      ).rows,
    ),
    /example\.com/,
  );

  // No address left, a token Hum doesn't hold, or a malformed one.
  const none = await s.sent(null);
  assert.deepEqual((await s.stop(none.token)).body, { email_updates: "none" });
  assert.equal((await s.stop("A".repeat(22))).status, 404);
  assert.equal((await s.stop("short")).status, 404);
});

test("a failed send retries and the decision still stands; a mail that fails to queue never costs the decision (acceptance 7)", async (t) => {
  const s = await setUp(t);
  const req = await s.sent();
  await s.approve(req.id);
  await s.dispatch();
  const [row] = await s.queued();
  assert.ok(row);
  s.smtp.refuseSignIn(true);
  await s.sender.dispatch();
  assert.deepEqual(await s.delivery(row.id), {
    outcome: "failed",
    attempt_count: 1,
    failure_code: 535,
    waiting: true,
  });
  assert.equal((await s.status(req.token)).body.decision.state, "approved");

  s.smtp.refuseSignIn(false);
  await s.h.pool.query(
    "UPDATE mail_queue SET next_attempt_at = now() WHERE delivery_id = $1",
    [row.id],
  );
  await s.sender.dispatch();
  assert.equal((await s.delivery(row.id))?.outcome, "delivered");
  assert.equal(s.smtp.messages.length, 1);

  const other = await s.sent();
  const failing: NotificationMailer = {
    enqueue: s.mailer.enqueue,
    enqueueRequester: async (db, mail) => {
      await s.mailer.enqueueRequester(db, mail);
      throw new Error("template failed");
    },
  };
  const errors = t.mock.method(console, "error", () => {});
  await s.decide(other.id, { kind: "reject", reason: "Not ours to fix." });
  await dispatchEvents(s.h.appPool, { mailer: failing });
  assert.equal((await s.status(other.token)).body.decision.state, "rejected");
  assert.equal((await s.queued()).length, 1);
  assert.equal(errors.mock.callCount(), 1);
  assert.doesNotMatch(
    JSON.stringify(errors.mock.calls[0]?.arguments),
    /example\.com|Not ours/,
  );
});

test("only the site's Admin reads the address, in its own read; every other answer says on or off for every role (acceptance 5, 6)", async (t) => {
  const s = await setUp(t);
  const req = await s.sent();
  const stopped = await s.sent("lee.okafor@example.com");
  await s.stop(stopped.token);
  const none = await s.sent(null);
  await s.comment(req.id, "We will check it today.");
  const path = (id: string) => `/api/sites/${s.site.id}/requests/${id}/email`;

  const admin = await s.call("admin", "GET", path(req.id));
  assert.deepEqual([admin.status, admin.body], [200, { address: ADDRESS }]);
  assert.deepEqual((await s.call("admin", "GET", path(none.id))).body, {
    address: null,
  });
  for (const who of [
    "manager",
    "planner",
    "supervisor",
    "tech",
    "viewer",
  ] as const) {
    const refused = await s.call(who, "GET", path(req.id));
    assert.deepEqual(
      [refused.status, refused.body],
      [403, { error: "not_allowed" }],
      who,
    );
  }
  // A Requester can't read the site's requests, so learns nothing of this one.
  assert.equal((await s.call("requester", "GET", path(req.id))).status, 404);
  // A request at another site is not found from this one.
  const quiet = await s.sent(null, s.quietSite.id);
  assert.equal((await s.call("admin", "GET", path(quiet.id))).status, 404);

  const everyone: Who[] = [
    "admin",
    "manager",
    "planner",
    "supervisor",
    "tech",
    "viewer",
    "requester",
  ];
  for (const who of everyone) {
    const list = await s.call(who, "GET", `/api/sites/${s.site.id}/requests`);
    assert.doesNotMatch(list.text, /example\.com/, who);
    if (list.status === 200 && list.body.requests.length > 0) {
      const states = Object.fromEntries(
        (list.body.requests as Answer[]).map((r) => [r.id, r.email_updates]),
      );
      assert.deepEqual(
        [states[req.id], states[stopped.id], states[none.id]],
        ["on", "stopped", "none"],
        who,
      );
    }
    const thread = await s.call(
      who,
      "GET",
      `/api/comments?table=request&record=${req.id}`,
    );
    assert.doesNotMatch(thread.text, /example\.com/, who);
    const pull = await s.call(who, "POST", "/api/sync/pull", { cursors: {} });
    assert.equal(pull.status, 200, `${who}: ${pull.text}`);
    assert.doesNotMatch(pull.text, /example\.com|request_email/, who);
  }
  const planner = await s.call(
    "planner",
    "GET",
    `/api/comments?table=request&record=${req.id}`,
  );
  assert.deepEqual(planner.body.requester, {
    reach: "status_page",
    email_updates: "on",
  });
  for (const r of [req, stopped, none])
    assert.doesNotMatch((await s.status(r.token)).text, /example\.com/);
});
