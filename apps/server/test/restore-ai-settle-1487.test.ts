import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, type TestContext, test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type AiProviderRequest,
  type AiSetupMode,
  siteToggleRequest,
} from "@hum/session";
import type { Pool } from "pg";
import { createAiService, parseAiConfig } from "../src/ai.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { offAtSite, restoredList } from "../src/restored-list.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, fixture, limits, server } from "./restore-fixture.ts";

const OLD = "synthetic-old-secret-Zq7K";
const NEW = "synthetic-new-secret-Vw3J";
const REPLACED = new Date("2025-01-01");
const profile = (id: string, base_url: string) => ({
  id,
  label: `Sample ${id}`,
  base_url,
  check_path: "/check",
  request_path: "/ask",
  no_training: true,
});
const HUM_AI_SECRET_KEY = Buffer.alloc(32, 7).toString("base64");
const own = {
  providers: [profile("maker", "https://maker.example.test")],
  agents: [profile("helper", "https://helper.example.test")],
};
const configs = {
  cloud: parseAiConfig(
    {
      ...own,
      install: "cloud",
      managed: profile("hum", "https://managed.example.test"),
    },
    { HUM_AI_SECRET_KEY, HUM_AI_MANAGED_KEY: "invented-managed" },
  ),
  self_host: parseAiConfig(
    {
      ...own,
      install: "self_host",
      local_servers: [profile("shed", "http://127.0.0.1:9")],
    },
    { HUM_AI_SECRET_KEY },
  ),
};
type Install = keyof typeof configs;
const PROFILE = { own_key: "maker", own_agent: "helper", local: "shed" };

/** Each site: its mode, saved slot, what On goes back to, and a key or token. */
const SITES = {
  key: ["own_key", "own_key", null, true],
  otherKey: ["own_key", "own_key", "on", true],
  agent: ["own_agent", "own_agent", null, true],
  humKey: ["on", "own_key", null, true],
  humAgent: ["on", "own_agent", null, true],
  humKeyResume: ["on", "own_key", "own_key", true],
  humAgentResume: ["on", "own_agent", "own_agent", true],
  token: ["local", "local", null, true],
  otherToken: ["local", "local", null, true],
  thirdToken: ["local", "local", "on", true],
  open: ["local", "local", null, false],
} as const;
type Name = keyof typeof SITES;
const names = Object.keys(SITES) as Name[];
const ids = {} as Record<Name, string>;
const PENDING: Name[] = [
  "key",
  "otherKey",
  "agent",
  "token",
  "otherToken",
  "thirdToken",
];
const kept = (name: Name) => {
  const mode = SITES[name][1];
  const id = PROFILE[mode];
  return { mode, provider: { id, label: `Sample ${id}` } };
};

let dir: string;
let path: string;
let admin: string;
let passwordHash: string;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "hum-ai-settle-"));
  path = join(dir, "export.zip");
  passwordHash = await hashPassword("Glintmill red pin 2026!");
  admin = await fixture(path, (pool, by) =>
    withActor(pool, by, async (tx) => {
      const { rows } = await tx.client.query("SELECT id FROM organisation");
      for (const [i, name] of names.entries()) {
        const [mode, slot, resume_mode, secret] = SITES[name];
        const site = await createRecord(tx, "site", {
          organisation_id: rows[0].id,
          code: `S${String(i).padStart(2, "0")}`,
          name: `Yard ${name}`,
          time_zone: "UTC",
          currency: "EUR",
        });
        ids[name] = site.id;
        await createRecord(tx, "site_ai_setting", {
          site_id: site.id,
          mode,
          resume_mode,
          slot_mode: slot,
          profile_id: PROFILE[slot],
          profile_label: `Sample ${PROFILE[slot]}`,
          secret: secret ? OLD : null,
          secret_last4: secret ? OLD.slice(-4) : null,
          secret_replaced_at: secret ? REPLACED : null,
        });
      }
    }),
  );
});

async function restored(t: TestContext, install: Install, from = path) {
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  t.after(async () => {
    client.release();
    await h.close();
  });
  const check = await checkRestore(from, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const result = await loadRestore({
    client,
    check,
    restoreId: randomUUID(),
    admin: { personId: admin, passwordHash },
  });
  assert.ok(result.ok, JSON.stringify(result));
  const pool: Pool = h.app;
  const provider = { answers: true };
  const ai = createAiService({
    pool,
    config: configs[install],
    fetch: async () =>
      new Response(null, { status: provider.answers ? 200 : 500 }),
  });
  /** Every answer given, to look for what none may hold. */
  const said: unknown[] = [];
  const say = <T>(value: T) => {
    said.push(value);
    return value;
  };
  const view = async (name: Name) => {
    const seen = say(await ai.view(admin, ids[name]));
    assert.ok("mode" in seen, JSON.stringify(seen));
    return seen;
  };
  const row = async (name: Name) =>
    (
      await pool.query(
        `SELECT mode, resume_mode, slot_mode, profile_id, profile_label, secret, secret_last4, secret_replaced_at
         FROM site_ai_setting WHERE site_id=$1`,
        [ids[name]],
      )
    ).rows[0];
  const pending = async (expected: Name[], why = "") => {
    const list = say(await restoredList(pool));
    assert.deepEqual(
      list?.sites.ai ?? [],
      names.filter((n) => expected.includes(n)).map((n) => ids[n]),
      why,
    );
    assert.equal(list?.remaining.ai ?? 0, expected.length, why);
    for (const name of names) {
      const off = say(await offAtSite(pool, admin, ids[name]));
      assert.ok(off);
      assert.deepEqual(
        off.ai,
        expected.includes(name) ? kept(name) : null,
        `${why} ${name}`,
      );
    }
  };
  const save = async (
    name: Name,
    request: Omit<AiProviderRequest, "version">,
    version?: number,
  ) =>
    say(
      await ai.setProvider(admin, ids[name], true, {
        version: version ?? (await view(name)).version,
        ...request,
      }),
    );
  const setup = (name: Name, secret?: string) => {
    const mode: AiSetupMode = SITES[name][1];
    return save(name, {
      mode,
      profile_id: PROFILE[mode],
      ...(secret && { secret }),
    });
  };
  const feature = async (name: Name, on: boolean) => {
    const set = say(await ai.setFeature(admin, ids[name], "ask_hum", on));
    assert.ok("mode" in set, JSON.stringify(set));
  };
  const audited = async (name: Name) =>
    (
      await pool.query(
        `SELECT a.after_value FROM audit_entry a JOIN site_ai_setting s ON s.id=a.record_id
         WHERE a.table_name='site_ai_setting' AND s.site_id=$1
           AND a.id > (SELECT max(id) FROM audit_entry WHERE action='restore')`,
        [ids[name]],
      )
    ).rowCount;
  /** Nothing the package or a later save held may be readable anywhere. */
  const secretless = async () => {
    const { rows: stored } = await pool.query(
      "SELECT to_jsonb(o) AS r FROM restore_off o UNION ALL SELECT to_jsonb(a) FROM audit_entry a UNION ALL SELECT to_jsonb(e) FROM hum_event e",
    );
    for (const secret of [OLD, OLD.slice(-4), NEW, NEW.slice(-4)])
      assert.ok(!JSON.stringify(stored).includes(secret), secret);
    for (const secret of [OLD, OLD.slice(-4), NEW])
      assert.ok(!JSON.stringify(said).includes(secret), secret);
  };
  return {
    ...h,
    client,
    pool,
    provider,
    view,
    row,
    pending,
    save,
    setup,
    feature,
    audited,
    secretless,
  };
}
const without = (...gone: Name[]) => PENDING.filter((n) => !gone.includes(n));
const NO_SLOT = {
  slot_mode: null,
  profile_id: null,
  profile_label: null,
  secret: null,
  secret_last4: null,
  secret_replaced_at: null,
};

for (const install of ["cloud", "self_host"] as const) {
  test(`${install}: what each kind of AI setting comes back as`, async (t) => {
    const r = await restored(t, install);
    await r.pending(PENDING);
    for (const name of ["key", "otherKey", "agent"] as const) {
      const mode = SITES[name][0];
      assert.deepEqual(await r.row(name), {
        mode: "off",
        resume_mode: mode,
        ...NO_SLOT,
      });
      const view = await r.view(name);
      assert.deepEqual(
        [view.mode, view.resume_mode, view.status, view.saved],
        ["off", mode, { kind: "off" }, null],
      );
      assert.equal(siteToggleRequest(view, true), null, name);
    }
    for (const name of [
      "humKey",
      "humAgent",
      "humKeyResume",
      "humAgentResume",
    ] as const) {
      const resume = SITES[name][2];
      assert.deepEqual(await r.row(name), {
        mode: "on",
        resume_mode: resume,
        ...NO_SLOT,
      });
      const view = await r.view(name);
      const cloud = install === "cloud";
      assert.equal(view.mode, "on");
      assert.equal(view.resume_mode, resume ?? (cloud ? "on" : null));
      assert.equal(view.status.kind, cloud ? "ready" : "unavailable");
      assert.equal(view.saved, null);
      assert.deepEqual(
        siteToggleRequest(view, true),
        cloud && !resume ? { version: view.version, mode: "on" } : null,
        name,
      );
    }
    for (const name of ["token", "open"] as const) {
      assert.deepEqual(await r.row(name), {
        mode: "local",
        resume_mode: null,
        slot_mode: "local",
        profile_id: "shed",
        profile_label: "Sample shed",
        secret: null,
        secret_last4: null,
        secret_replaced_at: name === "token" ? REPLACED : null,
      });
      const view = await r.view(name);
      assert.equal(view.mode, "local");
      assert.equal(
        view.status.kind,
        install === "cloud" ? "unavailable" : "ready",
      );
      assert.deepEqual(view.saved, {
        mode: "local",
        profile: { id: "shed", label: "Sample shed" },
        secret: null,
      });
    }
    await r.secretless();
  });

  test(`${install}: only a provider that passes its check settles its own key or agent`, async (t) => {
    const r = await restored(t, install);
    for (const name of ["key", "agent"] as const) {
      await r.feature(name, false);
      await r.pending(PENDING, "a feature switched");
      r.provider.answers = false;
      assert.deepEqual(await r.setup(name, NEW), {
        error: "check_failed",
        provider: `Sample ${PROFILE[SITES[name][1]]}`,
      });
      r.provider.answers = true;
      const { version } = await r.view(name);
      assert.deepEqual(
        await r.save(
          name,
          {
            mode: SITES[name][1],
            profile_id: PROFILE[SITES[name][1]],
            secret: NEW,
          },
          version - 1,
        ),
        { error: "settings_changed" },
      );
      assert.ok("mode" in (await r.save(name, { mode: "off" })));
      await r.pending(PENDING, "a failed check, a stale version and Off");
    }
    assert.ok("mode" in (await r.setup("key", NEW)));
    await r.pending(without("key"));
    assert.ok("mode" in (await r.setup("agent", NEW)));
    await r.pending(without("key", "agent"));
    await r.secretless();
  });
}

test("cloud: a local site settles when someone chooses Hum's AI", async (t) => {
  const r = await restored(t, "cloud");
  await r.feature("token", false);
  assert.deepEqual(await r.setup("token"), {
    error: "invalid",
    field: "mode",
    problem: "not_available",
  });
  await r.pending(PENDING);
  assert.ok("mode" in (await r.save("token", { mode: "off" })));
  assert.equal(siteToggleRequest(await r.view("token"), true), null);
  await r.pending(PENDING);
  assert.ok("mode" in (await r.save("token", { mode: "on" })));
  await r.pending(without("token"));
});

test("self_host: a local server that had a token settles only once it passes its check", async (t) => {
  const r = await restored(t, "self_host");
  await t.test("not when a feature is switched", async () => {
    await r.feature("token", false);
    await r.pending(PENDING);
  });
  await t.test("not when the check fails or the version is stale", async () => {
    r.provider.answers = false;
    assert.deepEqual(await r.setup("token", NEW), {
      error: "check_failed",
      provider: "Sample shed",
    });
    r.provider.answers = true;
    assert.deepEqual(
      await r.save("token", { mode: "local", profile_id: "shed" }, 0),
      { error: "settings_changed" },
    );
    await r.pending(PENDING);
  });
  await t.test("not when it is switched off, then On does", async () => {
    assert.ok("mode" in (await r.save("token", { mode: "off" })));
    await r.pending(PENDING);
    const view = await r.view("token");
    const on = siteToggleRequest(view, true);
    assert.deepEqual(on, {
      version: view.version,
      mode: "local",
      profile_id: "shed",
    });
    assert.ok("mode" in (await r.save("token", on)));
    await r.pending(without("token"));
    assert.equal((await r.row("token")).secret_replaced_at, null);
  });
  await t.test("saved again without a token", async () => {
    const { version } = await r.view("otherToken");
    const saved = await r.setup("otherToken");
    assert.ok("mode" in saved && saved.version === version + 1);
    await r.pending(without("token", "otherToken"));
    const { secret, secret_replaced_at } = await r.row("otherToken");
    assert.deepEqual([secret, secret_replaced_at], [null, null]);
    assert.equal(await r.audited("otherToken"), 1);
  });
  await t.test("and with a new token", async () => {
    assert.ok("mode" in (await r.setup("thirdToken", NEW)));
    await r.pending(["key", "otherKey", "agent"]);
    assert.ok((await r.row("thirdToken")).secret_replaced_at > REPLACED);
  });
  await t.test("one saved unchanged writes nothing", async () => {
    for (const name of ["otherToken", "open", "thirdToken"] as const) {
      const [{ version }, entries] = [
        await r.view(name),
        await r.audited(name),
      ];
      const again = await r.setup(name);
      assert.ok("mode" in again && again.version === version, name);
      assert.equal(await r.audited(name), entries, name);
    }
    assert.ok((await r.view("thirdToken")).saved?.secret);
  });
  await r.secretless();
});

test("the setting and its marker change together or not at all", async (t) => {
  const r = await restored(t, "self_host");
  await r.client.query(`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'refused'; END $$;
    CREATE TRIGGER refuse BEFORE UPDATE ON restore_off FOR EACH ROW EXECUTE FUNCTION refuse()`);
  for (const name of ["key", "token"] as const) {
    const row = await r.row(name);
    await assert.rejects(r.setup(name, NEW), /refused/);
    assert.deepEqual(await r.row(name), row);
    assert.equal(await r.audited(name), 0);
  }
  await r.pending(PENDING);
});

test("a second restore lists what is still pending, and what has a key again", async (t) => {
  const first = await restored(t, "self_host");
  const markers = async (pool: Pool) =>
    (
      await pool.query(
        "SELECT record_id, kept FROM restore_off WHERE kind='ai' AND settled_at IS NULL ORDER BY 1",
      )
    ).rows;
  const original = await markers(first.pool);
  // Still pending, and off by hand besides.
  assert.ok("mode" in (await first.save("thirdToken", { mode: "off" })));
  await first.feature("token", false);
  assert.ok("mode" in (await first.setup("key", NEW)));
  assert.ok("mode" in (await first.setup("otherToken")));
  await first.pending(without("key", "otherToken"));
  const again = join(dir, "again.zip");
  await exported(first.pool, admin, again);
  const second = await restored(t, "self_host", again);
  await second.pending(without("otherToken"));
  assert.deepEqual(
    await markers(second.pool),
    original.filter((m) => m.record_id !== ids.otherToken),
  );
  assert.deepEqual(await second.row("key"), {
    mode: "off",
    resume_mode: "own_key",
    ...NO_SLOT,
  });
  await second.secretless();
});
