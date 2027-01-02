import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  aiWithheld,
  createAiGateway,
  createAiService,
  parseAiConfig,
  stillUsable,
} from "../src/ai.ts";
import {
  gatedAi,
  MANAGED,
  type Moment,
  setAi,
  whileSwitching,
} from "./late-ai-race.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// An answer that comes back after AI was switched off (#1800), at the gateway
// every AI feature sends through.

const ANSWER = { answer: "Line 3 had the most stops." };

let h: SyncHarness;
let site = "";
let sam = "";
let plants = 0;
let ai: ReturnType<typeof gatedAi>;
const set = (change: Parameters<typeof setAi>[3]) =>
  setAi(h.appPool, h.admin, site, change);

before(async () => {
  h = await startSyncHarness();
  sam = await h.person("Sam Sample");
});
after(() => h?.close());
beforeEach(async () => {
  site = (await h.createSite(`Example Mill ${++plants}`, [sam], ["Admin"])).id;
  ai = gatedAi(h.appPool);
  ai.reply = () => ANSWER;
  await set({ mode: "on" });
});

const ask = () => ai.gateway.send(site, "ask_hum", { question: "Why?" });
const disclosed = async () => {
  const view = await createAiService({
    pool: h.appPool,
    config: MANAGED,
    fetch: async () => new Response(),
  }).view(sam, site);
  return ("import_disclosure" in view && view.import_disclosure) || "";
};
/** As an import asks: Sam sends it, and it needs import matching beside Ask Hum. */
const askAsSam = async (session?: string) =>
  ai.gateway.send(
    site,
    "ask_hum",
    { question: "Why?" },
    undefined,
    sam,
    await disclosed(),
    ["import_matching"],
    session,
  );
const setRoles = (roles: string[]) =>
  withActor(h.pool, h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site, sam],
    );
    await updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles });
  });
/** Until someone waits for a site's AI settings. Each look is a round trip, never a sleep. */
async function queued(scope?: string, done?: () => boolean) {
  for (let looks = 0; looks < 5000; looks += 1) {
    assert.ok(!done?.(), "the send settled before its settings writer");
    const { rowCount } = await h.pool.query(
      `SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
         AND ($1::text IS NULL OR (objsubid = 1 AND mode = 'ShareLock'
           AND ((classid::bigint << 32) | objid::bigint) = hashtextextended($1, 0)))
         AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
      [scope ?? null],
    );
    if (rowCount) return;
  }
  assert.fail("nobody waited for the AI settings");
}
const reasonOf = (answer: Awaited<ReturnType<typeof ask>>) =>
  answer.sent ? "sent" : answer.reason;

describe("AI goes off before the request leaves", () => {
  it("sends nothing when the switch wins the settings lock", async () => {
    for (const [off, reason] of [
      [{ mode: "off" }, "site_off"],
      [{ mode: "on", features: { ask_hum: false } }, "feature_off"],
      [
        { mode: "on", features: { ask_hum: true, import_matching: false } },
        "feature_off",
      ],
    ] as const) {
      await set({
        mode: "on",
        features: { ask_hum: true, import_matching: true },
      });
      const disclosure = await disclosed();
      const admin = await h.appPool.connect();
      let sending: ReturnType<typeof ask>;
      try {
        await admin.query("BEGIN");
        await admin.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`ai_setting:${site}`],
        );
        sending = ai.gateway.send(
          site,
          "ask_hum",
          { question: "Why?" },
          undefined,
          sam,
          disclosure,
          ["import_matching"],
        );
        // The send is in the queue behind the switch before the switch is saved.
        await queued();
        await admin.query("SELECT set_config('hum.actor', $1, true)", [
          h.admin,
        ]);
        await admin.query(
          `UPDATE site_ai_setting SET mode = $2, features = features || $3::jsonb
           WHERE site_id = $1`,
          [
            site,
            off.mode,
            JSON.stringify("features" in off ? off.features : {}),
          ],
        );
        await admin.query("COMMIT");
      } finally {
        admin.release();
      }
      assert.deepEqual(await sending, { sent: false, reason });
    }
    assert.deepEqual(ai.sent, []);
  });
});

describe("AI goes off while the transport is stalled", () => {
  it("keeps the transport alive through unrelated, unchanged and denied settings writes", async () => {
    const technician = await h.person("Lee Sample");
    const restricted = await h.createSite("Example Depot", [sam], ["Admin"]);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: restricted.id,
        person_id: technician,
        roles: ["Technician"],
      }),
    );
    await setAi(h.appPool, h.admin, restricted.id, {
      mode: "on",
      features: { pm_drafts: true },
    });
    let enter: (signal: AbortSignal) => void = () => {};
    const entered = new Promise<AbortSignal>((resolve) => {
      enter = resolve;
    });
    let answer: (response: Response) => void = () => {};
    const headers = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    const admin = createAiService({ pool: h.pool, config: MANAGED });
    const worker = createAiGateway({
      pool: h.appPool,
      config: MANAGED,
      fetch: async (_url, init) => {
        assert.ok(init?.signal);
        enter(init.signal);
        return headers;
      },
    });
    const sending = worker.send(restricted.id, "ask_hum", { question: "Why?" });
    const transport = await entered;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const writes = async () => {
        const unrelated = await admin.setFeature(
          sam,
          restricted.id,
          "pm_drafts",
          false,
        );
        assert.ok("version" in unrelated);
        assert.ok(
          "version" in
            (await admin.setFeature(sam, restricted.id, "ask_hum", true)),
        );
        assert.ok(
          "version" in
            (await admin.setProvider(sam, restricted.id, true, {
              mode: "on",
              version: unrelated.version,
            })),
        );
        assert.ok(
          "error" in
            (await admin.setFeature(
              technician,
              restricted.id,
              "ask_hum",
              false,
            )),
        );
      };
      await Promise.race([
        writes(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error("settings waited for unrelated headers")),
            2000,
          );
        }),
      ]);
      assert.equal(transport.aborted, false);
    } finally {
      clearTimeout(timer);
      answer(Response.json(ANSWER));
      await sending;
    }
    assert.equal(reasonOf(await sending), "sent");
  });

  for (const feature of [null, "ask_hum", "import_matching"] as const) {
    it(`cancels the transport on shutdown of ${feature ?? "the site"} from another pool`, async () => {
      const reason = feature ? "feature_off" : "site_off";
      const matching = feature === "import_matching";
      if (matching) await set({ features: { import_matching: true } });
      const disclosure = matching ? await disclosed() : undefined;
      const transport = new EventEmitter();
      const entered = once(transport, "entered");
      const canceled = once(transport, "canceled");
      const cleanup = new AbortController();
      let calls = 0;
      const fake: typeof fetch = async (_url, init) => {
        calls += 1;
        transport.emit("entered");
        assert.ok(init?.signal);
        init.signal.throwIfAborted();
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener(
            "abort",
            () => {
              transport.emit("canceled");
              reject(init.signal?.reason);
            },
            { once: true },
          );
        });
      };
      const worker = createAiGateway({
        pool: h.appPool,
        config: MANAGED,
        fetch: fake,
      });
      let releaseWriter = () => {};
      const writerGate = new Promise<void>((resolve) => {
        releaseWriter = resolve;
      });
      const writerAtSettings = once(transport, "writer at settings");
      const admin = createAiService({
        pool: new Proxy(h.pool, {
          get(pool, key) {
            if (key !== "connect") {
              const value = Reflect.get(pool, key);
              return typeof value === "function" ? value.bind(pool) : value;
            }
            return async () => {
              const client = await pool.connect();
              return new Proxy(client, {
                get(client, key) {
                  if (key === "query")
                    return async (...args: unknown[]) => {
                      if (
                        args[0] ===
                          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))" &&
                        Array.isArray(args[1]) &&
                        args[1][0] === `ai_setting:${site}`
                      ) {
                        transport.emit("writer at settings");
                        await writerGate;
                      }
                      return Reflect.apply(client.query, client, args);
                    };
                  const value = Reflect.get(client, key);
                  return typeof value === "function"
                    ? value.bind(client)
                    : value;
                },
              });
            };
          },
        }),
        config: MANAGED,
        fetch: async () => new Response(),
      });
      const view = await admin.view(h.admin, site);
      assert.ok("version" in view);
      const send = (gateway: typeof worker) =>
        gateway.send(
          site,
          "ask_hum",
          { question: "Why?" },
          cleanup.signal,
          matching ? sam : undefined,
          disclosure,
          matching ? ["import_matching"] : [],
        );
      let finished = false;
      const sending = send(worker).finally(() => {
        finished = true;
      });
      await entered;
      const saving =
        feature === null
          ? admin.setProvider(h.admin, site, true, {
              mode: "off",
              version: view.version,
            })
          : admin.setFeature(h.admin, site, feature, false);
      let timer: ReturnType<typeof setTimeout> | undefined;
      let concurrent: ReturnType<typeof worker.send> | undefined;
      let completed = false;
      try {
        const shutdown = async () => {
          await queued();
          await Promise.all([canceled, writerAtSettings]);
          await queued(`ai_transport:${site}:${feature ?? ""}`, () => finished);
          const other = createAiGateway({
            pool: h.pool,
            config: MANAGED,
            fetch: fake,
          });
          concurrent = send(other);
          releaseWriter();
          const saved = await saving;
          assert.ok("version" in saved);
          assert.equal(reasonOf(await sending), reason);
          assert.equal(reasonOf(await concurrent), reason);
        };
        await Promise.race([
          shutdown(),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () =>
                reject(new Error("shutdown waited for the stalled transport")),
              2000,
            );
          }),
        ]);
        assert.equal(calls, 1);
        completed = true;
      } finally {
        clearTimeout(timer);
        releaseWriter();
        if (!completed) cleanup.abort();
        await Promise.allSettled([sending, saving, concurrent]);
      }
    });
  }
});

describe("AI goes off after the headers", () => {
  const after = (step: () => Promise<unknown>) => ai.at("afterHeaders", step);

  it("gives the reason instead of the body, and nothing of it is logged", async (t) => {
    const logs = (["log", "error", "warn", "info"] as const).map((level) =>
      t.mock.method(console, level, () => {}),
    );
    after(() => set({ mode: "off" }));
    assert.deepEqual(await ask(), { sent: false, reason: "site_off" });
    await set({ mode: "on" });
    after(() => set({ features: { ask_hum: false } }));
    assert.deepEqual(await ask(), { sent: false, reason: "feature_off" });
    assert.equal(ai.sent.length, 2, "both had left");
    assert.deepEqual(
      logs.flatMap(({ mock }) => mock.calls),
      [],
    );
  });

  it("holds every feature the request rests on", async () => {
    await set({ features: { import_matching: true } });
    after(() => set({ features: { import_matching: false } }));
    assert.equal(reasonOf(await askAsSam()), "feature_off");
  });

  it("stays withheld when AI is switched back on, and a fresh request works", async () => {
    for (const [off, on] of [
      [{ mode: "off" }, { mode: "on" }],
      [{ features: { ask_hum: false } }, { features: { ask_hum: true } }],
    ] as const) {
      after(async () => {
        await set(off);
        await set(on);
      });
      assert.deepEqual(await ask(), { sent: false, reason: "withheld" });
      assert.equal(reasonOf(await ask()), "sent");
    }
  });

  it("is given when an unrelated feature changes", async () => {
    for (const on of [false, true]) {
      after(() => set({ features: { pm_drafts: on } }));
      assert.equal(reasonOf(await ask()), "sent");
    }
  });

  it("is withheld when the site points at another destination", async () => {
    const server = (id: string) => ({
      id,
      label: id,
      base_url: "http://127.0.0.1:9",
      check_path: "/check",
      request_path: "/run",
      no_training: true,
    });
    const LOCAL = parseAiConfig(
      { local_servers: [server("line-model"), server("plant-model")] },
      { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
    );
    const local = gatedAi(h.appPool, LOCAL);
    const pointAt = (id: string) =>
      withActor(h.appPool, h.admin, async (tx) => {
        const { rows } = await tx.client.query<{ id: string }>(
          "SELECT id FROM site_ai_setting WHERE site_id = $1",
          [site],
        );
        await updateRecord(tx, "site_ai_setting", rows[0]?.id ?? "", {
          mode: "local",
          slot_mode: "local",
          profile_id: id,
          profile_label: id,
        });
      });
    const asked = () =>
      local.gateway.send(site, "ask_hum", { question: "Why?" });
    await pointAt("line-model");
    assert.equal(reasonOf(await asked()), "sent");
    local.at("afterHeaders", () => pointAt("plant-model"));
    assert.equal(reasonOf(await asked()), "withheld");
    assert.equal(reasonOf(await asked()), "sent");

    // Sam was shown the one that answered, so a move alone leaves it (#1486).
    await set({ features: { import_matching: true } });
    const service = createAiService({
      pool: h.appPool,
      config: LOCAL,
      fetch: async () => new Response(),
    });
    const shown = async () => {
      const view = await service.view(sam, site);
      const disclosure = "import_disclosure" in view && view.import_disclosure;
      assert.ok(disclosure);
      return local.gateway.send(
        site,
        "ask_hum",
        { question: "Why?" },
        undefined,
        sam,
        disclosure,
        ["import_matching"],
      );
    };
    local.at("afterHeaders", () => pointAt("line-model"));
    assert.equal(reasonOf(await shown()), "sent");
    local.at("afterHeaders", async () => {
      await set({ mode: "off" });
      await pointAt("plant-model");
    });
    assert.equal(reasonOf(await shown()), "withheld", "off in between");
  });

  it("is withheld from a sender who lost the role, or whose session ended", async () => {
    await set({ features: { import_matching: true } });
    assert.equal(reasonOf(await askAsSam()), "sent");
    after(() => setRoles(["Technician"]));
    assert.equal(reasonOf(await askAsSam()), "not_allowed");
    await setRoles(["Admin"]);

    await h.signIn(sam);
    const session = (
      await h.pool.query<{ id: string }>(
        "SELECT id FROM auth_session WHERE person_id = $1 AND deleted_at IS NULL LIMIT 1",
        [sam],
      )
    ).rows[0]?.id;
    assert.ok(session);
    assert.equal(reasonOf(await askAsSam(session)), "sent");
    after(() =>
      withActor(h.pool, sam, (tx) =>
        tx.client.query(
          "UPDATE auth_session SET deleted_at = now(), ended_reason = 'signed_out' WHERE id = $1",
          [session],
        ),
      ),
    );
    assert.equal(reasonOf(await askAsSam(session)), "not_allowed");
  });
});

describe("a provider that takes the request and sends no headers", () => {
  /** A real provider over HTTP, with Node's own fetch. It answers when told. */
  async function slowProvider() {
    const got: string[] = [];
    const waiting: ServerResponse[] = [];
    const server = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      got.push(body);
      waiting.push(res);
      server.emit("taken");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const id = "slow-model";
    let commit: (() => Promise<void>) | undefined;
    /** Hum's own pool, with a step before the next COMMIT. */
    const pool = new Proxy(h.appPool, {
      get(of, key) {
        if (key !== "connect") return Reflect.get(of, key);
        return async () => {
          const client = await of.connect();
          return new Proxy(client, {
            get(held, name) {
              const value = Reflect.get(held, name);
              if (name === "query")
                return async (...sql: unknown[]) => {
                  const step = commit;
                  if (sql[0] === "COMMIT" && step) {
                    commit = undefined;
                    await step();
                  }
                  return value.apply(held, sql);
                };
              return typeof value === "function" ? value.bind(held) : value;
            },
          });
        };
      },
    });
    const gateway = createAiGateway({
      pool,
      // Says that it failed, and leaves the failure to Hum.
      fetch: async (...request) => {
        try {
          return await fetch(...request);
        } catch (err) {
          server.emit("failed");
          throw err;
        }
      },
      config: parseAiConfig(
        {
          local_servers: [
            {
              id,
              label: id,
              base_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
              check_path: "/check",
              request_path: "/run",
              no_training: true,
            },
          ],
        },
        { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
      ),
    });
    await withActor(h.appPool, h.admin, async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_ai_setting WHERE site_id = $1",
        [site],
      );
      await updateRecord(tx, "site_ai_setting", rows[0]?.id ?? "", {
        mode: "local",
        slot_mode: "local",
        profile_id: id,
        profile_label: id,
      });
    });
    return {
      got,
      // Larger than what a network takes at once, as a recording is.
      ask: (
        on: { signal?: AbortSignal; commit?: () => Promise<void> } = {},
      ) => {
        commit = on.commit;
        return gateway.send(
          site,
          "ask_hum",
          { question: "Why? ".repeat(3000) },
          on.signal,
        );
      },
      taken: () => once(server, "taken"),
      failed: () => once(server, "failed"),
      hangUp: () => server.closeAllConnections(),
      answer: () => {
        for (const res of waiting.splice(0)) res.end(JSON.stringify(ANSWER));
      },
      close: () => {
        server.closeAllConnections();
        server.close();
      },
    };
  }

  it("doesn't keep a switch-off waiting, and its answer is withheld", async () => {
    const provider = await slowProvider();
    try {
      for (const [off, on, reason] of [
        [{ mode: "off" }, { mode: "local" }, "site_off"],
        [
          { features: { ask_hum: false } },
          { features: { ask_hum: true } },
          "feature_off",
        ],
      ] as const) {
        const taken = provider.taken();
        const asked = provider.ask();
        await taken;
        // The provider answers only after the switch is saved.
        await set(off);
        provider.answer();
        assert.deepEqual(await asked, { sent: false, reason });
        await set(on);
      }
      const taken = provider.taken();
      const asked = provider.ask();
      await taken;
      await set({ mode: "off" });
      await set({ mode: "local" });
      provider.answer();
      assert.equal(reasonOf(await asked), "withheld", "on again meanwhile");

      const again = provider.taken();
      const fresh = provider.ask();
      await again;
      provider.answer();
      assert.equal(reasonOf(await fresh), "sent");
      assert.equal(provider.got.length, 4);
    } finally {
      provider.close();
    }
  });

  const UNREACHABLE = { sent: false, reason: "unreachable" };
  const saysOff = async () => {
    await set({ mode: "off" });
    await set({ mode: "local" });
  };

  it("says it can't be reached when it hangs up after the request, and keeps nothing waiting", async () => {
    const provider = await slowProvider();
    try {
      const taken = provider.taken();
      const asked = provider.ask();
      await taken;
      // Saved at once, so the send holds nothing while it waits.
      await saysOff();
      provider.hangUp();
      assert.deepEqual(await asked, UNREACHABLE);
      await saysOff();
      assert.equal(provider.got.length, 1);
    } finally {
      provider.close();
    }
  });

  it("says so too when it hangs up while the send lets the settings go", async () => {
    const provider = await slowProvider();
    try {
      const taken = provider.taken();
      const failed = provider.failed();
      const asked = provider.ask({
        commit: async () => {
          await taken;
          provider.hangUp();
          await failed;
          // Time for a failure nobody handles to end the test.
          await h.pool.query("SELECT 1");
        },
      });
      assert.deepEqual(await asked, UNREACHABLE);
      await saysOff();
      assert.equal(provider.got.length, 1);
    } finally {
      provider.close();
    }
  });

  it("stops when the person who asked goes away", async () => {
    const provider = await slowProvider();
    try {
      const gone = new AbortController();
      const taken = provider.taken();
      const asked = provider.ask({ signal: gone.signal });
      await taken;
      gone.abort();
      assert.deepEqual(await asked, UNREACHABLE);
      await saysOff();
    } finally {
      provider.close();
    }
  });

  it("gives its request up when the database fails as the settings are let go", async () => {
    const provider = await slowProvider();
    try {
      const taken = provider.taken();
      const failed = provider.failed();
      await assert.rejects(
        provider.ask({
          commit: async () => {
            await taken;
            throw new Error("the database went away");
          },
        }),
        /the database went away/,
      );
      // The provider never answers or hangs up: only giving up ends it.
      await failed;
      await saysOff();
    } finally {
      provider.close();
    }
  });

  it("gets nothing when the switch is saved first", async () => {
    const provider = await slowProvider();
    try {
      for (const [off, reason] of [
        [{ mode: "off" }, "site_off"],
        [{ mode: "on", features: { ask_hum: false } }, "feature_off"],
      ] as const)
        assert.deepEqual(
          await whileSwitching(h.pool, h.admin, site, off, provider.ask),
          { sent: false, reason },
        );
      assert.deepEqual(provider.got, []);
    } finally {
      provider.close();
    }
  });
});

describe("a restored copy", () => {
  const restored = () =>
    h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");

  it("never reveals an answer to a request from before the restore", async () => {
    for (const moment of ["afterHeaders", "afterAnswer"] as Moment[]) {
      ai.at(moment, restored);
      const answer = await stillUsable(await ask());
      assert.deepEqual(answer, { sent: false, reason: "withheld" }, moment);
    }
    assert.equal(reasonOf(await ask()), "sent", "asked afresh");
  });
});

describe("an answer the gateway has given", () => {
  it("can be asked about again, and its receipt with it", async () => {
    const answer = await ask();
    assert.ok(answer.sent && "receipt" in answer);
    const { receipt } = answer as Extract<
      Awaited<ReturnType<ReturnType<typeof createAiGateway>["send"]>>,
      { sent: true }
    >;
    assert.equal(await stillUsable(answer), answer);
    assert.equal(await aiWithheld(receipt), null);
    await set({ mode: "off" });
    const off = { sent: false, reason: "site_off" };
    assert.deepEqual(await stillUsable(answer), off);
    assert.deepEqual(await aiWithheld(receipt), off);
    await set({ mode: "on" });
    const late = { sent: false, reason: "withheld" };
    assert.deepEqual(await stillUsable(answer), late);
    assert.deepEqual(await aiWithheld(receipt), late);
  });

  it("holds the settings until the transaction that keeps it ends", async () => {
    const answer = await ask();
    let saved = false;
    let off: Promise<unknown> = Promise.resolve();
    await withActor(h.appPool, "system:ai", async ({ client }) => {
      assert.equal((await stillUsable(answer, client)).sent, true);
      off = set({ mode: "off" }).then(() => {
        saved = true;
      });
      await queued();
      assert.equal(saved, false, "Off waits for what is being kept");
    });
    await off;
    assert.equal((await stillUsable(answer)).sent, false);
  });
});
