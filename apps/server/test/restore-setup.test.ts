import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import { serve } from "@hono/node-server";
import type pg from "pg";
import { createApp } from "../src/app.ts";
import { createAuthService, hashToken } from "../src/auth.ts";
import { verifyPassword } from "../src/passwords.ts";
import type {
  RestoreJobProgress,
  RestoreJobs,
  RestoreOrder,
} from "../src/restore-jobs.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { createRestoreSetup } from "../src/restore-setup.ts";
import {
  claimedUploadSource,
  createRestoreUploads,
  finishClaimedUpload,
  type RestoreUploads,
  releaseClaimedUpload,
} from "../src/restore-upload.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  editArchive,
  fixture,
  limits,
  readArchive,
  server,
} from "./restore-fixture.ts";

const PART = 65536;
const MB = 1024 ** 2;
const PASSWORD = "Glintmill red pin 2026!";
const build = () => ({ ...server, version: "1.9" });
const unused = {} as never;

/** What the owner's process does, with each step under the test's control. */
function controlledJobs(h: Awaited<ReturnType<typeof restoreDatabase>>) {
  const orders: RestoreOrder[] = [];
  const claims = new Set<string>();
  let together = 1;
  let arrived = () => {};
  const all = new Promise<void>((resolve) => {
    arrived = resolve;
  });
  let job: { browser: string; claimId: string; progress: RestoreJobProgress };
  let taken = false;
  const jobs: RestoreJobs = {
    available: async () => true,
    async enqueue(order) {
      orders.push(order);
      if (orders.length >= together) arrived();
      await all;
      const { rows } = await h.app.query<{
        answer: { refused?: "unknown"; id: string; claim_id: string };
      }>("SELECT hum_claim_restore_upload($1) AS answer", [order.browserHash]);
      const answer = rows[0]?.answer;
      assert.ok(answer);
      if (answer.refused) return { ok: false, error: answer.refused };
      assert.equal(answer.id, order.uploadId);
      claims.add(answer.claim_id);
      job = {
        browser: order.browserHash,
        claimId: answer.claim_id,
        progress: {
          state: "restoring",
          mine: true,
          organisation: "Northfield Foods",
          completed: 3,
          total: 9,
          remainingSeconds: 60,
          groups: [{ name: "work_order", completed: 1, total: 4 }],
        },
      };
      return { ok: true };
    },
    async progress(browserHash) {
      if (!job) return { state: "idle" };
      const { progress } = job;
      const mine = job.browser === browserHash;
      if (progress.state === "restoring") return { ...progress, mine };
      if (progress.state === "stopped" && !mine) return { state: "idle" };
      return progress;
    },
    async takeLogin(browserHash) {
      if (taken || job?.progress.state !== "complete") return null;
      if (job.browser !== browserHash) return null;
      taken = true;
      const personId = orders.at(-1)?.admin.personId;
      assert.ok(personId);
      return { personId };
    },
  };
  return {
    jobs,
    orders,
    claims,
    /** Holds the first orders until this many have come. */
    meet(orders: number) {
      together = orders;
    },
    show(progress: RestoreJobProgress) {
      job.progress = progress;
    },
    async fail() {
      await releaseClaimedUpload(h.owner, job.claimId);
      job.progress = {
        state: "stopped",
        reason: "interrupted",
        canRetry: true,
      };
    },
    /** The real loader, on the claimed upload. */
    async run() {
      const check = await checkRestore(
        await claimedUploadSource(h.owner, job.claimId),
        build(),
        limits,
      );
      assert.ok(check.ok);
      const admin = orders.at(-1)?.admin;
      assert.ok(admin);
      const client = await h.owner.connect();
      try {
        const result = await loadRestore({
          client,
          check,
          admin,
          restoreId: randomUUID(),
          beforeCommit: (c) => finishClaimedUpload(c, job.claimId),
        });
        assert.ok(result.ok, JSON.stringify(result));
      } finally {
        client.release(true);
      }
      job.progress = { state: "complete" };
    },
  };
}

interface Reply {
  status: number;
  body: unknown;
  cookies: string[];
}

/** A clean self-host install, served over HTTP with the app's own login. */
async function install(
  t: TestContext,
  options: { withJobs?: boolean; jobs?: RestoreJobs } = {},
) {
  const h = await restoreDatabase();
  const control = controlledJobs(h);
  const uploads = createRestoreUploads({
    pool: h.app,
    limits: {
      quotaBytes: 64 * MB,
      freeBytes: async () => 64 * MB,
      uploads: 20,
      partBytes: PART,
    },
  });
  const auth = createAuthService({ pool: h.app });
  const jobs =
    options.withJobs === false ? undefined : (options.jobs ?? control.jobs);
  let sources = 0;
  const counted: RestoreUploads = {
    ...uploads,
    async source(token) {
      const source = await uploads.source(token);
      return {
        ...source,
        read(offset, length) {
          // The check opens the file from its end, once each time it runs.
          if (offset + length === source.size) sources++;
          return source.read(offset, length);
        },
      };
    },
  };
  /** The server as it starts, with nothing in memory. */
  async function start() {
    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        access: h.app,
        auth,
        sync: unused,
        sites: unused,
        locations: unused,
        people: unused,
        restoreSetup: createRestoreSetup({
          pool: h.app,
          uploads: counted,
          jobs,
          build: build(),
          limits,
          room: async (size) => ({ needed: size * 2, free: 64 * MB }),
        }),
      },
    });
    const listener = serve({
      fetch: app.fetch,
      port: 0,
      hostname: "127.0.0.1",
    });
    await new Promise((done) => listener.once("listening", done));
    const { port } = listener.address() as AddressInfo;
    t.after(() => listener.close());
    return `http://127.0.0.1:${port}`;
  }
  let base = await start();
  t.after(() => h.close());

  function browser() {
    const jar = new Map<string, string>();
    async function send(
      method: string,
      path: string,
      body?: unknown,
      headers: Record<string, string> = {},
    ): Promise<Reply> {
      const raw = body instanceof Uint8Array;
      const res = await fetch(`${base}/api/${path}`, {
        method,
        headers: {
          origin: base,
          "content-type": raw ? "application/octet-stream" : "application/json",
          cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
          ...headers,
        },
        ...(method !== "GET" && {
          body: raw ? new Uint8Array(body) : JSON.stringify(body ?? {}),
        }),
      });
      const cookies = res.headers.getSetCookie();
      for (const cookie of cookies) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
        assert.ok(name !== undefined && value !== undefined);
        if (value) jar.set(name, value);
        else jar.delete(name);
      }
      if (path.startsWith("setup/restore"))
        assert.equal(res.headers.get("cache-control"), "no-store", path);
      const text = await res.text();
      return {
        status: res.status,
        body: text ? JSON.parse(text) : null,
        cookies,
      };
    }
    const restore = (method: string, path: string, body?: unknown) =>
      send(method, `setup/restore/${path}`, body);
    return {
      jar,
      send,
      post: (path: string, body?: unknown) => restore("POST", path, body),
      get: (path: string) => restore("GET", path),
      part: (at: number | string, bytes: Uint8Array) =>
        restore("PUT", `part?offset=${at}`, bytes),
      async upload(zip: Buffer) {
        assert.equal((await restore("POST", "prepare")).status, 200);
        const started = await restore("POST", "start", { size: zip.length });
        assert.equal(started.status, 200, JSON.stringify(started.body));
        for (let at = 0; at < zip.length; at += PART) {
          const sent = await restore(
            "PUT",
            `part?offset=${at}`,
            zip.subarray(at, at + PART),
          );
          assert.equal(sent.status, 200, JSON.stringify(sent.body));
        }
      },
    };
  }
  return {
    h,
    control,
    browser,
    checksRun: () => sources,
    async restart() {
      base = await start();
    },
  };
}

function object(value: unknown): object {
  assert.ok(typeof value === "object" && value !== null);
  assert.ok(!Array.isArray(value));
  return value;
}
/** Reads the fields of an answer that must have all of these. */
function fields<K extends string>(value: unknown, ...names: K[]) {
  const found = new Map<string, unknown>(Object.entries(object(value)));
  for (const name of names) assert.ok(found.has(name), `no ${name}`);
  return (name: K) => found.get(name);
}
function only<K extends string>(value: unknown, ...names: K[]) {
  assert.deepEqual(Object.keys(object(value)).sort(), [...names].sort());
  return fields(value, ...names);
}
function text(value: unknown): string {
  assert.ok(typeof value === "string", `${value} is no text`);
  return value;
}
function count(value: unknown): number {
  assert.ok(typeof value === "number" && Number.isSafeInteger(value));
  assert.ok(value >= 0);
  return value;
}
function yes(value: unknown): boolean {
  assert.ok(typeof value === "boolean");
  return value;
}
function list<T>(value: unknown, each: (item: unknown) => T): T[] {
  assert.ok(Array.isArray(value));
  return value.map((item: unknown) => each(item));
}

const error = (reply: Reply) => [
  reply.status,
  text(fields(reply.body, "error")("error")),
];
const stateOf = (reply: Reply) => text(fields(reply.body, "state")("state"));
function uploadOf({ body }: Reply) {
  const at = only(body, "expiresAt", "partBytes", "received", "size", "state");
  assert.ok(Date.parse(text(at("expiresAt"))) > Date.now());
  return {
    state: text(at("state")),
    size: count(at("size")),
    partBytes: count(at("partBytes")),
    received: count(at("received")),
  };
}
function exportOf({ body }: Reply) {
  const at = only(
    body,
    "organisation",
    "sites",
    "made_at",
    "made_by",
    "records",
    "files",
    "bytes",
    "version",
    "current_version",
    "older",
    "admins",
  );
  return {
    organisation: text(at("organisation")),
    sites: list(at("sites"), text),
    made_at: text(at("made_at")),
    made_by: text(at("made_by")),
    records: count(at("records")),
    files: count(at("files")),
    bytes: count(at("bytes")),
    version: text(at("version")),
    current_version: text(at("current_version")),
    older: yes(at("older")),
    admins: list(at("admins"), (admin) => {
      const its = only(admin, "id", "name", "email");
      return {
        id: text(its("id")),
        name: text(its("name")),
        email: text(its("email")),
      };
    }),
  };
}
function sessionOf({ body }: Reply) {
  const at = fields(body, "person", "company_role");
  return {
    personId: text(fields(at("person"), "id")("id")),
    companyRole: text(at("company_role")),
  };
}

describe("restoring at first run, over HTTP", { timeout: 180_000 }, () => {
  let dir: string;
  let zip: Buffer;
  let admin: string;
  let archive: Map<string, Uint8Array>;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-restore-setup-"));
    const path = join(dir, "export.zip");
    admin = await fixture(path);
    zip = await readFile(path);
    archive = await readArchive(path);
    assert.ok(zip.length > PART * 3);
  });
  after(() => rm(dir, { recursive: true, force: true }));

  it("takes a real export from upload to a signed-in Admin, for its own browser alone", async (t) => {
    const i = await install(t);
    const [mine, other] = [i.browser(), i.browser()];

    assert.deepEqual(error(await mine.post("start", { size: 9 })), [
      404,
      "unknown",
    ]);
    const prepared = await mine.post("prepare");
    assert.deepEqual(prepared.body, { ok: true });
    const token = mine.jar.get("hum_restore");
    assert.match(token ?? "", /^[A-Za-z0-9_-]{43}$/);
    assert.match(
      prepared.cookies[0] ?? "",
      /; Max-Age=172800; Path=\/api\/setup\/restore; HttpOnly; SameSite=Strict$/,
    );

    const started = await mine.post("start", { size: zip.length });
    assert.deepEqual(Object.keys(object(started.body)).sort(), [
      "expiresAt",
      "partBytes",
      "received",
      "size",
      "state",
    ]);
    assert.equal(uploadOf(started).state, "accepting");
    // The answer to a start, a prepare and a part can each be lost.
    assert.deepEqual(
      (await mine.post("start", { size: zip.length })).body,
      started.body,
    );
    await mine.post("prepare");
    assert.equal(mine.jar.get("hum_restore"), token);
    assert.deepEqual(error(await mine.post("start", { size: 9 })), [
      409,
      "conflict",
    ]);
    const first = zip.subarray(0, PART);
    for (let tries = 0; tries < 2; tries++)
      assert.equal(uploadOf(await mine.part(0, first)).received, PART);
    assert.deepEqual((await mine.part(2 * PART, first)).body, {
      error: "offset",
      received: PART,
    });
    assert.deepEqual(error(await mine.part(0, Buffer.alloc(PART))), [
      409,
      "conflict",
    ]);
    assert.deepEqual(error(await mine.post("check")), [409, "incomplete"]);

    await other.post("prepare");
    for (const reply of [
      await other.get("upload"),
      await other.part(PART, first),
      await other.post("stop"),
      await other.post("check"),
      await other.post("confirm", { person_id: admin, password: PASSWORD }),
    ])
      assert.deepEqual(error(reply), [404, "unknown"]);

    for (let at = PART; at < zip.length; at += PART)
      await mine.part(at, zip.subarray(at, at + PART));
    assert.equal(uploadOf(await mine.get("upload")).state, "finalized");
    const about = JSON.parse(
      new TextDecoder().decode(archive.get("about.json")),
    );
    const found = exportOf(await mine.post("check"));
    const { sites, admins, records, files, ...rest } = found;
    assert.deepEqual(rest, {
      organisation: about.organisation.name,
      made_at: about.made_at,
      made_by: about.made_by.name,
      bytes: zip.length,
      version: "1.9",
      current_version: "1.9",
      older: false,
    });
    assert.ok(sites.includes("Tinmill") && records > 0 && files > 0);
    assert.deepEqual(
      admins.map((a) => Object.keys(a).sort()),
      [["email", "id", "name"]],
    );
    const [offered] = admins;
    assert.ok(offered);
    assert.equal(offered.id, admin);

    const confirm = { person_id: admin, password: PASSWORD };
    for (let tries = 0; tries < 2; tries++)
      assert.deepEqual((await mine.post("confirm", confirm)).body, {
        state: "restoring",
      });
    assert.equal(i.control.orders.length, 1);
    const [order] = i.control.orders;
    assert.ok(order && token);
    assert.equal(order.browserHash, hashToken(token));
    const sent = JSON.stringify(order);
    assert.ok(!sent.includes(PASSWORD) && !sent.includes(token));
    assert.ok((await verifyPassword(PASSWORD, order.admin.passwordHash)).ok);

    const bar = {
      state: "restoring",
      completed: 3,
      total: 9,
      remaining_seconds: 60,
    };
    assert.deepEqual((await mine.get("progress")).body, {
      ...bar,
      details: {
        organisation: "Northfield Foods",
        groups: [{ name: "work_order", completed: 1, total: 4 }],
      },
    });
    for (const stranger of [other, i.browser()])
      assert.deepEqual((await stranger.get("progress")).body, bar);
    assert.deepEqual(error(await mine.post("finish")), [409, "restoring"]);

    await i.control.run();
    assert.deepEqual((await mine.get("progress")).body, { state: "complete" });
    const stranger = await other.post("finish");
    assert.deepEqual(error(stranger), [409, "already_set_up"]);
    assert.deepEqual(stranger.cookies, []);
    assert.equal((await other.send("GET", "session")).status, 401);

    const ends = await Promise.all([mine.post("finish"), mine.post("finish")]);
    assert.deepEqual(ends.map((r) => r.status).sort(), [200, 409]);
    assert.deepEqual(ends.find((r) => r.status === 200)?.body, { ok: true });
    assert.ok(!mine.jar.has("hum_restore"));
    const session = sessionOf(await mine.send("GET", "session"));
    assert.equal(session.personId, admin);
    assert.equal(session.companyRole, "Admin");
    const { rows } = await i.h.app.query(
      "SELECT person_id FROM auth_session WHERE deleted_at IS NULL",
    );
    assert.deepEqual(rows, [{ person_id: admin }]);

    const signedIn = await other.send("POST", "auth/sign-in", {
      email: offered.email,
      password: PASSWORD,
      client: "web",
      device_id: randomUUID(),
    });
    assert.equal(signedIn.status, 200);
    for (const reply of [
      await other.post("prepare"),
      await other.post("start", { size: 9 }),
      await other.post("check"),
      await other.post("confirm", confirm),
    ])
      assert.deepEqual(error(reply), [409, "already_set_up"]);
  });

  it("answers at once while the restore holds the database", async (t) => {
    const i = await install(t);
    const [mine, other] = [i.browser(), i.browser()];
    await mine.upload(zip);
    await other.post("prepare");
    await other.post("start", { size: zip.length });
    await mine.post("confirm", { person_id: admin, password: PASSWORD });
    const loader = await i.h.owner.connect();
    try {
      await loader.query(
        "BEGIN; LOCK TABLE organisation IN ACCESS EXCLUSIVE MODE",
      );
      const replies = Promise.all([
        mine.get("progress"),
        other.get("progress"),
        other.send("GET", "setup"),
        mine.post("confirm", { person_id: admin, password: PASSWORD }),
        other.post("start", { size: zip.length }),
        other.part(0, zip.subarray(0, PART)),
        other.post("stop"),
        mine.post("stop"),
        other.post("check"),
        other.post("prepare"),
        other.post("confirm", { person_id: admin, password: PASSWORD }),
      ]);
      const late = new Promise<never>((_, reject) =>
        setTimeout(reject, 5000, new Error("waited for the lock")).unref(),
      );
      const [own, theirs, setup, again, ...refusals] = await Promise.race([
        replies,
        late,
      ]);
      assert.equal(stateOf(own), "restoring");
      assert.equal(stateOf(theirs), "restoring");
      assert.deepEqual(setup.body, { state: "new" });
      assert.deepEqual(again.body, { state: "restoring" });
      for (const reply of refusals)
        assert.deepEqual(error(reply), [409, "restoring"]);
    } finally {
      loader.release(true);
    }
  });

  it("goes back to the same file after a restore stops, and after a restart checks it again", async (t) => {
    const i = await install(t);
    const mine = i.browser();
    await mine.upload(zip);
    const confirm = { person_id: admin, password: PASSWORD };
    const checks = await Promise.all([mine.post("check"), mine.post("check")]);
    assert.deepEqual(checks[0].body, checks[1].body);
    await mine.post("check");
    const once = i.checksRun();
    assert.ok(once > 0);
    await mine.post("confirm", confirm);
    assert.equal(i.checksRun(), once);
    await i.control.fail();
    assert.deepEqual((await mine.get("progress")).body, {
      state: "stopped",
      reason: "interrupted",
      can_retry: true,
    });
    assert.deepEqual((await i.browser().get("progress")).body, {
      state: "idle",
    });
    assert.deepEqual(error(await mine.post("finish")), [404, "unknown"]);

    await i.restart();
    assert.equal(uploadOf(await mine.get("upload")).state, "finalized");
    assert.equal((await mine.post("confirm", confirm)).status, 200);
    assert.equal(i.checksRun(), 2 * once);
    assert.equal(i.control.orders.length, 2);
  });

  it("answers two tabs that confirm at the same moment, with one claim", async (t) => {
    const i = await install(t);
    const mine = i.browser();
    await mine.upload(zip);
    i.control.meet(2);
    const confirm = () =>
      mine.post("confirm", { person_id: admin, password: PASSWORD });
    for (const reply of await Promise.all([confirm(), confirm()])) {
      assert.equal(reply.status, 200);
      assert.deepEqual(reply.body, { state: "restoring" });
    }
    const [one, two] = i.control.orders;
    assert.equal(i.control.orders.length, 2);
    assert.equal(one?.uploadId, two?.uploadId);
    const { rows } = await i.h.owner.query(
      "SELECT state, claim_id FROM restore_staging.upload",
    );
    assert.deepEqual(rows, [
      { state: "claimed", claim_id: [...i.control.claims][0] },
    ]);
    assert.equal(i.control.claims.size, 1);
  });

  it("lets one of two tabs win when one stops and the other confirms", async (t) => {
    const i = await install(t);
    const mine = i.browser();
    await mine.upload(zip);
    await mine.post("check");
    const [stopped, confirmed] = await Promise.all([
      mine.post("stop"),
      mine.post("confirm", { person_id: admin, password: PASSWORD }),
    ]);
    assert.equal(stopped.status === 200, confirmed.status !== 200);
    const { rows } = await i.h.owner.query<{ state: string }>(
      "SELECT state FROM restore_staging.upload",
    );
    assert.deepEqual(rows, [
      { state: confirmed.status === 200 ? "claimed" : "stopped" },
    ]);
  });

  it("never opens an upload that its browser can't reach", async (t) => {
    const i = await install(t);
    const mine = i.browser();
    await mine.post("prepare");
    const old = mine.jar.get("hum_restore") ?? "";
    // Another tab prepares before this one starts.
    await mine.post("prepare");
    const now = mine.jar.get("hum_restore") ?? "";
    assert.notEqual(now, old);
    mine.jar.set("hum_restore", old);
    assert.deepEqual(error(await mine.post("start", { size: 9 })), [
      404,
      "unknown",
    ]);
    // Nor one named by a token that this server didn't make.
    const planted = "A".repeat(43);
    mine.jar.set("hum_restore", planted);
    assert.deepEqual(error(await mine.post("start", { size: 9 })), [
      404,
      "unknown",
    ]);
    mine.jar.set("hum_restore", now);
    const [started] = await Promise.all([
      mine.post("start", { size: 9 }),
      mine.post("prepare"),
    ]);
    assert.equal(started.status, 200);
    const { rows } = await i.h.owner.query<{ token_hash: string }>(
      "SELECT token_hash FROM restore_staging.upload",
    );
    assert.deepEqual(rows, [{ token_hash: hashToken(now) }]);

    await mine.post("stop");
    assert.equal((await mine.post("stop")).status, 200);
    assert.deepEqual(error(await mine.get("upload")), [410, "stopped"]);
    await mine.post("prepare");
    assert.notEqual(mine.jar.get("hum_restore"), now);
    assert.equal((await mine.post("start", { size: 9 })).status, 200);
  });

  it("names what is wrong with a file and orders nothing for it", async (t) => {
    const i = await install(t);
    const mine = i.browser();
    const confirm = { person_id: admin, password: PASSWORD };
    const picture = [...archive.keys()].find((p) => p.startsWith("files/"));
    assert.ok(picture);
    async function refusal(bytes: Buffer) {
      await mine.upload(bytes);
      const checked = await mine.post("check");
      assert.equal(checked.status, 422 - (bytes.length < 99 ? 22 : 0));
      assert.deepEqual(
        (await mine.post("confirm", confirm)).body,
        checked.body,
      );
      await mine.post("stop");
      return checked.body;
    }
    const edited = async (edit: Parameters<typeof editArchive>[2]) =>
      refusal(await readFile(await editArchive(archive, dir, edit)));

    assert.deepEqual(
      await edited((_, files) =>
        files.set(picture, new Uint8Array(files.get(picture)?.length ?? 0)),
      ),
      { error: "damaged", files: [{ path: picture, problem: "changed" }] },
    );
    assert.deepEqual(await edited((_, files) => files.delete(picture)), {
      error: "damaged",
      files: [{ path: picture, problem: "missing" }],
    });
    assert.deepEqual(
      await edited((about) => {
        about.hum.version = "2.4";
      }),
      { error: "newer", found: "2.4", supported: "1.9" },
    );
    assert.deepEqual(await refusal(Buffer.from("plant backup")), {
      error: "invalid",
    });
    assert.equal(i.control.orders.length, 0);

    await mine.upload(zip);
    for (const [password, problem] of [
      ["short", "password_too_short"],
      ["password1234", "password_leaked"],
      [`${PASSWORD}\0`, "password_too_long"],
    ])
      assert.deepEqual(
        (await mine.post("confirm", { person_id: admin, password })).body,
        { error: "invalid_password", problem },
      );
    assert.deepEqual(
      error(
        await mine.post("confirm", {
          person_id: randomUUID(),
          password: PASSWORD,
        }),
      ),
      [422, "admin_not_eligible"],
    );
    assert.equal(i.control.orders.length, 0);
  });

  it("refuses a request that isn't Hum's own page, or isn't what it says", async (t) => {
    const i = await install(t);
    const mine = i.browser();
    for (const origin of ["https://elsewhere.test", "null", ""])
      assert.equal(
        (await mine.send("POST", "setup/restore/prepare", {}, { origin }))
          .status,
        403,
        origin,
      );
    assert.equal(mine.jar.size, 0);
    await mine.post("prepare");
    for (const [path, body] of [
      ["prepare", { browser: "x" }],
      ["start", { size: 9, name: "plant.zip" }],
      ["start", { size: "9" }],
      ["start", { size: 0 }],
      ["start", { size: 1.5 }],
      ["start", [9]],
      ["confirm", { person_id: admin }],
      ["confirm", { person_id: [admin], password: PASSWORD }],
    ] as const)
      assert.deepEqual(error(await mine.post(path, body)), [400, "invalid"]);
    assert.deepEqual(
      error(await mine.post("start", { size: "9".repeat(20_000) })),
      [413, "invalid"],
    );
    const type = { "content-type": "application/octet-stream" };
    assert.equal(
      (await mine.send("POST", "setup/restore/prepare", {}, type)).status,
      415,
    );
    assert.deepEqual((await mine.post("start", { size: 70 * MB })).body, {
      error: "no_room",
      needed_bytes: 140 * MB,
      free_bytes: 64 * MB,
    });
    // No room would do for more than Hum restores.
    assert.equal(
      error(await mine.post("start", { size: limits.expandedBytes + 1 }))[1],
      "limit",
    );

    await mine.post("start", { size: PART + 9 });
    for (const at of ["-1", "1e3", "", "0&offset=0", String(PART + 9), "7"])
      assert.deepEqual(error(await mine.part(at, Buffer.alloc(9))), [
        400,
        "invalid",
      ]);
    assert.deepEqual(error(await mine.part(0, Buffer.alloc(PART + 1))), [
      413,
      "invalid",
    ]);
    assert.deepEqual(error(await mine.part(PART, Buffer.alloc(PART))), [
      413,
      "invalid",
    ]);
    assert.equal(uploadOf(await mine.get("upload")).received, 0);

    let last = await mine.post("stop");
    for (let tries = 0; tries < 40 && last.status !== 429; tries++)
      last = await mine.post("stop");
    assert.deepEqual(error(last), [429, "unavailable"]);
    assert.equal((await mine.get("progress")).status, 200);
  });

  it("uploads and checks, but confirms nothing, with no restore job", async (t) => {
    const i = await install(t, { withJobs: false });
    const mine = i.browser();
    await mine.upload(zip);
    assert.equal((await mine.post("check")).status, 200);
    assert.deepEqual((await mine.get("progress")).body, { state: "idle" });
    for (const [path, body] of [
      ["confirm", { person_id: admin, password: PASSWORD }],
      ["finish", {}],
    ] as const)
      assert.deepEqual(error(await mine.post(path, body)), [
        503,
        "unavailable",
      ]);
    assert.equal(uploadOf(await mine.get("upload")).state, "finalized");
  });

  it("passes on nothing that a broken restore job adds, and signs in nobody it shouldn't", async (t) => {
    let progress: unknown = { state: "idle" };
    let login: unknown = null;
    let enqueued: unknown;
    const jobs = {
      progress: async () => {
        if (progress instanceof Error) throw progress;
        return progress;
      },
      takeLogin: async () => login,
      enqueue: async () => enqueued,
    } as unknown as RestoreJobs;
    const i = await install(t, { jobs });
    const mine = i.browser();
    await mine.upload(zip);
    const logged = t.mock.method(console, "error", () => {});
    for (enqueued of [
      { ok: false, error: "secret detail" },
      { ok: "yes", error: "constructor" },
      undefined,
    ])
      assert.deepEqual(
        (await mine.post("confirm", { person_id: admin, password: PASSWORD }))
          .body,
        { error: "failed" },
      );

    const bar = { state: "restoring", completed: 1, total: 2 };
    progress = {
      ...bar,
      mine: "yes",
      organisation: "Northfield Foods",
      groups: [],
      passwordHash: "scrypt$1",
    };
    assert.deepEqual((await mine.get("progress")).body, bar);
    for (progress of [
      null,
      { state: "other" },
      { ...bar, completed: 3 },
      { ...bar, total: "2" },
      { ...bar, mine: true, organisation: { id: 1 }, groups: [] },
      { state: "stopped", reason: "disk /var full" },
      new Error("password=hunter2"),
    ]) {
      const reply = await mine.get("progress");
      assert.equal(reply.status, 500);
      assert.deepEqual(reply.body, { error: "failed" });
    }
    assert.ok(!JSON.stringify(logged.mock.calls).includes("hunter2"));
    // First run still answers when the job can't.
    assert.deepEqual((await mine.send("GET", "setup")).body, { state: "new" });

    const { rows } = await i.h.app.query<{ id: string }>(
      "SELECT gen_random_uuid() AS id",
    );
    progress = { state: "complete" };
    for (const [personId, status] of [
      [rows[0]?.id, 422],
      ["system:sign-in", 500],
    ] as const) {
      login = { personId };
      const reply = await mine.post("finish");
      assert.equal(reply.status, status);
      assert.deepEqual(reply.cookies, []);
    }
    const sessions = await i.h.app.query("SELECT FROM auth_session");
    assert.equal(sessions.rowCount, 0);
  });
});

describe("restoring at first run, before it is wired in", () => {
  const app = (publicUrl?: string) =>
    createApp({
      checkDatabase: async () => ({ version: "test" }),
      publicUrl,
      services: {
        access: {} as pg.Pool as never,
        auth: { setupState: async () => "new" } as never,
        sync: unused,
        sites: unused,
        locations: unused,
        people: unused,
      },
    });
  const prepare = (
    on: ReturnType<typeof app>,
    url: string,
    origin?: string,
    site?: string,
  ) =>
    on.request(`${url}/api/setup/restore/prepare`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(origin && { origin }),
        ...(site && { "sec-fetch-site": site }),
      },
      body: "{}",
    });

  it("says it is unavailable, and that nothing is being restored", async () => {
    const on = app();
    const progress = await on.request("/api/setup/restore/progress");
    assert.deepEqual(await progress.json(), { state: "idle" });
    const res = await prepare(on, "http://hum.test", "http://hum.test");
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: "unavailable" });
    const setup = await on.request("/api/setup");
    assert.deepEqual(await setup.json(), { state: "new" });
  });

  it("takes writes only from Hum's own address", async () => {
    const status = async (...args: Parameters<typeof prepare>) =>
      (await prepare(...args)).status;
    const direct = app();
    const behind = app("https://hum.example.test/");
    assert.equal(await status(direct, "http://hum.test"), 403);
    assert.equal(
      await status(direct, "http://hum.test", "https://hum.test"),
      503,
    );
    assert.equal(
      await status(direct, "https://hum.test", "http://hum.test"),
      403,
    );
    assert.equal(
      await status(direct, "http://hum.test", "http://hum.test:8080"),
      403,
    );
    assert.equal(
      await status(behind, "http://hum:4000", "https://hum.example.test"),
      503,
    );
    assert.equal(
      await status(behind, "http://hum:4000", "http://hum:4000"),
      403,
    );

    // `pnpm dev` and some proxies rewrite Host, and a page opened at localhost
    // isn't at the address HUM_PUBLIC_URL gives. The browser still knows.
    for (const [on, origin] of [
      [direct, "http://127.0.0.1:5173"],
      [app("http://127.0.0.1:8080"), "http://localhost:8080"],
    ] as const) {
      const from = (site?: string) =>
        status(on, "http://127.0.0.1:4000", origin, site);
      assert.equal(await from("same-origin"), 503);
      for (const site of [undefined, "same-site", "cross-site", "none"])
        assert.equal(await from(site), 403, site);
      assert.equal(
        await status(on, "http://127.0.0.1:4000", undefined, "same-origin"),
        403,
      );
    }
  });
});
