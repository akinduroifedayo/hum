import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { test } from "node:test";
import {
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import type { NotificationChoices, Role, WorkOrder } from "@hum/session";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import {
  createNotificationMailer,
  mayEmail,
  webAddress,
} from "../src/notification-mail.ts";
import {
  dispatchEvents,
  type NotificationMailer,
} from "../src/notifications.ts";
import { createSmtpSender, createSmtpTestSender } from "../src/smtp-test.ts";
import { startSyncHarness } from "./sync-harness.ts";

// Staff notification email (#413, Notifications rule 8): a new notification
// a person chose email for is queued in the dispatcher's transaction and
// sent through the site's mail service, saying the record, what happened, a
// link and why, and nothing else. Everything here is invented: Example
// Foods Ltd, Dallas Plant 02 (which has mail) and Fort Worth Plant 05
// (which doesn't), a loopback SMTP server and fake secrets.

const PUBLIC_URL = "https://hum.example.test";
const SMTP_HOST = "smtp.example.test";
const resolveTarget = async (name: string) =>
  name === SMTP_HOST ? "127.0.0.1" : null;

type Who = "planner" | "dana" | "marco" | "owen";

const MEMBERS: Array<[Who, string, Role[]]> = [
  ["planner", "Priya Nair", ["Planner"]],
  ["dana", "Dana Reyes", ["Technician"]],
  ["marco", "Marco Velez", ["Technician"]],
  ["owen", "Owen Park", ["Technician"]],
];

/** A loopback SMTP server that keeps each message as it arrived. */
async function smtpStub() {
  const messages: { recipient: string; raw: string }[] = [];
  const sockets = new Set<Socket>();
  let refuse = false;
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    const lines = createInterface({ input: socket, crlfDelay: Infinity });
    let data: string[] | null = null;
    let recipient = "";
    socket.write("220 stub.example.test SMTP fixture\r\n");
    lines.on("line", (line) => {
      if (data && line !== ".") {
        // SMTP doubles a line's leading dot; take it back off.
        data.push(line.startsWith("..") ? line.slice(1) : line);
        return;
      }
      if (data) {
        messages.push({ recipient, raw: data.join("\n") });
        data = null;
        socket.write("250 accepted locally\r\n");
      } else if (line.startsWith("EHLO ")) {
        socket.write("250-stub.example.test\r\n250 AUTH PLAIN\r\n");
      } else if (line.startsWith("AUTH PLAIN ")) {
        socket.write(
          refuse ? "535 fixture refuses sign-in\r\n" : "235 authenticated\r\n",
        );
      } else if (line.startsWith("MAIL FROM:")) {
        socket.write("250 sender accepted\r\n");
      } else if (line.startsWith("RCPT TO:")) {
        recipient = line.slice("RCPT TO:".length);
        socket.write("250 recipient accepted\r\n");
      } else if (line === "DATA") {
        data = [];
        socket.write("354 end data with dot\r\n");
      } else if (line === "QUIT") {
        socket.end("221 goodbye\r\n");
      } else {
        socket.write("500 unrecognised fixture command\r\n");
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return {
    port: address.port,
    messages,
    refuseSignIn: (value: boolean) => {
      refuse = value;
    },
    close: () => {
      for (const socket of sockets) socket.destroy();
      return new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

/** Bytes from quoted-printable or RFC 2047 Q text. */
function qpBytes(value: string, underscoreIsSpace: boolean): Buffer {
  const bytes: number[] = [];
  for (let i = 0; i < value.length; i++) {
    const c = value[i] as string;
    const hex = value.slice(i + 1, i + 3);
    if (c === "=" && /^[0-9A-F]{2}$/i.test(hex)) {
      bytes.push(Number.parseInt(hex, 16));
      i += 2;
    } else if (c === "_" && underscoreIsSpace) bytes.push(0x20);
    else bytes.push(c.charCodeAt(0));
  }
  return Buffer.from(bytes);
}

/** A header's text with its encoded words decoded, runs joined byte for byte. */
function decodeHeader(value: string): string {
  return value
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/(=\?[^?]+\?[QqBb]\?[^?]*\?=)+/g, (run) =>
      Buffer.concat(
        [...run.matchAll(/=\?[^?]+\?([QqBb])\?([^?]*)\?=/g)].map(
          ([, encoding, text = ""]) =>
            encoding?.toUpperCase() === "B"
              ? Buffer.from(text, "base64")
              : qpBytes(text, true),
        ),
      ).toString("utf8"),
    );
}

function headersOf(block: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of block.replace(/\n[ \t]+/g, " ").split("\n")) {
    const colon = line.indexOf(":");
    if (colon > 0)
      out.set(line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim());
  }
  return out;
}

function decodeBody(body: string, encoding = ""): string {
  switch (encoding.toLowerCase()) {
    case "quoted-printable":
      return qpBytes(body.replace(/=\n/g, ""), false).toString("utf8");
    case "base64":
      return Buffer.from(body.replace(/\s/g, ""), "base64").toString("utf8");
    default:
      return body;
  }
}

/** The subject and the text and HTML parts of one received message. */
function readMessage(raw: string) {
  const split = raw.indexOf("\n\n");
  const headers = headersOf(raw.slice(0, split));
  const boundary = /boundary="?([^";]+)"?/.exec(
    headers.get("content-type") ?? "",
  )?.[1];
  assert.ok(boundary, "a multipart message");
  const parts = new Map<string, string>();
  for (const part of raw
    .slice(split + 2)
    .split(`--${boundary}`)
    .slice(1)) {
    if (part.startsWith("--")) continue;
    const body = part.replace(/^\n/, "");
    const end = body.indexOf("\n\n");
    const head = headersOf(body.slice(0, end));
    const type = (head.get("content-type") ?? "").split(";")[0] ?? "";
    parts.set(
      type,
      decodeBody(
        body.slice(end + 2).replace(/\n$/, ""),
        head.get("content-transfer-encoding"),
      ),
    );
  }
  return {
    subject: decodeHeader(headers.get("subject") ?? ""),
    text: parts.get("text/plain") ?? "",
    html: parts.get("text/html") ?? "",
  };
}

async function setUp(t: { after: (fn: () => unknown) => void }) {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  const quietSite = await h.createSite("Fort Worth Plant 05", [], ["Viewer"]);
  const ids = new Map<Who, string>();
  const members = new Map<string, string>();
  for (const [who, name] of MEMBERS) ids.set(who, await h.person(name));
  const id = (who: Who) => ids.get(who) as string;
  const assets = await withActor(h.pool, h.admin, async (tx) => {
    const out = new Map<string, string>();
    for (const at of [site.id, quietSite.id]) {
      for (const [who, , roles] of MEMBERS) {
        const member = await createRecord(tx, "site_member", {
          site_id: at,
          person_id: id(who),
          roles,
        });
        members.set(`${at}:${who}`, member.id);
      }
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
  const { organisation_id } = (
    await h.pool.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM site WHERE id = $1",
      [site.id],
    )
  ).rows[0] as { organisation_id: string };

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
  for (const [who] of MEMBERS) tokens.set(who, (await h.signIn(id(who))).token);
  const call = async (
    who: Who,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(tokens.get(who) ?? ""),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
    return { status: res.status, body: (await res.json()) as any };
  };
  const createOrder = async (
    title: string,
    at = site.id,
  ): Promise<WorkOrder & { code: string }> => {
    const made = await call("planner", "POST", `/api/sites/${at}/work-orders`, {
      asset_id: assets.get(at),
      location_id: null,
      title,
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: 2,
      urgency: "normal",
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return made.body.work_order;
  };
  const plan = async (order: string, body: Record<string, unknown>) => {
    const res = await call(
      "planner",
      "PATCH",
      `/api/work-orders/${order}`,
      body,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const mention = async (
    record: string,
    body: string,
    people: Who[],
    { table = "work_order", by = "planner" }: { table?: string; by?: Who } = {},
  ) => {
    const res = await call(by, "POST", "/api/comments", {
      id: randomUUID(),
      table,
      record,
      body,
      mentions: people.map((who) => {
        const label = MEMBERS.find(([w]) => w === who)?.[1] as string;
        return {
          kind: "person",
          id: id(who),
          label,
          at: body.indexOf(`@${label}`),
        };
      }),
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
  };
  /** What a person chose, as the settings screen would save it (#684 turns it on there). */
  const choose = (who: Who, choices: NotificationChoices) =>
    withActor(h.pool, id(who), (tx) =>
      createRecord(tx, "person_notification_setting", {
        organisation_id,
        person_id: id(who),
        choices,
      }),
    );
  const siteDefault = (choices: NotificationChoices) =>
    withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_notification_setting", {
        site_id: site.id,
        defaults: choices,
      }),
    );
  const createRequest = async () => {
    const motor = assets.get(site.id) as string;
    const { location_id } = (
      await h.pool.query<{ location_id: string }>(
        "SELECT location_id FROM asset WHERE id = $1",
        [motor],
      )
    ).rows[0] as { location_id: string };
    const request = randomUUID();
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "request", {
        id: request,
        site_id: site.id,
        location_id,
        asset_id: motor,
        description: "Drive motor is loud near the coupling",
        state: "sent",
        token_hash: "a".repeat(64),
        device_hash: "b".repeat(64),
        ip_hash: "c".repeat(64),
      }),
    );
    return request;
  };
  const dispatch = () => dispatchEvents(h.appPool, { mailer });
  /** Moves every notification back in time, so the next event starts a new row. */
  const later = () =>
    h.pool.query(
      `UPDATE notification SET first_event_at = first_event_at - interval '10 minutes',
                               last_event_at = last_event_at - interval '10 minutes'`,
    );
  const queued = async () =>
    (
      await h.pool.query<{
        id: string;
        site_id: string;
        event: string;
        recipient_person_id: string;
        recipient_address: string;
        record_table: string;
        record_id: string;
      }>(
        `SELECT id, site_id, event, recipient_person_id, recipient_address,
                record_table, record_id
         FROM mail_delivery ORDER BY created_at, recipient_address`,
      )
    ).rows;
  const delivery = async (deliveryId: string) =>
    (
      await h.pool.query(
        `SELECT d.outcome, d.attempt_count, d.failure_code,
                q.next_attempt_at IS NOT NULL AS waiting,
                q.payload_ciphertext IS NOT NULL AS queued
         FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id
         WHERE d.id = $1`,
        [deliveryId],
      )
    ).rows[0];
  const notificationOf = async (who: Who, record: string) =>
    (
      await h.pool.query<{ id: string }>(
        `SELECT id FROM notification WHERE person_id = $1 AND record_id = $2
         ORDER BY first_event_at DESC LIMIT 1`,
        [id(who), record],
      )
    ).rows[0]?.id;

  return {
    h,
    call,
    mailer,
    smtp,
    site,
    quietSite,
    members,
    id,
    sender,
    createOrder,
    createRequest,
    plan,
    mention,
    choose,
    siteDefault,
    dispatch,
    later,
    queued,
    delivery,
    notificationOf,
  };
}

test("a request mention emails only people web opens requests for, and asks again before sending", async (t) => {
  const s = await setUp(t);
  for (const who of ["dana", "planner"] as const)
    await s.choose(who, { mentioned: { email: true } });
  const request = await s.createRequest();
  await s.dispatch();

  const body = "@Dana Reyes @Priya Nair the coupling guard is loose";
  await s.mention(request, body, ["dana", "planner"], {
    table: "request",
    by: "owen",
  });
  await s.dispatch();

  // Dana, a Technician, reads the request but web shows requests only to
  // people who triage them: her inbox row stays, with no email to a dead end.
  assert.ok(await s.notificationOf("dana", request));
  const rows = await s.queued();
  assert.deepEqual(
    rows.map((r) => [r.recipient_person_id, r.record_table, r.record_id]),
    [[s.id("planner"), "request", request]],
  );

  // Priya stops triaging before the send: nothing goes out.
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(
      tx,
      "site_member",
      s.members.get(`${s.site.id}:planner`) as string,
      { roles: ["Technician"] },
    ),
  );
  await s.sender.dispatch();
  assert.equal(s.smtp.messages.length, 0);
});

test("a save at a site without mail keeps email chosen at a site with it, and refuses turning email on", async (t) => {
  const s = await setUp(t);
  const at = (siteId: string) => `/api/notification-settings?site=${siteId}`;
  const first = await s.call("dana", "PUT", at(s.site.id), {
    version: 0,
    choices: { mentioned: { email: true } },
    quiet: null,
    any_hour_urgent: false,
  });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const version = (first.body as { version: number }).version;

  // Where mail is hidden, the screen sends back what it read, plus a push change.
  const pushOnly = await s.call("dana", "PUT", at(s.quietSite.id), {
    version,
    choices: { mentioned: { email: true, push: false } },
    quiet: null,
    any_hour_urgent: false,
  });
  assert.equal(pushOnly.status, 200, JSON.stringify(pushOnly.body));
  const there = pushOnly.body as {
    version: number;
    events: { kind: string; email: boolean }[];
  };
  assert.equal(there.events.find((e) => e.kind === "mentioned")?.email, false);

  const back = await s.call("dana", "GET", at(s.site.id));
  const mailSite = back.body as {
    events: { kind: string; push: boolean; email: boolean }[];
  };
  assert.deepEqual(
    mailSite.events
      .filter((e) => e.kind === "mentioned")
      .map(({ push, email }) => ({ push, email })),
    [{ push: false, email: true }],
  );

  const turnOn = await s.call("dana", "PUT", at(s.quietSite.id), {
    version: there.version,
    choices: {
      mentioned: { email: true, push: false },
      work_assigned: { email: true },
    },
    quiet: null,
    any_hour_urgent: false,
  });
  assert.deepEqual([turnOn.status, turnOn.body], [400, { error: "no_mail" }]);
});

test("a mention emails each person who chose email once, never the writer, with the record, what happened and both links, and never the comment's words", async (t) => {
  const s = await setUp(t);
  // Email can be chosen only at a site with a mail service.
  const choice = {
    version: 0,
    choices: { mentioned: { email: true } },
    quiet: null,
    any_hour_urgent: false,
  };
  const refused = await s.call(
    "dana",
    "PUT",
    `/api/notification-settings?site=${s.quietSite.id}`,
    choice,
  );
  assert.deepEqual([refused.status, refused.body], [400, { error: "no_mail" }]);
  for (const who of ["dana", "planner"] as const) {
    const chosen = await s.call(
      who,
      "PUT",
      `/api/notification-settings?site=${s.site.id}`,
      choice,
    );
    assert.equal(chosen.status, 200, JSON.stringify(chosen.body));
  }
  const order = await s.createOrder("Replace bearing on M-304");
  await s.dispatch();

  const body =
    "@Dana Reyes @Marco Velez @Priya Nair seal on the drive end is weeping again";
  await s.mention(order.id, body, ["dana", "marco", "planner"]);
  await s.dispatch();

  // Marco didn't choose email and the site default leaves it off; Priya
  // wrote the comment.
  const rows = await s.queued();
  assert.deepEqual(rows, [
    {
      id: await s.notificationOf("dana", order.id),
      site_id: s.site.id,
      event: "mentioned",
      recipient_person_id: s.id("dana"),
      recipient_address: "dana.reyes@example.test",
      record_table: "work_order",
      record_id: order.id,
    },
  ]);
  // Sealed at rest: the queue holds no readable words.
  const sealed = await s.h.pool.query<{ payload: Buffer }>(
    "SELECT payload_ciphertext AS payload FROM mail_queue",
  );
  assert.equal(sealed.rows.length, 1);
  assert.doesNotMatch(
    sealed.rows[0]?.payload.toString("latin1") ?? "",
    /Replace bearing|weeping/,
  );

  await s.sender.dispatch();
  assert.deepEqual(await s.delivery(rows[0]?.id as string), {
    outcome: "delivered",
    attempt_count: 1,
    failure_code: null,
    waiting: false,
    queued: false,
  });
  assert.equal(s.smtp.messages.length, 1);
  const [received] = s.smtp.messages;
  assert.match(received?.recipient ?? "", /dana\.reyes@example\.test/);
  assert.doesNotMatch(received?.raw ?? "", /weeping/);
  const mail = readMessage(received?.raw ?? "");
  const heading = `${order.code} Replace bearing on M-304`;
  const notification = rows[0]?.id as string;
  const recordUrl = `${PUBLIC_URL}/?notification=${notification}`;
  const settingsUrl = `${PUBLIC_URL}/?page=notification-settings`;
  assert.equal(mail.subject, `${heading} · Priya Nair mentioned you`);
  const text = mail.text.split("\n");
  assert.equal(text[0], "Dallas Plant 02 · Example Foods Ltd");
  assert.equal(text[2], heading);
  assert.match(
    text[3] ?? "",
    /^Mentioned you by Priya Nair, Planner, at \d{2}:\d{2}\.$/,
  );
  assert.ok(text.includes(`Open in Hum: ${recordUrl}`), mail.text);
  assert.ok(text.includes(`Change what reaches you: ${settingsUrl}`));
  assert.ok(
    text.includes("Why you got this: you or a crew you’re in were mentioned."),
  );
  for (const words of [
    heading,
    "Mentioned you by Priya Nair, Planner, at",
    `href="${recordUrl}"`,
    `href="${settingsUrl}"`,
    ">Open in Hum</a>",
  ])
    assert.ok(mail.html.includes(words), words);
  for (const part of [mail.subject, mail.text, mail.html])
    assert.doesNotMatch(part, /weeping|drive end/);

  // The button's notification opens, after sign-in, as its inbox row: only
  // for the person it was for.
  const opened = await s.call(
    "dana",
    "GET",
    `/api/notifications/${notification}`,
  );
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  assert.deepEqual(
    [opened.body.id, opened.body.record_table, opened.body.record_id],
    [notification, "work_order", order.id],
  );
  assert.equal(
    (await s.call("marco", "GET", `/api/notifications/${notification}`)).status,
    404,
  );
});

test("no mail service, email left off or turned off, or a grouped second event queue nothing", async (t) => {
  const s = await setUp(t);
  await s.choose("dana", {
    work_assigned: { email: true },
    mentioned: { email: true },
  });

  // Fort Worth Plant 05 has no mail service: the inbox still gets it.
  const elsewhere = await s.createOrder("Check guard on M-304", s.quietSite.id);
  await s.plan(elsewhere.id, { lead_id: s.id("dana") });
  await s.dispatch();
  assert.ok(await s.notificationOf("dana", elsewhere.id));
  assert.deepEqual(await s.queued(), []);

  // Email is off by default: Marco never chose and the site sets nothing.
  const order = await s.createOrder("Replace bearing on M-304");
  await s.plan(order.id, {
    lead_id: s.id("dana"),
    assignee_ids: [s.id("marco")],
  });
  await s.dispatch();
  assert.ok(await s.notificationOf("marco", order.id));
  assert.deepEqual(
    (await s.queued()).map((row) => [row.recipient_address, row.event]),
    [["dana.reyes@example.test", "work_assigned"]],
  );

  // A mention inside two minutes joins Dana's notification: no second email.
  await s.mention(order.id, "@Dana Reyes the seal kit is on the bench", [
    "dana",
  ]);
  await s.dispatch();
  assert.equal((await s.queued()).length, 1);
  // Once the group has closed, the next one emails again.
  await s.later();
  await s.mention(order.id, "@Dana Reyes kit checked", ["dana"]);
  await s.dispatch();
  assert.deepEqual(
    (await s.queued()).map((row) => row.event),
    ["work_assigned", "mentioned"],
  );

  // The site turns email on for assignments: Owen, who never chose, gets
  // one; Marco, who turned it off himself, doesn't.
  await s.siteDefault({ work_assigned: { push: true, email: true } });
  await s.choose("marco", { work_assigned: { email: false } });
  const next = await s.createOrder("Grease conveyor C-12");
  await s.plan(next.id, {
    lead_id: s.id("owen"),
    assignee_ids: [s.id("marco")],
  });
  await s.dispatch();
  assert.ok(await s.notificationOf("marco", next.id));
  assert.deepEqual(
    (await s.queued())
      .filter((row) => row.record_id === next.id)
      .map((row) => row.recipient_address),
    ["owen.park@example.test"],
  );
});

test("the sender skips someone who lost read access, keeps a failed send for retry, then sends with every value escaped", async (t) => {
  const s = await setUp(t);
  await s.choose("dana", { work_assigned: { email: true } });
  await s.choose("marco", { work_assigned: { email: true } });
  const hostile = `<img src=x onerror="alert(1)"> & 'Pump' <script>alert(2)</script>`;
  const order = await s.createOrder(hostile);
  await s.plan(order.id, {
    lead_id: s.id("dana"),
    assignee_ids: [s.id("marco")],
  });
  await s.dispatch();
  const rows = await s.queued();
  const of = (address: string) =>
    rows.find((row) => row.recipient_address === address)?.id as string;
  const dana = of("dana.reyes@example.test");
  const marco = of("marco.velez@example.test");
  assert.ok(dana && marco);

  // Marco leaves Dallas Plant 02 before the sender runs.
  await withActor(s.h.pool, s.h.admin, (tx) =>
    removeRecord(
      tx,
      "site_member",
      s.members.get(`${s.site.id}:marco`) as string,
      {
        roles: [],
      },
    ),
  );
  s.smtp.refuseSignIn(true);
  await s.sender.dispatch();
  assert.deepEqual(await s.delivery(marco), {
    outcome: null,
    attempt_count: 0,
    failure_code: null,
    waiting: false,
    queued: false,
  });
  assert.deepEqual(await s.delivery(dana), {
    outcome: "failed",
    attempt_count: 1,
    failure_code: 535,
    waiting: true,
    queued: true,
  });
  assert.equal(s.smtp.messages.length, 0);

  s.smtp.refuseSignIn(false);
  await s.h.pool.query(
    "UPDATE mail_queue SET next_attempt_at = now() WHERE delivery_id = $1",
    [dana],
  );
  await s.sender.dispatch();
  assert.equal((await s.delivery(dana)).outcome, "delivered");
  assert.equal(s.smtp.messages.length, 1);
  const mail = readMessage(s.smtp.messages[0]?.raw ?? "");
  assert.ok(mail.subject.startsWith(`${order.code} ${hostile}`));
  assert.ok(mail.text.includes(`${order.code} ${hostile}`));
  assert.doesNotMatch(mail.html, /<img|<script|onerror="/);
  assert.ok(
    mail.html.includes(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;Pump&#39; &lt;script&gt;alert(2)&lt;/script&gt;",
    ),
  );
});

test("an email that fails to write never costs the inbox row, and Hum's address must be an http(s) one", async (t) => {
  const s = await setUp(t);
  await s.choose("dana", { work_assigned: { email: true } });
  const order = await s.createOrder("Replace bearing on M-304");
  await s.plan(order.id, { lead_id: s.id("dana") });
  const failing: NotificationMailer = {
    enqueue: async (db, mail) => {
      await s.mailer.enqueue(db, mail);
      throw new Error("template failed");
    },
  };
  const errors = t.mock.method(console, "error", () => {});
  await dispatchEvents(s.h.appPool, { mailer: failing });
  assert.ok(await s.notificationOf("dana", order.id));
  assert.deepEqual(await s.queued(), []);
  assert.equal(errors.mock.callCount(), 1);

  assert.equal(
    webAddress("https://hum.example.test/"),
    "https://hum.example.test",
  );
  assert.equal(
    webAddress("https://hum.example.test/plant/?x=1#top"),
    "https://hum.example.test/plant",
  );
  for (const bad of [
    undefined,
    "",
    "hum.example.test",
    "ftp://hum.example.test",
    "javascript:alert(1)",
  ])
    assert.equal(webAddress(bad), null, String(bad));
});
