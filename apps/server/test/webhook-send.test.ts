import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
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
import type { WebhookAddressPolicy } from "../src/webhook-address.ts";
import {
  createWebhookSaveCheck,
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
function certificate(
  name: string,
  startDay: number,
  endDay: number,
  { issuer, authority = false }: { issuer?: string; authority?: boolean } = {},
) {
  const own = path.join(dir, name);
  mkdirSync(own);
  const file = (part: string) => path.join(own, part);
  const openssl = (...args: string[]) =>
    execFileSync("openssl", args, { stdio: "pipe" });
  const onDay = (day: number) => {
    const at = new Date(Date.now() + day * DAY_MS);
    at.setUTCMilliseconds(0);
    return at;
  };
  const asn1 = (at: Date) => at.toISOString().replace(/\.\d+|[-:T]/g, "");
  const endsAt = onDay(endDay);
  const issuerFile = (part: string) => path.join(dir, issuer ?? name, part);
  writeFileSync(
    file("ext"),
    authority
      ? "basicConstraints=critical,CA:TRUE"
      : `subjectAltName=DNS:${HOST},IP:${PUBLIC}`,
  );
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
    ...["req", "-new", "-key", file("key"), "-subj"],
    ...[`/CN=${authority ? name : HOST}`],
    ...["-out", file("csr")],
  );
  openssl(
    ...["ca", "-batch", "-notext", "-config", file("ca.cnf")],
    ...(issuer ? ["-cert", issuerFile("crt")] : ["-selfsign"]),
    ...["-keyfile", issuerFile("key")],
    ...["-in", file("csr"), "-extfile", file("ext")],
    ...["-startdate", asn1(onDay(startDay)), "-enddate", asn1(endsAt)],
    ...["-out", file("crt")],
  );
  return {
    key: readFileSync(file("key"), "utf8"),
    cert: readFileSync(file("crt"), "utf8"),
    endsAt,
  };
}
const valid = certificate("valid", -1, 2);
const expired = certificate("expired", -2, -1);
const untrusted = certificate("untrusted", -1, 2);
const notYetValid = certificate("not-yet-valid", 1, 2);
const root = certificate("root", -3, 2, { authority: true });

/** A valid certificate, sent with the intermediate that issued it. */
function chained(name: string, intermediateEndDay: number) {
  const issuer = `${name}-intermediate`;
  const intermediate = certificate(issuer, -2, intermediateEndDay, {
    issuer: "root",
    authority: true,
  });
  const leaf = certificate(name, -1, 2, { issuer });
  return { key: leaf.key, cert: leaf.cert + intermediate.cert };
}
const validChain = chained("valid-chain", 2);
const expiredChain = chained("expired-chain", -1);
tls.setDefaultCACertificates(
  [valid, expired, notYetValid, root].map(({ cert }) => cert),
);

interface Received {
  method: string | undefined;
  url: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

/**
 * A receiver on loopback, with a sender and a save check whose every connection
 * lands on it. `settled` waits until the receiver has seen each one close, then
 * says how many bytes it decrypted.
 */
async function setUp(
  t: TestContext,
  {
    secure = valid,
    answer = (res) => res.end(),
    leadsTo = async () => [PUBLIC],
    deadlineMs,
  }: {
    secure?: https.ServerOptions | null;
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
  let decrypted = 0;
  server.on("secureConnection", (socket: tls.TLSSocket) => {
    socket.on("data", (chunk) => {
      decrypted += chunk.length;
    });
  });
  const closed: Promise<unknown>[] = [];
  server.on("connection", (socket) => {
    closed.push(new Promise((done) => socket.once("close", done)));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;

  const dialled: string[] = [];
  const sockets: net.Socket[] = [];
  const options = {
    resolve: leadsTo,
    connect: (target: { host: string; port: number }) => {
      dialled.push(`${target.host} ${target.port}`);
      const socket = net.connect({ host: "127.0.0.1", port });
      sockets.push(socket);
      return socket;
    },
    ...(deadlineMs === undefined ? {} : { deadlineMs }),
  };
  const settled = async () => {
    assert.ok(sockets.every((socket) => socket.destroyed));
    assert.equal(closed.length, sockets.length);
    await Promise.all(closed);
    return decrypted;
  };
  return {
    send: createWebhookSender(options),
    check: createWebhookSaveCheck(options),
    ...{ received, dialled, server, settled },
  };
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
  const { send, received, dialled, settled } = await setUp(t);

  assert.deepEqual(await send(delivery()), {
    outcome: "accepted",
    status: 200,
  });

  assert.ok((await settled()) > 0);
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
    [expired, { problem: "expired", expiredAt: expired.endsAt }, delivery()],
    [untrusted, { problem: "untrusted" }, delivery()],
    [valid, { problem: "wrong_name" }, elsewhere],
  ] as const) {
    const { send, received } = await setUp(t, { secure });
    assert.deepEqual(await send(sent), {
      outcome: "refused",
      reason: "certificate",
      ...problem,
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

const CLOUD: WebhookAddressPolicy = { install: "cloud" };
const ADDRESS = `https://${HOST}/in?token=a`;

test("a save check completes a strict handshake with the checked IP and sends nothing", async (t) => {
  for (const certificates of [valid, validChain])
    for (const version of ["TLSv1.2", "TLSv1.3"] as const) {
      const asked: string[] = [];
      const { check, received, dialled, settled } = await setUp(t, {
        secure: { ...certificates, minVersion: version, maxVersion: version },
        leadsTo: async (host) => {
          asked.push(host);
          return [PUBLIC];
        },
      });
      assert.deepEqual(await check(ADDRESS, CLOUD), {
        outcome: "ok",
        needs: "nothing",
      });
      assert.equal(await settled(), 0);
      assert.equal(received.length, 0);
      assert.deepEqual(asked, [HOST]);
      assert.deepEqual(dialled, [`${PUBLIC} 443`]);
    }
});

test("a save check says when an address needs private ones allowed", async (t) => {
  for (const privateAddresses of ["https", "http"] as const)
    for (const [ip, needs] of [
      [PRIVATE, "private"],
      [PUBLIC, "nothing"],
    ] as const) {
      const { check } = await setUp(t, { leadsTo: async () => [ip] });
      assert.deepEqual(
        await check(ADDRESS, { install: "self_host", privateAddresses }),
        { outcome: "ok", needs },
      );
    }
});

test("a save check names the certificate problem, and dates only an expired leaf", async (t) => {
  const elsewhere = "https://other.example.test/hum";
  for (const [certificates, problem, address] of [
    [expired, { problem: "expired", expiredAt: expired.endsAt }, ADDRESS],
    [expiredChain, { problem: "expired" }, ADDRESS],
    [notYetValid, { problem: "not_yet_valid" }, ADDRESS],
    [untrusted, { problem: "untrusted" }, ADDRESS],
    [valid, { problem: "wrong_name" }, elsewhere],
  ] as const)
    for (const version of ["TLSv1.2", "TLSv1.3"] as const) {
      const { check, received, settled } = await setUp(t, {
        secure: { ...certificates, minVersion: version, maxVersion: version },
      });
      assert.deepEqual(await check(address, CLOUD), {
        outcome: "refused",
        reason: "certificate",
        ...problem,
      });
      assert.equal(await settled(), 0);
      assert.equal(received.length, 0);
    }
});

test("a save check dials nothing for a refused address or allowed plain http", async (t) => {
  const missing = async () => {
    throw Object.assign(new Error("no such name"), { code: "ENOTFOUND" });
  };
  const plain = `http://${HOST}/hum`;
  const inside: WebhookAddressPolicy = {
    install: "self_host",
    privateAddresses: "http",
  };
  const refused = (reason: string) => ({ outcome: "refused", reason });
  for (const [address, policy, leadsTo, result] of [
    ["hooks", CLOUD, async () => [PUBLIC], refused("invalid_address")],
    [plain, CLOUD, async () => [PUBLIC], refused("https_required")],
    [ADDRESS, inside, async () => ["127.0.0.1"], refused("cloud_internal")],
    [ADDRESS, CLOUD, async () => [PRIVATE], refused("private_address")],
    [
      ADDRESS,
      inside,
      async () => [PUBLIC, PRIVATE],
      refused("unexpected_address"),
    ],
    [ADDRESS, CLOUD, missing, refused("not_found")],
    [
      plain,
      inside,
      async () => [PRIVATE],
      { outcome: "ok", needs: "private_http" },
    ],
  ] as const) {
    const { check, dialled } = await setUp(t, { leadsTo });
    assert.deepEqual(await check(address, policy), result);
    assert.deepEqual(dialled, []);
  }
});

test("a save check has no answer when the lookup or the handshake can't finish", async (t) => {
  const noAnswer = { outcome: "no_answer" };

  const broken = await setUp(t, {
    leadsTo: async () => {
      throw Object.assign(new Error("try again"), { code: "EAI_AGAIN" });
    },
  });
  assert.deepEqual(await broken.check(ADDRESS, CLOUD), noAnswer);

  const slowLookup = await setUp(t, {
    deadlineMs: 200,
    leadsTo: () => new Promise(() => {}),
  });
  assert.deepEqual(await slowLookup.check(ADDRESS, CLOUD), noAnswer);
  assert.deepEqual(slowLookup.dialled, []);

  for (const [greet, deadlineMs] of [
    [(socket: net.Socket) => socket.end("not TLS\r\n"), 15_000],
    [() => {}, 200],
    [null, 15_000],
  ] as const) {
    const listener = net.createServer((socket) => {
      socket.on("error", () => {});
      greet?.(socket);
    });
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const { port } = listener.address() as AddressInfo;
    if (greet) t.after(() => listener.close());
    else await new Promise((done) => listener.close(done));

    let socket: net.Socket | undefined;
    const check = createWebhookSaveCheck({
      resolve: async () => [PUBLIC],
      connect: () => {
        socket = net.connect({ host: "127.0.0.1", port });
        return socket;
      },
      deadlineMs,
    });
    assert.deepEqual(await check(ADDRESS, CLOUD), noAnswer);
    assert.equal(socket?.destroyed, true);
  }
});
