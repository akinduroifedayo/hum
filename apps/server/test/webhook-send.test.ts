import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import https from "node:https";
import net, { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, type TestContext, test } from "node:test";
import tls from "node:tls";
import {
  createWebhookSender,
  type WebhookDelivery,
} from "../src/webhook-send.ts";

// Webhook rules 3, 4 and 7 (#1490). Lookups are made up and every connection
// goes to a receiver this file starts on loopback, whatever address Hum chose,
// so nothing leaves the machine. Invented data: Example Foods Ltd.

const HOST = "hooks.example.test";
const PUBLIC = "93.184.215.14";
const PRIVATE = "10.20.0.7";

const dir = mkdtempSync(path.join(tmpdir(), "hum-webhook-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const DAY_MS = 24 * 60 * 60_000;

/** `openssl ca` takes dates, and unlike `x509 -days` they may be in the past. */
function certificate(name: string, startDay: number, endDay: number) {
  const own = path.join(dir, name);
  mkdirSync(own);
  const file = (part: string) => path.join(own, part);
  const openssl = (...args: string[]) =>
    execFileSync("openssl", args, { stdio: "pipe" });
  const date = (day: number) =>
    new Date(Date.now() + day * DAY_MS)
      .toISOString()
      .replace(/\.\d+|[-:T]/g, "");
  writeFileSync(file("ext"), `subjectAltName=DNS:${HOST},IP:${PUBLIC}`);
  writeFileSync(file("index.txt"), "");
  writeFileSync(file("serial"), "01\n");
  writeFileSync(
    file("ca.cnf"),
    `[ca]
default_ca=d
[d]
database=${file("index.txt")}
new_certs_dir=${own}
serial=${file("serial")}
default_md=sha256
policy=p
[p]
commonName=supplied
`,
  );
  openssl("ecparam", "-name", "prime256v1", "-genkey", "-out", file("key"));
  openssl(
    ...["req", "-new", "-key", file("key"), "-subj", `/CN=${HOST}`],
    ...["-out", file("csr")],
  );
  openssl(
    ...["ca", "-batch", "-notext", "-selfsign", "-config", file("ca.cnf")],
    ...["-keyfile", file("key"), "-in", file("csr"), "-extfile", file("ext")],
    ...["-startdate", date(startDay), "-enddate", date(endDay)],
    ...["-out", file("crt")],
  );
  return {
    key: readFileSync(file("key"), "utf8"),
    cert: readFileSync(file("crt"), "utf8"),
  };
}
const valid = certificate("valid", -1, 2);
const expired = certificate("expired", -2, -1);
const untrusted = certificate("untrusted", -1, 2);
tls.setDefaultCACertificates([valid.cert, expired.cert]);

interface Received {
  method: string | undefined;
  url: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

/** A receiver on loopback, and a sender whose every connection lands on it. */
async function setUp(
  t: TestContext,
  {
    secure = valid,
    answer = (res) => res.end(),
    leadsTo = async () => [PUBLIC],
    deadlineMs,
  }: {
    secure?: { key: string; cert: string } | null;
    answer?: (res: http.ServerResponse) => void;
    leadsTo?: (host: string) => Promise<string[]>;
    deadlineMs?: number;
  } = {},
) {
  const received: Received[] = [];
  const listener: http.RequestListener = async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const { method, url, headers } = req;
    received.push({ method, url, headers, body: Buffer.concat(chunks) });
    answer(res);
  };
  const server = secure
    ? https.createServer(secure, listener)
    : http.createServer(listener);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;

  const dialled: string[] = [];
  const send = createWebhookSender({
    resolve: leadsTo,
    connect: (target) => {
      dialled.push(`${target.host} ${target.port}`);
      return net.connect({ host: "127.0.0.1", port });
    },
    ...(deadlineMs === undefined ? {} : { deadlineMs }),
  });
  return { send, received, dialled, server };
}

const newSecret = () => `whsec_${randomBytes(32).toString("base64")}`;
const SECRET = newSecret();

const delivery = (changes: Partial<WebhookDelivery> = {}): WebhookDelivery => ({
  address: `https://${HOST}/in/line%20board?token=a%2Fb&token=c`,
  policy: { install: "cloud" },
  secrets: [SECRET],
  id: "5b0f9f0e-3c1e-4d9c-8c54-0c1f6d1f7a11",
  event: {
    type: "work_order.created",
    version: 1,
    occurredAt: new Date("2026-12-24T06:30:00.250Z"),
    data: { number: "WO-1042", title: "Réparer la pompe n° 3" },
  },
  ...changes,
});

/** The receiver's side of the specification, over the bytes that arrived. */
function signatures(secrets: string[], { headers, body }: Received) {
  return secrets
    .map((secret) => {
      const key = Buffer.from(secret.slice("whsec_".length), "base64");
      const mac = createHmac("sha256", key)
        .update(`${headers["webhook-id"]}.${headers["webhook-timestamp"]}.`)
        .update(body)
        .digest("base64");
      return `v1,${mac}`;
    })
    .join(" ");
}

test("a delivery arrives whole, and its signature fits the bytes that arrived", async (t) => {
  const { send, received, dialled } = await setUp(t);

  assert.deepEqual(await send(delivery()), {
    outcome: "accepted",
    status: 200,
  });

  assert.deepEqual(dialled, [`${PUBLIC} 443`]);
  assert.equal(received.length, 1);
  const [request] = received as [Received];
  assert.equal(request.method, "POST");
  assert.equal(request.url, "/in/line%20board?token=a%2Fb&token=c");
  assert.equal(request.headers.host, HOST);
  assert.equal(request.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(request.body.toString()), {
    type: "work_order.created",
    version: 1,
    timestamp: "2026-12-24T06:30:00.250Z",
    data: { number: "WO-1042", title: "Réparer la pompe n° 3" },
  });
  assert.equal(
    request.headers["webhook-signature"],
    signatures([SECRET], request),
  );
});

test("a retry keeps the delivery ID and the event's time, and is signed at its own time", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-24T06:31Z") });
  const { send, received } = await setUp(t);

  await send(delivery());
  t.mock.timers.setTime(Date.parse("2026-12-24T09:00Z"));
  await send(delivery());

  const [first, second] = received as [Received, Received];
  assert.equal(first.headers["webhook-id"], second.headers["webhook-id"]);
  assert.deepEqual(first.body, second.body);
  assert.deepEqual(
    [first, second].map((r) => Number(r.headers["webhook-timestamp"]) * 1000),
    [Date.parse("2026-12-24T06:31Z"), Date.parse("2026-12-24T09:00Z")],
  );
  assert.equal(
    second.headers["webhook-signature"],
    signatures([SECRET], second),
  );
});

test("while a secret is being replaced, the old and the new one both sign", async (t) => {
  const { send, received } = await setUp(t);
  const secrets: [string, string] = [newSecret(), SECRET];

  await send(delivery({ secrets }));

  const [request] = received as [Received];
  assert.equal(
    request.headers["webhook-signature"],
    signatures(secrets, request),
  );
});

test("the name is looked up once for each send, and the answer then decides", async (t) => {
  const answers = [[PUBLIC], ["169.254.169.254"]];
  const asked: string[] = [];
  const { send, received, dialled } = await setUp(t, {
    leadsTo: async (host) => {
      asked.push(host);
      return answers[asked.length - 1] ?? [];
    },
  });

  assert.equal((await send(delivery())).outcome, "accepted");
  assert.deepEqual(await send(delivery()), {
    outcome: "refused",
    reason: "cloud_internal",
  });

  assert.deepEqual(asked, [HOST, HOST]);
  assert.deepEqual(dialled, [`${PUBLIC} 443`]);
  assert.equal(received.length, 1);
});

test("the machine's own name is refused through the real lookup", async () => {
  assert.deepEqual(
    await createWebhookSender()(delivery({ address: "https://localhost/" })),
    { outcome: "refused", reason: "cloud_internal" },
  );
});

test("a redirect is an answer, never followed", async (t) => {
  for (const status of [301, 302, 303, 307, 308]) {
    const { send, received, dialled } = await setUp(t, {
      answer: (res) =>
        res.writeHead(status, { location: `https://${HOST}/elsewhere` }).end(),
    });
    assert.deepEqual(await send(delivery()), {
      outcome: "not_accepted",
      status,
    });
    assert.equal(received.length, 1);
    assert.equal(dialled.length, 1);
  }
});

test("any answer outside 2xx is not accepted", async (t) => {
  for (const status of [401, 410, 503]) {
    const { send } = await setUp(t, {
      answer: (res) => res.writeHead(status).end("no"),
    });
    assert.deepEqual(await send(delivery()), {
      outcome: "not_accepted",
      status,
    });
  }
});

test("a certificate that isn't valid for the name stops the send", async (t) => {
  const elsewhere = delivery({ address: "https://other.example.test/hum" });
  for (const [secure, problem, sent] of [
    [expired, "expired", delivery()],
    [untrusted, "untrusted", delivery()],
    [valid, "wrong_name", elsewhere],
  ] as const) {
    const { send, received } = await setUp(t, { secure });
    assert.deepEqual(await send(sent), {
      outcome: "refused",
      reason: "certificate",
      problem,
    });
    assert.equal(received.length, 0);
  }
});

test("an address written as an IP needs a certificate for that IP", async (t) => {
  const { send } = await setUp(t);
  assert.deepEqual(await send(delivery({ address: `https://${PUBLIC}/hum` })), {
    outcome: "accepted",
    status: 200,
  });
  assert.deepEqual(
    await send(delivery({ address: "https://93.184.215.15/" })),
    {
      outcome: "refused",
      reason: "certificate",
      problem: "wrong_name",
    },
  );
});

test("self-host sends inside the plant only as far as its Admin allowed", async (t) => {
  const plain = `http://${HOST}:8080/hum`;
  const { send, received, dialled } = await setUp(t, {
    secure: null,
    leadsTo: async () => [PRIVATE],
  });
  const to = (privateAddresses: "refused" | "https" | "http") =>
    send(
      delivery({
        address: plain,
        policy: { install: "self_host", privateAddresses },
      }),
    );

  for (const refused of ["refused", "https"] as const)
    assert.deepEqual(await to(refused), {
      outcome: "refused",
      reason: "https_required",
    });
  assert.deepEqual(dialled, []);

  assert.deepEqual(await to("http"), { outcome: "accepted", status: 200 });
  assert.deepEqual(dialled, [`${PRIVATE} 8080`]);
  assert.equal(received[0]?.headers.host, `${HOST}:8080`);
});

test("an event over the size limit is refused before any lookup", async (t) => {
  const { send, dialled } = await setUp(t, {
    leadsTo: async () => assert.fail("looked up for an event too large"),
  });
  const { event } = delivery();
  assert.deepEqual(
    await send(delivery({ event: { ...event, data: "é".repeat(128 * 1024) } })),
    { outcome: "refused", reason: "too_large" },
  );
  assert.deepEqual(dialled, []);
});

test("no answer when the lookup breaks, nothing listens or the other side hangs up", async (t) => {
  const noAnswer = { outcome: "no_answer" };

  const broken = await setUp(t, {
    leadsTo: async () => {
      throw Object.assign(new Error("try again"), { code: "EAI_AGAIN" });
    },
  });
  assert.deepEqual(await broken.send(delivery()), noAnswer);

  const hungUp = await setUp(t, { answer: (res) => res.destroy() });
  assert.deepEqual(await hungUp.send(delivery()), noAnswer);

  const gone = await setUp(t);
  await new Promise((done) => gone.server.close(done));
  assert.deepEqual(await gone.send(delivery()), noAnswer);
});

test("one deadline covers the lookup, the connection and the answer", async (t) => {
  const noAnswer = { outcome: "no_answer" };
  const deadlineMs = 200;

  const slowLookup = await setUp(t, {
    deadlineMs,
    leadsTo: () => new Promise(() => {}),
  });
  assert.deepEqual(await slowLookup.send(delivery()), noAnswer);
  assert.deepEqual(slowLookup.dialled, []);

  const silent = net.createServer(() => {}).listen(0, "127.0.0.1");
  await new Promise((done) => silent.once("listening", done));
  t.after(() => silent.close());
  const { port } = silent.address() as AddressInfo;
  const noHandshake = createWebhookSender({
    resolve: async () => [PUBLIC],
    connect: () => net.connect({ host: "127.0.0.1", port }),
    deadlineMs,
  });
  assert.deepEqual(await noHandshake(delivery()), noAnswer);

  const neverAnswers = await setUp(t, { deadlineMs, answer: () => {} });
  assert.deepEqual(await neverAnswers.send(delivery()), noAnswer);
  assert.equal(neverAnswers.received.length, 1);
});

test("an answer that never ends still counts, and is cut off at the deadline", async (t) => {
  const { send } = await setUp(t, {
    deadlineMs: 500,
    answer: (res) => void res.write("ok"),
  });
  assert.deepEqual(await send(delivery()), {
    outcome: "accepted",
    status: 200,
  });
});

test("an answer that is too long still counts, and is cut off long before the deadline", {
  timeout: 10_000,
}, async (t) => {
  const { send } = await setUp(t, {
    deadlineMs: 60_000,
    answer: (res) => {
      const more = () => {
        while (!res.destroyed && res.write(Buffer.alloc(16 * 1024)));
      };
      res.on("drain", more);
      more();
    },
  });
  assert.deepEqual(await send(delivery()), {
    outcome: "accepted",
    status: 200,
  });
});
