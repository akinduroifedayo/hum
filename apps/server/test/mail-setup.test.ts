import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { readAuditTrail, withActor } from "@hum/db";
import type { AuditPage } from "@hum/session";
import { createApp } from "../src/app.ts";
import { enqueueMail, lockSiteMail } from "../src/mail-delivery.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { createSmtpSender, createSmtpTestSender } from "../src/smtp-test.ts";
import { services, startSyncHarness } from "./sync-harness.ts";

const typedPassword = "synthetic-SMTP-password";

async function smtpStub() {
  const attempts: {
    recipient: string;
    auth: string | null;
    message: string;
  }[] = [];
  const sockets = new Set<Socket>();
  let rejectSignIn = false;
  let holdData = false;
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    const lines = createInterface({ input: socket, crlfDelay: Infinity });
    let data: string[] | null = null;
    let auth: string | null = null;
    let recipient = "";
    socket.write("220 stub.example.test SMTP fixture\r\n");
    lines.on("line", (line) => {
      if (data && line !== ".") {
        data.push(line);
        return;
      }
      if (data) {
        attempts.push({ auth, recipient, message: data.join("\n") });
        data = null;
        if (!holdData) socket.write("250 accepted locally\r\n");
      } else if (line.startsWith("EHLO ")) {
        socket.write("250-stub.example.test\r\n250 AUTH PLAIN\r\n");
      } else if (line.startsWith("AUTH PLAIN ")) {
        if (rejectSignIn) {
          socket.write(`535 fixture error containing ${typedPassword}\r\n`);
          return;
        }
        auth = Buffer.from(
          line.slice("AUTH PLAIN ".length),
          "base64",
        ).toString();
        socket.write("235 authenticated\r\n");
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
    attempts,
    refuseSignIn: () => {
      rejectSignIn = true;
    },
    allowSignIn: () => {
      rejectSignIn = false;
    },
    /** Take the message, then never answer it, like a stalled server. */
    holdData: () => {
      holdData = true;
    },
    openSessions: () => sockets.size,
    close: () => {
      for (const socket of sockets) socket.destroy();
      return new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

test("site mail setup keeps a write-only password and reaches only the signed-in Admin through the local SMTP stub", async (t) => {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const sender = {
    host: "smtp.example.test",
    port: smtp.port,
    security: "none",
    from_name: "Sample Maintenance",
    from_address: "maintenance@example.test",
  };
  const harness = await startSyncHarness();
  t.after(() => harness.close());
  const viewer = await harness.person("Sample Viewer");
  const site = await harness.createSite("Sample Site", [viewer]);
  const otherSite = await harness.createSite("Other Site", []);
  const app = createApp({
    services: {
      ...services(harness.appPool),
      mailSetup: createMailSetup({
        pool: harness.appPool,
        secretKey: Buffer.alloc(32, 5),
        sendTest: createSmtpTestSender(async (host) =>
          host === sender.host ? "127.0.0.1" : null,
        ),
        now: () => new Date("2026-12-08T12:00:00Z"),
      }),
    },
    checkDatabase: async () => ({ version: "test" }),
  });
  const adminToken = (await harness.signIn(harness.admin)).token;
  const viewerToken = (await harness.signIn(viewer)).token;
  const url = `/api/sites/${site.id}/mail-service`;
  const call = async <Reply = Record<string, unknown>>(
    path: string,
    method = "GET",
    body?: unknown,
    token = adminToken,
  ) => {
    const response = await app.request(path, {
      method,
      headers: {
        ...harness.bearer(token),
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as Reply };
  };

  const initial = await call(url);
  assert.equal(initial.status, 200);
  assert.equal(initial.body.status, "off");
  assert.equal((await call(url, "GET", undefined, viewerToken)).status, 403);
  assert.equal((await call(url, "PUT", sender, viewerToken)).status, 403);

  const signIn = { ...sender, username: "mailer", password: typedPassword };
  assert.equal(
    (await call(url, "PUT", { ...sender, username: "mailer" })).status,
    400,
  );
  const first = await call(`${url}/test`, "POST", signIn);
  assert.equal(first.status, 200);
  assert.equal(first.body.outcome, "sent");
  assert.equal(smtp.attempts[0]?.recipient, `<${initial.body.recipient}>`);
  assert.equal(smtp.attempts[0]?.auth, `\0mailer\0${typedPassword}`);
  assert.match(
    smtp.attempts[0]?.message ?? "",
    /Subject: Hum mail service test/,
  );
  assert.equal((await call(url)).body.status, "off");

  const save = await call(url, "PUT", signIn);
  assert.equal(save.status, 200);
  assert.equal(save.body.status, "on");
  assert.equal(save.body.password_saved, true);
  const stored = await harness.pool.query<{
    id: string;
    password_ciphertext: string;
  }>(
    "SELECT id, password_ciphertext FROM site_mail_setting WHERE site_id = $1",
    [site.id],
  );
  const row = stored.rows[0];
  assert.ok(row);
  assert.ok(row.password_ciphertext.startsWith("v1:"));
  assert.ok(!row.password_ciphertext.includes(typedPassword));
  assert.ok(!JSON.stringify(save).includes(typedPassword));
  assert.ok(!JSON.stringify(save).includes(row.password_ciphertext));
  smtp.refuseSignIn();
  const testFailure = await call(`${url}/test`, "POST", signIn);
  smtp.allowSignIn();
  assert.deepEqual(testFailure.body, {
    outcome: "failed",
    failure: { reason: "sign_in", code: 535 },
  });
  assert.equal((await call(url)).body.status, "on");
  assert.equal(
    (await call(`/api/sites/${otherSite.id}/mail-service`)).body.status,
    "off",
  );

  const kept = await call(`${url}/test`, "POST", {
    ...sender,
    from_name: "Typed sender name",
    username: "mailer",
  });
  assert.equal(kept.status, 200);
  assert.equal(kept.body.outcome, "sent");
  assert.equal(smtp.attempts[1]?.auth, `\0mailer\0${typedPassword}`);
  assert.match(smtp.attempts[1]?.message ?? "", /From: Typed sender name/);
  assert.deepEqual((await call(url)).body.settings, {
    ...sender,
    username: "mailer",
  });

  const withoutLogin = await call(`${url}/test`, "POST", sender);
  assert.equal(withoutLogin.status, 200);
  assert.equal(withoutLogin.body.outcome, "sent");
  assert.equal(smtp.attempts[2]?.auth, null);

  const starttls = await call(`${url}/test`, "POST", {
    ...sender,
    security: "starttls",
  });
  assert.deepEqual(starttls.body, {
    outcome: "failed",
    failure: { reason: "starttls", code: null },
  });
  const deniedHost = await call(`${url}/test`, "POST", {
    ...sender,
    host: "not-approved.example.test",
  });
  assert.deepEqual(deniedHost.body, {
    outcome: "failed",
    failure: { reason: "connect", code: null },
  });
  assert.equal(smtp.attempts.length, 3);
  assert.equal((await call(url, "PUT", sender)).body.password_saved, false);
  assert.equal((await call(url, "PUT", signIn)).body.password_saved, true);
  assert.equal(
    (
      await call(url, "PUT", {
        ...signIn,
        password: "synthetic-replacement-password",
      })
    ).body.password_saved,
    true,
  );

  assert.deepEqual(await call(`${url}/waiting`), {
    status: 200,
    body: { count: 0 },
  });
  assert.equal(
    (await call(`${url}/waiting`, "GET", undefined, viewerToken)).status,
    403,
  );
  const turnedOff = await call(url, "DELETE");
  assert.equal(turnedOff.status, 200);
  assert.equal(turnedOff.body.status, "off");
  const cleared = await harness.pool.query<{
    host: string | null;
    password_ciphertext: string | null;
  }>("SELECT host, password_ciphertext FROM site_mail_setting WHERE id = $1", [
    row.id,
  ]);
  assert.deepEqual(cleared.rows[0], { host: null, password_ciphertext: null });
  const audit = await readAuditTrail(harness.pool, "site_mail_setting", row.id);
  const history = JSON.stringify(audit);
  assert.ok(!history.includes(typedPassword));
  assert.ok(!history.includes(row.password_ciphertext));
  assert.equal(audit.at(-1)?.after_value.host, null);
  assert.equal(audit.at(-1)?.after_value.password_generation, null);
  assert.equal(audit.at(-1)?.before_value?.password_ciphertext, "[redacted]");
  const trail = await call<AuditPage>(
    `/api/sites/${site.id}/audit?kind=Settings`,
  );
  assert.equal(trail.status, 200);
  const entries = trail.body.entries.filter((entry) =>
    entry.action.startsWith("Mail service"),
  );
  assert.equal(entries.length, 5);
  assert.ok(entries.every((entry) => entry.recordId === site.id));
  const changeWords = entries.map(
    (entry) => entry.fields.find((field) => field.name === "Password")?.after,
  );
  assert.deepEqual(changeWords, [
    "Removed",
    "Replaced",
    "Set",
    "Removed",
    "Set",
  ]);
  const off = entries.find(
    (entry) => entry.action === "Mail service turned off",
  );
  assert.deepEqual(
    off?.fields.find((field) => field.name === "Host"),
    {
      name: "Host",
      before: sender.host,
      after: null,
    },
  );
  const exportResponse = await app.request(
    `/api/sites/${site.id}/audit/exports`,
    {
      method: "POST",
      headers: {
        ...harness.bearer(adminToken),
        "content-type": "application/json",
      },
      body: JSON.stringify({ kind: "Settings" }),
    },
  );
  assert.equal(exportResponse.status, 200);
  const csv = await exportResponse.text();
  assert.match(csv, /Mail service turned off/);
  assert.match(csv, /"Password","","Replaced"/);
  for (const output of [JSON.stringify(entries), csv]) {
    assert.ok(!output.includes(typedPassword));
    assert.ok(!output.includes("synthetic-replacement-password"));
    assert.ok(!output.includes(row.password_ciphertext));
    assert.ok(!output.includes("password_generation"));
  }
});

test("runtime sends approved queued mail through SMTP and retries on the same delivery row", async (t) => {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const { admin, appPool, pool, createSite, close } = await startSyncHarness();
  t.after(close);
  const site = await createSite("Sample Mail Plant", []);
  const secretKey = Buffer.alloc(32, 12);
  const host = "smtp.example.test";
  const resolveTarget = async (name: string) =>
    name === host ? "127.0.0.1" : null;
  const setup = createMailSetup({
    pool: appPool,
    secretKey,
    sendTest: createSmtpTestSender(resolveTarget),
  });
  const saved = await setup.save(admin, site.id, {
    host,
    port: smtp.port,
    security: "none",
    from_name: "Sample Maintenance",
    from_address: "maintenance@example.test",
    username: "mailer",
    password: typedPassword,
  });
  assert.ok("status" in saved && saved.status === "on");

  const approved = randomUUID();
  const denied = randomUUID();
  for (const [id, recipientAddress] of [
    [approved, "approved@example.test"],
    [denied, "denied@example.test"],
  ] as const) {
    assert.equal(
      await withActor(appPool, admin, ({ client }) =>
        enqueueMail(client, secretKey, {
          id,
          siteId: site.id,
          event: "invite",
          recipientAddress,
          message: {
            subject: "Sample invite",
            text: "Synthetic fixture token",
          },
        }),
      ),
      true,
    );
  }

  const dispatcher = createMailDispatcher({
    pool: appPool,
    secretKey,
    maySend: async (mail) => mail.id === approved,
    send: createSmtpSender(resolveTarget),
  });
  const delivery = async (id: string) =>
    (
      await pool.query(
        `SELECT d.outcome, d.attempt_count, d.failure_code,
            q.next_attempt_at IS NOT NULL AS waiting, q.payload_ciphertext IS NOT NULL AS queued
     FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id WHERE d.id = $1`,
        [id],
      )
    ).rows[0];

  smtp.refuseSignIn();
  await dispatcher.dispatch();
  assert.deepEqual(await delivery(approved), {
    outcome: "failed",
    attempt_count: 1,
    failure_code: 535,
    waiting: true,
    queued: true,
  });
  assert.deepEqual(await delivery(denied), {
    outcome: null,
    attempt_count: 0,
    failure_code: null,
    waiting: false,
    queued: false,
  });
  assert.equal(smtp.attempts.length, 0);

  smtp.allowSignIn();
  await dispatcher.dispatch();
  assert.equal(smtp.attempts.length, 0);
  await pool.query(
    "UPDATE mail_queue SET next_attempt_at = now() WHERE delivery_id = $1",
    [approved],
  );
  await Promise.all([dispatcher.dispatch(), dispatcher.dispatch()]);
  assert.deepEqual(await delivery(approved), {
    outcome: "delivered",
    attempt_count: 2,
    failure_code: null,
    waiting: false,
    queued: false,
  });
  assert.equal(smtp.attempts.length, 1);
  assert.match(smtp.attempts[0]?.recipient ?? "", /approved@example\.test/);
  assert.match(smtp.attempts[0]?.message ?? "", /Synthetic fixture token/);
});

test("the mail setup read says when this setup last sent and whether its latest send failed", async (t) => {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const { admin, appPool, pool, createSite, close } = await startSyncHarness();
  t.after(close);
  const site = await createSite("Sample Status Plant", []);
  const secretKey = Buffer.alloc(32, 13);
  const host = "smtp.example.test";
  const resolveTarget = async (name: string) =>
    name === host ? "127.0.0.1" : null;
  const setup = createMailSetup({
    pool: appPool,
    secretKey,
    sendTest: createSmtpTestSender(resolveTarget),
  });
  const body = {
    host,
    port: smtp.port,
    security: "none",
    from_name: "Sample Maintenance",
    from_address: "maintenance@example.test",
    username: "mailer",
    password: typedPassword,
  };
  const status = async () => {
    const read = await setup.read(admin, site.id);
    assert.ok("status" in read && read.status === "on");
    return read.delivery;
  };
  const saved = await setup.save(admin, site.id, body);
  assert.ok("status" in saved && saved.status === "on");
  assert.deepEqual(saved.delivery, { last_sent_at: null, last_failure: null });

  const id = randomUUID();
  await withActor(appPool, admin, ({ client }) =>
    enqueueMail(client, secretKey, {
      id,
      siteId: site.id,
      event: "invite",
      recipientAddress: "status@example.test",
      message: { subject: "Sample invite", text: "Synthetic status token" },
    }),
  );
  const dispatcher = createMailDispatcher({
    pool: appPool,
    secretKey,
    maySend: async () => true,
    send: createSmtpSender(resolveTarget),
  });

  smtp.refuseSignIn();
  await dispatcher.dispatch();
  const failed = await status();
  assert.equal(failed.last_sent_at, null);
  assert.deepEqual(
    { ...failed.last_failure, at: typeof failed.last_failure?.at },
    { at: "string", reason: "sign_in", code: 535, server: null },
  );

  // A save keeps the same setup, so the failure stays until mail goes through.
  const resaved = await setup.save(admin, site.id, {
    ...body,
    password: undefined,
    from_name: "Sample Maintenance Team",
  });
  assert.ok("status" in resaved && resaved.status === "on");
  assert.equal(resaved.delivery.last_failure?.code, 535);

  smtp.allowSignIn();
  await pool.query(
    "UPDATE mail_queue SET next_attempt_at = now() WHERE delivery_id = $1",
    [id],
  );
  await dispatcher.dispatch();
  const sent = await status();
  assert.equal(sent.last_failure, null);
  assert.ok(sent.last_sent_at && !Number.isNaN(Date.parse(sent.last_sent_at)));

  // Turning off and setting up again starts a new setup with no history.
  await setup.turnOff(admin, site.id);
  const fresh = await setup.save(admin, site.id, body);
  assert.ok("status" in fresh && fresh.status === "on");
  assert.deepEqual(fresh.delivery, { last_sent_at: null, last_failure: null });
});

test("a send that outlasts its deadline is cut off before the claim lease can hand it out again (#705)", async (t) => {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const { admin, appPool, pool, createSite, close } = await startSyncHarness();
  t.after(close);
  const site = await createSite("Sample Mail Plant", []);
  const secretKey = Buffer.alloc(32, 12);
  const host = "smtp.example.test";
  const resolveTarget = async (name: string) =>
    name === host ? "127.0.0.1" : null;
  const setup = createMailSetup({
    pool: appPool,
    secretKey,
    sendTest: createSmtpTestSender(resolveTarget),
  });
  assert.ok(
    "status" in
      (await setup.save(admin, site.id, {
        host,
        port: smtp.port,
        security: "none",
        from_name: "Sample Maintenance",
        from_address: "maintenance@example.test",
      })),
  );
  const id = randomUUID();
  assert.equal(
    await withActor(appPool, admin, ({ client }) =>
      enqueueMail(client, secretKey, {
        id,
        siteId: site.id,
        event: "invite",
        recipientAddress: "person@example.test",
        message: { subject: "Sample invite", text: "Synthetic fixture token" },
      }),
    ),
    true,
  );

  // The server takes the message and goes quiet. The send must end at its
  // deadline with the session closed, not wait on SMTP for as long as it likes.
  smtp.holdData();
  const dispatcher = createMailDispatcher({
    pool: appPool,
    secretKey,
    maySend: async () => true,
    send: createSmtpSender(resolveTarget),
    sendDeadlineMs: 500,
  });
  const ended = await Promise.race([
    dispatcher.dispatch().then(() => "ended"),
    new Promise((resolve) => setTimeout(resolve, 10_000, "still sending")),
  ]);
  assert.equal(ended, "ended");
  assert.equal(smtp.attempts.length, 1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(smtp.openSessions(), 0);
  const { rows } = await pool.query(
    `SELECT d.outcome, d.failure_reason, q.next_attempt_at IS NOT NULL AS waiting
     FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id WHERE d.id = $1`,
    [id],
  );
  assert.deepEqual(rows[0], {
    outcome: "failed",
    failure_reason: "timeout",
    waiting: true,
  });
});

/**
 * A queued invite for a fresh site whose mail goes to the stub, and a
 * dispatcher whose send deadlines the test ends by hand, so no step races
 * the clock (#937).
 */
async function slowClaimFixture(t: import("node:test").TestContext) {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const { admin, appPool, pool, createSite, close } = await startSyncHarness();
  // The harness waits on its pools as it closes, so whatever still holds a
  // client (the lock holder, the dispatch waiting on it) lets go first (#943).
  let release = async () => {};
  t.after(async () => {
    await release();
    await close();
  });
  const site = await createSite("Sample Mail Plant", []);
  const secretKey = Buffer.alloc(32, 12);
  const host = "smtp.example.test";
  const resolveTarget = async (name: string) =>
    name === host ? "127.0.0.1" : null;
  const setup = createMailSetup({
    pool: appPool,
    secretKey,
    sendTest: createSmtpTestSender(resolveTarget),
  });
  assert.ok(
    "status" in
      (await setup.save(admin, site.id, {
        host,
        port: smtp.port,
        security: "none",
        from_name: "Sample Maintenance",
        from_address: "maintenance@example.test",
      })),
  );
  const id = randomUUID();
  assert.equal(
    await withActor(appPool, admin, ({ client }) =>
      enqueueMail(client, secretKey, {
        id,
        siteId: site.id,
        event: "invite",
        recipientAddress: "person@example.test",
        message: { subject: "Sample invite", text: "Synthetic fixture token" },
      }),
    ),
    true,
  );
  smtp.holdData();
  const deadlines: { startedAt: number; end: () => void }[] = [];
  // What the SMTP transport is told to stop on, per send.
  const sendSignals: AbortSignal[] = [];
  const sendSmtp = createSmtpSender(resolveTarget);
  const dispatcher = createMailDispatcher({
    pool: appPool,
    secretKey,
    maySend: async () => true,
    send: (message) => {
      sendSignals.push(message.signal);
      return sendSmtp(message);
    },
    startDeadline: () => {
      const deadline = new AbortController();
      deadlines.push({
        startedAt: Date.now(),
        end: () => deadline.abort(new DOMException("deadline", "TimeoutError")),
      });
      return deadline.signal;
    },
  });
  const until = async (
    done: () => Promise<boolean> | boolean,
    what: string,
  ) => {
    for (let tries = 0; tries < 500; tries++) {
      if (await done()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(`timed out waiting: ${what}`);
  };
  // The claim stamps its transaction's start, then waits on the site's mail
  // lock, held here by another transaction.
  const holder = await pool.connect();
  let held = true;
  const letGo = async (end: "COMMIT" | "ROLLBACK") => {
    if (!held) return;
    held = false;
    try {
      await holder.query(end);
    } finally {
      holder.release();
    }
  };
  release = () => letGo("ROLLBACK").catch(() => {});
  await holder.query("BEGIN");
  await lockSiteMail(holder, site.id);
  const dispatching = dispatcher.dispatch();
  release = async () => {
    for (const deadline of deadlines) deadline.end();
    await letGo("ROLLBACK").catch(() => {});
    await dispatching.catch(() => {});
  };
  await until(
    async () =>
      (
        await pool.query(
          `SELECT 1 FROM pg_locks
           WHERE locktype = 'advisory' AND NOT granted
             AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
        )
      ).rowCount !== 0,
    "the claim waits on the site's mail lock",
  );
  // The deadline is already running while the claim waits.
  assert.equal(deadlines.length, 1);
  const delivery = async () =>
    (
      await pool.query<{
        stamped: Date | null;
        outcome: string | null;
        failure_reason: string | null;
        waiting: boolean;
      }>(
        `SELECT d.last_attempt_at AS stamped, d.outcome, d.failure_reason,
                q.next_attempt_at IS NOT NULL AS waiting
         FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id WHERE d.id = $1`,
        [id],
      )
    ).rows[0];
  return { smtp, letGo, dispatching, deadlines, sendSignals, until, delivery };
}

test("a claim that waits past the send deadline leaves the mail due and never reaches SMTP (#705, #937)", async (t) => {
  const { smtp, letGo, dispatching, deadlines, delivery } =
    await slowClaimFixture(t);
  // The whole deadline goes on the lock wait.
  deadlines[0]?.end();
  await letGo("COMMIT");
  await dispatching;
  assert.equal(smtp.attempts.length, 0);
  assert.deepEqual(await delivery(), {
    stamped: null,
    outcome: null,
    failure_reason: null,
    waiting: true,
  });
});

test("the send deadline counts from before the claim, so a slow claim can't stretch a send past its lease (#705, #937)", async (t) => {
  const { smtp, letGo, dispatching, deadlines, sendSignals, until, delivery } =
    await slowClaimFixture(t);
  await letGo("COMMIT");
  // The claim went through and the server took the message and went quiet.
  await until(() => smtp.attempts.length === 1, "the send reaches SMTP");
  // The deadline that started before the claim ends the send: no new one,
  // and no timeout of the send's own that SMTP would stop on instead (#943).
  assert.equal(deadlines.length, 1);
  deadlines[0]?.end();
  assert.equal(sendSignals.length, 1);
  assert.equal(sendSignals[0]?.aborted, true, "the send stops with it");
  await dispatching;
  await until(() => smtp.openSessions() === 0, "the session closes");
  const row = await delivery();
  assert.ok(row?.stamped, "the claim was made");
  // The lease counts from the stamp, which is never before the deadline's start.
  assert.ok(
    (deadlines[0]?.startedAt ?? Infinity) <= row.stamped.getTime() + 1,
    "the deadline started before the claim's stamp",
  );
  assert.deepEqual(
    {
      outcome: row.outcome,
      failure_reason: row.failure_reason,
      waiting: row.waiting,
    },
    { outcome: "failed", failure_reason: "timeout", waiting: true },
  );
});
