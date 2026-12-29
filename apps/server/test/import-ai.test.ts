import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import { after, before, beforeEach, describe, it } from "node:test";
import { removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type ImportField,
  type ImportTable,
  readImportMapping,
} from "@hum/session";
import {
  type AiConfig,
  createAiGateway,
  createAiService,
  NO_AI,
  parseAiConfig,
} from "../src/ai.ts";
import { type ImportMatches, proposeImportMatches } from "../src/import-ai.ts";
import type {
  ConfirmedKinds,
  ImportAiFile,
  ImportAiVocabulary,
} from "../src/import-ai-input.ts";
import { planImport } from "../src/import-plan.ts";
import { ANSWERS, TYPES, WORDS } from "./import-ai-closed-set.ts";
import { disclosureAt } from "./import-ai-harness.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

function table(headers: string[], ...cells: string[][]): ImportTable {
  return {
    headers,
    header_row: 1,
    rows: cells.map((row, index) => ({ row: index + 2, cells: row })),
  };
}

const assets = table(
  ["Asset ID", "Asset Name", "Status", "Steps", "Installation Date"],
  [
    "PMP-204",
    "Coil pump",
    "Running",
    "1. Stop tumbler.\n2. Check guard.",
    "2024-03-18",
  ],
  ["FAN-7", "Quench fan", "Glintkiln hold", "", ""],
);
const locations = table(["Name"], ["Coil Bay"]);
const files: ImportAiFile[] = [{ sources: [assets, locations] }];
const vocabulary = {
  location: ["name", "parent"],
  asset: ["name", "location", "serial_number", "installed_on"],
  pm: ["name", "steps"],
};

/** README's request and reply for `files`. */
const [documentedRequest = "", documentedReply = ""] = (
  readFileSync(new URL("../../../README.md", import.meta.url), "utf8")
    .split("\n- **")
    .find((entry) => entry.startsWith("Import matching**")) ?? ""
)
  .split("```json\n")
  .slice(1)
  .map((block) => block.split("  ```")[0]?.replace(/^ {2}/gm, "").trim());

interface Claim {
  target: string;
  values: string[];
  reason: string;
}

const proposal = (target: string, ...values: string[]): Claim => ({
  target,
  values,
  reason: "Its heading fits.",
});

describe("asking the site's AI to match an import (#1486)", () => {
  let h: SyncHarness;
  let server: http.Server;
  let config: AiConfig;
  let ai: ReturnType<typeof createAiService>;
  let sam: string;
  let site: string;
  let requests: string[];
  let answer: (res: http.ServerResponse) => void | Promise<void>;

  const reply =
    (body: unknown, status = 200) =>
    (res: http.ServerResponse) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    };

  const propose = async (
    over: {
      person?: string;
      files?: readonly ImportAiFile[];
      vocabulary?: ImportAiVocabulary;
      confirmed?: ConfirmedKinds;
      signal?: AbortSignal;
    } = {},
    on: { config?: AiConfig; fetch?: typeof fetch; limitMs?: number } = {},
  ): Promise<ImportMatches> =>
    proposeImportMatches(
      {
        pool: h.appPool,
        gateway: createAiGateway({
          pool: h.appPool,
          config: on.config ?? config,
          ...(on.fetch && { fetch: on.fetch }),
        }),
        ...(on.limitMs && { limitMs: on.limitMs }),
      },
      {
        person: sam,
        site,
        disclosure: await disclosureAt(
          h.appPool,
          on.config ?? config,
          h.admin,
          site,
        ),
        files,
        vocabulary,
        ...over,
      },
    );

  /** What a reply's proposals became: the targets placed, and why others weren't. */
  async function outcomeOf(
    proposals: Claim[],
    over: Parameters<typeof propose>[0] = {},
  ) {
    answer = reply({ proposals });
    const result = await propose(over);
    assert.ok("outcome" in result && result.outcome === "proposals");
    return {
      placed: result.decisions
        .filter(({ group }) => group === "needs_a_look")
        .map(({ target }) => target),
      refused: result.refused.map(
        ({ index, why }) => `${proposals[index]?.target} ${why}`,
      ),
    };
  }

  const membership = async () =>
    (
      await h.pool.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [site, sam],
      )
    ).rows[0]?.id ?? "";

  const written = async () =>
    (
      await h.pool.query(`SELECT
        (SELECT count(*) FROM asset) AS assets,
        (SELECT count(*) FROM location) AS locations,
        (SELECT count(*) FROM import_batch) AS batches,
        (SELECT count(*) FROM audit_entry) AS audit`)
    ).rows[0];

  before(async () => {
    h = await startSyncHarness();
    sam = await h.person("Sam Sample");
    server = http.createServer((req, res) => {
      if (req.url === "/check") {
        res.end();
        return;
      }
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        requests.push(body);
        void answer(res);
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    config = parseAiConfig(
      {
        local_servers: [
          {
            id: "plant-model",
            label: "Plant model server",
            base_url: `http://127.0.0.1:${address.port}`,
            check_path: "/check",
            request_path: "/run",
            no_training: true,
          },
        ],
      },
      { HUM_AI_SECRET_KEY: randomBytes(32).toString("base64") },
    );
    ai = createAiService({ pool: h.appPool, config });
  });
  after(async () => {
    server.closeAllConnections();
    server.close();
    await h.close();
  });
  beforeEach(async () => {
    requests = [];
    answer = reply({ proposals: [] });
    site = (
      await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, [sam], ["Admin"])
    ).id;
    const on = await ai.setProvider(sam, site, true, {
      version: 0,
      mode: "local",
      profile_id: "plant-model",
    });
    assert.ok(!("error" in on), JSON.stringify(on));
    await ai.setFeature(sam, site, "import_matching", true);
  });

  it("sends exactly the request README documents, and places its reply", async () => {
    answer = reply(documentedReply);
    const before = await written();
    const result = await propose();
    assert.equal(requests.length, 1);
    const sent = JSON.parse(requests[0] ?? "");
    assert.equal(requests[0], JSON.stringify(sent));
    // README shows the start of the three lists that never change.
    const documented = JSON.parse(documentedRequest);
    for (const [list, whole] of [
      ["types", TYPES],
      ["words", WORDS],
      ["answers", ANSWERS],
    ] as const) {
      assert.deepEqual(sent.data[list], whole);
      const shown: string[] = documented.data[list];
      assert.ok(shown.length && shown.every((text) => whole.includes(text)));
      documented.data[list] = whole;
    }
    assert.equal(requests[0], JSON.stringify(documented));
    const given = JSON.parse(documentedReply).proposals;
    assert.deepEqual(result, {
      outcome: "proposals",
      decisions: [
        { group: "needs_a_look", ...given[0], heading_masked: null },
        { group: "needs_a_look", ...given[2], heading_masked: null },
        { group: "cant_place", target: "f1s1c1" },
        { group: "cant_place", target: "f1s1c2" },
        { group: "cant_place", target: "f1s1c3" },
        { group: "needs_a_look", ...given[1], heading_masked: false },
        { group: "cant_place", target: "f1s2c1" },
      ],
      systems: {},
      values: [],
      types: [],
      parents: [],
      manual: [{ id: "f1s1c4", why: "procedure" }],
      refused: [],
      receipt: {
        profile: { id: "plant-model", label: "Plant model server" },
        sha256: createHash("sha256")
          .update(requests[0] ?? "")
          .digest("hex"),
      },
    });
    assert.deepEqual(await written(), before);
  });

  it("sends the same bytes whatever a person confirmed", async () => {
    const choices: (ConfirmedKinds | undefined)[] = [
      undefined,
      {},
      { f1s1: ["asset"], f1s2: ["location"] },
      { f1s1: ["asset", "location"] },
      { f1s1: [], f1s2: [] },
    ];
    for (const confirmed of choices) await propose({ confirmed });
    assert.equal(requests.length, 5);
    assert.equal(new Set(requests).size, 1);
  });

  it("sends nothing while AI, the feature or the provider is off", async () => {
    await ai.setFeature(sam, site, "import_matching", false);
    assert.deepEqual(await propose(), { outcome: "by_hand", why: "ai_off" });
    await ai.setFeature(sam, site, "import_matching", true);
    assert.deepEqual(await propose({}, { config: NO_AI }), {
      outcome: "try_again",
      why: "unavailable",
    });
    const view = await ai.view(sam, site);
    assert.ok(!("error" in view));
    await ai.setProvider(sam, site, true, {
      version: view.version,
      mode: "off",
    });
    assert.deepEqual(await propose(), { outcome: "by_hand", why: "ai_off" });
    assert.deepEqual(requests, []);
  });

  it("sends nothing for someone who may not import there", async () => {
    const planner = await h.person("Pia Planner");
    const elsewhere = await h.person("Eli Elsewhere");
    await h.createSite("Other Plant", [elsewhere], ["Admin"]);
    const shared = await h.createSite("Shared Plant", [planner], ["Planner"]);
    assert.deepEqual(await propose({ person: elsewhere }), {
      error: "not_found",
    });
    site = shared.id;
    assert.deepEqual(await propose({ person: planner }), {
      error: "role_refused",
    });
    assert.deepEqual(requests, []);
  });

  it("sends nothing it can't read, can't use or was asked wrongly", async () => {
    const malformed = [{ sources: [{ headers: "Name" }] }];
    assert.deepEqual(
      await propose({ files: malformed as unknown as ImportAiFile[] }),
      { outcome: "by_hand", why: "malformed" },
    );
    for (const nothing of [
      { files: [] },
      { files: [{ sources: [table(["Steps", ""], ["Open", "Open"])] }] },
      { vocabulary: { safety_procedure: ["name"] } },
    ])
      assert.deepEqual(await propose(nothing), {
        outcome: "by_hand",
        why: "nothing_to_send",
      });
    const wrong: ConfirmedKinds[] = [
      { f1s3: ["asset"] },
      { f1: ["asset"] },
      { f1s1: ["asset", "vehicle"] },
      { f1s1: ["toString"] },
    ];
    for (const confirmed of wrong)
      assert.deepEqual(await propose({ confirmed }), { error: "bad_request" });
    assert.deepEqual(requests, []);
  });

  it("returns no proposals once access is lost while waiting", async () => {
    const member = await membership();
    answer = async (res) => {
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", member, { roles: ["Viewer"] }),
      );
      reply(documentedReply)(res);
    };
    assert.deepEqual(await propose(), { error: "role_refused" });
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member, { roles: ["Admin"] }),
    );
    answer = async (res) => {
      await withActor(h.pool, h.admin, (tx) =>
        removeRecord(tx, "site_member", member),
      );
      reply(documentedReply)(res);
    };
    assert.deepEqual(await propose(), { error: "not_found" });
    assert.equal(requests.length, 2);
  });

  it("says how a provider failed, and never throws for it", async () => {
    const why = async (...args: Parameters<typeof propose>) => {
      const result = await propose(...args);
      assert.ok("outcome" in result && result.outcome === "try_again");
      return result.why;
    };
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    assert.equal(await why({}, { fetch: down }), "unreachable");
    answer = () => {};
    assert.equal(await why({}, { limitMs: 200 }), "timed_out");
    answer = (res) => {
      res.writeHead(200);
      res.write('{"proposals":');
    };
    assert.equal(await why({}, { limitMs: 200 }), "timed_out");
    const left = new AbortController();
    answer = () => left.abort();
    assert.equal(await why({ signal: left.signal }), "cancelled");
    answer = reply({ proposals: [] }, 500);
    assert.equal(await why(), "bad_status");
    for (const body of [
      "not JSON",
      "null",
      { proposals: "none" },
      { proposals: [], certified: true },
      { proposals: Array(300).fill(proposal("f1s1", "asset")) },
    ]) {
      answer = reply(body);
      assert.equal(await why(), "unreadable_reply", JSON.stringify(body));
    }
  });

  it("refuses what a reply may not claim and keeps the rest", async () => {
    const kinds = [proposal("f1s1", "asset"), proposal("f1s2", "location")];
    const name = proposal("f1s1c2", "asset.name");
    const date = proposal("f1s1c5", "asset.installed_on");
    const placed = ["f1s1", "f1s2"];
    const claims: [Claim & Record<string, unknown>, string][] = [
      [{ ...date, group: "Hum is sure" }, "f1s1c5 malformed"],
      [{ ...date, confidence: 1 }, "f1s1c5 malformed"],
      [{ ...date, values: [] }, "f1s1c5 malformed"],
      [{ ...name }, "f1s1c2 not_formal"],
      [{ ...date, target: "f1s1c2" }, "f1s1c2 not_formal"],
      [{ ...proposal("f1s1c4", "pm.steps") }, "f1s1c4 manual_only"],
      [{ ...proposal("f1s1c2", "pm.steps") }, "f1s1c2 procedure"],
      [{ ...proposal("f1s1c2", "location.name") }, "f1s1c2 out_of_kind"],
      [{ ...proposal("f1s1c2", "asset.owner") }, "f1s1c2 unknown_value"],
      [{ ...proposal("f1s3", "asset") }, "f1s3 unknown_target"],
    ];
    for (const [claim, refused] of claims)
      assert.deepEqual(await outcomeOf([...kinds, claim]), {
        placed,
        refused: [refused],
      });
  });

  it("holds a reply to the kinds a person confirmed", async () => {
    const both = [
      proposal("f1s1", "asset"),
      proposal("f1s1c5", "asset.installed_on"),
    ];
    assert.deepEqual(await outcomeOf(both), {
      placed: ["f1s1", "f1s1c5"],
      refused: [],
    });
    for (const kinds of [["location"], []])
      assert.deepEqual(await outcomeOf(both, { confirmed: { f1s1: kinds } }), {
        placed: [],
        refused: ["f1s1 contradicts_confirmed", "f1s1c5 out_of_kind"],
      });
  });

  it("places a mixed sheet's column in several kinds, and picks no winner between columns", async () => {
    const over = {
      files: [
        {
          sources: [
            table(["Cost", "Unit cost", "Hourly rate"], ["1", "2", "3"]),
          ],
        },
      ],
      vocabulary: { part: ["unit_cost"], person: ["rate"] },
    };
    const mixed = proposal("f1s1", "part", "person");
    const both = proposal("f1s1c2", "part.unit_cost", "person.rate");
    assert.deepEqual(await outcomeOf([mixed, both], over), {
      placed: ["f1s1", "f1s1c2"],
      refused: [],
    });
    const cost = proposal("f1s1c1", "part.unit_cost");
    const rate = proposal("f1s1c3", "person.rate");
    for (const claims of [
      [cost, both],
      [both, cost],
      [cost, both, rate],
      [rate, both, cost],
    ])
      assert.deepEqual(await outcomeOf([mixed, ...claims], over), {
        placed: ["f1s1"],
        refused: claims.map(({ target }) => `${target} competing`),
      });
  });

  it("assigns nothing: only what a person decides forms the mapping", async () => {
    const source = structuredClone(files);
    const before = await written();
    answer = reply({
      proposals: [
        proposal("f1s1", "asset"),
        proposal("f1s1c5", "asset.installed_on"),
      ],
    });
    const result = await propose();
    assert.ok("outcome" in result && result.outcome === "proposals");
    assert.deepEqual(files, source);
    assert.deepEqual(await written(), before);

    const decided: Record<string, "accept" | "reject" | { edit: ImportField }> =
      {
        f1s1c1: { edit: "serial_number" },
        f1s1c2: { edit: "name" },
        f1s1c3: "reject",
        f1s1c5: "accept",
      };
    const columns = assets.headers.map((_, at): string | null => {
      const id = `f1s1c${at + 1}`;
      const choice = decided[id];
      if (!choice || choice === "reject") return null;
      if (choice !== "accept") return choice.edit;
      const found = result.decisions.find(({ target }) => target === id);
      assert.ok(found?.group === "needs_a_look");
      return found.values[0]?.replace("asset.", "") ?? null;
    });
    assert.deepEqual(
      readImportMapping({ kind: "asset", columns, identify: 0 }, 5),
      {
        kind: "asset",
        columns: ["serial_number", "name", null, null, "installed_on"],
        identify: 0,
      },
    );
    assert.equal(requests.length, 1);
  });

  it("leaves the whole import to do by hand while the provider is down", async () => {
    const source = structuredClone(files);
    answer = reply("", 503);
    assert.deepEqual(await propose(), {
      outcome: "try_again",
      why: "bad_status",
    });
    assert.deepEqual(files, source);
    const mapping = readImportMapping(
      { kind: "location", columns: ["name"], identify: null },
      1,
    );
    assert.ok(mapping);
    const { outcomes } = planImport(locations, mapping, {
      locations: [],
      assets: [],
    });
    assert.deepEqual(
      outcomes.map(({ name, result }) => ({ name, result })),
      [{ name: "Coil Bay", result: "new" }],
    );
  });
});
