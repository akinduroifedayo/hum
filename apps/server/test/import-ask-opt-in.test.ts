import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AiFeature,
  aiFeatures,
  type ImportMapping,
  type ImportPreview,
  type ImportReport,
  roles,
} from "@hum/session";
import {
  type AiGateway,
  createAiGateway,
  createAiService,
  parseAiConfig,
} from "../src/ai.ts";
import {
  askAboutImport,
  type ImportAskOn,
  summariseImport,
} from "../src/import-ask.ts";
import type { ImportReview } from "../src/import-ask-facts.ts";
import { csv, opened, startImportAi } from "./import-ai-harness.ts";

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

/** Every id a request offers, chosen. */
const everyId = (request: string) => ({
  facts: JSON.parse(request).data.sources.map(
    (text: string) => JSON.parse(text).id,
  ),
});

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
    /** Every request body its provider got. */
    requests: string[];
  }
  let selfHost: Install;
  let hosted: Install;

  /** Reviews the files, does `between`, then imports them. */
  async function importInto(site: string, between?: () => Promise<unknown>) {
    const preview = await t.imports.preview(site, body);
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
  const jobs = {
    review: (
      on: Partial<ImportAskOn> & Pick<Install, "gateway">,
      site: string,
    ) =>
      askAboutImport(
        { pool: t.h.appPool, ...on },
        {
          person: t.sam,
          site,
          question: "Which rows have errors?",
          read: async () => reviewOf(site),
        },
      ),
    summary: (
      on: Partial<ImportAskOn> & Pick<Install, "gateway">,
      site: string,
    ) =>
      summariseImport(
        { pool: t.h.appPool, ...on, imports: t.imports },
        { person: t.sam, site, id: reportOf(site).id },
      ),
  };

  /** Nothing goes out for either job, though all else that Ask Hum needs is on. */
  async function assertOff({ gateway, requests }: Install, site: string) {
    assert.equal(await gateway.ready(site, "ask_hum"), true);
    const before = requests.length;
    for (const job of [jobs.review, jobs.summary])
      for (const on of [
        gateway,
        // Hum's own early check passes, so only the gateway's can stop it.
        { ...gateway, ready: async () => true },
      ])
        assert.deepEqual(await job({ gateway: on }, site), AI_OFF);
    assert.equal(requests.length, before, "a request was sent");
  }
  async function assertOn({ gateway, requests }: Install, site: string) {
    for (const job of [jobs.review, jobs.summary]) {
      const before = requests.length;
      const result = await job({ gateway }, site);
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
    t.reply({
      get facts() {
        return everyId(t.requests.at(-1) ?? "").facts;
      },
    });

  before(async () => {
    t = await startImportAi();
    choosesAll();
    selfHost = { ai: t.ai, gateway: t.gateway, requests: t.requests };
    const requests: string[] = [];
    const provider: typeof fetch = async (input, init) => {
      if (!String(input).endsWith("/run")) return new Response();
      requests.push(String(init?.body));
      return Response.json(everyId(String(init?.body)));
    };
    const on = { pool: t.h.appPool, config: cloud, fetch: provider };
    hosted = {
      ai: createAiService(on),
      gateway: createAiGateway(on),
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
    }
    // The database takes any value for a switch, but only an object of them.
    for (const features of [["import_matching"], true, "import_matching", null])
      await assert.rejects(store(site, features), { code: "23514" });
    await store(site, { ask_hum: true, import_matching: true });
    await assertOn(selfHost, site);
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
  });

  it("leaves the whole import working by hand", async () => {
    const byHand = async (matching: boolean) => {
      const site = await connectedSite();
      if (matching) {
        await switchTo(selfHost, site, "import_matching", true);
        await assertOn(selfHost, site);
      } else await assertOff(selfHost, site);
      const review = reviewOf(site);
      const report = reportOf(site);
      const again = await t.imports.preview(site, body);
      const read = await t.imports.report(site, report.id);
      assert.ok(read && "outcomes" in again);
      const outcomes = [];
      for (const { record_id, ...outcome } of read.outcomes) {
        const { rows } = await t.h.pool.query<{ name: string }>(
          `SELECT name FROM asset WHERE id = $1::uuid AND site_id = $2
           UNION ALL SELECT name FROM location WHERE id = $1::uuid AND site_id = $2`,
          [record_id, site],
        );
        outcomes.push({ ...outcome, opens: rows[0]?.name ?? null });
      }
      return {
        preview: { counts: review.preview.counts, of: review.preview.outcomes },
        again: { counts: again.counts, of: again.outcomes },
        report: { counts: read.counts, headers: read.headers, outcomes },
      };
    };
    const off = await byHand(false);
    assert.deepEqual(off, await byHand(true));
    assert.deepEqual(
      off.report.outcomes.map(({ result, opens }) => [result, opens]),
      [
        ["new", "Coil Bay"],
        ["error", null],
        ["new", "Coil pump"],
        ["error", null],
      ],
    );
    assert.equal(off.report.counts.new, 2);
    assert.equal(off.again.counts.no_change, 2);
  });
});
