import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { createInterface } from "node:readline";

// A loopback SMTP server and a reader for what it received, shared by the
// email tests. Nothing here talks to a real mail server.

/** A loopback SMTP server that keeps each message as it arrived. */
export async function smtpStub() {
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
export function readMessage(raw: string) {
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
