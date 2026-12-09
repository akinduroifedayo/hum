import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { readAuditTrail } from "@hum/db";
import type { AuditPage } from "@hum/session";
import { createApp } from "../src/app.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { createSmtpTestSender } from "../src/smtp-test.ts";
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
        socket.write("250 accepted locally\r\n");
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
