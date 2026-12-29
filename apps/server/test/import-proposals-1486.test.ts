import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { serve } from "@hono/node-server";
import { removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type ImportProposalColumn,
  type ImportProposalFile,
  type ImportProposalSheet,
  type ImportProposalsRequest,
  type ImportUpload,
  importByHandReasons,
  importTryAgainReasons,
  parseAgentWithKey,
  parseImportPreview,
  parseImportReport,
  parseSavedMatches,
  roles,
  saidToSend,
} from "@hum/session";
import { createApp } from "../src/app.ts";
import { MCP_TOOL_NAMES } from "../src/mcp.ts";
import { MCP_READS } from "../src/mcp-reads.ts";
import { HEADINGS, readClosedBody } from "./import-ai-closed-set.ts";
import { asked, csv, startImportAi, workbook } from "./import-ai-harness.ts";
import { count, type HarnessAi, services } from "./sync-harness.ts";

type Files = ImportProposalsRequest["files"];
type Headers = Record<string, string>;

const because = (target: string) => `Its heading fits ${target}.`;
const proposal = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: because(target),
});
const look = (target: string, ...values: string[]) => ({
  group: "needs_a_look",
  values,
  reason: because(target),
});
const cantPlace = { group: "cant_place" };

const BY_HAND = { try_again: false, by_hand: true };
const BOTH = { try_again: true, by_hand: true };
const NEITHER = { try_again: false, by_hand: false };

const sheetsOf = (files: ImportProposalFile[]) =>
  files.flatMap((f) => f.sheets);
const columnsOf = ({ columns }: ImportProposalSheet) =>
  columns.map(({ proposal, manual }: ImportProposalColumn) =>
    proposal?.group === "needs_a_look"
      ? proposal.values.join()
      : (proposal?.group ?? manual),
  );

const pumps = csv(
  "Vexa pumps.csv",
  "ID,Name,Installation Date,Steps\n1,Coil pump,2024-03-18,1. Stop pump. 2. Drain it.\n2,Quench fan,2023-11-02,",
);
const pumpReply = {
  proposals: [
    proposal("f1s1", "asset"),
    proposal("f1s1c2", "asset.name"),
    proposal("f1s1c3", "asset.installed_on"),
  ],
};

describe("asking for import proposals over HTTP (#1486)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;
  let ada: Headers;

  const imports = (at = site) => `/api/sites/${at}/imports`;
  const stored = async () =>
    (
      await t.h.pool.query(`SELECT
        (SELECT count(*) FROM import_proposal_set)::int AS sets,
        (SELECT count(*) FROM import_proposal_claim)::int AS claims,
        (SELECT count(*) FROM import_proposal_decision)::int AS decisions,
        (SELECT count(*) FROM audit_entry
          WHERE table_name LIKE 'import%')::int AS audit`)
    ).rows[0];

  /** Another Hum on the same database: other AI destinations, or none. */
  const other = (ai?: HarnessAi) =>
    createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: services(
        t.h.appPool,
        undefined,
        undefined,
        undefined,
        ai,
      ) as never,
    });

  /** The rest of an import by hand, from the sheets an answer gave. */
  async function finish(upload: ImportUpload, answer: ImportProposalFile[]) {
    const sheet = answer[0]?.sheets[0];
    assert.ok(sheet);
    const files = [
      {
        ...upload,
        sources: [
          {
            sheet: sheet.sheet,
            header_row: sheet.header_row,
            mappings: [
              {
                kind: "location",
                columns: sheet.columns.map(({ heading }) =>
                  heading === "Name" ? "name" : null,
                ),
                identify: null,
              },
            ],
          },
        ],
      },
    ];
    const seen = await t.call("POST", `${imports()}/preview`, { files });
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    const made = await t.call("POST", imports(), {
      files,
      id: randomUUID(),
      digest: parseImportPreview(seen.body).digest,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return parseImportReport(made.body).counts.new;
  }

  before(async () => {
    t = await startImportAi();
    ada = t.h.bearer((await t.h.signIn(t.h.admin)).token);
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
    t.reply({ proposals: [] });
  });

  it("asks about CSV and Excel files at once and gives every sheet back in its place", async () => {
    const book = workbook("Vexa register.xlsx", [
      ["Vexa cover", [["Coil Bay"], ["Printed for Quillbeam"]]],
      [
        "Vexa assets",
        [
          ["Exported from the old system"],
          [],
          ["Status", "Installation Date", "Status", "Supervisor Name"],
          ["Open", "2024-03-18", "Zorbel", "Vexa"],
        ],
      ],
      ["Vexa rooms", [["Name"], ["Resin Annex"]]],
      ["Vexa notes", [["Name"], ["x"]]],
    ]);
    t.reply({
      proposals: [
        proposal("f2", "MaintainX"),
        ...pumpReply.proposals,
        proposal("f2s2", "asset"),
        proposal("f2s2c2", "asset.installed_on"),
      ],
    });
    const id = randomUUID();
    const { status, body } = await t.ask(
      site,
      [
        await asked(pumps),
        await asked(
          book,
          { header_row: null },
          { header_row: 3 },
          { skip: "by_hand" },
          { skip: "left_out" },
        ),
      ],
      id,
    );
    assert.equal(status, 200, JSON.stringify(body));
    const { files, ...rest } = body;
    assert.deepEqual(rest, {
      id,
      outcome: "proposals",
      why: null,
      proposals: id,
      offer: BY_HAND,
      types: [],
    });
    assert.deepEqual(files[0], {
      id: "f1",
      system: null,
      sheets: [
        {
          id: "f1s1",
          sheet: null,
          header_row: 1,
          state: "asked",
          problem: null,
          confirmed: [],
          kinds: look("f1s1", "asset"),
          split: null,
          parents: null,
          mapped: null,
          columns: [
            ["ID", cantPlace, null],
            ["Name", cantPlace, null],
            ["Installation Date", look("f1s1c3", "asset.installed_on"), null],
            ["Steps", null, "procedure"],
          ].map(([heading, proposal, manual], index) => ({
            index,
            id: `f1s1c${index + 1}`,
            heading,
            proposal,
            values: [],
            manual,
          })),
        },
      ],
    });
    assert.deepEqual(files[1].system, {
      name: "MaintainX",
      reason: because("f2"),
    });
    assert.deepEqual(
      files[1].sheets.map((s: ImportProposalSheet) => [
        s.id,
        s.sheet,
        s.header_row,
        s.state,
        s.problem,
        columnsOf(s),
      ]),
      [
        ["f2s1", "Vexa cover", null, "unreadable", "no_header", []],
        [
          "f2s2",
          "Vexa assets",
          3,
          "asked",
          null,
          ["cant_place", "asset.installed_on", "cant_place", "unreadable"],
        ],
        ["f2s3", "Vexa rooms", 1, "by_hand", null, [null]],
        ["f2s4", "Vexa notes", 1, "left_out", null, [null]],
      ],
    );
    assert.equal(t.requests.length, 1);
    const sent = readClosedBody(t.requests[0] ?? "");
    assert.deepEqual(
      sent.map(({ id }) => id),
      ["f1s1c1", "f1s1c2", "f1s1c3", "f2s2c1", "f2s2c2", "f2s2c3"],
    );
    assert.doesNotMatch(t.requests.join(), /vexa|quillbeam|zorbel|\.csv|xlsx/i);
    // Nothing in an answer says Hum is sure.
    assert.doesNotMatch(JSON.stringify(body), /sure|certain|confiden/i);
    // A repeat gives each reason again, word for word.
    const again = await t.ask(
      site,
      [
        await asked(pumps),
        await asked(
          book,
          { header_row: null },
          { header_row: 3 },
          { skip: "by_hand" },
          { skip: "left_out" },
        ),
      ],
      id,
    );
    assert.deepEqual(again.body, body);
    assert.equal(t.requests.length, 1);
  });

  it("returns exactly the answer README documents", async () => {
    const readme = readFileSync(
      new URL("../../../README.md", import.meta.url),
      "utf8",
    );
    const documented = readme
      .split("\n### Import proposals\n")[1]
      ?.split("```json\n")[1]
      ?.split("\n```")[0];
    t.reply({
      proposals: [
        { ...proposal("f1", "MaintainX"), reason: "Its headings match." },
        {
          ...proposal("f1s2", "asset"),
          reason: "Its headings name an asset.",
        },
        {
          ...proposal("f1s2c4", "asset.installed_on"),
          reason: "The heading is installation date.",
        },
      ],
    });
    const book = workbook("pumps.xlsx", [
      ["Cover", [["Coil Bay pumps"], ["Winter list"]]],
      [
        "Pumps",
        [
          ["Asset ID", "Asset Name", "Steps", "Installation Date"],
          [
            "PMP-204",
            "Coil pump",
            "1. Stop pump.\n2. Check guard.",
            "2024-03-18",
          ],
        ],
      ],
    ]);
    const { body } = await t.ask(
      site,
      [await asked(book, { header_row: null })],
      JSON.parse(documented ?? "").id,
    );
    assert.equal(JSON.stringify(body, null, 2), documented);
  });

  it("proposes a split only from a column Hum finds itself, and takes rows that hold both kinds without one", async () => {
    const both = ["location", "asset"];
    const words = csv(
      "a.csv",
      "Type,Name\nEquipment,Coil pump\nLocation,Coil Bay\n,Zorbel\nASSETS,Quench fan",
    );
    t.reply({
      proposals: [
        proposal("f1s1", ...both),
        proposal("f1s1c2", "location.name", "asset.name"),
      ],
    });
    const first = await t.ask(site, [await asked(words)]);
    assert.deepEqual(first.body.files[0].sheets[0].split, {
      group: "needs_a_look",
      column: 0,
      choices: [
        { value: "Equipment", kind: "asset" },
        { value: "Location", kind: "location" },
        { value: "ASSETS", kind: "asset" },
      ],
      blank: 1,
      reason: "kind_words",
    });

    for (const file of [
      "Type,Name\nAsset,Coil pump\nLocation,Coil Bay\nPump,Zorbel",
      "Type,Name\nAsset,Coil pump\nEquipment,Zorbel",
      "Name,Location\nCoil pump,Coil Bay",
    ]) {
      const { body } = await t.ask(site, [await asked(csv("a.csv", file))]);
      assert.equal(body.outcome, "proposals");
      assert.deepEqual(body.files[0].sheets[0].kinds, look("f1s1", ...both));
      assert.equal(body.files[0].sheets[0].split, null, file);
    }
    // Parts and people split the same way, and take fields of their own kinds.
    const stores = ["part", "person"];
    t.reply({
      proposals: [
        proposal("f1s1", ...stores),
        proposal("f1s1c2", "part.name", "person.name"),
        proposal("f1s1c3", "person.email", "person.rate"),
        proposal("f1s1c4", "part.unit_cost", "person.rate"),
      ],
    });
    const more = await t.ask(site, [
      await asked(
        csv(
          "a.csv",
          "Type,Name,Email,Cost\nPart,Coil seal,,2.50\nPerson,Vexa,vexa@example.com,41",
        ),
      ),
    ]);
    const [mixed] = sheetsOf(more.body.files);
    assert.deepEqual(mixed?.kinds, look("f1s1", ...stores));
    assert.deepEqual(mixed?.split?.choices, [
      { value: "Part", kind: "part" },
      { value: "Person", kind: "person" },
    ]);
    // Two fields of one kind for a column are refused, so a person maps it.
    assert.deepEqual(
      mixed?.columns.map(({ proposal }) => proposal),
      [
        { group: "cant_place" },
        { group: "cant_place" },
        { group: "cant_place" },
        look("f1s1c4", "part.unit_cost", "person.rate"),
      ],
    );
    assert.doesNotMatch(t.requests.at(-1) ?? "", /Coil seal|Vexa|vexa@/);

    // The person's own kinds are not a proposal, and still find the split.
    const { body } = await t.ask(site, [
      await asked(words, { kinds: ["asset", "location"] }),
    ]);
    const [sheet] = sheetsOf(body.files);
    assert.deepEqual([sheet?.confirmed, sheet?.kinds], [both, null]);
    assert.equal(sheet?.split?.column, 0);
    const alone = await t.ask(site, [await asked(words, { kinds: ["asset"] })]);
    assert.equal(alone.body.files[0].sheets[0].split, null);
  });

  it("loads a saved match itself, sends nothing for its sheet and asks about the others", async () => {
    const mapping = {
      kind: "location",
      columns: [null, "name", null, null],
      identify: 0,
    };
    const files = [
      {
        ...pumps,
        sources: [{ sheet: null, header_row: 1, mappings: [mapping] }],
      },
    ];
    const seen = await t.call("POST", `${imports()}/preview`, { files });
    const name = `Pumps ${randomUUID()}`;
    const made = await t.call("POST", imports(), {
      files,
      id: randomUUID(),
      digest: seen.body.digest,
      save: [{ sources: [pumps.file_name], name }],
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const sets = await t.call("GET", `/api/sites/${site}/import-matches`);
    const matches = parseSavedMatches(sets.body).find(
      (set) => set.name === name,
    )?.id;
    assert.ok(matches);

    const alone = await t.ask(site, [await asked(pumps, { matches })]);
    assert.equal(alone.status, 200);
    assert.deepEqual(
      [alone.body.outcome, alone.body.why, alone.body.offer],
      ["by_hand", "nothing_to_send", BY_HAND],
    );
    assert.deepEqual(alone.body.files[0].sheets[0].mapped, {
      mappings: [mapping],
    });
    assert.equal(t.requests.length, 0);

    const rooms = csv("rooms.csv", "Name\nResin Annex");
    t.reply({ proposals: [proposal("f2s1", "location")] });
    const beside = await t.ask(site, [
      await asked(pumps, { matches }),
      await asked(rooms),
    ]);
    assert.deepEqual(
      sheetsOf(beside.body.files).map(({ id, state, mapped }) => [
        id,
        state,
        mapped !== null,
      ]),
      [
        ["f1s1", "mapped", true],
        ["f2s1", "asked", false],
      ],
    );
    assert.deepEqual(
      readClosedBody(t.requests[0] ?? "").map(({ id }) => id),
      ["f2s1c1"],
    );

    t.requests.length = 0;
    for (const [upload, set] of [
      [rooms, matches],
      [pumps, randomUUID()],
    ] as const) {
      const wrong = await t.ask(site, [await asked(upload, { matches: set })]);
      assert.deepEqual(
        [wrong.status, wrong.body.error, wrong.body.offer],
        [409, "matches_taken", BY_HAND],
      );
      assert.equal(wrong.body.files[0].sheets[0].state, "by_hand");
    }
    assert.equal(t.requests.length, 0);
  });

  it("refuses anything but files and choices, and sends nothing for it", async () => {
    const good = await asked(pumps);
    const [source] = good.sources;
    const change = (extra: object) => [
      { ...good, sources: [{ ...source, ...extra }] },
    ];
    const id = randomUUID();
    const disclosure = await t.told(site);
    const wrong: unknown[] = [
      null,
      [],
      { id },
      { id, disclosure, files: [] },
      { id: "1", disclosure, files: [good] },
      { disclosure, files: [good] },
      { id, files: [good] },
      ...[null, 1, "", disclosure.slice(1), disclosure.toUpperCase()].map(
        (other) => ({ id, disclosure: other, files: [good] }),
      ),
      ...["headings", "samples", "vocabulary", "payload", "data", "digest"].map(
        (key) => ({ id, disclosure, files: [good], [key]: [] }),
      ),
      ...["headers", "rows", "system", "mapping"].map((key) => ({
        id,
        disclosure,
        files: [{ ...good, [key]: [] }],
      })),
      ...[
        { mappings: [] },
        { mapped: { mappings: [] } },
        { samples: [] },
        { fields: ["asset.name"] },
        { left_out: true },
        { sheet: "Vexa" },
        { sheet: 1 },
        { header_row: 0 },
        { header_row: 11 },
        { header_row: 1.5 },
        { header_row: "1" },
        { kinds: [] },
        { kinds: ["pm"] },
        { kinds: ["asset", "asset"] },
        { kinds: "asset" },
        { skip: "later" },
        { skip: "by_hand", kinds: ["asset"] },
        { matches: "saved" },
        { matches: randomUUID(), skip: "left_out" },
      ].map((extra) => ({ id, disclosure, files: change(extra) })),
      { id, disclosure, files: [{ ...good, sources: [] }] },
      { id, disclosure, files: [{ ...good, sources: [source, source] }] },
    ];
    for (const body of wrong) {
      const res = await t.call("POST", `${imports()}/proposals`, body);
      assert.equal(res.status, 400, JSON.stringify(body)?.slice(0, 200));
      assert.deepEqual(res.body, {
        error: "bad_request",
        offer: BY_HAND,
        files: [],
      });
    }
    const files: [Files, number, object][] = [
      [
        [good, good],
        422,
        { error: "file", source: pumps.file_name, problem: "duplicate_file" },
      ],
      [
        [await asked(csv("a.csv", `Name\n${"x\n".repeat(1001)}`))].flatMap(
          (file) => [file, { ...file, file_name: "b.csv" }],
        ),
        422,
        { error: "file", problem: "too_many_rows" },
      ],
      [
        [{ ...good, file: Buffer.alloc(5_300_000, "x").toString("base64") }],
        422,
        { error: "file", problem: "too_large" },
      ],
    ];
    for (const [sent, status, refusal] of files) {
      const res = await t.ask(site, sent);
      assert.equal(res.status, status, JSON.stringify(res.body));
      const { offer, files, source, ...error } = res.body;
      assert.deepEqual([offer, files], [NEITHER, []]);
      const { source: expected, ...rest } = refusal as { source?: string };
      assert.deepEqual(error, rest);
      if (expected) assert.equal(source, expected);
    }
    assert.equal(t.requests.length, 0);
    assert.equal((await stored()).claims, 0);
  });

  it("answers only a person who may import there, and no key over HTTP or MCP", async () => {
    const files = [await asked(pumps)];
    const signedOut = await t.ask(site, files, randomUUID(), {});
    assert.equal(signedOut.status, 401);

    const elsewhere = (await t.h.createSite("Vexa plant", [])).id;
    assert.equal((await t.ask(elsewhere, files)).status, 404);
    assert.equal((await t.ask(randomUUID(), files)).status, 404);

    for (const role of roles.filter((role) => role !== "Admin")) {
      const person = await t.h.person(`Mona ${randomUUID().slice(0, 8)}`);
      await withActor(t.h.pool, t.h.admin, (tx) =>
        tx.client.query(
          "INSERT INTO site_member (site_id, person_id, roles) VALUES ($1, $2, $3)",
          [site, person, [role]],
        ),
      );
      const mona = t.h.bearer((await t.h.signIn(person)).token);
      const res = await t.ask(site, files, randomUUID(), mona);
      // A site a Requester only sends requests to isn't theirs to see.
      assert.equal(res.status, role === "Requester" ? 404 : 403, role);
      assert.ok(!("outcome" in res.body), role);
    }

    for (const kind of ["agent", "integration"]) {
      const added = await t.call(
        "POST",
        "/api/agents",
        {
          kind,
          name: `Import ${kind} ${randomUUID().slice(0, 6)}`,
          acts_for_id: null,
          sites: [{ site_id: site, roles: ["Admin"] }],
          company_role: null,
        },
        ada,
      );
      assert.equal(added.status, 201, JSON.stringify(added.body));
      const key = {
        authorization: `Bearer ${parseAgentWithKey(added.body).key.key}`,
      };
      const works = await t.call(
        "GET",
        `/api/sites/${site}/locations`,
        undefined,
        key,
      );
      assert.equal(works.status, 200, `the ${kind}'s key works`);
      const refused = await t.ask(site, files, randomUUID(), key);
      assert.deepEqual(
        [refused.status, refused.body.error],
        [403, "person_only"],
      );
      const tool = await t.h.app.request("http://hum.test/api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
          ...key,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "propose_import_matches",
            arguments: { site_id: site, files },
          },
        }),
      });
      const said = await tool.text();
      assert.match(said, /error/i);
      assert.doesNotMatch(said, /needs_a_look|outcome/);
    }
    assert.deepEqual(
      [...MCP_TOOL_NAMES, ...MCP_READS.map((read) => read.path)].filter(
        (name) => /import/i.test(name),
      ),
      [],
    );
    assert.equal(t.requests.length, 0);
    assert.equal(
      await count(
        t.h.pool,
        "SELECT count(*) AS n FROM import_proposal_set WHERE site_id = $1",
        [site],
      ),
      0,
    );
  });

  it("gives no proposals and stores nothing once access or the feature is gone, before the send or during it", async () => {
    const member = async () =>
      (
        await t.h.pool.query<{ id: string }>(
          "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
          [site, t.sam],
        )
      ).rows[0]?.id ?? "";
    const changes: [string, () => Promise<unknown>, number, unknown][] = [
      [
        "role",
        async () => {
          const id = await member();
          await withActor(t.h.pool, t.h.admin, (tx) =>
            updateRecord(tx, "site_member", id, { roles: ["Planner"] }),
          );
        },
        403,
        "role_refused",
      ],
      [
        "access",
        async () => {
          const id = await member();
          await withActor(t.h.pool, t.h.admin, (tx) =>
            removeRecord(tx, "site_member", id),
          );
        },
        404,
        "not_found",
      ],
      [
        "feature",
        () => t.ai.setFeature(t.sam, site, "import_matching", false),
        200,
        ["ai_off", BY_HAND],
      ],
      [
        "provider",
        async () => {
          const view = await t.ai.view(t.sam, site);
          assert.ok(!("error" in view));
          await t.ai.setProvider(t.sam, site, true, {
            version: view.version,
            mode: "off",
          });
        },
        200,
        ["ai_off", BY_HAND],
      ],
    ];
    for (const [name, change, status, said] of changes)
      for (const during of [false, true]) {
        const where = `${name}, ${during ? "during" : "before"}`;
        site = await t.newSite();
        const earlier = await stored();
        // Switching off waits for a send to get its headers, so it lands here.
        t.hold(async (res) => {
          res.writeHead(200).flushHeaders();
          if (during) await change();
          res.end(JSON.stringify(pumpReply));
        });
        if (!during) await change();
        const id = randomUUID();
        const res = await t.ask(site, [await asked(pumps)], id);
        assert.equal(res.status, status, where);
        const { body } = res;
        // Before it runs the route, Hum's access gate answers as for any route.
        const refusal = during ? { offer: NEITHER, files: [] } : {};
        if (body.error)
          assert.deepEqual(body, { error: said, ...refusal }, where);
        else assert.deepEqual([body.why, body.offer], said, where);
        assert.doesNotMatch(JSON.stringify(body), /needs_a_look/, where);
        if (status === 200)
          assert.equal(body.files[0].sheets[0].columns.length, 4, where);
        assert.equal(t.requests.length, during ? 1 : 0, where);
        const now = await stored();
        assert.deepEqual(
          [now.sets, now.claims],
          [earlier.sets, earlier.claims],
          where,
        );
      }
  });

  it("keeps nothing of an answer that an Admin's Off was already waiting for", async () => {
    const none = await stored();
    let off: Promise<unknown> = Promise.resolve();
    t.reply(pumpReply, 200, async () => {
      off = t.ai.setFeature(t.sam, site, "import_matching", false);
      let waiting = 0;
      while (!waiting) {
        await new Promise((done) => setTimeout(done, 20));
        waiting = await count(
          t.h.pool,
          "SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted",
        );
      }
    });
    const { body } = await t.ask(site, [await asked(pumps)]);
    await off;
    assert.deepEqual([body.why, body.offer], ["ai_off", BY_HAND]);
    const now = await stored();
    assert.deepEqual([now.sets, now.claims], [none.sets, none.claims]);
    assert.equal(t.requests.length, 1);
  });

  it("gives a stored answer to nobody who has lost access since", async () => {
    t.reply(pumpReply);
    const id = randomUUID();
    const files = [await asked(pumps)];
    const answer = await t.ask(site, files, id);
    assert.equal(answer.body.outcome, "proposals");
    const { rows } = await t.h.pool.query(
      "SELECT id FROM site_member WHERE site_id = $1",
      [site],
    );
    await withActor(t.h.pool, t.h.admin, (tx) =>
      updateRecord(tx, "site_member", rows[0].id, { roles: ["Viewer"] }),
    );
    const again = await t.ask(site, files, id);
    assert.equal(again.status, 403);
    assert.doesNotMatch(JSON.stringify(again.body), /needs_a_look/);
    await withActor(t.h.pool, t.h.admin, (tx) =>
      updateRecord(tx, "site_member", rows[0].id, { roles: ["Admin"] }),
    );
    assert.deepEqual((await t.ask(site, files, id)).body, answer.body);
    assert.equal(t.requests.length, 1);
  });

  it("gives no stored answer while import matching is off, and the same one once it is on again", async () => {
    t.reply(pumpReply);
    const id = randomUUID();
    const files = [await asked(pumps)];
    const answer = await t.ask(site, files, id);
    assert.equal(answer.body.outcome, "proposals");
    const set = async () =>
      (
        await t.h.pool.query(
          "SELECT * FROM import_proposal_set WHERE id = $1",
          [id],
        )
      ).rows;
    const kept = await set();
    const siteAi = async (mode: "off" | "local") => {
      const view = await t.ai.view(t.sam, site);
      assert.ok(!("error" in view));
      await t.ai.setProvider(t.sam, site, true, {
        version: view.version,
        mode,
        ...(mode === "local" && { profile_id: "plant-model" }),
      });
    };
    const switched = (on: boolean) => () =>
      t.ai.setFeature(t.sam, site, "import_matching", on);
    const nothing = async () => {};
    const gone = other({ config: { ...t.config, localServers: [] }, fetch });
    for (const [name, off, on, app] of [
      ["feature off", switched(false), switched(true), t.h.app],
      ["site AI off", () => siteAi("off"), () => siteAi("local"), t.h.app],
      ["destination gone", nothing, nothing, gone],
      ["no AI on this Hum", nothing, nothing, other()],
    ] as const) {
      await off();
      const { status, body } = await t.ask(site, files, id, t.headers, app);
      assert.equal(status, 200, name);
      assert.deepEqual(
        [body.id, body.outcome, body.why, body.proposals, body.offer],
        [id, "by_hand", "ai_off", null, BY_HAND],
        name,
      );
      assert.doesNotMatch(
        JSON.stringify(body),
        /needs_a_look|cant_place|heading fits/,
        name,
      );
      assert.equal(body.files[0].sheets[0].columns.length, 4, name);
      assert.deepEqual(await set(), kept, name);
      await on();
      assert.deepEqual((await t.ask(site, files, id)).body, answer.body, name);
    }
    assert.equal(t.requests.length, 1);
  });

  it("gives a copy that waited no stored answer once import matching is off", async () => {
    const files = [await asked(pumps)];
    t.reply(pumpReply);
    const earlier = randomUUID();
    await t.ask(site, files, earlier);
    let finish: () => void = () => {};
    const sent = new Promise<void>((done) => {
      t.hold((res) => {
        res.writeHead(200).flushHeaders();
        finish = () => res.end(JSON.stringify(pumpReply));
        done();
      });
    });
    const id = randomUUID();
    const first = t.ask(site, files, id);
    await sent;
    const copy = t.ask(site, files, id);
    await t.ai.setFeature(t.sam, site, "import_matching", false);
    // The answer lands under the id the copy is waiting for.
    await withActor(t.h.pool, t.h.admin, (tx) =>
      tx.client.query(
        `INSERT INTO import_proposal_set (id, site_id, files, request_digest,
           profile_id, profile_label, sent_digest)
         SELECT c.id, s.site_id, s.files, c.request_digest, s.profile_id,
           s.profile_label, s.sent_digest
         FROM import_proposal_set s, import_proposal_claim c
         WHERE s.id = $1 AND c.id = $2`,
        [earlier, id],
      ),
    );
    const { body } = await copy;
    finish();
    assert.deepEqual(
      [body.outcome, body.why, body.proposals, body.offer],
      ["by_hand", "ai_off", null, BY_HAND],
    );
    assert.doesNotMatch(JSON.stringify(body), /needs_a_look/);
    assert.equal((await first).body.why, "ai_off");
    assert.equal(t.requests.length, 2);
  });

  it("offers by hand after every way a provider can fail, and the same id can ask again", async () => {
    const files = [await asked(pumps)];
    const id = randomUUID();
    const slow = other({ config: t.config, fetch, limitMs: 250 });
    const unreachable = other({
      config: t.config,
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    const none = await stored();
    const failures: [string, () => void, typeof slow?][] = [
      ["unreachable", () => {}, unreachable],
      ["timed_out", () => t.reply({}, 200, () => new Promise(() => {})), slow],
      ["bad_status", () => t.reply(pumpReply, 500)],
      ["bad_status", () => t.reply(pumpReply, 404)],
      ["unreadable_reply", () => t.reply('{"proposals":[')],
      ["unreadable_reply", () => t.reply("null")],
      ["unreadable_reply", () => t.reply({ proposals: "none" })],
      ["unreadable_reply", () => t.reply({ ...pumpReply, certified: true })],
      [
        "unreadable_reply",
        () =>
          t.reply({ proposals: Array(5000).fill(proposal("f1s1", "asset")) }),
      ],
    ];
    for (const [why, fail, app] of failures) {
      fail();
      const { status, body } = await t.ask(site, files, id, t.headers, app);
      assert.equal(status, 200, why);
      assert.deepEqual(
        [body.outcome, body.why, body.offer, body.proposals],
        ["try_again", why, BOTH, null],
      );
      assert.ok((importTryAgainReasons as readonly string[]).includes(why));
      const [sheet] = sheetsOf(body.files);
      assert.ok(sheet);
      assert.equal(sheet.state, "asked");
      assert.deepEqual(columnsOf(sheet), [null, null, null, null]);
      assert.deepEqual(await stored(), none, why);
    }
    const failed = await t.ask(site, files, id);
    assert.equal(await finish(pumps, failed.body.files), 2);

    t.reply(pumpReply);
    assert.equal((await t.ask(site, files, id)).body.outcome, "proposals");
  });

  it("refuses single proposals that claim too much and keeps the rest", async () => {
    t.reply({
      proposals: [
        proposal("f1", "Vexa Quillbeam"),
        proposal("f1s1", "asset"),
        proposal("f1s1c3", "asset.installed_on"),
        { ...proposal("f1s1c1", "asset.installed_on"), group: "Hum is sure" },
        proposal("f1s1c4", "asset.make"),
      ],
    });
    const { body } = await t.ask(site, [await asked(pumps)]);
    assert.equal(body.files[0].system, null);
    assert.deepEqual(columnsOf(body.files[0].sheets[0]), [
      "cant_place",
      "cant_place",
      "asset.installed_on",
      "procedure",
    ]);
    assert.doesNotMatch(JSON.stringify(body), /Vexa/);
  });

  it("refuses a proposal whose reason is unsafe to keep or show, and keeps the rest", async () => {
    for (const reason of [
      "Its heading\nfits.",
      "Its heading\u0000 fits.",
      "Its heading\u009b fits.",
      "Its heading \ud800 fits.",
      "x".repeat(501),
      "1. Close the valve. 2. Lock it out.",
    ]) {
      const id = randomUUID();
      const [kinds, name] = pumpReply.proposals;
      t.reply({ proposals: [kinds, { ...name, reason }] });
      const { status, body } = await t.ask(site, [await asked(pumps)], id);
      assert.equal(status, 200, JSON.stringify(reason));
      assert.equal(body.outcome, "proposals");
      const [sheet] = body.files[0].sheets;
      assert.deepEqual(sheet.kinds, look("f1s1", "asset"));
      assert.deepEqual(sheet.columns[1].proposal, cantPlace);
    }
    const reason = "é".repeat(500);
    t.reply({ proposals: [{ ...proposal("f1s1", "asset"), reason }] });
    const { body } = await t.ask(site, [await asked(pumps)]);
    assert.equal(body.files[0].sheets[0].kinds.reason, reason);
  });

  it("needs no provider to go on by hand with AI off", async () => {
    const files = [await asked(pumps)];
    for (const app of [other(), other({ config: t.config, fetch })]) {
      site = await t.newSite({ matching: false });
      const off = await t.ask(site, files, randomUUID(), t.headers, app);
      assert.deepEqual(
        [off.status, off.body.outcome, off.body.why, off.body.offer],
        [200, "by_hand", "ai_off", BY_HAND],
      );
      assert.equal(await finish(pumps, off.body.files), 2);
    }
    assert.equal(t.requests.length, 0);
  });

  it("sends a file that is too wide or too long nowhere, and says so", async () => {
    const headings = [...HEADINGS].slice(0, 151);
    const wide = (name: string, width: number) =>
      csv(
        name,
        `${headings.slice(0, width).join()}\n${headings
          .slice(0, width)
          .map(() => "x")
          .join()}`,
      );
    const statuses = Array.from({ length: 150 }, () => "Status").join();
    const values = [
      ...["Open", "Closed", "On hold", "In progress", "Preventive maintenance"],
      ...["Predictive maintenance", "Reactive maintenance", "Electrical"],
      ...["Mechanical", "Hydraulic", "Pneumatic", "Instrumentation", "HVAC"],
      ...["Plumbing", "Equipment", "Work orders", "Quarterly", "Wednesday"],
    ];
    const long = csv(
      "long.csv",
      `${statuses}\n${values
        .concat(values.map((value) => value.toUpperCase()))
        .map((value) => Array(150).fill(value).join())
        .join("\n")}`,
    );
    const ask = async (...files: ImportUpload[]) => {
      t.requests.length = 0;
      const { body } = await t.ask(
        site,
        await Promise.all(files.map((file) => asked(file))),
      );
      return [body.outcome, body.why, t.requests.length, body.offer];
    };
    assert.deepEqual(await ask(wide("a.csv", 150), wide("b.csv", 150)), [
      "proposals",
      null,
      1,
      BY_HAND,
    ]);
    assert.deepEqual(await ask(wide("a.csv", 150), wide("b.csv", 151)), [
      "by_hand",
      "too_large",
      0,
      BY_HAND,
    ]);
    const [outcome] = await ask(long);
    assert.equal(outcome, "proposals");
    assert.ok(Buffer.byteLength(t.requests[0] ?? "") <= 256 * 1024 + 100);
    assert.ok(importByHandReasons.includes("too_large"));
  });

  it("asks once for a request id, whether it repeats later or at the same time", async () => {
    t.reply(pumpReply, 200, () => new Promise((done) => setTimeout(done, 300)));
    const files = [await asked(pumps)];
    const id = randomUUID();
    const together = await Promise.all(
      Array.from({ length: 5 }, () => t.ask(site, files, id)),
    );
    const later = await t.ask(site, files, id.toUpperCase());
    for (const { status, body } of [...together, later]) {
      assert.equal(status, 200);
      assert.deepEqual(body, together[0]?.body);
    }
    assert.equal(together[0]?.body.outcome, "proposals");
    assert.equal(t.requests.length, 1);

    const changed = [await asked(pumps, { kinds: ["asset"] })];
    const otherFile = [await asked(csv("a.csv", "Name\nZorbel"))];
    for (const [sent, who, at] of [
      [changed, t.headers, site],
      [otherFile, t.headers, site],
      [files, ada, site],
    ] as const) {
      const taken = await t.ask(at, sent, id, who);
      assert.deepEqual(
        [taken.status, taken.body.error, taken.body.offer],
        [409, "id_taken", BOTH],
      );
      assert.doesNotMatch(JSON.stringify(taken.body), /needs_a_look/);
    }
    assert.equal(t.requests.length, 1);
    assert.equal((await stored()).claims, 0);
  });

  it("lets a copy that waited try again when the first got no answer", async () => {
    t.reply({}, 500, () => new Promise((done) => setTimeout(done, 300)));
    const files = [await asked(pumps)];
    const id = randomUUID();
    const whys = (
      await Promise.all([t.ask(site, files, id), t.ask(site, files, id)])
    ).map(({ body }) => [body.outcome, body.why, body.offer.try_again]);
    assert.deepEqual(whys.sort(), [
      ["try_again", "bad_status", true],
      ["try_again", "not_answered", true],
    ]);
    assert.equal(t.requests.length, 1);
  });

  it("takes over the claim of a server that stopped, and no younger one", async () => {
    t.reply(pumpReply);
    const files = [await asked(pumps)];
    const id = randomUUID();
    const claimed = (age: string) =>
      t.h.pool.query(
        `INSERT INTO import_proposal_claim (id, request_digest, holder, claimed_at)
         VALUES ($1, $2, gen_random_uuid(), now() - $3::interval)
         ON CONFLICT (id) DO UPDATE SET claimed_at = excluded.claimed_at`,
        [id, "0".repeat(64), age],
      );
    await claimed("1 minute");
    assert.equal((await t.ask(site, files, id)).body.error, "id_taken");
    await claimed("3 minutes");
    assert.equal((await t.ask(site, files, id)).body.outcome, "proposals");
  });

  it("stops the send when the client goes away", async () => {
    let closed: () => void = () => {};
    const gone = new Promise<void>((done) => {
      closed = done;
    });
    let reached: () => void = () => {};
    const started = new Promise<void>((done) => {
      reached = done;
    });
    t.hold((res) => {
      res.on("close", closed);
      reached();
    });
    const none = await stored();
    const server = serve({ fetch: t.h.app.fetch, port: 0 });
    await new Promise((done) => server.once("listening", done));
    try {
      const { port } = server.address() as AddressInfo;
      const id = randomUUID();
      const req = http.request({
        port,
        method: "POST",
        path: `${imports()}/proposals`,
        headers: { "content-type": "application/json", ...t.headers },
      });
      req.on("error", () => {});
      req.end(
        JSON.stringify({
          id,
          disclosure: await t.told(site),
          sends: saidToSend("import_matching"),
          files: [await asked(pumps)],
        }),
      );
      await started;
      req.destroy();
      await gone;
      while ((await stored()).claims > none.claims)
        await new Promise((done) => setTimeout(done, 20));
      assert.deepEqual(await stored(), none);
      assert.equal(t.requests.length, 1);
    } finally {
      server.close();
    }
  });
});
