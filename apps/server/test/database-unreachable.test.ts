import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import net from "node:net";
import { after, before, describe, it } from "node:test";
import { freshDatabase } from "@hum/db/testing";
import {
  databaseLocation,
  databaseUnreachableMessage,
} from "../src/database-login.ts";
import { startServer } from "./server-process.ts";

const password = `s3cret-${randomBytes(8).toString("hex")}`;

function urlAt(port: number, database = "hum") {
  return `postgres://hum_app:${password}@127.0.0.1:${port}/${database}`;
}

async function freePort(): Promise<number> {
  const server = net.createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as net.AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

/**
 * A stand-in PostgreSQL that answers every StartupMessage with one FATAL
 * ErrorResponse carrying `code` and `message`, then hangs up.
 */
async function fakePostgres(code: string, message: string) {
  const field = (type: string, value: string) =>
    Buffer.concat([Buffer.from(type), Buffer.from(`${value}\0`)]);
  const body = Buffer.concat([
    field("S", "FATAL"),
    field("V", "FATAL"),
    field("C", code),
    field("M", message),
    Buffer.from("\0"),
  ]);
  const length = Buffer.alloc(4);
  length.writeInt32BE(body.length + 4);
  const reply = Buffer.concat([Buffer.from("E"), length, body]);

  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    socket.once("data", () => socket.end(reply));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    port: (server.address() as net.AddressInfo).port,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      server.close();
      await once(server, "close");
    },
  };
}

/** Runs the server against `url` and returns what it printed once it exits. */
async function startupFailure(url: string) {
  const server = startServer(url);
  server.listening.catch(() => {});
  const code = await server.exited;
  const { stdout, stderr } = server.output();
  assert.equal(code, 1);
  for (const secret of [new URL(url).password, url]) {
    assert.ok(!stdout.includes(secret), `stdout leaks ${secret}`);
    assert.ok(!stderr.includes(secret), `stderr leaks ${secret}`);
  }
  return stderr;
}

describe("the server when its database can't be reached", () => {
  let appUrl = "";
  let close = async () => {};

  before(async () => {
    const db = await freshDatabase();
    close = db.close;
    appUrl = db.appPool.options.connectionString ?? "";
  });
  after(() => close());

  it("says the database did not answer when nothing listens", async () => {
    const port = await freePort();
    const stderr = await startupFailure(urlAt(port));
    assert.match(
      stderr,
      new RegExp(
        `^Hum won't start: the database at 127\\.0\\.0\\.1:${port} did not answer, .*can't confirm its database login is safe\\. Check that PostgreSQL is running and that DATABASE_URL's host and port are right\\.$`,
        "m",
      ),
    );
  });

  it("says the password was refused", async () => {
    const fake = await fakePostgres(
      "28P01",
      'password authentication failed for user "hum_app"',
    );
    try {
      const stderr = await startupFailure(urlAt(fake.port));
      assert.match(
        stderr,
        new RegExp(
          `^Hum won't start: the database at 127\\.0\\.0\\.1:${fake.port} refused the password for its login\\. Check the password in DATABASE_URL\\.$`,
          "m",
        ),
      );
    } finally {
      await fake.close();
    }
  });

  it("names a database that doesn't exist", async () => {
    const url = new URL(appUrl);
    const missing = `hum_missing_${randomBytes(4).toString("hex")}`;
    // The app login's real password: a server that checks passwords (CI)
    // must get past the login to say the database is missing.
    url.pathname = `/${missing}`;
    const stderr = await startupFailure(url.toString());
    assert.match(
      stderr,
      new RegExp(
        `^Hum won't start: the database "${missing}" doesn't exist on ${url.hostname.replaceAll(".", "\\.")}:${url.port}\\. Create it or fix the name in DATABASE_URL.*Host Hum yourself`,
        "m",
      ),
    );
  });

  it("says PostgreSQL is still starting up", async () => {
    const fake = await fakePostgres(
      "57P03",
      "the database system is starting up",
    );
    try {
      const stderr = await startupFailure(urlAt(fake.port));
      assert.match(
        stderr,
        new RegExp(
          `^Hum won't start: PostgreSQL at 127\\.0\\.0\\.1:${fake.port} is still starting up\\. Hum exits and should be restarted by its host`,
          "m",
        ),
      );
    } finally {
      await fake.close();
    }
  });
});

describe("databaseUnreachableMessage", () => {
  const where = databaseLocation(urlAt(5432, "plant"));

  it("reads host, port and database from the URL, never the login", () => {
    assert.deepEqual(where, {
      host: "127.0.0.1",
      port: 5432,
      database: "plant",
    });
  });

  it("says a refused login is refused", () => {
    const err = Object.assign(new Error('role "hum_app" does not exist'), {
      code: "28000",
    });
    assert.match(
      databaseUnreachableMessage(err, where),
      /^Hum won't start: the database at 127\.0\.0\.1:5432 refused its login/,
    );
  });

  it("says pg's connection timeout means the database did not answer", () => {
    const err = new Error("timeout exceeded when trying to connect");
    assert.match(
      databaseUnreachableMessage(err, where),
      /^Hum won't start: the database at 127\.0\.0\.1:5432 did not answer/,
    );
  });

  it("says a URL pg can't read is unreadable, without echoing it", () => {
    const bad = `postgres://hum_app:${password}@[bad/hum`;
    const line = databaseUnreachableMessage(
      Object.assign(new TypeError("Invalid URL"), { code: "ERR_INVALID_URL" }),
      databaseLocation(bad),
    );
    assert.match(
      line,
      /^Hum won't start: DATABASE_URL is not a connection URL/,
    );
    assert.ok(!line.includes(password));
  });

  it("keeps the location, code and driver message for anything else", () => {
    const err = Object.assign(new Error("too many connections"), {
      code: "53300",
    });
    const line = databaseUnreachableMessage(err, where);
    assert.match(line, /^Hum won't start: /);
    assert.match(line, /127\.0\.0\.1:5432/);
    assert.match(line, /"plant"/);
    assert.match(line, /53300: too many connections/);
    assert.ok(!line.includes(password));
  });
});
