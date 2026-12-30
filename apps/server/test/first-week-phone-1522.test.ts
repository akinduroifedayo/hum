import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, it } from "node:test";
import { serve } from "@hono/node-server";
import {
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type FirstWeek,
  type FirstWeekSuggestion,
  type Session,
  sampleSession,
  siteToday,
} from "@hum/session";
import { createAiGateway, createAiService, parseAiConfig } from "../src/ai.ts";
import { createAiAcceptance } from "../src/ai-acceptance.ts";
import { createApp } from "../src/app.ts";
import { createFirstWeekSuggestions } from "../src/first-week-suggestion.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// The phone's own first week store against Hum's real routes. Invented data only.

// The phone checks its types with its own globals, so the server's leave it out.
interface AiNow {
  site: string;
  suggestions: boolean;
  askHum: boolean;
}
interface Shown {
  suggestion: FirstWeekSuggestion;
}
interface Api {
  ai(site: string): Promise<{ kind: string; value: AiNow }>;
}
interface Store {
  state(): { list: FirstWeek | null; known: string | null; lastCount: unknown };
  signedInAs(session: Session): void;
  suggestion: {
    current(): Shown | "waiting" | null;
    isOffAt(site: string): boolean;
  };
  setOnline(online: boolean): void;
  pulled(pulled: { site: string; tables: string[] }[]): void;
  synced(): void;
  inFront(front: { place: string; site: string }): void;
  siteOpened(site: string): void;
  returned(): void;
  aiRead(now: AiNow): void;
  askHumRead(site: string, on: boolean): void;
  askHumAt(site: string): boolean;
  skip(step: string, skipped: boolean): void;
  reportOpened(site: string, report: null): void;
  close(): void;
}
interface Files {
  get(key: string): string | null;
  set(key: string, value: string): void;
}
interface Shelf {
  open(server: string, person: string): unknown;
  forgetList(server: string, person: string): void;
}
const FROM = "../../mobile/src/first-week";
const { firstWeekApi } = (await import(`${FROM}/api.ts`)) as {
  firstWeekApi: (
    server: string,
    token: string,
    options: { fetch: (url: string, init: RequestInit) => unknown },
  ) => Api;
};
const { firstWeekShelf } = (await import(`${FROM}/saved.ts`)) as {
  firstWeekShelf: (open: (name: string) => Files) => Shelf;
};
const { firstWeekStore } = (await import(`${FROM}/store.ts`)) as {
  firstWeekStore: (from: {
    api: Api;
    saved: unknown;
    now: () => number;
    onLost: (error: string) => void;
  }) => Store;
};
const { suggestionLines } = (await import(`${FROM}/suggestion.ts`)) as {
  suggestionLines: (
    shown: Shown,
    at: { timeZone: string; now: number },
  ) => { text: string; written: string };
};
const PHONE = "https://hum.test";

describe("the first week on a phone, against Hum (#1522)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let provider: http.Server;
  let site: string;
  let boiler: string;
  let pm: string;
  /** What the provider was asked, and what holds its answer back. */
  let asked: unknown[];
  let hold: Promise<void>;
  /** How often Hum checked on the provider. */
  let checks: number;
  /** What the phone called. */
  let calls: string[];
  /** Whether each ask for a suggestion said it was automatic. */
  let marks: boolean[];
  /** How many of them Hum has answered. */
  let answers: number;
  /** What the provider answers with. */
  let reply: { status: number; body: unknown };
  let files: Map<string, Map<string, string>>;
  let stores: Store[];

  const as = <T>(work: Parameters<typeof withActor<T>>[2]) =>
    withActor(h.pool, h.admin, work);
  const until = async (what: string, met: () => boolean) => {
    for (const end = Date.now() + 5_000; !met(); ) {
      assert.ok(Date.now() < end, what);
      await new Promise((done) => setTimeout(done, 10));
    }
  };
  const token = async () => (await h.signIn(h.admin)).token;

  /** The app open on Today, on the same phone each time. */
  function open(
    signedIn: string,
    online = true,
    beforeSuggestion?: () => Promise<void>,
    loopback?: string,
  ) {
    const lost: string[] = [];
    const shelf = firstWeekShelf((name): Files => {
      const data = files.get(name) ?? new Map<string, string>();
      files.set(name, data);
      return {
        get: (key) => data.get(key) ?? null,
        set: (key, value) => void data.set(key, value),
      };
    });
    const api = firstWeekApi(PHONE, signedIn, {
      fetch: async (url, init) => {
        const path = url.slice(PHONE.length);
        calls.push(`${init.method} ${path}`);
        if (path.endsWith("/suggestion"))
          marks.push(new Headers(init.headers).has("x-hum-automatic-read"));
        if (path.endsWith("/suggestion")) await beforeSuggestion?.();
        const headers = {
          ...callHeaders({}),
          ...(init.headers as Record<string, string>),
        };
        const res = loopback
          ? await fetch(loopback + path, { ...init, headers })
          : await app.request(url, { ...init, headers });
        if (path.endsWith("/suggestion")) answers++;
        return res;
      },
    });
    const store = firstWeekStore({
      api,
      saved: shelf.open(PHONE, h.admin),
      now: Date.now,
      onLost: (error) => lost.push(error),
    });
    stores.push(store);
    store.setOnline(online);
    store.siteOpened(site);
    store.inFront({ place: "today", site });
    const shown = () => {
      const now = store.suggestion.current();
      return now && now !== "waiting" ? now : null;
    };
    return {
      api,
      store,
      shelf,
      lost,
      shown,
      text: () => {
        const now = shown();
        return (
          now &&
          suggestionLines(now, { timeZone: "America/Chicago", now: Date.now() })
        );
      },
      sawChange: () => {
        store.pulled([{ site, tables: ["asset"] }]);
        store.synced();
      },
      words: () => until("the words show", () => shown() !== null),
      gone: () => until("the words go", () => shown() === null),
    };
  }
  const suggests = () =>
    calls.filter((call) => call.endsWith("/suggestion")).length;
  const kept = () =>
    JSON.stringify([...files.values()].map((file) => [...file])).includes(
      "Boiler",
    );
  const setFeature = async (signedIn: string, on: boolean) => {
    const res = await app.request(`${PHONE}/api/sites/${site}/ai/features`, {
      method: "PATCH",
      headers: callHeaders(h.bearer(signedIn)),
      body: JSON.stringify({ feature: "first_week_suggestions", on }),
    });
    assert.equal(res.status, 200, await res.text());
  };

  beforeEach(async () => {
    h = await startSyncHarness();
    site = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    asked = [];
    checks = 0;
    calls = [];
    marks = [];
    answers = 0;
    reply = { status: 200, body: { fact: "imported_pms_off" } };
    files = new Map();
    stores = [];
    hold = Promise.resolve();
    provider = http.createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      if (body) asked.push(JSON.parse(body));
      else checks++;
      await hold;
      res
        .writeHead(reply.status, { "content-type": "application/json" })
        .end(JSON.stringify(reply.body));
    });
    await new Promise<void>((done) => provider.listen(0, "127.0.0.1", done));
    const { port } = provider.address() as AddressInfo;
    const config = parseAiConfig(
      {
        install: "self_host",
        local_servers: [
          {
            id: "plant-model",
            label: "Plant model",
            base_url: `http://127.0.0.1:${port}`,
            check_path: "/check",
            request_path: "/ask",
            no_training: true,
          },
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
        aiAcceptance: createAiAcceptance(h.appPool, gateway),
        firstWeekSuggestions: createFirstWeekSuggestions({
          pool: h.appPool,
          firstWeek: all.firstWeek,
          gateway,
        }),
      },
    });
    await as(async (tx) => {
      const place = await createRecord(tx, "location", {
        site_id: site,
        name: "Utilities",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site,
        location_id: place.id,
        name: "Boiler",
      });
      boiler = String(asset.id);
      const worst = { safety: 5, production: 1, quality: 1, repairCost: 1 };
      await updateRecord(tx, "asset", boiler, {
        criticality: JSON.stringify(worst),
      });
      await createRecord(tx, "site_ai_setting", {
        site_id: site,
        mode: "local",
        slot_mode: "local",
        profile_id: "plant-model",
        profile_label: "Plant model",
      });
    });
    await as(async (tx) => {
      await setAuditContext(tx, { source: "import" });
      const made = await createRecord(tx, "pm", {
        site_id: site,
        asset_id: boiler,
        title: "Check the burner",
        interval_days: 30,
        start_on: "2099-01-05",
        lead_days: 2,
      });
      pm = String(made.id);
    });
    const { install } = (await all.firstWeek.read(h.admin)) ?? {};
    assert.ok(install);
    for (const step of ["labels", "people"] as const)
      await all.firstWeek.skip(h.admin, install, step);
  });
  afterEach(async () => {
    for (const store of stores) store.close();
    provider?.closeAllConnections();
    provider?.close();
    await h?.close();
  });

  it("shows Hum's words with links to its records, and holds them offline", async () => {
    const signedIn = await token();
    const phone = open(signedIn);
    await phone.words();
    assert.match(phone.text()?.text ?? "", /Boiler/);
    assert.deepEqual(
      phone.shown()?.suggestion.sources.map(({ kind, id }) => [kind, id]),
      [["pm", pm]],
    );
    assert.equal(asked.length, 1);
    assert.doesNotMatch(JSON.stringify(asked), /Boiler|burner/);
    phone.store.setOnline(false);
    assert.match(phone.text()?.written ?? "", /^Written (and fetched )?today/);
    phone.store.close();
    const before = calls.length;
    const cold = open(signedIn, false);
    assert.match(cold.text()?.text ?? "", /Boiler/);
    cold.store.siteOpened("20000000-0000-4000-8000-000000000009");
    assert.equal(cold.shown(), null);
    assert.ok(!kept());
    assert.equal(calls.length, before);
  });

  it("checks the same counts again when their records change", async () => {
    const phone = open(await token());
    await phone.words();
    await as((tx) => updateRecord(tx, "asset", boiler, { name: "Kiln" }));
    phone.sawChange();
    await until("the new name", () => /Kiln/.test(phone.text()?.text ?? ""));
    assert.equal(suggests(), 2);
  });

  it("follows the feature off and on, and asks nothing while it knows it is off", async () => {
    const signedIn = await token();
    const phone = open(signedIn);
    await phone.words();
    await setFeature(signedIn, false);
    phone.store.returned();
    await phone.gone();
    assert.ok(!kept());
    const now = await phone.api.ai(site);
    assert.ok(now.kind === "ok");
    assert.deepEqual(now.value, { site, suggestions: false, askHum: true });
    phone.store.aiRead(now.value);
    const before = suggests();
    const reads = calls.length;
    phone.store.returned();
    await until("AI settings and the list are read", () => {
      const since = calls.slice(reads);
      return (
        since.includes(
          `GET /api/sites/${site}/ai-acceptance?features=import_matching,rule_drafts,first_week_suggestions,approver_brief`,
        ) && since.includes("GET /api/first-week")
      );
    });
    await new Promise((done) => setTimeout(done, 200));
    assert.equal(suggests(), before);
    assert.equal(checks, 0, "coming back never reaches the provider");
    await setFeature(signedIn, true);
    phone.store.returned();
    await phone.words();
    assert.equal(suggests(), before + 1);
  });

  it("reports session_ended when the session expires between list and suggestion", async () => {
    const phone = open(await token(), true, () =>
      as(async (tx) => {
        const { rows } = await tx.client.query(
          "SELECT id FROM auth_session WHERE person_id = $1 AND deleted_at IS NULL",
          [h.admin],
        );
        for (const { id } of rows)
          await removeRecord(tx, "auth_session", id, { ended_reason: "idle" });
      }),
    );
    await until("the session ends", () => phone.lost.length > 0);
    assert.deepEqual(phone.lost, ["session_ended"]);
    assert.equal(phone.shown(), null);
    assert.ok(!kept());
    assert.deepEqual(asked, []);
  });

  it("drops a held PM answer after the step moves and site Admin access goes", async () => {
    const roles = (roles: string[]) =>
      withActor(h.pool, "test:roles", async (tx) => {
        await updateRecord(tx, "person", h.admin, { company_role: null });
        const { rows } = await tx.client.query(
          "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
          [site, h.admin],
        );
        await updateRecord(tx, "site_member", rows[0].id, { roles });
      });
    await roles(["Admin", "Planner"]);
    let release = () => {};
    hold = new Promise((done) => {
      release = done;
    });
    const phone = open(await token());
    try {
      await until("provider is answering", () => asked.length === 1);
      phone.store.skip("pms", true);
      await until(
        "phone read the new step",
        () =>
          calls.filter((call) => call === "GET /api/first-week").length >= 2,
      );
      await roles(["Planner"]);
      phone.store.returned();
      await until("the list goes", () => phone.store.state().list === null);
    } finally {
      release();
    }
    await until("provider returned", () => answers === 1);
    assert.equal(phone.shown(), null);
    assert.ok(!kept());
    assert.deepEqual(phone.lost, []);
    assert.equal(asked.length, 1);
  });

  it("drops them when the session ends, and asks anew after signing in", async () => {
    const signedIn = await token();
    const phone = open(signedIn);
    await phone.words();
    await h.auth.signOut(signedIn);
    phone.store.returned();
    await until("the phone is signed out", () => phone.lost.length > 0);
    assert.equal(phone.shown(), null);
    assert.ok(!kept());
    phone.shelf.forgetList(PHONE, h.admin);
    phone.store.close();
    const again = open(await token());
    assert.equal(again.shown(), null);
    await again.words();
  });

  for (const enabled of [true, false]) {
    it(`drops another Hum's words and choices after a restore with AI ${enabled ? "on" : "off"}`, async () => {
      const signedIn = await token();
      const phone = open(signedIn);
      await phone.words();
      const { store, api } = phone;
      const previous = store.state().list?.install;
      assert.ok(previous);
      store.askHumRead(site, true);
      store.setOnline(false);
      store.skip("close", true);
      await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
      if (!enabled) {
        const res = await app.request(
          `${PHONE}/api/sites/${site}/ai/provider`,
          {
            method: "POST",
            headers: callHeaders(h.bearer(signedIn)),
            body: JSON.stringify({ version: 1, mode: "off" }),
          },
        );
        assert.equal(res.status, 200, await res.text());
      }

      // Observe the real answer just before the store can apply it.
      const read = api.ai;
      const pending: unknown[] = [];
      api.ai = async (at) => {
        const answer = await read(at);
        pending.push({
          answer,
          askHum: store.askHumAt(site),
          suggestion: store.suggestion.current(),
          requests: suggests(),
          kept: kept(),
        });
        return answer;
      };
      let release = () => {};
      hold = new Promise((done) => {
        release = done;
      });
      store.setOnline(true);
      try {
        await until("the restored settings take effect", () =>
          enabled ? asked.length === 2 : store.suggestion.isOffAt(site),
        );
        assert.deepEqual(pending, [
          {
            answer: {
              kind: "ok",
              value: { site, suggestions: enabled, askHum: enabled },
            },
            askHum: false,
            suggestion: null,
            requests: 1,
            kept: false,
          },
        ]);
        assert.equal(phone.shown(), null);
        assert.equal(store.askHumAt(site), enabled);
        const { list } = store.state();
        assert.ok(list && list.install !== previous);
        const close = list.steps.find(({ step }) => step === "close");
        assert.ok(close?.known);
        assert.equal(close.skipped, false);
      } finally {
        release();
        await until("all suggestions answered", () => answers === suggests());
      }
      if (enabled) await phone.words();
      else assert.equal(store.suggestion.current(), null);
      assert.equal(suggests(), enabled ? 2 : 1);
      assert.equal(asked.length, enabled ? 2 : 1);
      assert.equal(checks, 0);
    });
  }

  for (const automatic of [false, true]) {
    it(`verifies ownership over HTTP after a missing ${automatic ? "automatic" : "initial"} suggestion`, async (t) => {
      const roles = (role: "Manager" | "Admin") =>
        withActor(h.pool, "test:roles", async (tx) => {
          await updateRecord(tx, "person", h.admin, { company_role: role });
          const { rows } = await tx.client.query(
            "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
            [site, h.admin],
          );
          await updateRecord(tx, "site_member", rows[0].id, { roles: [role] });
        });
      const statuses: number[] = [];
      let demoted = false;
      const listener = serve({
        port: 0,
        hostname: "127.0.0.1",
        async fetch(request) {
          if (
            !demoted &&
            request.url.endsWith("/suggestion") &&
            request.headers.has("x-hum-automatic-read") === automatic
          ) {
            await roles("Manager");
            demoted = true;
          }
          const result = await app.fetch(request);
          statuses.push(result.status);
          return result;
        },
      });
      await new Promise((done) => listener.once("listening", done));
      t.after(() => listener.close());
      const { port } = listener.address() as AddressInfo;
      const signedIn = await token();
      const phone = open(signedIn, true, undefined, `http://127.0.0.1:${port}`);
      const admin = {
        ...sampleSession,
        companyRole: "Admin" as const,
        sites: sampleSession.sites.map((each) => ({ ...each, id: site })),
      };
      const { store } = phone;
      store.signedInAs(admin);
      store.askHumRead(site, true);
      if (automatic) {
        await phone.words();
        phone.sawChange();
      }
      await until(
        "the phone rechecks the list without a session refresh",
        () => demoted && store.state().list === null,
      );
      assert.deepEqual(
        statuses,
        automatic ? [200, 200, 200, 404, 404] : [200, 404, 404],
      );
      assert.deepEqual(calls.slice(-2), [
        "POST /api/first-week/suggestion",
        "GET /api/first-week",
      ]);
      assert.equal(store.state().known, null);
      assert.equal(store.state().lastCount, null);
      assert.equal(store.askHumAt(site), false);
      assert.equal(store.suggestion.current(), null);
      assert.ok(!kept());
      const cold = open(signedIn, false);
      assert.equal(cold.store.state().list, null);
      assert.equal(cold.store.askHumAt(site), false);
      cold.store.close();
      await roles("Admin");
      // Both changes happened between two identical session snapshots.
      store.signedInAs({ ...admin });
      await phone.words();
      assert.equal(store.state().list?.site_id, site);
      assert.deepEqual(marks, automatic ? [false, true, true] : [false, true]);
      assert.deepEqual(phone.lost, []);
    });
  }

  it("has nothing for someone who is no longer an Admin", async () => {
    const phone = open(await token());
    await phone.words();
    await withActor(h.pool, "test:roles", async (tx) => {
      await updateRecord(tx, "person", h.admin, { company_role: "Manager" });
      const { rows } = await tx.client.query(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [site, h.admin],
      );
      await updateRecord(tx, "site_member", rows[0].id, { roles: ["Manager"] });
    });
    phone.store.returned();
    await until("the list goes", () => phone.store.state().list === null);
    assert.equal(phone.shown(), null);
    assert.ok(!kept());
  });

  it("gives up on a slow answer, and shows it on the next visit", async () => {
    let answer = () => {};
    hold = new Promise((done) => {
      answer = done;
    });
    const phone = open(await token());
    const waits = () => phone.store.suggestion.current() === "waiting";
    await until("bars", waits);
    await until("the bars go", () => !waits());
    answer();
    await new Promise((done) => setTimeout(done, 200));
    assert.equal(phone.store.suggestion.current(), null);
    phone.store.returned();
    await phone.words();
    assert.equal(suggests(), 2);
  });

  /** The next thing the phone does asks once more, and Hum has answered it. */
  const asksOnce = async (does: () => unknown) => {
    const before = answers;
    await does();
    await until("one more answer", () => answers > before);
    await new Promise((done) => setTimeout(done, 50));
    assert.equal(answers, before + 1);
  };
  const lookAway = ({ store }: ReturnType<typeof open>) => {
    store.inFront({ place: "sheet", site: "" });
    store.inFront({ place: "today", site });
  };

  it("leaves a failing provider alone until the person opens the list again", async () => {
    reply = { status: 503, body: null };
    const signedIn = await token();
    let phone = {} as ReturnType<typeof open>;
    await asksOnce(() => {
      phone = open(signedIn);
    });
    for (const does of [
      phone.sawChange,
      () => {
        phone.store.setOnline(false);
        phone.store.setOnline(true);
      },
      phone.store.returned,
    ])
      await asksOnce(does);
    assert.deepEqual(marks, [false, true, true, true]);
    assert.equal(asked.length, 1, "nothing changed, so the provider rests");
    reply = { status: 200, body: { fact: "imported_pms_off" } };
    await asksOnce(() => lookAway(phone));
    await phone.words();
    assert.equal(marks.at(-1), false);
    assert.equal(asked.length, 2);
  });

  it("asks the provider nothing more while nothing changed", async () => {
    const phone = open(await token());
    await phone.words();
    for (const does of [
      phone.sawChange,
      phone.store.returned,
      () => lookAway(phone),
    ])
      await asksOnce(does);
    assert.equal(asked.length, 1);
  });

  it("names the records that now make up the same counts", async () => {
    const phone = open(await token());
    await phone.words();
    await as(async (tx) => {
      await setAuditContext(tx, { source: "import" });
      const made = await createRecord(tx, "pm", {
        site_id: site,
        asset_id: boiler,
        title: "Check the flue",
        interval_days: 30,
        start_on: "2099-01-05",
        lead_days: 2,
      });
      await removeRecord(tx, "pm", pm, {});
      pm = String(made.id);
    });
    phone.sawChange();
    await until(
      "the new PM's link",
      () => phone.shown()?.suggestion.sources[0]?.id === pm,
    );
    assert.equal(asked.length, 2, "new records are a new question");
    assert.equal(marks.at(-1), true);
  });

  it("shows no answer from before a role was lost and given back", async () => {
    const role = (company_role: string) =>
      withActor(h.pool, "test:roles", (tx) =>
        updateRecord(tx, "person", h.admin, { company_role }),
      );
    let answer = () => {};
    hold = new Promise((done) => {
      answer = done;
    });
    const phone = open(await token());
    await until("the provider is asked", () => asked.length === 1);
    await role("Manager");
    await role("Admin");
    const before = answers;
    answer();
    await until("the old question is over", () => answers > before);
    assert.equal(phone.shown(), null);
    phone.store.returned();
    await phone.words();
    assert.equal(asked.length, 2, "asked for the access they have now");
  });

  it("records one of Hum's own reports on the list it was opened from", async () => {
    const phone = open(await token());
    await phone.words();
    phone.store.reportOpened(site, null);
    await until("the report is done", () => {
      const report = phone.store
        .state()
        .list?.steps.find(({ step }) => step === "report");
      return report?.known === true && report.done !== null;
    });
    const { rows } = await h.pool.query(
      "SELECT done -> 'report' AS report FROM first_week_list",
    );
    assert.equal(rows[0].report.record_id, null);
    assert.equal(
      siteToday(new Date(rows[0].report.at), "UTC"),
      siteToday(new Date(), "UTC"),
    );
  });
});
