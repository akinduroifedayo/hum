import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { test } from "node:test";
import { createSmtpSender } from "../src/smtp-test.ts";

// #705: every way a conversation can end, against what the server really
// got. If the server received the final dot, the attempt may have left
// unless the server answered the dot with a complete 4xx or 5xx reply. Each
// send also returns, and lets go of its socket, by its deadline.

type Ending =
  | "close after greeting"
  | "close after MAIL"
  | "close after RCPT"
  | "550 to RCPT"
  | "close after 354"
  | "close mid-body"
  | "dot, then close"
  | "dot, then reset"
  | "dot, then unterminated 421"
  | "dot, then unterminated 250"
  | "dot, then 250"
  | "dot, then 451"
  | "dot, then 554"
  | "dot, then 334"
  | "dot, then silence"
  | "greeting that never ends";

const DEADLINE_MS = 1500;
const afterDot: Partial<Record<Ending, (socket: Socket) => void>> = {
  "dot, then close": (s) => s.end(),
  "dot, then reset": (s) => s.resetAndDestroy(),
  "dot, then unterminated 421": (s) => s.end("421 shutting down"),
  "dot, then unterminated 250": (s) => s.end("250 queued"),
  "dot, then 250": (s) => s.write("250 queued\r\n"),
  "dot, then 451": (s) => s.write("451 try later\r\n"),
  "dot, then 554": (s) => s.write("554 rejected\r\n"),
  "dot, then 334": (s) => s.write("334 go on\r\n"),
  "dot, then silence": () => {},
};
const refusals = new Set<Ending>(["dot, then 451", "dot, then 554"]);

async function converse(ending: Ending) {
  let gotDot = false;
  let released = 0;
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.on("close", () => {
      released = Date.now();
    });
    const reply = (line: string) => socket.write(`${line}\r\n`);
    if (ending === "greeting that never ends") {
      const timer = setInterval(() => reply("220-still here"), 200);
      socket.on("close", () => clearInterval(timer));
      return;
    }
    reply("220 fixture");
    if (ending === "close after greeting") return void socket.end();
    let body: string | null = null;
    socket.on("data", (chunk) => {
      const text = chunk.toString("latin1");
      if (body !== null) {
        if (ending === "close mid-body") return void socket.destroy();
        body += text;
        if (!body.includes("\r\n.\r\n")) return;
        gotDot = true;
        body = null;
        afterDot[ending]?.(socket);
        return;
      }
      for (const line of text.split("\r\n").filter(Boolean)) {
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "MAIL" && ending === "close after MAIL")
          return void socket.end();
        if (verb === "RCPT" && ending === "close after RCPT")
          return void socket.end();
        if (verb === "RCPT" && ending === "550 to RCPT")
          return void reply("550 no such user");
        if (verb === "DATA") {
          reply("354 go");
          if (ending === "close after 354") return void socket.end();
          body = "";
        } else if (verb === "QUIT") {
          reply("221 bye");
          socket.end();
        } else reply("250 ok");
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const started = Date.now();
  const result = await createSmtpSender(async () => "127.0.0.1")({
    settings: {
      host: "127.0.0.1",
      port: address.port,
      security: "none",
      username: null,
      from_name: "Hum",
      from_address: "hum@example.test",
    },
    password: null,
    recipient: "someone@example.test",
    subject: "Endings",
    text: "x".repeat(70_000),
    signal: AbortSignal.timeout(DEADLINE_MS),
  });
  const returned = Date.now() - started;
  await new Promise((resolve) => setTimeout(resolve, 100));
  server.close();
  return {
    gotDot,
    result,
    returned,
    released: released ? released - started : 0,
  };
}

for (const ending of [
  "close after greeting",
  "close after MAIL",
  "close after RCPT",
  "550 to RCPT",
  "close after 354",
  "close mid-body",
  ...Object.keys(afterDot),
  "greeting that never ends",
] as Ending[]) {
  test(`an SMTP conversation that ends with ${ending} keeps "may have left" whenever the server got the message (#705)`, async () => {
    const { gotDot, result, returned, released } = await converse(ending);
    if (result === null) assert.ok(gotDot, "sent without the final dot");
    else if (gotDot && !refusals.has(ending))
      assert.equal(result.mayHaveLeft, true, result.reason);
    else if (refusals.has(ending)) assert.equal(result.mayHaveLeft, false);
    assert.ok(returned < DEADLINE_MS + 500, `returned after ${returned} ms`);
    assert.ok(released < DEADLINE_MS + 500, `released after ${released} ms`);
  });
}
