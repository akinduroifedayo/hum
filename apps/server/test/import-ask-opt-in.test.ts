import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type AiFeature,
  aiFeatures,
  type ImportMapping,
  type ImportPreview,
  type ImportReport,
  roles,
} from "@hum/session";
import {
  type AiConfig,
  type AiGateway,
  createAiGateway,
  createAiService,
  parseAiConfig,
} from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import {
  askAboutImport,
  type ImportAskAnswer,
  type ImportAskOn,
  summariseImport,
} from "../src/import-ask.ts";
import type { ImportReview } from "../src/import-ask-facts.ts";
import { lockPerson } from "../src/people.ts";
import {
  asked,
  csv,
  disclosureAt,
  opened,
  startImportAi,
} from "./import-ai-harness.ts";
import { count, services } from "./sync-harness.ts";

const places = csv("places.csv", "ID,Name\nL1,Coil Bay\nL2,\n");
const machines = csv(
  "machines.csv",
  "ID,Name,Location\nP1,Coil pump,Coil Bay\nP2,Quench fan,Nowhere Hall\n",
);
const locations: ImportMapping = {
  kind: "location",
  columns: [null, "name"],
  identify: 0,
};
const assets: ImportMapping = {
  kind: "asset",
  columns: [null, "name", "location"],
  identify: 0,
};
const body = {
  files: [
    {
      ...places,
      sources: [{ sheet: null, header_row: 1, mappings: [locations] }],
    },
    {
      ...machines,
      sources: [{ sheet: null, header_row: 1, mappings: [assets] }],
    },
  ],
};

const others = aiFeatures.filter((feature) => feature !== "import_matching");
const AI_OFF = { outcome: "ai_off" };

const profile = (id: string) => ({
  id,
  label: `Sample ${id}`,
  base_url: `https://${id}.example.test`,
  check_path: "/check",
  request_path: "/run",
  no_training: true,
});
/** A hosted Hum, where AI is on at every site from the start. */
const cloud = parseAiConfig(
  {
    install: "cloud",
    managed: profile("managed"),
    providers: [profile("provider"), profile("other")],
    agents: [profile("agent")],
  },
  {
    HUM_AI_MANAGED_KEY: "managed-sample-key",
    HUM_AI_SECRET_KEY: randomBytes(32).toString("base64"),
  },
);

type MatchingHow = [
  id?: string,
  who?: Record<string, string>,
  app?: Pick<ReturnType<typeof createApp>, "request">,
];

/** Every id Ask Hum offers, chosen, or no match for an import's columns. */
const answerTo = (request: string) => {
  const { feature, data } = JSON.parse(request);
  return feature === "import_matching"
    ? { proposals: [] }
    : { facts: data.sources.map((text: string) => JSON.parse(text).id) };
};

describe("Ask Hum on an import waits for an Admin to turn import matching on (#1498)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  /** The import each site starts with, so it can be asked about and summed up. */
  const imported = new Map<
    string,
    {
      review: ImportReview & { preview: ImportPreview };
      report: ImportReport | null;
    }
  >();

  interface Install {
    ai: Pick<
      ReturnType<typeof createAiService>,
      "view" | "setFeature" | "setProvider"
    >;
    gateway: AiGateway;
    config: AiConfig;
    /** Every request body its provider got. */
    requests: string[];
  }
  let selfHost: Install;
  let hosted: Install;

  /** Reviews the files, does `between`, then imports them. */
  async function importInto(site: string, between?: () => Promise<unknown>) {
    const preview = await t.imports.preview(t.sam, site, body);
    assert.ok("outcomes" in preview, JSON.stringify(preview));
    const review = {
      uploads: [
        await opened(places, { header_row: 1, kinds: ["location"] }),
        await opened(machines, { header_row: 1, kinds: ["asset"] }),
      ],
      open: [],
      preview,
    };
    imported.set(site, { review, report: null });
    await between?.();
    const report = await t.imports.run(t.sam, site, {
      ...body,
      id: randomUUID(),
      digest: preview.digest,
    });
    assert.ok("outcomes" in report, JSON.stringify(report));
    imported.set(site, { review, report });
    return site;
  }
  /** A site as Hum leaves it, with no AI setting ever saved. */
  const newSite = async () =>
    importInto(
      (
        await t.h.createSite(
          `Plant ${randomUUID().slice(0, 8)}`,
          [t.sam],
          ["Admin"],
        )
      ).id,
    );
  /** A site on its own Hum, whose Admin has only connected the loopback provider. */
  const connectedSite = async () =>
    importInto(await t.newSite({ matching: false }));

  const reviewOf = (site: string) => {
    const found = imported.get(site);
    assert.ok(found);
    return found.review;
  };
  const reportOf = (site: string) => {
    const found = imported.get(site);
    assert.ok(found?.report);
    return found.report;
  };
  /** Each asker saw the disclosure of the settings as they are now. */
  const asker = async (site: string, config = t.config) => ({
    person: t.sam,
    site,
    disclosure: await disclosureAt(t.h.appPool, config, t.sam, site),
  });
  const jobs = {
    review: async (
      on: Partial<ImportAskOn> &
        Pick<Install, "gateway"> & { config?: AiConfig },
      site: string,
    ) =>
      askAboutImport(
        { pool: t.h.appPool, ...on },
        {
          ...(await asker(site, on.config)),
          question: "Which rows have errors?",
          read: async () => reviewOf(site),
        },
      ),
    summary: async (
      on: Partial<ImportAskOn> &
        Pick<Install, "gateway"> & { config?: AiConfig },
      site: string,
    ) =>
      summariseImport(
        { pool: t.h.appPool, ...on, imports: t.imports },
        { ...(await asker(site, on.config)), id: reportOf(site).id },
      ),
  };

  const said = (result: ImportAskAnswer) =>
    "error" in result
      ? result.error
      : result.outcome === "try_again"
        ? result.why
        : result.outcome;
  /** The three ways an import reaches the site's AI, and what each one says. */
  const paths = {
    matching: async (site: string, ...how: MatchingHow) => {
      const { body } = await t.ask(site, [await asked(places)], ...how);
      return (
        body.error ?? (body.outcome === "proposals" ? "answered" : body.why)
      );
    },
    review: async (site: string) => said(await jobs.review(selfHost, site)),
    summary: async (site: string) => said(await jobs.summary(selfHost, site)),
  };
  const everyPath = Object.keys(paths) as (keyof typeof paths)[];
  const proposalSets = (site: string) =>
    count(
      t.h.pool,
      "SELECT count(*) AS n FROM import_proposal_set WHERE site_id = $1",
      [site],
    );

  /** Nothing goes out for either job, though all else that Ask Hum needs is on. */
  async function assertOff(
    { gateway, config, requests }: Install,
    site: string,
  ) {
    assert.equal(await gateway.ready(site, "ask_hum"), true);
    const before = requests.length;
    for (const job of [jobs.review, jobs.summary])
      for (const on of [
        gateway,
        // Hum's own early check passes, so only the gateway's can stop it.
        { ...gateway, ready: async () => true },
      ])
        assert.deepEqual(await job({ gateway: on, config }, site), AI_OFF);
    assert.equal(requests.length, before, "a request was sent");
  }
  async function assertOn(
    { gateway, config, requests }: Install,
    site: string,
  ) {
    for (const job of [jobs.review, jobs.summary]) {
      const before = requests.length;
      const result = await job({ gateway, config }, site);
      assert.ok("outcome" in result && result.outcome === "answered");
      assert.equal(requests.length, before + 1);
    }
  }

  const row = async (site: string) =>
    (
      await t.h.pool.query<{ id: string; features: Record<string, unknown> }>(
        "SELECT id, features FROM site_ai_setting WHERE site_id = $1",
        [site],
      )
    ).rows[0];
  /** Puts any JSON in the site's switches, as a hand-made row may hold. */
  async function store(site: string, features: unknown) {
    const saved = await row(site);
    assert.ok(saved);
    await withActor(t.h.pool, t.h.admin, (tx) =>
      updateRecord(tx, "site_ai_setting", saved.id, {
        features: JSON.stringify(features),
      }),
    );
  }
  async function switchTo(
    { ai }: Install,
    site: string,
    feature: AiFeature,
    on: boolean,
  ) {
    const saved = await ai.setFeature(t.sam, site, feature, on);
    assert.ok(!("error" in saved), JSON.stringify(saved));
  }
  async function connect(
    { ai }: Install,
    site: string,
    change: Omit<Parameters<Install["ai"]["setProvider"]>[3], "version">,
  ) {
    const view = await ai.view(t.sam, site);
    assert.ok(!("error" in view));
    const saved = await ai.setProvider(t.sam, site, true, {
      version: view.version,
      ...change,
    });
    assert.ok(!("error" in saved), JSON.stringify(saved));
  }

  const choosesAll = () =>
    t.hold((res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(answerTo(t.requests.at(-1) ?? "")));
    });

  before(async () => {
    t = await startImportAi();
    choosesAll();
    selfHost = {
      ai: t.ai,
      gateway: t.gateway,
      config: t.config,
      requests: t.requests,
    };
    const requests: string[] = [];
    const provider: typeof fetch = async (input, init) => {
      if (!String(input).endsWith("/run")) return new Response();
      requests.push(String(init?.body));
      return Response.json(answerTo(String(init?.body)));
    };
    const on = { pool: t.h.appPool, config: cloud, fetch: provider };
    hosted = {
      ai: createAiService(on),
      gateway: createAiGateway(on),
      config: cloud,
      requests,
    };
  });
  after(() => t.close());

  it("sends nothing from a new site, hosted or not", async () => {
    const site = await newSite();
    assert.equal(await row(site), undefined);
    await assertOff(hosted, site);
    assert.equal(await row(site), undefined, "asking saved a setting");

    const connected = await connectedSite();
    assert.deepEqual((await row(connected))?.features, {});
    await assertOff(selfHost, connected);
    assert.deepEqual((await row(connected))?.features, {});
  });

  for (const [where, install, start] of [
    ["its own Hum", () => selfHost, connectedSite],
    ["a hosted Hum", () => hosted, newSite],
  ] as const) {
    it(`sends nothing as each other feature is turned on, on ${where}`, async () => {
      const site = await start();
      const set: Partial<Record<AiFeature, boolean>> = {};
      for (const feature of others)
        for (const on of [false, true]) {
          await switchTo(install(), site, feature, on);
          set[feature] = on;
          assert.deepEqual((await row(site))?.features, set);
          if (set.ask_hum !== false) await assertOff(install(), site);
        }
      assert.deepEqual(Object.keys(set).sort(), [...others].sort());
    });

    it(`sends once a site's Admin turns it on, for that site only, on ${where}`, async () => {
      const site = await start();
      const second = await start();
      await switchTo(install(), site, "import_matching", true);
      await assertOn(install(), site);
      await assertOff(install(), second);
      assert.notEqual(
        (await row(second))?.features.import_matching,
        true,
        "one site's switch reached another",
      );
    });
  }

  it("sends nothing as a provider is added or changed", async () => {
    const site = await newSite();
    await switchTo(hosted, site, "report_drafts", false);
    const secret = "sample-secret-value";
    for (const change of [
      { mode: "own_key", profile_id: "provider", secret },
      { mode: "own_key", profile_id: "other", secret },
      { mode: "own_agent", profile_id: "agent", secret },
      { mode: "on" },
    ] as const) {
      await connect(hosted, site, change);
      assert.deepEqual((await row(site))?.features, { report_drafts: false });
      await assertOff(hosted, site);
    }

    const connected = await connectedSite();
    await connect(selfHost, connected, { mode: "off" });
    await connect(selfHost, connected, {
      mode: "local",
      profile_id: "plant-model",
    });
    assert.deepEqual((await row(connected))?.features, {});
    await assertOff(selfHost, connected);
  });

  it("sends only when the stored switch is exactly true", async () => {
    const site = await connectedSite();
    for (const import_matching of [false, null, "true", 1, "", 0, [true], {}]) {
      const features = { ask_hum: true, import_matching };
      await store(site, features);
      assert.deepEqual((await row(site))?.features, features);
      await assertOff(selfHost, site);
      assert.equal(await paths.matching(site), "ai_off");
      assert.equal(t.requests.length, 0);
    }
    // The database takes any value for a switch, but only an object of them.
    for (const features of [["import_matching"], true, "import_matching", null])
      await assert.rejects(store(site, features), { code: "23514" });
    await store(site, { ask_hum: true, import_matching: true });
    await assertOn(selfHost, site);
    assert.equal(await paths.matching(site), "answered");
  });

  it("can't be turned on by anyone but the site's Admin", async () => {
    const site = await connectedSite();
    const person = await t.h.person("Vic Sample");
    const elsewhere = await t.ai.setFeature(
      person,
      site,
      "import_matching",
      true,
    );
    assert.deepEqual(elsewhere, { error: "not_found" });
    await withActor(t.h.pool, t.h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: roles.filter((role) => role !== "Admin"),
      }),
    );
    assert.deepEqual(
      await t.ai.setFeature(person, site, "import_matching", true),
      { error: "not_allowed" },
    );
    assert.deepEqual((await row(site))?.features, {});
    await assertOff(selfHost, site);
  });

  it("sends nothing more once it is turned off, part way through a review", async () => {
    const site = await connectedSite();
    await switchTo(selfHost, site, "import_matching", true);
    const first = await jobs.review(selfHost, site);
    assert.ok("outcome" in first && first.outcome === "answered");
    await switchTo(selfHost, site, "import_matching", false);
    await assertOff(selfHost, site);
  });

  for (const job of ["review", "summary"] as const)
    for (const why of ["bad_status", "timed_out"] as const)
      it(`sends no retry of the ${job} after ${why}, once it is turned off`, async () => {
        const site = await connectedSite();
        await switchTo(selfHost, site, "import_matching", true);
        t.reply(
          { facts: [] },
          why === "bad_status" ? 500 : 200,
          why === "timed_out"
            ? () => new Promise((done) => setTimeout(done, 400))
            : undefined,
        );
        const limit = why === "timed_out" ? { limitMs: 150 } : {};
        try {
          assert.deepEqual(
            await jobs[job]({ gateway: t.gateway, ...limit }, site),
            {
              outcome: "try_again",
              why,
            },
          );
          assert.equal(t.requests.length, 1);
        } finally {
          choosesAll();
        }
        await switchTo(selfHost, site, "import_matching", false);
        await assertOff(selfHost, site);
        assert.equal(t.requests.length, 1);
      });

  for (const why of ["bad_status", "timed_out"] as const)
    it(`sends no retry of matching after ${why}, once it is turned off`, async () => {
      const site = await connectedSite();
      await switchTo(selfHost, site, "import_matching", true);
      const app = createApp({
        checkDatabase: async () => ({ version: "test" }),
        services: services(t.h.appPool, undefined, undefined, undefined, {
          config: t.config,
          fetch,
          ...(why === "timed_out" && { limitMs: 150 }),
        }) as never,
      });
      t.reply(
        { proposals: [] },
        why === "bad_status" ? 500 : 200,
        why === "timed_out"
          ? () => new Promise((done) => setTimeout(done, 400))
          : undefined,
      );
      const id = randomUUID();
      try {
        assert.equal(await paths.matching(site, id, t.headers, app), why);
      } finally {
        choosesAll();
      }
      await switchTo(selfHost, site, "import_matching", false);
      for (const again of [id, randomUUID()])
        assert.equal(
          await paths.matching(site, again, t.headers, app),
          "ai_off",
        );
      assert.equal(t.requests.length, 1);
      assert.equal(await proposalSets(site), 0);
    });

  const membership = async (site: string) =>
    (
      await t.h.pool.query<{ id: string }>(
        `SELECT id FROM site_member
         WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL`,
        [site, t.sam],
      )
    ).rows[0]?.id ?? "";

  for (const path of everyPath)
    it(`follows each change back and forth, for ${path}`, async () => {
      const site = await connectedSite();
      const matching = (on: boolean) => () =>
        switchTo(selfHost, site, "import_matching", on);
      const siteAi = (on: boolean) => () =>
        connect(
          selfHost,
          site,
          on ? { mode: "local", profile_id: "plant-model" } : { mode: "off" },
        );
      const asAdmin = (change: Parameters<typeof withActor<unknown>>[2]) =>
        withActor<unknown>(t.h.pool, t.h.admin, change);
      const role = (to: string) => async () => {
        const id = await membership(site);
        await asAdmin((tx) =>
          updateRecord(tx, "site_member", id, { roles: [to] }),
        );
      };
      const steps: [
        what: string,
        change: () => Promise<unknown>,
        says: string,
      ][] = [
        ["matching on", matching(true), "answered"],
        ["matching off", matching(false), "ai_off"],
        ["matching on again", matching(true), "answered"],
        ["its key gone", () => store(site, { ask_hum: true }), "ai_off"],
        ["matching on once more", matching(true), "answered"],
        ["site AI off", siteAi(false), "ai_off"],
        ["site AI on, matching left on", siteAi(true), "answered"],
        ["the role taken away", role("Planner"), "role_refused"],
        ["the role given back", role("Admin"), "answered"],
        [
          "the site taken away",
          async () => {
            const id = await membership(site);
            await asAdmin((tx) => removeRecord(tx, "site_member", id));
          },
          "not_found",
        ],
        [
          "the site given back",
          () =>
            asAdmin((tx) =>
              createRecord(tx, "site_member", {
                site_id: site,
                person_id: t.sam,
                roles: ["Admin"],
              }),
            ),
          "answered",
        ],
        ["matching off again", matching(false), "ai_off"],
        ["site AI off, matching left off", siteAi(false), "ai_off"],
        ["site AI on, matching left off", siteAi(true), "ai_off"],
      ];
      for (const [what, change, says] of steps) {
        const before = t.requests.length;
        await change();
        assert.equal(await paths[path](site), says, what);
        assert.equal(
          t.requests.length - before,
          says === "answered" ? 1 : 0,
          what,
        );
      }
    });

  /** Until this many statements wait for a lock, one of them on `relation` when it is named. */
  async function waiting(n: number, relation: string | null = null) {
    for (let look = 0; look < 250; look++) {
      const blocked = await count(
        t.h.pool,
        `SELECT count(DISTINCT pid) AS n FROM pg_locks WHERE NOT granted
           AND pid IN (SELECT pid FROM pg_stat_activity
             WHERE datname = current_database())
           AND ($1::text IS NULL OR relation = to_regclass($1))`,
        [relation],
      );
      if (blocked >= n) return;
      await new Promise((done) => setTimeout(done, 20));
    }
    assert.fail(`${n} statements never waited`);
  }

  for (const job of ["ask", "summary"])
    it(`sends no ${job} request after sign-out while waiting for AI settings`, async () => {
      const site = await importInto(await t.newSite());
      const disclosure = await t.told(site);
      const who = t.h.bearer((await t.h.signIn(t.sam)).token);
      const path = job === "ask" ? "ask" : `${reportOf(site).id}/summary`;
      const request =
        job === "ask"
          ? {
              disclosure,
              question: "What is left to decide?",
              files: [{ ...places, sources: [{ sheet: null, header_row: 1 }] }],
              plan: null,
              open: [],
            }
          : { disclosure };
      const settings = await t.h.pool.connect();
      try {
        await settings.query("BEGIN");
        await settings.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('ai_setting:' || $1, 0))",
          [site],
        );
        const pending = t.call(
          "POST",
          `/api/sites/${site}/imports/${path}`,
          request,
          who,
        );
        await waiting(1);
        const out = await t.call("POST", "/api/auth/sign-out", {}, who);
        assert.equal(out.status, 204);
        await settings.query("COMMIT");
        assert.deepEqual(await pending, {
          status: 401,
          body: { error: "signed_out" },
        });
        assert.equal(t.requests.length, 0);
      } finally {
        settings.release(true);
      }
    });

  for (const path of everyPath)
    it(`holds a person's role until the request has started, not for its answer, for ${path}`, async () => {
      const site = await connectedSite();
      await switchTo(selfHost, site, "import_matching", true);
      const member = await membership(site);
      const settings = await t.h.pool.connect();
      const members = await t.h.pool.connect();
      let reached = false;
      let removal: Promise<unknown> = Promise.resolve();
      // The provider answers only once the role is gone.
      t.hold(async (res) => {
        await removal;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(answerTo(t.requests.at(-1) ?? "")));
      });
      try {
        await settings.query("BEGIN");
        await settings.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('ai_setting:' || $1, 0))",
          [site],
        );
        const answer = paths[path](site);
        await waiting(1);
        // Its own checks are done. Stop the gateway as it reads the role it holds.
        await members.query("BEGIN");
        await members.query("LOCK TABLE site_member IN ACCESS EXCLUSIVE MODE");
        await settings.query("COMMIT");
        await waiting(1, "site_member");
        removal = withActor(t.h.pool, t.h.admin, async (tx) => {
          await lockPerson(tx, t.sam);
          reached = true;
          await updateRecord(tx, "site_member", member, { roles: ["Planner"] });
        });
        await waiting(2);
        assert.equal(reached, false, "the role wasn't held");
        assert.equal(t.requests.length, 0);
        await members.query("COMMIT");
        assert.equal(await answer, "role_refused");
        assert.equal(t.requests.length, 1);
        assert.equal(await proposalSets(site), 0);
      } finally {
        choosesAll();
        settings.release();
        members.release();
      }
    });

  it("stores no proposals when a removal is being saved as the reply arrives", async () => {
    const site = await connectedSite();
    await switchTo(selfHost, site, "import_matching", true);
    const member = await membership(site);
    let removal: Promise<unknown> = Promise.resolve();
    t.hold(async (res) => {
      // Only the storing step waits for this. Any check before it still sees the old role.
      await new Promise<void>((begun) => {
        removal = withActor(t.h.pool, t.h.admin, async (tx) => {
          await lockPerson(tx, t.sam);
          await updateRecord(tx, "site_member", member, { roles: ["Planner"] });
          begun();
          await waiting(1);
        });
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(answerTo(t.requests.at(-1) ?? "")));
    });
    try {
      assert.equal(await paths.matching(site), "role_refused");
      await removal;
    } finally {
      choosesAll();
    }
    assert.equal(t.requests.length, 1);
    assert.equal(await proposalSets(site), 0);
  });

  it("sends no summary of an import reviewed while it was on", async () => {
    const site = await t.newSite({ matching: false });
    await switchTo(selfHost, site, "import_matching", true);
    await importInto(site, async () => {
      const asked = await jobs.review(selfHost, site);
      assert.ok("outcome" in asked && asked.outcome === "answered");
    });
    await switchTo(selfHost, site, "import_matching", false);
    assert.deepEqual(await jobs.summary(selfHost, site), AI_OFF);
    assert.equal(t.requests.length, 1);
  });

  it("leaves Ask Hum's own switch in charge of itself", async () => {
    const site = await connectedSite();
    await switchTo(selfHost, site, "import_matching", true);
    await switchTo(selfHost, site, "ask_hum", false);
    for (const job of [jobs.review, jobs.summary])
      for (const gateway of [
        t.gateway,
        { ...t.gateway, ready: async () => true },
      ])
        assert.deepEqual(await job({ gateway }, site), AI_OFF);
    assert.equal(t.requests.length, 0);
    assert.equal(await paths.matching(site), "answered");
    assert.equal(t.requests.length, 1);
  });

  it("leaves every step by hand the same, on or off", async () => {
    const steps = async (matching: boolean) => {
      const site = await connectedSite();
      if (matching) {
        await switchTo(selfHost, site, "import_matching", true);
        await assertOn(selfHost, site);
        assert.equal(await paths.matching(site), "answered");
      } else {
        await assertOff(selfHost, site);
        assert.equal(await paths.matching(site), "ai_off");
      }
      const sent = t.requests.length;
      const call = async (method: string, path: string, body?: unknown) => {
        const res = await t.call(method, `/api/sites/${site}/${path}`, body);
        assert.ok(res.status < 300, `${path} ${JSON.stringify(res.body)}`);
        return res.body;
      };
      const name = `Layout ${randomUUID()}`;
      const file = csv(
        "more.csv",
        "ID,Name,Location\nP1,Coil pump rebuilt,Coil Bay\nP3,Coil clip,Coil Bay\nP4,,Coil Bay\n",
      );
      const read = await call("POST", "imports/read", file);
      const from = {
        continues: reportOf(site).id,
        continues_file: "machines.csv",
      };
      const byHand = {
        files: [
          {
            ...file,
            sources: [
              { sheet: null, header_row: 1, mappings: [assets], ...from },
            ],
          },
        ],
      };
      const preview = await call("POST", "imports/preview", byHand);
      const report = await call("POST", "imports", {
        ...byHand,
        id: randomUUID(),
        digest: preview.digest,
        save: [{ sources: ["more.csv"], name }],
      });
      const saved = (await call("GET", "import-matches")).find(
        (set: { name: string }) => set.name === name,
      );
      const again = await call("POST", "imports/preview", {
        files: [
          {
            ...file,
            sources: [
              { sheet: null, header_row: 1, mappings: saved.mappings, ...from },
            ],
          },
        ],
      });
      const opens = [];
      for (const { record_id } of report.outcomes) {
        const { rows } = await t.h.pool.query<{ name: string }>(
          "SELECT name FROM asset WHERE id = $1::uuid AND site_id = $2",
          [record_id, site],
        );
        opens.push(rows[0]?.name ?? null);
      }
      const undo = `imports/${report.id}/undo`;
      const plan = await call("GET", undo);
      const undone = await call("POST", undo, { digest: plan.digest });
      const after = await call("POST", "imports/preview", byHand);
      assert.equal(t.requests.length, sent, "a step by hand sent something");
      const all = {
        read,
        preview,
        report,
        saved,
        again,
        opens,
        plan,
        undone,
        after,
      };
      return {
        // Only what every site and run has its own of.
        same: JSON.parse(
          JSON.stringify(all)
            .replaceAll(name, "Layout")
            .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "id")
            .replace(/\b[0-9a-f]{64}\b/g, "digest")
            .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time"),
        ),
        ...all,
      };
    };
    const off = await steps(false);
    assert.deepEqual(off.same, (await steps(true)).same);
    const counts = {
      new: 1,
      refreshed: 1,
      no_change: 0,
      skipped: 0,
      left_out: 0,
      error: 1,
    };
    assert.deepEqual(off.preview.counts, counts);
    assert.deepEqual(off.report.counts, counts);
    assert.deepEqual(off.opens, ["Coil pump rebuilt", "Coil clip", null]);
    assert.equal(off.again.counts.no_change, 2);
    assert.equal(off.plan.removed, 1);
    assert.ok(off.undone.undone);
    // Undo put the refreshed asset's own name back (#1506).
    assert.deepEqual(off.after.counts, counts);
  });
});
