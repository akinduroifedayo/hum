import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { removeRecord, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import type { SessionView, SetupRequest } from "@hum/session";
import pg from "pg";
import { createApp } from "../src/app.ts";
import { SESSIONS_ACTOR, SIGN_IN_ACTOR } from "../src/auth.ts";
import { services } from "./sync-harness.ts";

// Invented sample data only.
const PASSWORD = "pump room seven key";
const EMAIL = "dana.reyes@example.test";
const BASE = "http://localhost";

function setupBody(overrides: Partial<SetupRequest> = {}): SetupRequest {
  return {
    organisation: { name: "Northfield Foods", units: "us" },
    admin: {
      name: "Dana Reyes",
      email: " Dana.Reyes@Example.test ",
      password: PASSWORD,
    },
    site: {
      name: "Dallas Plant 02",
      code: "d02",
      time_zone: "America/Chicago",
      currency: "usd",
    },
    client: "web",
    device_id: randomUUID(),
    ...overrides,
  };
}

async function start() {
  const db = await freshDatabase();
  const appServices = services(db.appPool);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: appServices,
  });
  const post = (path: string, body: unknown, headers = {}, base = BASE) =>
    app.request(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const get = (path: string, headers = {}) =>
    app.request(`${BASE}${path}`, { headers });
  return { ...db, auth: appServices.auth, app, post, get };
}

type Server = Awaited<ReturnType<typeof start>>;

function cookieOf(res: Response): string {
  const header = res.headers.get("set-cookie") ?? "";
  const match = /hum_session=([^;]*)/.exec(header);
  assert.ok(match, `no hum_session cookie in "${header}"`);
  return match[1] ?? "";
}

async function rows<T extends pg.QueryResultRow>(
  pool: pg.Pool,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await pool.query<T>(sql, params)).rows;
}

describe("first run (Sites rule 10, Foundation rule 7)", () => {
  let s: Server;
  before(async () => {
    s = await start();
  });
  after(() => s.close());

  it("a new server says so, then refuses a form with problems, field by field", async () => {
    assert.deepEqual(await (await s.get("/api/setup")).json(), {
      state: "new",
    });
    const cases: Array<[SetupRequest, string, string]> = [
      [
        setupBody({ organisation: { name: " ", units: "us" } }),
        "organisation.name",
        "blank",
      ],
      [
        setupBody({
          admin: { name: "Dana", email: EMAIL, password: "too short" },
        }),
        "admin.password",
        "password_too_short",
      ],
      [
        setupBody({
          admin: { name: "Dana", email: EMAIL, password: "QwertyUIOP123" },
        }),
        "admin.password",
        "password_leaked",
      ],
      [
        setupBody({ site: { ...setupBody().site, code: "D 02" } }),
        "site.code",
        "bad_code",
      ],
      [
        setupBody({ site: { ...setupBody().site, time_zone: "Mars/Olympus" } }),
        "site.time_zone",
        "bad_time_zone",
      ],
      [
        setupBody({ site: { ...setupBody().site, currency: "dollars" } }),
        "site.currency",
        "bad_currency",
      ],
      [setupBody({ device_id: "phone-1" }), "device_id", "bad_device_id"],
    ];
    for (const [body, field, problem] of cases) {
      const res = await s.post("/api/setup", body);
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { error: "invalid", field, problem });
    }
    assert.deepEqual(await (await s.get("/api/setup")).json(), {
      state: "new",
    });
  });

  it("refuses units that are missing or not US or metric (Foundation rule 12)", async () => {
    for (const units of [undefined, "imperial", "US"]) {
      const res = await s.post("/api/setup", {
        ...setupBody(),
        organisation: { name: "Northfield Foods", units },
      });
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), {
        error: "invalid",
        field: "organisation.units",
        problem: "bad_units",
      });
    }
    assert.deepEqual(await (await s.get("/api/setup")).json(), {
      state: "new",
    });
  });

  it("creates the organisation, its first Admin, their login and the first site, signed in", async () => {
    const res = await s.post(
      "/api/setup",
      setupBody({
        organisation: { name: "Northfield Foods", units: "metric" },
      }),
    );
    assert.equal(res.status, 200);
    const view = (await res.json()) as SessionView;
    const person = view.person.id;
    assert.deepEqual(
      {
        ...view,
        person: { ...view.person, id: "-" },
        organisation: { ...view.organisation, id: "-" },
        sites: view.sites.map((x) => ({ ...x, id: "-" })),
      },
      {
        person: { id: "-", name: "Dana Reyes", email: EMAIL },
        organisation: { id: "-", name: "Northfield Foods", units: "metric" },
        company_role: "Admin",
        sites: [
          {
            id: "-",
            code: "D02",
            name: "Dallas Plant 02",
            time_zone: "America/Chicago",
            currency: "USD",
            roles: ["Admin"],
          },
        ],
      },
    );
    assert.equal("token" in view, false, "web gets a cookie, not a token");

    const session = await s.get("/api/session", {
      cookie: `hum_session=${cookieOf(res)}`,
    });
    assert.deepEqual(await session.json(), view);
    assert.deepEqual(await (await s.get("/api/setup")).json(), {
      state: "ready",
    });

    const written = await rows<{ table_name: string; created_by: string }>(
      s.pool,
      "SELECT DISTINCT table_name, created_by FROM audit_entry ORDER BY table_name",
    );
    assert.deepEqual(
      written.map((r) => [r.table_name, r.created_by]),
      [
        // The 34 starter asset types, made in the same transaction.
        "asset_type",
        "auth_session",
        "first_week_list",
        "login",
        "organisation",
        "person",
        "site",
        "site_member",
      ].map((t) => [t, person]),
    );
    const [member] = await rows(s.pool, "SELECT person_id FROM site_member");
    assert.deepEqual(member, { person_id: person });
    const [organisation] = await rows(s.pool, "SELECT units FROM organisation");
    assert.deepEqual(organisation, { units: "metric" });
  });

  it("answers already_set_up once an organisation exists", async () => {
    const res = await s.post("/api/setup", setupBody());
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: "already_set_up" });
  });
});

describe("first runs at the same moment", () => {
  it("only one wins", async () => {
    const s = await start();
    try {
      const answers = await Promise.all(
        [1, 2, 3].map((n) =>
          s.post(
            "/api/setup",
            setupBody({
              organisation: { name: `Northfield Foods ${n}`, units: "us" },
            }),
          ),
        ),
      );
      assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409, 409]);
      const orgs = await rows(s.pool, "SELECT id FROM organisation");
      assert.equal(orgs.length, 1);
    } finally {
      await s.close();
    }
  });
});

describe("passwords are judged in their NFKC form (Foundation rule 1)", () => {
  let s: Server;
  before(async () => {
    s = await start();
  });
  after(() => s.close());

  it("first run refuses a password that NFKC makes short or leaked", async () => {
    const cases: Array<[string, string]> = [
      ["e\u{301}".repeat(6), "password_too_short"],
      ["a\u{302}\u{323}".repeat(4), "password_too_short"],
      [
        "\u{1f332}\u{1f343}\u{1f6b2}\u{1f327}\u{1f526}\u{1f319}",
        "password_too_short",
      ],
      ["\u{ff51}wertyuiop123", "password_leaked"],
      ["\u{ff29}\u{ff2c}\u{ff2f}\u{ff36}\u{ff25}YOU1234", "password_leaked"],
    ];
    for (const [password, problem] of cases) {
      const res = await s.post(
        "/api/setup",
        setupBody({ admin: { name: "Dana", email: EMAIL, password } }),
      );
      assert.equal(res.status, 400, JSON.stringify(password));
      assert.deepEqual(await res.json(), {
        error: "invalid",
        field: "admin.password",
        problem,
      });
    }
  });
});

describe("signing in and out", () => {
  let s: Server;
  let personId: string;
  const device = randomUUID();

  before(async () => {
    s = await start();
    const res = await s.post("/api/setup", setupBody());
    personId = ((await res.json()) as SessionView).person.id;
  });
  after(() => s.close());

  const signIn = (
    body: Partial<{
      email: string;
      password: string;
      client: string;
      device_id: string;
    }> = {},
    base = BASE,
  ) =>
    s.post(
      "/api/auth/sign-in",
      {
        email: EMAIL,
        password: PASSWORD,
        client: "phone",
        device_id: device,
        ...body,
      },
      {},
      base,
    );

  it("the phone gets its token once, in the body, and sends it as a bearer", async () => {
    const res = await signIn({ email: "  DANA.REYES@example.test" });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("set-cookie"), null);
    const body = (await res.json()) as SessionView & { token: string };
    assert.match(body.token, /^[A-Za-z0-9_-]{43}$/);
    const session = await s.get("/api/session", {
      authorization: `Bearer ${body.token}`,
    });
    assert.equal(session.status, 200);
    assert.equal(((await session.json()) as SessionView).person.id, personId);
  });

  it("a password signs in by its NFKC form, look-alike characters included", async () => {
    const res = await signIn({ password: "\u{ff50}ump room seven key" });
    assert.equal(res.status, 200);
  });

  it("web gets an HttpOnly, SameSite=Lax cookie; Secure except on plain-http localhost", async () => {
    const local = await signIn({ client: "web" });
    const localCookie = local.headers.get("set-cookie") ?? "";
    assert.match(localCookie, /HttpOnly/);
    assert.match(localCookie, /SameSite=Lax/);
    assert.match(localCookie, /Path=\//);
    assert.doesNotMatch(localCookie, /Secure/);
    assert.equal("token" in ((await local.json()) as object), false);

    const hosted = await signIn({ client: "web" }, "https://hum.example.test");
    assert.match(hosted.headers.get("set-cookie") ?? "", /Secure/);
    const proxied = await signIn({ client: "web" }, "http://hum.internal");
    assert.match(proxied.headers.get("set-cookie") ?? "", /Secure/);
  });

  it("a web cookie gets a fresh Max-Age on every signed-in answer; a bearer gets none", async () => {
    const token = cookieOf(await signIn({ client: "web" }));
    const res = await s.get("/api/session", { cookie: `hum_session=${token}` });
    assert.equal(res.status, 200);
    const cookie = res.headers.get("set-cookie") ?? "";
    assert.match(cookie, new RegExp(`^hum_session=${token};`));
    assert.match(cookie, /Max-Age=34560000/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);

    const { token: phone } = (await (await signIn()).json()) as {
      token: string;
    };
    const bearer = await s.get("/api/session", {
      authorization: `Bearer ${phone}`,
    });
    assert.equal(bearer.status, 200);
    assert.equal(bearer.headers.get("set-cookie"), null);
  });

  it("wrong details get one message, whether or not the email exists, and both are audited", async () => {
    const wrong = await signIn({ password: "pump room seven kez" });
    const unknown = await signIn({ email: "nobody@example.test" });
    for (const res of [wrong, unknown]) {
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: "wrong_details" });
    }
    const tries = await rows<{
      email: string;
      person_id: string | null;
      created_by: string;
    }>(
      s.pool,
      `SELECT f.email, f.person_id, a.created_by FROM sign_in_failure f
       JOIN audit_entry a ON a.table_name = 'sign_in_failure' AND a.record_id = f.id
       ORDER BY f.created_at`,
    );
    assert.deepEqual(tries, [
      { email: EMAIL, person_id: personId, created_by: SIGN_IN_ACTOR },
      {
        email: "nobody@example.test",
        person_id: null,
        created_by: SIGN_IN_ACTOR,
      },
    ]);
  });

  it("signing out ends the session at once and is audited", async () => {
    const res = await signIn({ client: "web" });
    const cookie = `hum_session=${cookieOf(res)}`;
    const out = await s.post("/api/auth/sign-out", {}, { cookie });
    assert.equal(out.status, 204);
    assert.match(
      out.headers.get("set-cookie") ?? "",
      /hum_session=;.*Max-Age=0/,
    );
    const after = await s.get("/api/session", { cookie });
    assert.equal(after.status, 401);
    assert.deepEqual(await after.json(), { error: "signed_out" });
    const [ended] = await rows<{
      action: string;
      created_by: string;
      reason: string;
    }>(
      s.pool,
      `SELECT action, created_by, after_value ->> 'ended_reason' AS reason
       FROM audit_entry WHERE table_name = 'auth_session' AND action = 'remove'`,
    );
    assert.deepEqual(ended, {
      action: "remove",
      created_by: personId,
      reason: "signed_out",
    });
  });

  it("signing out with no session or a stale one still answers 204", async () => {
    assert.equal((await s.post("/api/auth/sign-out", {})).status, 204);
    assert.equal(
      (
        await s.post(
          "/api/auth/sign-out",
          {},
          { authorization: `Bearer ${"x".repeat(43)}` },
        )
      ).status,
      204,
    );
  });

  it("a session not seen by the server for 30 days ends, as system:sessions", async () => {
    const { token } = (await (await signIn()).json()) as { token: string };
    const bearer = { authorization: `Bearer ${token}` };
    await withActor(s.pool, "test:clock", (tx) =>
      tx.client.query(
        "UPDATE auth_session SET last_seen_at = now() - interval '30 days 2 minutes' WHERE deleted_at IS NULL",
      ),
    );
    for (let i = 0; i < 2; i++) {
      const res = await s.get("/api/session", bearer);
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: "session_ended" });
    }
    const ended = await rows<{ created_by: string; reason: string }>(
      s.pool,
      `SELECT created_by, after_value ->> 'ended_reason' AS reason FROM audit_entry
       WHERE table_name = 'auth_session' AND action = 'remove' AND created_by = $1`,
      [SESSIONS_ACTOR],
    );
    assert.ok(ended.length >= 1);
    assert.ok(ended.every((e) => e.reason === "idle"));
  });

  it("a session never ends under 30 days after the device's last contact", async () => {
    const { token } = (await (await signIn()).json()) as { token: string };
    const bearer = { authorization: `Bearer ${token}` };
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const shift = (by: string) =>
      withActor(s.pool, "test:clock", (tx) =>
        tx.client.query(
          "UPDATE auth_session SET last_seen_at = last_seen_at - $2::interval WHERE token_hash = $1",
          [tokenHash, by],
        ),
      );
    await shift("45 seconds");
    assert.equal((await s.get("/api/session", bearer)).status, 200);
    await shift("29 days 23 hours 59 minutes 30 seconds");
    const next = await s.get("/api/session", bearer);
    assert.equal(next.status, 200);
  });

  it("signing out of a session already past the idle limit ends it as idle, by system:sessions", async () => {
    const { token } = (await (await signIn()).json()) as { token: string };
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await withActor(s.pool, "test:clock", (tx) =>
      tx.client.query(
        "UPDATE auth_session SET last_seen_at = now() - interval '45 days' WHERE token_hash = $1",
        [tokenHash],
      ),
    );
    const out = await s.post(
      "/api/auth/sign-out",
      {},
      { authorization: `Bearer ${token}` },
    );
    assert.equal(out.status, 204);
    const ended = await rows<{ created_by: string; reason: string }>(
      s.pool,
      `SELECT a.created_by, a.after_value ->> 'ended_reason' AS reason
       FROM audit_entry a JOIN auth_session s ON s.id = a.record_id
       WHERE a.table_name = 'auth_session' AND a.action = 'remove' AND s.token_hash = $1`,
      [tokenHash],
    );
    assert.deepEqual(ended, [{ created_by: SESSIONS_ACTOR, reason: "idle" }]);
  });

  it("a session in use is touched at most once a minute, without audit noise", async () => {
    const { token } = (await (await signIn()).json()) as { token: string };
    const bearer = { authorization: `Bearer ${token}` };
    const seen = async () =>
      (
        await rows<{ last_seen_at: Date }>(
          s.pool,
          `SELECT last_seen_at FROM auth_session s
           WHERE deleted_at IS NULL AND created_at = (SELECT max(created_at) FROM auth_session)`,
        )
      )[0]?.last_seen_at.getTime();
    const audits = () =>
      rows(
        s.pool,
        "SELECT 1 FROM audit_entry WHERE table_name = 'auth_session'",
      );

    const fresh = await seen();
    const before = (await audits()).length;
    await s.get("/api/session", bearer);
    assert.equal(await seen(), fresh);

    await withActor(s.pool, "test:clock", (tx) =>
      tx.client.query(
        "UPDATE auth_session SET last_seen_at = now() - interval '2 minutes' WHERE created_at = (SELECT max(created_at) FROM auth_session)",
      ),
    );
    const old = await seen();
    const status = await s.get("/api/session/status", {
      cookie: `hum_session=${token}`,
    });
    assert.equal(status.status, 204);
    assert.equal(status.headers.get("cache-control"), "no-store");
    assert.equal(status.headers.get("set-cookie"), null);
    assert.equal(await seen(), old);
    const access = await s.get("/api/session/status?view=1", {
      cookie: `hum_session=${token}`,
    });
    assert.equal(access.status, 200);
    assert.equal(access.headers.get("cache-control"), "no-store");
    assert.equal(access.headers.get("set-cookie"), null);
    assert.equal(((await access.json()) as SessionView).person.id, personId);
    assert.equal(await seen(), old);
    await s.get("/api/session", bearer);
    assert.ok(((await seen()) ?? 0) > (old ?? 0));
    assert.equal((await audits()).length, before);
  });

  it("a hash with weaker parameters is replaced on the next sign-in", async () => {
    const salt = randomBytes(16);
    const key = scryptSync(PASSWORD, salt, 32, { N: 2 ** 14, r: 8, p: 1 });
    const weak = `scrypt$16384$8$1$${salt.toString("base64")}$${key.toString("base64")}`;
    await withActor(s.pool, "test:setup", (tx) =>
      tx.client.query("UPDATE login SET password_hash = $1", [weak]),
    );
    const lookAlike = "\u{ff50}ump room seven key";
    assert.equal((await signIn({ password: lookAlike })).status, 200);
    const [login] = await rows<{ password_hash: string; updated_by: string }>(
      s.pool,
      "SELECT password_hash, updated_by FROM login",
    );
    assert.match(login?.password_hash ?? "", /^scrypt\$32768\$8\$3\$/);
    assert.equal(login?.updated_by, personId);
    assert.equal((await signIn()).status, 200);
  });

  it("the audit trail holds no password hash, token or token hash", async () => {
    const { token } = (await (await signIn()).json()) as { token: string };
    const secrets = [
      token,
      PASSWORD,
      ...(
        await rows<{ v: string }>(
          s.pool,
          "SELECT password_hash AS v FROM login",
        )
      ).map((r) => r.v),
      ...(
        await rows<{ v: string }>(
          s.pool,
          "SELECT token_hash AS v FROM auth_session",
        )
      ).map((r) => r.v),
    ];
    const audit =
      (
        await rows<{ t: string }>(
          s.pool,
          "SELECT string_agg(to_jsonb(a)::text, '') AS t FROM audit_entry a",
        )
      )[0]?.t ?? "";
    assert.ok(audit.includes("[redacted]"));
    for (const secret of secrets) assert.equal(audit.includes(secret), false);
  });
});

describe("a removed person", () => {
  let s: Server;
  before(async () => {
    s = await start();
  });
  after(() => s.close());

  it("their open sessions answer signed_out", async () => {
    const res = await s.post("/api/setup", setupBody({ client: "phone" }));
    const { token, person } = (await res.json()) as SessionView & {
      token: string;
    };
    const bearer = { authorization: `Bearer ${token}` };
    assert.equal((await s.get("/api/session", bearer)).status, 200);
    await withActor(s.pool, "test:admin", (tx) =>
      removeRecord(tx, "person", person.id),
    );
    const after = await s.get("/api/session", bearer);
    assert.equal(after.status, 401);
    assert.deepEqual(await after.json(), { error: "signed_out" });
  });
});

describe("repeated wrong tries pause sign-in (Foundation rule 8)", () => {
  let s: Server;
  before(async () => {
    s = await start();
    await s.post("/api/setup", setupBody());
  });
  after(() => s.close());

  let n = 0;
  let email = "";
  beforeEach(() => {
    email = `person${++n}@example.test`;
  });

  const signIn = (address: string, password = "wrong password!!") =>
    s.post("/api/auth/sign-in", {
      email: address,
      password,
      client: "web",
      device_id: randomUUID(),
    });

  async function backdatedTries(
    address: string,
    minutesAgo: number[],
    reason: "wrong_details" | "paused" = "wrong_details",
  ) {
    const [org] = await rows<{ id: string }>(
      s.pool,
      "SELECT id FROM organisation",
    );
    await withActor(s.pool, SIGN_IN_ACTOR, async (tx) => {
      for (const m of minutesAgo)
        await tx.client.query(
          `INSERT INTO sign_in_failure (organisation_id, email, reason, created_at)
           VALUES ($1, $2, $3, now() - make_interval(mins => $4))`,
          [org?.id, address, reason, m],
        );
    });
  }

  it("ten wrong tries in 15 minutes pause even the right password, without checking it", async () => {
    for (let i = 0; i < 10; i++)
      assert.equal((await signIn(EMAIL)).status, 401);
    const paused = await signIn(EMAIL, PASSWORD);
    assert.equal(paused.status, 429);
    assert.deepEqual(await paused.json(), { error: "paused" });
    const reasons = await rows<{ reason: string; n: string }>(
      s.pool,
      "SELECT reason, count(*) AS n FROM sign_in_failure WHERE email = $1 GROUP BY reason ORDER BY reason",
      [EMAIL],
    );
    assert.deepEqual(reasons, [
      { reason: "paused", n: "1" },
      { reason: "wrong_details", n: "10" },
    ]);
  });

  it("a burst of guesses sent at once gets ten checked, then pauses", async () => {
    const answers = await Promise.all(
      Array.from({ length: 25 }, () => signIn(email)),
    );
    assert.deepEqual(answers.map((r) => r.status).sort(), [
      ...Array(10).fill(401),
      ...Array(15).fill(429),
    ]);
  });

  it("a burst spread over four server processes on one database gets ten checked", async () => {
    const { connectionString } = s.appPool.options as {
      connectionString: string;
    };
    const pools = Array.from(
      { length: 4 },
      () => new pg.Pool({ connectionString }),
    );
    try {
      const servers = pools.map((pool) =>
        createApp({
          checkDatabase: async () => ({ version: "test" }),
          services: services(pool),
        }),
      );
      const answers = await Promise.all(
        Array.from({ length: 24 }, (_, i) =>
          servers[i % servers.length]?.request(`${BASE}/api/auth/sign-in`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              email,
              password: `wrong password ${i}`,
              client: "phone",
              device_id: randomUUID(),
            }),
          }),
        ),
      );
      assert.deepEqual(answers.map((r) => r?.status).sort(), [
        ...Array(10).fill(401),
        ...Array(14).fill(429),
      ]);
    } finally {
      await Promise.all(pools.map((pool) => pool.end()));
    }
  });

  it("an email with no login pauses the same way, so the answer never tells", async () => {
    await backdatedTries(email, [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    const res = await signIn(email);
    assert.equal(res.status, 429);
    assert.deepEqual(await res.json(), { error: "paused" });
  });

  it("the pause lifts 15 minutes after the last wrong try", async () => {
    await backdatedTries(email, [25, 24, 23, 22, 21, 20, 19, 18, 17, 16]);
    assert.equal((await signIn(email)).status, 401);
  });

  it("ten wrong tries spread over more than 15 minutes don't pause", async () => {
    await backdatedTries(email, [16, 8, 7, 6, 5, 4, 3, 2, 1]);
    assert.equal((await signIn(email)).status, 401);
    assert.equal((await signIn(email)).status, 401);
    assert.equal((await signIn(email)).status, 429);
  });

  it("paused tries don't count toward the ten", async () => {
    await backdatedTries(email, [9, 8, 7, 6, 5, 4, 3, 2, 1]);
    await backdatedTries(email, [1, 1, 1, 0, 0], "paused");
    assert.equal((await signIn(email)).status, 401);
    assert.equal((await signIn(email)).status, 429);
  });

  it("one email's pause doesn't touch another's", async () => {
    await backdatedTries(email, [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    assert.equal((await signIn(`other.${email}`)).status, 401);
  });
});

describe("text the database can't hold (U+0000, over-long fields)", () => {
  let s: Server;
  before(async () => {
    s = await start();
  });
  after(() => s.close());

  const NUL = String.fromCharCode(0);

  it("first run refuses it field by field as invalid, never a 500", async () => {
    const site = setupBody().site;
    const admin = setupBody().admin;
    const cases: Array<[SetupRequest, string, string]> = [
      [
        setupBody({ organisation: { name: `North${NUL}field`, units: "us" } }),
        "organisation.name",
        "too_long",
      ],
      [
        setupBody({ admin: { ...admin, email: `dana${NUL}@example.test` } }),
        "admin.email",
        "bad_email",
      ],
      [
        setupBody({ admin: { ...admin, password: `${PASSWORD}${NUL}` } }),
        "admin.password",
        "password_too_long",
      ],
      [
        setupBody({ admin: { ...admin, name: "D".repeat(201) } }),
        "admin.name",
        "too_long",
      ],
      [
        setupBody({ admin: { ...admin, password: "p".repeat(1025) } }),
        "admin.password",
        "password_too_long",
      ],
      [
        setupBody({ site: { ...site, time_zone: `America/Chicago${NUL}` } }),
        "site.time_zone",
        "bad_time_zone",
      ],
      [
        setupBody({ site: { ...site, name: `Dallas${NUL}` } }),
        "site.name",
        "too_long",
      ],
    ];
    for (const [body, field, problem] of cases) {
      const res = await s.post("/api/setup", body);
      assert.equal(res.status, 400, `${field} ${problem}`);
      assert.deepEqual(await res.json(), { error: "invalid", field, problem });
    }
    assert.deepEqual(await (await s.get("/api/setup")).json(), {
      state: "new",
    });
  });

  it("sign-in answers wrong details, never a 500, and records no try", async () => {
    assert.equal((await s.post("/api/setup", setupBody())).status, 200);
    const tries: Array<[string, string]> = [
      [`${EMAIL}${NUL}`, PASSWORD],
      [EMAIL, `${PASSWORD}${NUL}`],
      [`${"d".repeat(310)}@example.test`, PASSWORD],
      [EMAIL, "p".repeat(1025)],
    ];
    for (const [email, password] of tries) {
      const res = await s.post("/api/auth/sign-in", {
        email,
        password,
        client: "phone",
        device_id: randomUUID(),
      });
      assert.equal(res.status, 401, JSON.stringify(email.slice(-20)));
      assert.deepEqual(await res.json(), { error: "wrong_details" });
    }
    assert.deepEqual(await rows(s.pool, "SELECT 1 FROM sign_in_failure"), []);
  });
});

describe("requests a browser could forge", () => {
  let s: Server;
  before(async () => {
    s = await start();
  });
  after(() => s.close());

  it("a form-encoded cross-site POST is refused and creates nothing", async () => {
    const res = await s.app.request(`${BASE}/api/setup`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "https://attacker.example",
      },
      body: "organisation[name]=Evil",
    });
    assert.equal(res.status, 403);
    assert.deepEqual(await rows(s.pool, "SELECT 1 FROM organisation"), []);
  });

  it("every state-changing route accepts only JSON", async () => {
    for (const path of [
      "/api/setup",
      "/api/auth/sign-in",
      "/api/auth/sign-out",
      "/api/sync/push",
      "/api/sync/pull",
    ]) {
      const res = await s.app.request(`${BASE}${path}`, {
        method: "POST",
        headers: { "content-type": "text/plain", origin: BASE },
        body: "{}",
      });
      assert.equal(res.status, 415, path);
    }
  });

  it("sends no CORS headers", async () => {
    const res = await s.app.request(`${BASE}/api/auth/sign-in`, {
      method: "OPTIONS",
      headers: {
        origin: "https://attacker.example",
        "access-control-request-method": "POST",
      },
    });
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  });
});
