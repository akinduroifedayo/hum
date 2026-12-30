import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
  openingBacklogView,
  parseAskReply,
  parseAssetsView,
  parseFirstWeek,
  parseFirstWeekSuggestion,
  parseImportAsk,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  saidToSend,
} from "@hum/session";
import { createAiGateway, createAiService, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createAskService } from "../src/ask.ts";
import { createFirstWeekSuggestions } from "../src/first-week-suggestion.ts";
import { readClosedBody } from "./import-ai-closed-set.ts";
import { asked, csv, NO_DISCLOSURE } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";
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
  let combined: () => typeof app;
  let home: string;
  let boiler: string;
  let ada: Headers;
  /** What the provider received. */
  let seen: { url: string | undefined; body: unknown }[];
  let respond: (res: http.ServerResponse) => unknown;
  /** What happens between Hum's look at the records and the gateway's. */
  let beforeSend: () => Promise<unknown>;
  let clock: number;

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

  /** Makes them an Admin again: the same role, given anew. */
  const regainAdmin = () =>
    withActor(h.pool, "test:roles", (tx) =>
      updateRecord(tx, "person", h.admin, { company_role: "Admin" }),
    );

  /** Someone takes the first Admin off the site, then adds them back, while they keep no company role. */
  const siteAdminAgain = () =>
    withActor(h.pool, "test:roles", async (tx) => {
      const { rows } = await tx.client.query(
        "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2 AND deleted_at IS NULL",
        [h.admin, home],
      );
      await removeRecord(tx, "site_member", rows[0].id, { roles: [] });
      await createRecord(tx, "site_member", {
        site_id: home,
        person_id: h.admin,
        roles: ["Admin"],
      });
    });

  /** A page's own check, on its timer. */
  const check = (who = ada) => suggest({ ...who, "x-hum-automatic-read": "1" });

  /** The provider's next answer waits here until the test lets it go. */
  function held(body: unknown = PICK) {
    let release = () => {};
    const gone = new Promise<void>((done) => {
      release = done;
    });
    let arrived = () => {};
    const came = new Promise<void>((done) => {
      arrived = done;
    });
    respond = async (res) => {
      // The gateway holds the settings lock until the head arrives.
      res.writeHead(200, { "content-type": "application/json" });
      res.flushHeaders();
      arrived();
      await gone;
      res.end(JSON.stringify(body));
    };
    return { came, release: () => release() };
  }

  /** A restored Hum answers with the same records and settings as another install. */
  const restored = () =>
    h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");

  beforeEach(async () => {
    h = await startSyncHarness();
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    seen = [];
    respond = json(PICK);
    beforeSend = async () => {};
    clock = Date.now();
    provider = http.createServer(async (req, res) => {
      if (req.method === "GET" && req.url === "/check") {
        res.end();
        return;
      }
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
    combined = () =>
      createApp({
        checkDatabase: async () => ({ version: "test" }),
        services: all,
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
          now: () => clock,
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

  it("rechecks PM membership when an import commits during an Ask snapshot", async () => {
    let attempts = 0;
    const service = createAskService({
      pool: h.appPool,
      gateway: {
        async ready() {
          if (++attempts === 1) await importedPm();
          return true;
        },
        send: async () => assert.fail("Ask must stay local"),
      },
    });
    const answer = parseAskReply(
      await service.ask(h.admin, home, {
        access: null,
        scope: {
          source: "first_week",
          filters: openingBacklogView.filters,
          from: null,
        },
        questions: ["pms_off"],
      }),
    );
    assert.equal(answer.state, "ready");
    const off = answer.answers[0];
    assert.ok(off?.kind === "pms_off");
    assert.equal(off.records.length, 2);
    assert.equal(attempts, 2);
  });

  it("answers the PM step locally for its first Admin and re-reads coverage", async () => {
    const scope = {
      source: "first_week",
      filters: openingBacklogView.filters,
      from: null,
    };
    const ask = (who = ada, access: string | null = null) =>
      call(who, "POST", `/sites/${home}/ask`, {
        scope,
        access,
        questions: ["pms_off", "no_pm"],
      });
    const read = async () => {
      const [status, body] = await ask();
      assert.equal(status, 200, JSON.stringify(body));
      const reply = parseAskReply(body);
      assert.equal(reply.state, "ready");
      const [off, missing] = reply.answers;
      assert.ok(off?.kind === "pms_off" && missing?.kind === "no_pm");
      return {
        off: off.records,
        missing: missing.records,
        access: reply.access,
      };
    };
    const before = await read();
    assert.deepEqual(
      before.off.map((row) => [row.name, row.critical]),
      [[PRIVATE, true]],
    );
    assert.deepEqual(before.missing, []);
    const {
      rows: [own],
    } = await h.pool.query(
      "SELECT location_id, criticality FROM asset WHERE id = $1",
      [boiler],
    );
    const second = await withActor(h.pool, h.admin, async (tx) => {
      const asset = await createRecord(tx, "asset", {
        site_id: home,
        location_id: own.location_id,
        name: "Chiller",
      });
      await updateRecord(tx, "asset", asset.id, {
        criticality: JSON.stringify(own.criticality),
      });
      return asset.id;
    });
    assert.deepEqual(
      (await read()).missing.map((row) => row.id),
      [second],
    );
    await withActor(h.pool, h.admin, async (tx) => {
      await setAuditContext(tx, { source: "import" });
      await createRecord(tx, "pm", {
        site_id: home,
        kind: "route",
        location_id: own.location_id,
        checkpoints: JSON.stringify(
          [second, boiler].map((asset_id) => ({
            asset_id,
            checklist: [],
            readings: [],
          })),
        ),
        title: "Walk the line",
        interval_days: 30,
        start_on: "2099-01-05",
        lead_days: 2,
      });
    });
    const after = await read();
    assert.equal(after.off.length, 2);
    assert.ok(after.off.every((row) => row.critical));
    assert.deepEqual(after.missing, []);
    assert.deepEqual(
      await ask(await bearer(await h.person("Second Admin", "Admin"))),
      NOT_FOUND,
    );
    await feature("ask_hum", false);
    assert.deepEqual(await ask(), [200, { state: "ai_off" }]);
    await feature("ask_hum", true);
    assert.deepEqual(await ask(ada, before.access), [
      200,
      { state: "changed" },
    ]);
    await loseAdmin();
    assert.deepEqual(await ask(), NOT_FOUND);
    assert.deepEqual(seen, []);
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

  it("keeps matching and first-week questions separate on one install and site", async () => {
    app = combined();
    await feature("import_matching", true);
    const [status, view] = await call(ada, "GET", `/sites/${home}/ai`);
    assert.equal(status, 200);
    assert.ok(view && typeof view === "object" && "import_disclosure" in view);
    const request = {
      id: randomUUID(),
      disclosure: view.import_disclosure,
      sends: saidToSend("import_matching"),
      files: [await asked(csv("Synthetic.csv", "ID,Name\n1,Quench fan"))],
    };
    const match = () =>
      call(ada, "POST", `/sites/${home}/imports/proposals`, request);
    respond = json({
      proposals: [
        { target: "f1s1", values: ["asset"], reason: "Its heading fits f1s1." },
      ],
    });
    const result = await match();
    assert.equal(result[0], 200);
    assert.ok(
      result[1] && typeof result[1] === "object" && "outcome" in result[1],
    );
    assert.equal(result[1].outcome, "proposals");
    assert.equal(readClosedBody(JSON.stringify(seen[0]?.body)).length, 2);
    respond = json(PICK);
    const suggestion = await suggest();
    assert.equal(parseFirstWeekSuggestion(suggestion[1])?.fact, PICK.fact);
    assert.deepEqual(seen[1]?.body, {
      feature: "first_week_suggestions",
      data: {
        step: "pms",
        counts: '{"pms":1,"on":0,"imported_off":1}',
        facts: ['{"fact":"imported_pms_off","total":1,"critical":1}'],
      },
    });
    assert.deepEqual(await match(), result);
    assert.deepEqual(await suggest(), suggestion);
    assert.equal(seen.length, 2);
    for (const secret of [PRIVATE, "Quench fan", home, boiler])
      assert.ok(!JSON.stringify(seen).includes(secret));
  });

  it("sends no file for an import page with old words, and still answers the first week (#1495)", async () => {
    app = combined();
    await feature("import_matching", true);
    const [, view] = await call(ada, "GET", `/sites/${home}/ai`);
    assert.ok(view && typeof view === "object" && "import_disclosure" in view);
    const files = [await asked(csv("Synthetic.csv", "ID,Name\n1,Quench fan"))];
    const said = saidToSend("import_matching");
    for (const old of [{}, { sends: said.slice(1) }]) {
      const [status, body] = await call(
        ada,
        "POST",
        `/sites/${home}/imports/proposals`,
        {
          id: randomUUID(),
          disclosure: view.import_disclosure,
          ...old,
          files,
        },
      );
      assert.equal(status, 200, JSON.stringify(body));
      assert.ok(body && typeof body === "object" && "outcome" in body);
      assert.ok("why" in body);
      assert.deepEqual([body.outcome, body.why], ["by_hand", "changed"]);
    }
    assert.deepEqual(seen, []);
    const [, body] = await suggest();
    assert.equal(parseFirstWeekSuggestion(body)?.fact, PICK.fact);
    assert.equal(seen.length, 1);
  });

  it("keeps import questions and the first week apart, each with its own last checks (#1498)", async () => {
    app = combined();
    await feature("import_matching", true);
    const [, view] = await call(ada, "GET", `/sites/${home}/ai`);
    assert.ok(view && typeof view === "object" && "import_disclosure" in view);
    const upload = await asked(csv("Synthetic.csv", "ID,Name\n1,Quench fan"));
    const ask = (disclosure: unknown, who = ada) =>
      call(who, "POST", `/sites/${home}/imports/ask`, {
        question: "What is left to decide?",
        disclosure,
        files: [{ ...upload, sources: [{ sheet: null, header_row: 1 }] }],
        open: [],
        plan: null,
      });
    const features = () =>
      seen.map(({ body }) => (body as { feature: string }).feature);
    const choosesAll = (res: http.ServerResponse) => {
      const last = seen.at(-1);
      assert.ok(last);
      const { data } = last.body as { data: { sources: string[] } };
      const facts = data.sources.map((text) => JSON.parse(text).id);
      return json({ facts })(res);
    };

    respond = choosesAll;
    assert.deepEqual(await ask(NO_DISCLOSURE), [
      200,
      { outcome: "not_disclosed" },
    ]);
    assert.deepEqual(seen, []);

    const [status, answer] = await ask(view.import_disclosure);
    assert.equal(status, 200, JSON.stringify(answer));
    assert.equal(parseImportAsk(answer).outcome, "answered");
    assert.deepEqual(features(), ["ask_hum"]);

    respond = json(PICK);
    const suggestion = await suggest();
    assert.equal(parseFirstWeekSuggestion(suggestion[1])?.fact, PICK.fact);
    assert.deepEqual(await suggest(), suggestion);
    assert.deepEqual(features(), ["ask_hum", "first_week_suggestions"]);

    // The session that asked ends while the provider writes its answer.
    const leaving = await bearer(h.admin);
    respond = async (res) => {
      const out = await app.request("http://hum.test/api/auth/sign-out", {
        method: "POST",
        headers: callHeaders(leaving),
        body: "{}",
      });
      assert.equal(out.status, 204);
      return choosesAll(res);
    };
    const signedOut = [401, { error: "signed_out" }];
    assert.deepEqual(await ask(view.import_disclosure, leaving), signedOut);
    assert.deepEqual(await ask(view.import_disclosure, leaving), signedOut);
    assert.deepEqual(await suggest(leaving), signedOut);
    // Another session of theirs keeps the suggestion, and nothing is asked twice.
    assert.deepEqual(await suggest(), suggestion);
    assert.deepEqual(features(), [
      "ask_hum",
      "first_week_suggestions",
      "ask_hum",
    ]);
    for (const secret of [PRIVATE, "Quench fan", home, boiler])
      assert.ok(!JSON.stringify(seen).includes(secret));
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

  describe("an answer from before access changed (#1500)", () => {
    it("is never played once a lost role is given back", async () => {
      respond = async (res) => {
        await loseAdmin();
        json(PICK)(res);
      };
      assert.deepEqual(await suggest(), NOT_FOUND);
      await regainAdmin();
      respond = json({ fact: null });
      assert.deepEqual(await suggest(), NOTHING);
      assert.equal(seen.length, 2, "asked for the access they have now");
    });

    it("is never played when it was kept before the role was lost", async () => {
      assert.ok(parseFirstWeekSuggestion((await suggest())[1]));
      await loseAdmin();
      await regainAdmin();
      respond = json({ fact: null });
      assert.deepEqual(await suggest(), NOTHING);
      assert.equal(seen.length, 2);
    });

    for (const [why, again] of [
      [
        "a role was lost and given back",
        async () => {
          await loseAdmin();
          await regainAdmin();
        },
      ],
      [
        "they were taken off the site and added again",
        async () => siteAdminAgain(),
      ],
    ] as const) {
      it(`is dropped when ${why} before it came`, async () => {
        await withActor(h.pool, "test:roles", (tx) =>
          updateRecord(tx, "person", h.admin, {
            company_role: why.startsWith("a role") ? "Admin" : null,
          }),
        );
        const provider = held();
        const waiting = suggest();
        await provider.came;
        await again();
        provider.release();
        assert.deepEqual(await waiting, NOTHING);
        respond = json({ fact: null });
        assert.deepEqual(await suggest(), NOTHING);
        assert.equal(seen.length, 2, "and it wasn't kept");
      });

      it(`isn't asked for when ${why} just before it was sent`, async () => {
        await withActor(h.pool, "test:roles", (tx) =>
          updateRecord(tx, "person", h.admin, {
            company_role: why.startsWith("a role") ? "Admin" : null,
          }),
        );
        beforeSend = again;
        assert.deepEqual(await suggest(), NOTHING);
        assert.deepEqual(seen, []);
      });
    }

    it("doesn't replace the answer to a newer question", async () => {
      const old = held();
      const waiting = suggest();
      await old.came;
      await loseAdmin();
      await regainAdmin();
      respond = json({ fact: null });
      assert.deepEqual(await suggest(), NOTHING);
      old.release();
      assert.deepEqual(await waiting, NOTHING);
      assert.deepEqual(await suggest(), NOTHING);
      assert.equal(seen.length, 2);
    });

    it("isn't given to, or kept from, a session that ended meanwhile", async () => {
      const provider = held();
      const waiting = suggest();
      await provider.came;
      await withActor(h.pool, h.admin, async (tx) => {
        const { rows } = await tx.client.query(
          "SELECT id FROM auth_session WHERE person_id = $1 AND deleted_at IS NULL",
          [h.admin],
        );
        for (const { id } of rows)
          await removeRecord(tx, "auth_session", id, {
            ended_reason: "signed_out",
          });
      });
      provider.release();
      assert.deepEqual(await waiting, NOT_FOUND);
      respond = json({ fact: null });
      assert.deepEqual(await suggest(await bearer(h.admin)), NOTHING);
      assert.equal(seen.length, 2);
    });
  });

  describe("a page's own checks (#1500)", () => {
    it("send nothing while nothing has changed, with or without a pick", async () => {
      for (const pick of [PICK, { fact: null }]) {
        seen = [];
        respond = json(pick);
        await importedPm();
        const first = await suggest();
        for (const _ of [1, 2, 3]) assert.deepEqual(await check(), first);
        assert.equal(seen.length, 1);
      }
    });

    it("ask once an asset becomes critical, with the same counts", async () => {
      const critical = (safety: number) =>
        withActor(h.pool, h.admin, (tx) =>
          updateRecord(tx, "asset", boiler, {
            criticality: JSON.stringify({
              safety,
              production: 1,
              quality: 1,
              repairCost: 1,
            }),
          }),
        );
      await critical(4);
      assert.deepEqual(await suggest(), NOTHING);
      assert.deepEqual(seen, []);
      await critical(5);
      assert.ok(parseFirstWeekSuggestion((await check())[1]));
      assert.equal(seen.length, 1);
    });

    it("ask again once the feature is off and on", async () => {
      await feature("first_week_suggestions", false);
      assert.deepEqual(await suggest(), NOTHING);
      await feature("first_week_suggestions", true);
      assert.ok(parseFirstWeekSuggestion((await check())[1]));
      await feature("first_week_suggestions", false);
      assert.deepEqual(await check(), NOTHING);
      await feature("first_week_suggestions", true);
      assert.ok(parseFirstWeekSuggestion((await check())[1]));
      assert.equal(seen.length, 2);
    });

    it("try again at once when nothing was sent", async () => {
      const step = async (skipped: boolean) => {
        const [, list] = await call(ada, "GET", "/first-week");
        await call(ada, "PUT", "/first-week/steps/pms", {
          install: parseFirstWeek(list).install,
          skipped,
        });
      };
      beforeSend = () => step(true);
      assert.deepEqual(await suggest(), NOTHING);
      assert.deepEqual(seen, []);
      beforeSend = async () => {};
      await step(false);
      assert.ok(parseFirstWeekSuggestion((await check())[1]));
    });

    it("leave a failing provider alone for a while, but not a person or a new question", async () => {
      respond = json("down", 503);
      assert.deepEqual(await suggest(), NOTHING);
      for (const _ of [1, 2, 3]) assert.deepEqual(await check(), NOTHING);
      assert.equal(seen.length, 1);
      clock += 5 * 60_000;
      assert.deepEqual(await check(), NOTHING);
      assert.deepEqual(await check(), NOTHING);
      assert.equal(seen.length, 2, "one more try after five minutes");
      respond = json(PICK);
      await importedPm();
      assert.ok(parseFirstWeekSuggestion((await check())[1]));
      assert.equal(seen.length, 3, "new records are a new question");

      respond = json("down", 503);
      await importedPm();
      await check();
      respond = json(PICK);
      assert.ok(parseFirstWeekSuggestion((await suggest())[1]));
      assert.equal(seen.length, 5, "opening Home tries at once");
    });
  });

  describe("assets an undone import keeps hidden (#1756)", () => {
    const LABELS = { fact: "assets_unlabelled" };
    const FILE = {
      file_name: "assets.csv",
      file: Buffer.from(
        "ID,Name,Location,Parent\nA1,Coil press,Utilities,\nA2,Coil pump,Utilities,Coil press\nA3,Quench fan,Utilities,\n",
      ).toString("base64"),
      mapping: {
        kind: "asset",
        columns: [null, "name", "location", "parent"],
        identify: 0,
      },
    };
    const imports = () => `/sites/${home}/imports`;

    async function bringIn() {
      const answers = takingSuggestions(async (body) => {
        const [status, seen] = await call(
          ada,
          "POST",
          `${imports()}/preview`,
          body,
        );
        return { status, body: seen };
      });
      const { status, body } = await answers.preview(FILE);
      assert.equal(status, 200, JSON.stringify(body));
      const [made, report] = await call(ada, "POST", imports(), {
        ...answers.sent(FILE),
        id: randomUUID(),
        digest: parseImportPreview(body).digest,
      });
      assert.equal(made, 201, JSON.stringify(report));
      const { id, outcomes } = parseImportReport(report);
      const [press, pump, fan] = ["A1", "A2", "A3"].map((source) => {
        const found = outcomes.find((each) => each.source_id === source);
        assert.ok(found?.record_id, source);
        return found.record_id;
      });
      assert.ok(press && pump && fan);
      return { id, press, pump, fan };
    }
    const retire = async (id: string) => {
      const [status, body] = await call(ada, "POST", `/assets/${id}/retire`, {
        reason: "Scrapped",
        children: "move_up",
        child_ids: [],
      });
      assert.equal(status, 200, JSON.stringify(body));
    };
    const undo = async ({ id }: { id: string }) => {
      const path = `${imports()}/${id}/undo`;
      const ready = parseImportUndo((await call(ada, "GET", path))[1]);
      assert.ok(ready.state === "ready", JSON.stringify(ready));
      const [status, body] = await call(ada, "POST", path, {
        digest: ready.digest,
      });
      assert.equal(status, 200, JSON.stringify(body));
      return parseImportReport(body);
    };
    /** What the list counts, and what the asset register shows. */
    const counted = async () => {
      const list = parseFirstWeek((await call(ada, "GET", "/first-week"))[1]);
      const [data, labels] = list.steps;
      assert.ok(data?.known && data.step === "data");
      assert.ok(labels?.known && labels.step === "labels");
      const [, view] = await call(ada, "GET", `/sites/${home}/assets`);
      const { assets } = parseAssetsView(view);
      return {
        data: data.counts.assets,
        labels: labels.counts,
        register: assets.filter(({ state }) => state !== "retired").length,
      };
    };
    const linked = async (who = ada) => {
      const suggestion = parseFirstWeekSuggestion((await suggest(who))[1]);
      assert.ok(suggestion);
      assert.equal(suggestion.fact, LABELS.fact);
      for (const { id } of [...suggestion.sources, ...suggestion.assets])
        assert.equal((await call(ada, "GET", `/assets/${id}`))[0], 200, id);
      return {
        total: suggestion.total,
        sources: suggestion.sources.map(({ id }) => id).sort(),
      };
    };

    beforeEach(async () => {
      const list = parseFirstWeek((await call(ada, "GET", "/first-week"))[1]);
      const [status] = await call(ada, "PUT", "/first-week/steps/labels", {
        install: list.install,
        skipped: false,
      });
      assert.equal(status, 200);
      respond = json(LABELS);
    });

    it("leaves them out of the counts, the suggestion and its links until they come back", async () => {
      const batch = await bringIn();
      const { press, pump, fan } = batch;
      assert.deepEqual(await counted(), {
        data: 4,
        labels: { assets: 4, labelled: 0 },
        register: 4,
      });
      assert.equal((await linked()).total, 4);
      await retire(pump);
      assert.deepEqual(await linked(), {
        total: 3,
        sources: [boiler, press, fan].sort(),
      });
      assert.equal(seen.length, 2);

      const { kept } = await undo(batch);
      assert.deepEqual(kept.map(({ reason }) => reason).sort(), [
        "linked",
        "retired",
      ]);
      assert.equal((await call(ada, "GET", `/assets/${press}`))[0], 404);
      assert.deepEqual(await counted(), {
        data: 1,
        labels: { assets: 1, labelled: 0 },
        register: 1,
      });
      const alone = { total: 1, sources: [boiler] };
      assert.deepEqual(await linked(), alone);
      assert.deepEqual(await linked(), alone);
      assert.equal(seen.length, 3, "asked once about the records as they are");
      assert.deepEqual(
        (seen.at(-1)?.body as { data: unknown } | undefined)?.data,
        {
          step: "labels",
          counts: '{"assets":1,"labelled":0}',
          facts: ['{"fact":"assets_unlabelled","total":1,"critical":1}'],
        },
      );

      // The same file brings the press back as the record it was.
      const again = await bringIn();
      assert.equal(again.press, press);
      assert.notEqual(again.fan, fan);
      assert.deepEqual(await counted(), {
        data: 3,
        labels: { assets: 3, labelled: 0 },
        register: 3,
      });
      const back = { total: 3, sources: [boiler, press, again.fan].sort() };
      assert.deepEqual(await linked(), back);
      assert.deepEqual(await linked(), back);
      assert.equal(seen.length, 4);
    });

    it("counts no label printed for one", async () => {
      const batch = await bringIn();
      await retire(batch.pump);
      const printed = await app.request(
        `http://hum.test/api/sites/${home}/labels`,
        {
          method: "POST",
          headers: callHeaders(ada),
          body: JSON.stringify({
            entries: [boiler, batch.press].map((id) => ({
              kind: "asset",
              id,
              copies: 1,
            })),
            options: {
              size: "standard",
              stock: "avery_5163",
              cut_guides: false,
            },
            handoff: "print",
          }),
        },
      );
      assert.equal(printed.status, 200);
      assert.deepEqual((await counted()).labels, { assets: 3, labelled: 2 });
      await undo(batch);
      assert.deepEqual((await counted()).labels, { assets: 1, labelled: 1 });
    });

    // An undo waits while a PM names the asset, so the state is set here.
    it("counts no PM on one, and names none at a route's stop", async () => {
      const { press } = await bringIn();
      const pms = async () => {
        const list = parseFirstWeek((await call(ada, "GET", "/first-week"))[1]);
        const step = list.steps[3];
        assert.ok(step?.known && step.step === "pms");
        return step.counts;
      };
      const hide = (id: string) =>
        withActor(h.pool, h.admin, (tx) =>
          updateRecord(tx, "asset", id, { undone_at: new Date() }),
        );
      const {
        rows: [own],
      } = await h.pool.query("SELECT * FROM asset WHERE id = $1", [boiler]);
      await withActor(h.pool, h.admin, async (tx) => {
        await updateRecord(tx, "asset", press, {
          criticality: JSON.stringify(own.criticality),
        });
        await setAuditContext(tx, { source: "import" });
        await createRecord(tx, "pm", {
          site_id: home,
          kind: "route",
          location_id: own.location_id,
          checkpoints: JSON.stringify([
            { asset_id: press, checklist: [], readings: [] },
          ]),
          title: "Walk the line",
          interval_days: 30,
          start_on: "2099-01-05",
          lead_days: 2,
        });
      });
      const list = parseFirstWeek((await call(ada, "GET", "/first-week"))[1]);
      await call(ada, "PUT", "/first-week/steps/labels", {
        install: list.install,
        skipped: true,
      });
      respond = json(PICK);
      const read = async () => {
        const said = parseFirstWeekSuggestion((await suggest())[1]);
        assert.ok(said);
        return [said.total, said.assets.map(({ id }) => id).sort()];
      };
      const before = await pms();
      assert.deepEqual(await read(), [2, [boiler, press].sort()]);
      await hide(press);
      assert.deepEqual(await pms(), before);
      assert.deepEqual(await read(), [2, [boiler]]);
      await hide(boiler);
      assert.deepEqual(await pms(), {
        ...before,
        pms: before.pms - 1,
        imported_off: before.imported_off - 1,
      });
      const sent = seen.length;
      assert.equal(parseFirstWeekSuggestion((await suggest())[1]), null);
      assert.equal(seen.length, sent, "nothing critical is left to ask about");
    });

    it("gives no answer written before the undo, and none about them after it", async () => {
      const batch = await bringIn();
      await retire(batch.pump);
      const provider = held(LABELS);
      const waiting = suggest();
      await provider.came;
      await undo(batch);
      respond = json(LABELS);
      provider.release();
      await waiting;
      assert.deepEqual(await linked(), { total: 1, sources: [boiler] });
      assert.equal(seen.length, 2);
    });
  });
});
