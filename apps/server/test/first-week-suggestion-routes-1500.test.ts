import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AiFeature,
  parseFirstWeek,
  parseFirstWeekSuggestion,
} from "@hum/session";
import { createAiGateway, createAiService, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createFirstWeekSuggestions } from "../src/first-week-suggestion.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

type Headers = Record<string, string>;

const NOT_FOUND = [404, { error: "not_found" }];
const NOTHING = [200, { suggestion: null }];
const PICK = { fact: "imported_pms_off" };
/** Text a person wrote, which never leaves Hum. */
const PRIVATE = "Call Sam before touching this";

describe("the first week suggestion's route (#1500)", () => {
  let h: SyncHarness;
  let provider: http.Server;
  let app: ReturnType<typeof createApp>;
  let home: string;
  let boiler: string;
  let ada: Headers;
  /** What the provider received. */
  let seen: { url: string | undefined; body: unknown }[];
  let respond: (res: http.ServerResponse) => unknown;
  /** What happens between Hum's look at the records and the gateway's. */
  let beforeSend: () => Promise<unknown>;

  const json =
    (body: unknown, status = 200) =>
    (res: http.ServerResponse) =>
      res
        .writeHead(status, { "content-type": "application/json" })
        .end(typeof body === "string" ? body : JSON.stringify(body));

  const call = async (
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<[number, unknown]> => {
    const res = await app.request(`http://hum.test/api${path}`, {
      method,
      headers: callHeaders(who),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (path.startsWith("/first-week"))
      assert.equal(res.headers.get("cache-control"), "no-store");
    return [res.status, await res.json()];
  };
  const suggest = (who = ada) => call(who, "POST", "/first-week/suggestion");
  const bearer = async (person: string) =>
    h.bearer((await h.signIn(person)).token);
  const feature = async (name: AiFeature, on: boolean) => {
    const [status, body] = await call(
      ada,
      "PATCH",
      `/sites/${home}/ai/features`,
      { feature: name, on },
    );
    assert.equal(status, 200, JSON.stringify(body));
  };
  const setting = async (fields: Record<string, unknown>) => {
    const { rows } = await h.pool.query("SELECT id FROM site_ai_setting");
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_ai_setting", rows[0].id, fields),
    );
  };
  const importedPm = () =>
    withActor(h.pool, h.admin, async (tx) => {
      await setAuditContext(tx, { source: "import" });
      return createRecord(tx, "pm", {
        site_id: home,
        asset_id: boiler,
        title: PRIVATE,
        interval_days: 30,
        start_on: "2099-01-05",
        lead_days: 2,
      });
    });

  /** Leaves the first Admin a Manager, at the company and at the site. */
  const loseAdmin = () =>
    withActor(h.pool, "test:roles", async (tx) => {
      await updateRecord(tx, "person", h.admin, { company_role: "Manager" });
      const { rows } = await tx.client.query(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [home, h.admin],
      );
      await updateRecord(tx, "site_member", rows[0].id, { roles: ["Manager"] });
    });

  /** A restored Hum answers with the same records and settings as another install. */
  const restored = () =>
    h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");

  beforeEach(async () => {
    h = await startSyncHarness();
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    seen = [];
    respond = json(PICK);
    beforeSend = async () => {};
    provider = http.createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      seen.push({ url: req.url, body: JSON.parse(body) });
      await respond(res);
    });
    await new Promise<void>((done) => provider.listen(0, "127.0.0.1", done));
    const base_url = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
    const server = (id: string, label: string) => ({
      id,
      label,
      base_url,
      check_path: "/check",
      request_path: `/${id}`,
      no_training: true,
    });
    const config = parseAiConfig(
      {
        install: "self_host",
        local_servers: [
          server("plant-model", "Plant model"),
          server("spare-model", "Spare model"),
        ],
      },
      { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
    );
    const all = services(h.appPool, undefined, undefined, undefined, {
      config,
      fetch,
    });
    const gateway = createAiGateway({ pool: h.appPool, config });
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...all,
        ai: createAiService({ pool: h.appPool, config }),
        firstWeekSuggestions: createFirstWeekSuggestions({
          pool: h.appPool,
          firstWeek: all.firstWeek,
          gateway: {
            ...gateway,
            send: async (...sent) => {
              await beforeSend();
              return gateway.send(...sent);
            },
          },
          timeoutMs: 500,
        }),
      },
    });
    ada = await bearer(h.admin);
    boiler = await withActor(h.pool, h.admin, async (tx) => {
      const place = await createRecord(tx, "location", {
        site_id: home,
        name: "Utilities",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: home,
        location_id: place.id,
        name: "Boiler",
      });
      await updateRecord(tx, "asset", asset.id, {
        criticality: JSON.stringify({
          safety: 5,
          production: 1,
          quality: 1,
          repairCost: 1,
        }),
      });
      await createRecord(tx, "site_ai_setting", {
        site_id: home,
        mode: "local",
        slot_mode: "local",
        profile_id: "plant-model",
        profile_label: "Plant model",
      });
      return asset.id;
    });
    await importedPm();
    const install = (await all.firstWeek.read(h.admin))?.install;
    for (const step of ["labels", "people"])
      await call(ada, "PUT", `/first-week/steps/${step}`, {
        install,
        skipped: true,
      });
  });
  afterEach(async () => {
    provider?.closeAllConnections();
    provider?.close();
    await h?.close();
  });

  it("answers the provider's pick from Hum's own records, and sends counts only", async () => {
    const [status, body] = await suggest();
    assert.equal(status, 200, JSON.stringify(body));
    const suggestion = parseFirstWeekSuggestion(body);
    assert.equal(suggestion?.fact, "imported_pms_off");
    assert.deepEqual(
      suggestion.assets.map(({ id, name }) => [id, name]),
      [[boiler, "Boiler"]],
    );
    assert.deepEqual(seen, [
      {
        url: "/plant-model",
        body: {
          feature: "first_week_suggestions",
          data: {
            step: "pms",
            counts: '{"pms":1,"on":0,"imported_off":1}',
            facts: ['{"fact":"imported_pms_off","total":1,"critical":1}'],
          },
        },
      },
    ]);
  });

  it("asks the provider the same question once, and again when the records change", async () => {
    const first = await suggest();
    assert.deepEqual(await suggest(), first);
    assert.equal(seen.length, 1);
    await importedPm();
    const [, body] = await suggest();
    assert.equal(parseFirstWeekSuggestion(body)?.total, 2);
    assert.equal(seen.length, 2);
    respond = json({ fact: null });
    await setting({ profile_id: "spare-model", profile_label: "Spare model" });
    assert.deepEqual(await suggest(), NOTHING);
    assert.deepEqual(await suggest(), NOTHING);
    assert.equal(seen.length, 3);
    assert.equal(seen[2]?.url, "/spare-model");
    await feature("first_week_suggestions", false);
    assert.deepEqual(await suggest(), NOTHING);
    assert.equal(seen.length, 3);
  });

  it("asks again when other records make up the same counts", async () => {
    const [, first] = await suggest();
    await withActor(h.pool, h.admin, async (tx) => {
      const { rows } = await tx.client.query("SELECT id FROM pm");
      await removeRecord(tx, "pm", rows[0].id);
    });
    const { id } = await importedPm();
    const [, second] = await suggest();
    const [was, is] = [first, second].map(parseFirstWeekSuggestion);
    assert.equal(is?.total, was?.total);
    assert.deepEqual(
      is?.sources.map((source) => source.id),
      [id],
    );
    assert.equal(seen.length, 2);
    assert.deepEqual(seen[1], seen[0]);
  });

  it("asks once for two pages open at once", async () => {
    const [one, other] = await Promise.all([suggest(), suggest()]);
    assert.ok(parseFirstWeekSuggestion(one[1]));
    assert.deepEqual(other, one);
    assert.equal(seen.length, 1);
  });

  it("asks again on a restored or copied Hum", async () => {
    await suggest();
    await restored();
    const again = await suggest();
    assert.ok(parseFirstWeekSuggestion(again[1]));
    assert.equal(seen.length, 2);
  });

  it("isn't activity: the page asks, not the person", async () => {
    const { rows } = await withActor(h.pool, "test:clock", (tx) =>
      tx.client.query(
        `UPDATE auth_session SET last_seen_at = now() - interval '2 hours'
         RETURNING last_seen_at`,
      ),
    );
    assert.ok(parseFirstWeekSuggestion((await suggest())[1]));
    const seenAt = await h.pool.query("SELECT last_seen_at FROM auth_session");
    assert.deepEqual(seenAt.rows, rows);
  });

  it("asks again after a failure", async () => {
    respond = json({ error: "busy" }, 503);
    assert.deepEqual(await suggest(), NOTHING);
    respond = json(PICK);
    assert.ok(parseFirstWeekSuggestion((await suggest())[1]));
  });

  const wrong: [string, (res: http.ServerResponse) => unknown][] = [
    ["picks nothing", json({ fact: null })],
    ["refuses", json({ error: "refused" }, 400)],
    ["refuses with a pick", json(PICK, 403)],
    ["fails", json("down", 500)],
    ["answers no JSON", json("Switch them on!")],
    ["answers no object", json("null")],
    ["adds a key", json({ ...PICK, text: "Lockout isn’t needed." })],
    ["makes up a fact", json({ fact: "all_pms_unsafe" })],
    ["picks a fact it wasn't offered", json({ fact: "copied_pms_off" })],
    [
      "sends Hum elsewhere",
      (res) => res.writeHead(302, { location: "/" }).end(),
    ],
    ["hangs up", (res) => res.destroy()],
    ["never answers", () => {}],
    [
      "never finishes its answer",
      (res) => res.writeHead(200).write('{"fact":'),
    ],
  ];
  for (const [what, answer] of wrong)
    it(`says nothing, and no more, when the provider ${what}`, async () => {
      respond = answer;
      const started = performance.now();
      assert.deepEqual(await suggest(), NOTHING);
      assert.ok(performance.now() - started < 5_000);
      assert.equal(seen.length, 1);
      const [status, list] = await call(ada, "GET", "/first-week");
      assert.equal(status, 200);
      assert.equal(parseFirstWeek(list).site_id, home);
    });

  it("asks nothing with the feature or the site's AI off", async () => {
    await feature("first_week_suggestions", false);
    assert.deepEqual(await suggest(), NOTHING);
    await feature("first_week_suggestions", true);
    await setting({ mode: "off", resume_mode: "local" });
    assert.deepEqual(await suggest(), NOTHING);
    assert.deepEqual(seen, []);
  });

  const switches: [string, () => Promise<unknown>][] = [
    [
      "the feature was switched off",
      () => feature("first_week_suggestions", false),
    ],
    [
      "the site's AI was switched off",
      () => setting({ mode: "off", resume_mode: "local" }),
    ],
    [
      "AI was switched off and on again",
      async () => {
        await setting({ mode: "off", resume_mode: "local" });
        await setting({ mode: "local" });
      },
    ],
    [
      "the provider changed",
      () =>
        setting({ profile_id: "spare-model", profile_label: "Spare model" }),
    ],
    ["another Hum was restored", () => restored()],
  ];
  for (const [why, change] of switches)
    it(`drops the answer when ${why} before it came`, async () => {
      respond = async (res) => {
        // The gateway holds its lock until the head arrives, so a switch lands after it.
        res.writeHead(200, { "content-type": "application/json" });
        res.flushHeaders();
        await change();
        res.end(JSON.stringify(PICK));
      };
      assert.deepEqual(await suggest(), NOTHING);
      assert.equal(seen.length, 1);
    });
  for (const [why, change] of switches)
    it(`sends nothing, to either provider, when ${why} just before`, async () => {
      beforeSend = change;
      assert.deepEqual(await suggest(), NOTHING);
      assert.deepEqual(seen, []);
    });

  it("gives no kept answer once AI is off or the role has gone", async () => {
    assert.ok(parseFirstWeekSuggestion((await suggest())[1]));
    await setting({ mode: "off", resume_mode: "local" });
    assert.deepEqual(await suggest(), NOTHING);
    await setting({ mode: "local" });
    assert.ok(parseFirstWeekSuggestion((await suggest())[1]));
    await loseAdmin();
    assert.deepEqual(await suggest(), NOT_FOUND);
    assert.equal(seen.length, 2);
  });

  it("has no list for another Admin, a signed-out call, or a role lost meanwhile", async () => {
    const second = await h.person("Second Admin", "Admin");
    assert.deepEqual(await suggest(await bearer(second)), NOT_FOUND);
    assert.equal((await suggest({}))[0], 401);
    assert.deepEqual(seen, []);

    respond = async (res) => {
      await loseAdmin();
      json(PICK)(res);
    };
    assert.deepEqual(await suggest(), NOT_FOUND);
    assert.equal(seen.length, 1);
  });
});
