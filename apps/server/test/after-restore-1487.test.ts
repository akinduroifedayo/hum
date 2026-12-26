import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { OffSinceRestore, RestoredList } from "@hum/session";
import type { Pool } from "pg";
import { createAgentsService } from "../src/agents.ts";
import { createAiService, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createAuthService } from "../src/auth.ts";
import { createFullExports } from "../src/full-exports.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { hashPassword } from "../src/passwords.ts";
import { createPeopleService } from "../src/people.ts";
import { loadRestore, type RestoreInput } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  before0200,
  editArchive,
  exported,
  fixture,
  limits,
  readArchive,
  server,
} from "./restore-fixture.ts";
import { services } from "./sync-harness.ts";

const SMTP_PASSWORD = "synthetic-smtp-password";
const AI_KEY = "synthetic-provider-key";
const NEW_PASSWORD = "Glintmill red pin 2026!";
const shedAi = {
  mode: "local",
  profile_id: "shed",
  secret: "synthetic-shed-token",
} as const;
const smtp = {
  host: "mail.example.test",
  port: 587,
  security: "starttls",
  username: "mill",
  from_name: "Mill",
  from_address: "mill@example.test",
};
const openSmtp = {
  host: "relay.example.test",
  port: 25,
  security: "none",
  from_name: "Open",
  from_address: "open@example.test",
};
const profile = (id: string, base_url: string) => ({
  id,
  label: `Sample ${id}`,
  base_url,
  check_path: "/check",
  request_path: "/ask",
  no_training: true,
});
const config = parseAiConfig(
  {
    providers: [profile("sample", "https://ai.example.test")],
    local_servers: [profile("shed", "http://127.0.0.1:9")],
  },
  { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
);

/** The real app and services on `pool`; no request or email leaves it. */
function hum(pool: Pool, aiAnswers = 200) {
  const auth = createAuthService({ pool });
  const key = Buffer.alloc(32, 5);
  const people = createPeopleService({
    pool,
    auth,
    accountMail: { secretKey: key, publicUrl: "https://hum.example.test" },
  });
  const agents = createAgentsService({ pool });
  const mail = createMailSetup({
    pool,
    secretKey: key,
    sendTest: async () => null,
  });
  const ai = createAiService({
    pool,
    config,
    fetch: async () => new Response(null, { status: aiAnswers }),
  });
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(pool),
      auth,
      people,
      agents,
      mailSetup: mail,
      ai,
      fullExports: createFullExports({ pool }),
    },
  });
  const call = async <T>(
    token: string | null,
    path: string,
    method = "GET",
    body?: unknown,
  ) => {
    const res = await app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token && { authorization: `Bearer ${token}` }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as T };
  };
  const signIn = (email: string, password: string) =>
    auth.signIn({
      email,
      password,
      client: "phone",
      device_id: randomUUID(),
    });
  return { pool, auth, people, agents, mail, ai, call, signIn };
}

/** Everything the package holds that the assertions name. */
interface Source {
  admin: string;
  site: string;
  open: string;
  worker: string;
  invited: string;
  expired: string;
  reset: string;
  guest: string;
  left: string;
  agent: string;
  quiet: string;
  revoked: string;
  /** No live key, and read-only by an Admin's choice. */
  held: string;
  heldAt: Date;
  /** AI on a local server that has a token. */
  shed: string;
  /** AI on, beside a saved key it doesn't use. */
  cloud: string;
  oldKeys: string[];
  links: string[];
}

function ok<T extends object>(
  value: T,
): Exclude<T, { error: unknown } | { ok: false }> {
  assert.ok(!("error" in value), JSON.stringify(value));
  return value as Exclude<T, { error: unknown } | { ok: false }>;
}

async function seed(
  pool: Pool,
  admin: string,
  site: string,
  worker: string,
): Promise<Source> {
  const { people, agents, mail, ai } = hum(pool);
  const yard = (code: string) =>
    withActor(pool, admin, async (tx) => {
      const { rows } = await tx.client.query(
        "SELECT organisation_id FROM site WHERE id=$1",
        [site],
      );
      const made = await createRecord(tx, "site", {
        organisation_id: rows[0].organisation_id,
        code,
        name: `Yard ${code}`,
        time_zone: "Europe/Berlin",
        currency: "EUR",
      });
      return made.id;
    });
  const open = await yard("OPEN");
  const shed = await yard("SHED");
  const cloud = await yard("CLOUD");
  const add = async (name: string) =>
    ok(
      await people.add(admin, {
        name,
        email: `${name.toLowerCase()}@example.test`,
        company_role: null,
        sites: [{ site_id: site, roles: ["Technician"] }],
      }),
    );
  const invited = await add("Ines");
  const expired = await add("Exa");
  const left = await add("Lena");
  ok(await people.endAccess(admin, left.person.id));
  const reset = await add("Rex");
  assert.ok(
    (await people.useLink(reset.link.token, NEW_PASSWORD, "phone", "one")).ok,
  );
  const resetLink = ok(await people.issueLink(admin, reset.person.id));
  assert.equal(resetLink.link.kind, "reset");
  const guest = ok(
    await people.inviteGuest(admin, site, {
      name: "Gus",
      email: "gus@example.test",
      ends_on: "2099-01-01",
    }),
  );
  await withActor(pool, admin, async (tx) => {
    const { rows } = await tx.client.query(
      "SELECT id FROM login WHERE person_id=$1",
      [expired.person.id],
    );
    await updateRecord(tx, "login", rows[0].id, {
      link_expires_at: new Date("2025-01-01"),
    });
  });
  const connect = async (name: string) =>
    ok(
      await agents.add(admin, {
        name,
        acts_for_id: null,
        company_role: null,
        sites: [{ site_id: site, roles: ["Admin"] }],
      }),
    );
  const agent = await connect("Gauge");
  const quiet = await connect("Watcher");
  ok(await agents.setReadOnly(admin, quiet.agent.id, { on: true }));
  const revoked = await connect("Retired");
  ok(await agents.revokeKey(admin, revoked.agent.id, revoked.key.id));
  const held = await connect("Held");
  ok(await agents.setReadOnly(admin, held.agent.id, { on: true }));
  ok(await agents.revokeKey(admin, held.agent.id, held.key.id));
  const { rows: heldRows } = await pool.query<{ read_only_at: Date }>(
    "SELECT read_only_at FROM agent WHERE id=$1",
    [held.agent.id],
  );
  assert.ok(heldRows[0]);
  ok(
    await mail.save(admin, site, {
      ...smtp,
      password: SMTP_PASSWORD,
    }),
  );
  ok(await mail.save(admin, open, openSmtp));
  ok(
    await ai.setProvider(admin, site, true, {
      version: 0,
      mode: "own_key",
      profile_id: "sample",
      secret: AI_KEY,
    }),
  );
  ok(
    await ai.setProvider(admin, open, true, {
      version: 0,
      mode: "local",
      profile_id: "shed",
    }),
  );
  ok(await ai.setProvider(admin, shed, true, { version: 0, ...shedAi }));
  ok(
    await ai.setProvider(admin, cloud, true, {
      version: 0,
      mode: "own_key",
      profile_id: "sample",
      secret: AI_KEY,
    }),
  );
  // Only a cloud install can choose this, with the key still saved.
  await withActor(pool, admin, async (tx) => {
    const { rows } = await tx.client.query(
      "SELECT id FROM site_ai_setting WHERE site_id=$1",
      [cloud],
    );
    await updateRecord(tx, "site_ai_setting", rows[0].id, { mode: "on" });
  });
  return {
    admin,
    site,
    open,
    worker,
    invited: invited.person.id,
    expired: expired.person.id,
    reset: reset.person.id,
    guest: guest.guest.id,
    left: left.person.id,
    agent: agent.agent.id,
    quiet: quiet.agent.id,
    revoked: revoked.agent.id,
    held: held.agent.id,
    heldAt: heldRows[0].read_only_at,
    shed,
    cloud,
    oldKeys: [agent.key.key, quiet.key.key, revoked.key.key],
    links: [invited.link.token, expired.link.token, resetLink.link.token],
  };
}

const REMAINING = {
  agents: 2,
  invitations: 3,
  mail: 1,
  passwords: 2,
  ai: 2,
  webhooks: 0,
  automations: 0,
};

describe("after a restore (#1487)", () => {
  let dir: string;
  let source: string;
  let from: Source;
  let admin: RestoreInput["admin"];
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-after-"));
    source = join(dir, "export.zip");
    const personId = await fixture(source, async (pool, by, site, local) => {
      from = await seed(pool, by, site, local);
    });
    admin = { personId, passwordHash: await hashPassword(NEW_PASSWORD) };
  });
  after(() => rm(dir, { recursive: true, force: true }));

  /** Loads a package into a clean install and signs its Admin in. */
  async function restored(t: TestContext, path = source, aiAnswers = 200) {
    const h = await restoreDatabase();
    const client = await h.owner.connect();
    t.after(async () => {
      client.release();
      await h.close();
    });
    const check = await checkRestore(path, server, limits);
    assert.ok(check.ok, JSON.stringify(check));
    const restoreId = randomUUID();
    const result = await loadRestore({ client, check, admin, restoreId });
    assert.ok(result.ok, JSON.stringify(result));
    const on = hum(h.app, aiAnswers);
    const signedIn = await on.signIn("ada@example.test", NEW_PASSWORD);
    assert.ok(signedIn.ok);
    const { token } = signedIn;
    const list = async () => {
      const res = await on.call<{ restored: RestoredList | null }>(
        token,
        "/api/full-exports/restored",
      );
      assert.equal(res.status, 200);
      return res.body.restored;
    };
    const off = async (site = from.site) => {
      const res = await on.call<{ off: OffSinceRestore | null }>(
        token,
        `/api/sites/${site}/off-since-restore`,
      );
      assert.equal(res.status, 200);
      assert.ok(res.body.off);
      return res.body.off;
    };
    return { ...on, h, client, check, restoreId, result, token, list, off };
  }

  /** The same package as a Hum before 0200 made it. */
  const older = async () =>
    editArchive(await readArchive(source), dir, (m, files) => {
      m.hum.migrations = m.hum.migrations.filter((n) => n < "0200");
      before0200(m, files);
    });

  for (const version of ["this Hum", "a Hum before 0200"])
    it(`lists what a package from ${version} left switched off`, async (t) => {
      const path = version === "this Hum" ? source : await older();
      const r = await restored(t, path);
      assert.equal(
        r.check.manifest.hum.migrations.includes("0200_after_restore.sql"),
        version === "this Hum",
      );
      const list = await r.list();
      assert.ok(list);
      const { finished_at, ...rest } = list;
      assert.ok(Date.parse(finished_at) <= Date.now());
      assert.deepEqual(rest, {
        id: r.restoreId,
        organisation: "Example Foods Ltd",
        made_at: new Date(r.check.manifest.made_at).toISOString(),
        records: r.result.ok && r.result.records,
        files: r.result.ok && r.result.files,
        remaining: REMAINING,
      });
      const off = await r.off();
      assert.deepEqual(off, {
        since: finished_at,
        agents: [from.agent, from.quiet].sort(),
        invitations: [from.invited, from.expired, from.guest].sort(),
        passwords: [from.worker, from.reset].sort(),
        mail: smtp,
        ai: {
          mode: "own_key",
          provider: { id: "sample", label: "Sample sample" },
        },
      });
      const open = await r.off(from.open);
      assert.equal(open.mail, null);
      assert.equal(open.ai, null);
      assert.deepEqual(open.passwords, []);
      const audit = await r.pool.query(
        "SELECT action FROM audit_entry WHERE id > (SELECT restored_audit_id FROM restore_completion) AND table_name <> 'auth_session'",
      );
      assert.deepEqual(audit.rows, [{ action: "restore" }]);
      const everything = JSON.stringify([
        list,
        off,
        (await r.pool.query("SELECT * FROM restore_off")).rows,
      ]);
      for (const secret of [
        SMTP_PASSWORD,
        AI_KEY,
        ...from.oldKeys,
        ...from.links,
      ])
        assert.ok(!everything.includes(secret));
    });

  it("leaves mail and AI that never had a password or key switched on, and falls back to no other site", async (t) => {
    const r = await restored(t);
    const mail = async (site: string) =>
      ok(await r.mail.read(from.admin, site));
    assert.deepEqual(await mail(from.open), {
      ...(await mail(from.open)),
      status: "on",
      settings: { ...openSmtp, username: null },
      password_saved: false,
    });
    assert.equal((await mail(from.site)).status, "off");
    const ai = async (site: string) => ok(await r.ai.view(from.admin, site));
    assert.equal((await ai(from.open)).mode, "local");
    assert.equal((await ai(from.site)).mode, "off");
    const link = ok(
      await r.people.issueLink(from.admin, from.worker, from.site),
    );
    assert.equal(link.emailing, null);
    assert.equal((await r.pool.query("SELECT FROM mail_queue")).rowCount, 0);
  });

  it("turns mail back on only with a password, one site at a time", async (t) => {
    const r = await restored(t);
    const path = `/api/sites/${from.site}/mail-service`;
    const refused = await r.call(r.token, path, "PUT", smtp);
    assert.equal(refused.status, 400);
    assert.equal((await r.list())?.remaining.mail, 1);
    const saved = await r.call(r.token, path, "PUT", {
      ...smtp,
      password: SMTP_PASSWORD,
    });
    assert.equal(saved.status, 200);
    assert.deepEqual((await r.list())?.remaining, { ...REMAINING, mail: 0 });
    assert.equal((await r.off()).mail, null);
    // Turned off by hand later, it isn't off because of the restore.
    ok(await r.mail.turnOff(from.admin, from.site));
    assert.equal((await r.list())?.remaining.mail, 0);
  });

  it("settles AI only when the key passes its check", async (t) => {
    const path = `/api/sites/${from.site}/ai`;
    const request = {
      mode: "own_key",
      profile_id: "sample",
      secret: AI_KEY,
    } as const;
    const down = await restored(t, source, 500);
    const { version } = (await down.call<{ version: number }>(down.token, path))
      .body;
    assert.deepEqual(
      await down.ai.setProvider(from.admin, from.site, true, {
        ...request,
        version,
      }),
      { error: "check_failed", provider: "Sample sample" },
    );
    ok(await down.ai.setFeature(from.admin, from.site, "ask_hum", false));
    assert.equal((await down.list())?.remaining.ai, 2);
    const up = hum(down.pool);
    const now = ok(await up.ai.view(from.admin, from.site));
    ok(
      await up.ai.setProvider(from.admin, from.site, true, {
        ...request,
        version: now.version,
      }),
    );
    assert.equal((await down.list())?.remaining.ai, 1);
  });

  it("switches off AI on a local server that had a token, until it is saved again", async (t) => {
    const r = await restored(t);
    const off = ok(await r.ai.view(from.admin, from.shed));
    assert.equal(off.mode, "off");
    assert.deepEqual((await r.off(from.shed)).ai, {
      mode: "local",
      provider: { id: "shed", label: "Sample shed" },
    });
    ok(
      await r.ai.setProvider(from.admin, from.shed, true, {
        ...shedAi,
        version: off.version,
      }),
    );
    assert.equal(ok(await r.ai.view(from.admin, from.shed)).mode, "local");
    assert.equal((await r.off(from.shed)).ai, null);
    assert.equal((await r.list())?.remaining.ai, 1);
  });

  it("leaves AI on that didn't use the key the site also had", async (t) => {
    const r = await restored(t);
    const { rows } = await r.pool.query(
      `SELECT mode, resume_mode, slot_mode, profile_id, profile_label, secret, secret_replaced_at
       FROM site_ai_setting WHERE site_id=$1`,
      [from.cloud],
    );
    assert.deepEqual(rows, [
      {
        mode: "on",
        resume_mode: null,
        slot_mode: null,
        profile_id: null,
        profile_label: null,
        secret: null,
        secret_replaced_at: null,
      },
    ]);
    assert.equal((await r.off(from.cloud)).ai, null);
  });

  it("switches an agent on with a new key, as read-only as it was, and never revives an old one", async (t) => {
    const r = await restored(t);
    for (const key of from.oldKeys)
      assert.equal(await r.agents.authenticate(key), null);
    const issue = (id: string) =>
      r.call<{
        agent: { read_only: object | null };
        key: { key: string };
      }>(r.token, `/api/agents/${id}/keys`, "POST");
    // A failure while the key is saved leaves the agent off and listed.
    await r.client.query(`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'refused'; END $$;
      CREATE TRIGGER refuse AFTER INSERT ON agent_key FOR EACH ROW EXECUTE FUNCTION refuse()`);
    await assert.rejects(r.agents.issueKey(from.admin, from.agent), /refused/);
    assert.equal((await r.list())?.remaining.agents, 2);
    assert.ok(
      ok(await r.agents.detail(from.admin, from.agent)).read_only !== null,
    );
    await r.client.query("DROP TRIGGER refuse ON agent_key");

    const agent = await issue(from.agent);
    assert.equal(agent.body.agent.read_only, null);
    assert.equal((await r.list())?.remaining.agents, 1);
    const quiet = await issue(from.quiet);
    assert.ok(quiet.body.agent.read_only);
    assert.equal((await r.list())?.remaining.agents, 0);
    assert.ok(await r.agents.authenticate(agent.body.key.key));
    for (const key of from.oldKeys)
      assert.equal(await r.agents.authenticate(key), null);
    // Its new key revoked, an agent is off by hand, not by the restore.
    const keys = ok(await r.agents.detail(from.admin, from.agent)).keys;
    ok(await r.agents.revokeKey(from.admin, from.agent, keys[0]?.id ?? ""));
    assert.equal((await r.list())?.remaining.agents, 0);
  });

  it("leaves an agent with no live key as it was, so its new key works as it did", async (t) => {
    const r = await restored(t);
    const states = async () =>
      (
        await r.pool.query(
          "SELECT id, read_only_at, read_only_by FROM agent WHERE id=ANY($1) ORDER BY read_only_at",
          [[from.revoked, from.held]],
        )
      ).rows;
    assert.deepEqual(await states(), [
      { id: from.held, read_only_at: from.heldAt, read_only_by: from.admin },
      { id: from.revoked, read_only_at: null, read_only_by: null },
    ]);
    const issue = async (id: string) =>
      ok(await r.agents.issueKey(from.admin, id)).agent.read_only;
    assert.equal(await issue(from.revoked), null);
    assert.ok(await issue(from.held));
    assert.equal((await r.list())?.remaining.agents, 2);
  });

  it("keeps an agent's read-only off through a second restore when an Admin turned it off before its new key", async (t) => {
    const first = await restored(t);
    ok(await first.agents.setReadOnly(from.admin, from.agent, { on: false }));
    const path = join(dir, "turned-off.zip");
    await exported(first.pool, from.admin, path);
    const second = await restored(t, path);
    assert.ok((await second.off()).agents.includes(from.agent));
    const issued = ok(await second.agents.issueKey(from.admin, from.agent));
    assert.equal(issued.agent.read_only, null);
    assert.ok(!(await second.off()).agents.includes(from.agent));
  });

  it("keeps read-only that an Admin chose after the restore", async (t) => {
    const r = await restored(t);
    ok(await r.agents.setReadOnly(from.admin, from.agent, { on: false }));
    ok(await r.agents.setReadOnly(from.admin, from.agent, { on: true }));
    const issued = ok(await r.agents.issueKey(from.admin, from.agent));
    assert.ok(issued.agent.read_only);
  });

  it("makes an invitation again and counts passwords as people set them", async (t) => {
    const r = await restored(t);
    for (const token of from.links)
      assert.equal((await r.people.linkInfo(token)).state, "used_or_unknown");
    const invite = ok(await r.people.issueLink(from.admin, from.invited));
    assert.equal(invite.link.kind, "invite");
    assert.equal((await r.list())?.remaining.invitations, 2);
    const again = ok(await r.people.issueLink(from.admin, from.invited));
    assert.equal(again.link.kind, "invite");
    const reset = ok(await r.people.issueLink(from.admin, from.reset));
    assert.equal(reset.link.kind, "reset");
    assert.equal((await r.list())?.remaining.passwords, 2);
    assert.ok(!(await r.signIn("rex@example.test", NEW_PASSWORD)).ok);
    const used = "Winter grain mill 43!";
    assert.ok(
      (await r.people.useLink(reset.link.token, used, "phone", "one")).ok,
    );
    assert.ok((await r.signIn("rex@example.test", used)).ok);
    assert.equal((await r.list())?.remaining.passwords, 1);
    // Ended access needs nothing; given back later, it is a plain reset link.
    ok(await r.people.endAccess(from.admin, from.reset));
    ok(await r.people.restore(from.admin, from.reset));
    assert.equal((await r.list())?.remaining.passwords, 1);
    ok(await r.people.endAccess(from.admin, from.expired));
    assert.equal((await r.list())?.remaining.invitations, 1);
    const back = ok(await r.people.restore(from.admin, from.expired));
    assert.equal(back.link.kind, "reset");
    assert.equal((await r.list())?.remaining.invitations, 1);
  });

  it("tells only a signed-in company Admin, and a site's Admin about that site", async (t) => {
    const r = await restored(t);
    const paths = [
      "/api/full-exports/restored",
      `/api/sites/${from.site}/off-since-restore`,
    ];
    const issued = ok(await r.agents.issueKey(from.admin, from.quiet));
    for (const path of paths) {
      assert.equal((await r.call(null, path)).status, 401);
      assert.equal((await r.call(issued.key.key, path)).status, 403);
    }
    const token = async (id: string) => {
      const link = ok(await r.people.issueLink(from.admin, id));
      const used = await r.people.useLink(
        link.link.token,
        NEW_PASSWORD,
        "phone",
        randomUUID(),
      );
      assert.ok(used.ok);
      return used.token;
    };
    const statuses = async (who: string) =>
      Promise.all(
        [...paths, `/api/sites/${from.open}/off-since-restore`].map(
          async (path) => (await r.call(who, path)).status,
        ),
      );
    // The fixture makes this person Admin at the one site.
    assert.deepEqual(await statuses(await token(from.worker)), [404, 200, 404]);
    assert.deepEqual(await statuses(await token(from.reset)), [404, 403, 404]);
    assert.deepEqual(await statuses(await token(from.guest)), [404, 404, 404]);
    const close = (who: string | null, id: unknown) =>
      r.call(who, "/api/full-exports/restored/close", "POST", { id });
    assert.equal(
      (await close(await token(from.worker), r.restoreId)).status,
      404,
    );
    assert.equal((await close(issued.key.key, r.restoreId)).status, 403);
    // Losing the company role takes the list away at once.
    await withActor(r.pool, from.admin, (tx) =>
      updateRecord(tx, "person", from.admin, { company_role: null }),
    );
    assert.equal((await r.call(r.token, paths[0] ?? "")).status, 404);
    assert.equal((await close(r.token, r.restoreId)).status, 404);
  });

  it("closes the list for good and leaves everything off", async (t) => {
    const r = await restored(t);
    const close = (id: unknown) =>
      r.call(r.token, "/api/full-exports/restored/close", "POST", { id });
    assert.equal((await close(randomUUID())).status, 404);
    assert.equal((await close("x")).status, 400);
    assert.ok(await r.list());
    for (let n = 0; n < 2; n++)
      assert.deepEqual(await close(r.restoreId), {
        status: 200,
        body: { ok: true },
      });
    assert.equal(await r.list(), null);
    assert.ok((await r.off()).mail);
    // The app's login can settle a row but can't add, change or reopen one.
    await assert.rejects(
      r.pool.query(
        "INSERT INTO restore_off(kind,record_id) VALUES('agent',$1)",
        [randomUUID()],
      ),
      { code: "42501" },
    );
    await assert.rejects(
      r.pool.query("UPDATE restore_off SET kept='{}' WHERE kind='mail'"),
      { code: "42501" },
    );
  });

  it("is the usual page once nothing is left, and before any restore", async (t) => {
    const r = await restored(t);
    await r.pool.query("UPDATE restore_off SET settled_at=now()");
    assert.equal(await r.list(), null);
    await r.client.query("DELETE FROM restore_completion");
    assert.equal(await r.list(), null);
    assert.deepEqual(
      (await r.call(r.token, `/api/sites/${from.site}/off-since-restore`)).body,
      { off: null },
    );
  });

  it("carries what is still off through a second restore", async (t) => {
    const first = await restored(t);
    ok(await first.people.issueLink(from.admin, from.guest));
    ok(await first.agents.issueKey(from.admin, from.quiet));
    ok(
      await first.mail.save(from.admin, from.site, {
        ...smtp,
        host: "moved.example.test",
        password: SMTP_PASSWORD,
      }),
    );
    const path = join(dir, "second.zip");
    await exported(first.pool, from.admin, path);
    const second = await restored(t, path);
    assert.deepEqual((await second.list())?.remaining, REMAINING);
    const off = await second.off();
    assert.deepEqual(off.mail, { ...smtp, host: "moved.example.test" });
    assert.deepEqual(off.ai, (await first.off()).ai);
    assert.equal(off.since, (await second.list())?.finished_at);
    const invite = ok(await second.people.issueLink(from.admin, from.invited));
    assert.equal(invite.link.kind, "invite");
    const agent = ok(await second.agents.issueKey(from.admin, from.agent));
    assert.equal(agent.agent.read_only, null);
    const quiet = ok(await second.agents.issueKey(from.admin, from.quiet));
    assert.ok(quiet.agent.read_only);
  });

  it("writes no marker when the restore fails at the end", async (t) => {
    const h = await restoreDatabase();
    const client = await h.owner.connect();
    t.after(async () => {
      client.release();
      await h.close();
    });
    const check = await checkRestore(source, server, limits);
    assert.ok(check.ok);
    const result = await loadRestore({
      client,
      check,
      admin,
      restoreId: randomUUID(),
      async beforeCommit(c) {
        assert.ok((await c.query("SELECT FROM restore_off")).rowCount);
        await c.query("INSERT INTO restore_off(kind) VALUES('agent')");
      },
    });
    assert.deepEqual(result, { ok: false, failure: { kind: "invalid_data" } });
    for (const table of ["restore_off", "restore_completion"])
      assert.equal((await h.app.query(`SELECT FROM ${table}`)).rowCount, 0);
  });
});
