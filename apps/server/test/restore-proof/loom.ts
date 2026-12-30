import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { saidToSend } from "@hum/session";
import type { Pool } from "pg";
import { createAiService, parseAiConfig } from "../../src/ai.ts";
import { readClosedBody } from "../import-ai-closed-set.ts";
import { disclosureAt } from "../import-ai-harness.ts";
import { csv as table } from "../import-runner.ts";
import { importsAt } from "../restore-imports.ts";
import type { HarnessAi, SyncHarness } from "../sync-harness.ts";
import { Answer } from "./answer.ts";

const sheet = (name: string, rows: string[][]) => ({
  file_name: name,
  file: Buffer.from(table(name, rows).bytes).toString("base64"),
});
const mapped = (
  file: ReturnType<typeof sheet>,
  mappings: object[],
  more = {},
) => ({
  ...file,
  sources: [{ sheet: null, header_row: 1, mappings, ...more }],
});
const WAITING_TEXT = "  1. Isolate Ω\r\n\t2. 锁定  ";
/** Words of the files that no AI may get, and no stored answer may keep. */
const PRIVATE_WORDS =
  /harrowgate|vexler|weave bay|shuttle|hg-204|up-north|up-south|up-register|isolate/i;

/** What each file's proposals came to. The first two files are copies of one another. */
const DECISIONS = [
  ["f1s1", "kinds", "rejected", null],
  ["f1s1", "split", "rejected", null],
  ["f1s1c3", "field", "rejected", null],
  ["f2s1", "kinds", "accepted", ["location", "part"]],
  [
    "f2s1",
    "split",
    "accepted",
    {
      column: "f2s1c1",
      choices: [
        { kind: "location", value: "location" },
        { kind: "part", value: "part" },
      ],
    },
  ],
  ["f2s1c3", "field", "accepted", ["part.stock_unit"]],
  [
    "f2s1c3v1",
    "value",
    "accepted",
    { value: "pcs", means: ["part.stock_unit:each"] },
  ],
  ["f3s1", "parents", "accepted", { column: "f3s1c1" }],
  ["f3s1:motor", "type", "edited", { contains: "other", type: "01" }],
  ["f3s1:pump", "type", "accepted", { contains: "pump", type: "02" }],
];
const says = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "UP Its heading fits.",
});
const PROPOSALS = [
  ...["f1s1", "f2s1"].flatMap((at) => [
    says(at, "location", "part"),
    says(`${at}c3`, "part.stock_unit"),
    says(`${at}c3v1`, "unit:each"),
  ]),
  says("word:pump", "asset_type:02"),
  says("word:motor", "asset_type:01"),
  says("f3s1:parents", "f3s1c1"),
];

/** A provider that answers with those proposals, keeps every request it gets and counts its health checks. */
export function mockProvider(): {
  ai: HarnessAi;
  sent: string[];
  checks: () => number;
} {
  const sent: string[] = [];
  let checks = 0;
  return {
    sent,
    checks: () => checks,
    ai: {
      config: parseAiConfig(
        {
          local_servers: [
            {
              id: "up-model",
              label: "UP model server",
              base_url: "http://127.0.0.1:9",
              check_path: "/check",
              request_path: "/run",
              no_training: true,
            },
          ],
        },
        { HUM_AI_SECRET_KEY: randomBytes(32).toString("base64") },
      ),
      fetch: async (_url, init) => {
        if (init?.method !== "POST") {
          checks++;
          return new Response();
        }
        sent.push(String(init.body));
        const { data } = JSON.parse(String(init.body));
        if (data.sources)
          return Response.json({
            facts: data.sources.map((source: string) => JSON.parse(source).id),
          });
        return Response.json({ proposals: PROPOSALS });
      },
    },
  };
}

export async function enableMatching(
  h: SyncHarness,
  site: string,
  ai: HarnessAi,
) {
  const settings = createAiService({ pool: h.appPool, ...ai });
  const view = await settings.setProvider(h.admin, site, true, {
    version: 0,
    mode: "local",
    profile_id: "up-model",
  });
  assert.ok(!("error" in view));
  const shown = await settings.setFeature(
    h.admin,
    site,
    "import_matching",
    true,
  );
  assert.ok("import_disclosure" in shown && shown.import_disclosure);
  return shown.import_disclosure;
}

export async function seedLoom(
  h: SyncHarness,
  model: ReturnType<typeof mockProvider>,
) {
  const { id: site } = await h.createSite("UP Loom Shed", []);
  const disclosure = await enableMatching(h, site, model.ai);
  const on = await importsAt(
    h.appPool,
    site,
    undefined,
    randomUUID(),
    undefined,
    model.ai,
  );
  // Two copies of one list, and a register whose kind a person had confirmed.
  const list = [
    ["Type", "Name", "Unit"],
    ["Location", "Weave bay", ""],
    ["Part", "Shuttle tip", "pcs"],
  ];
  const [north, south] = [
    sheet("up-north.csv", list),
    sheet("up-south.csv", list),
  ];
  const register = sheet("up-register.csv", [
    ["ID", "Asset Name", "Area", "Vexler tally", "Procedure"],
    ["HG-204", "Harrowgate coolant pump", "Weave bay", "4", WAITING_TEXT],
    ["HG-204-MTR", "Harrowgate drive motor", "Weave bay", "6", ""],
    ["HG-300", "Harrowgate beam", "Weave bay", "", ""],
  ]);
  const source = { sheet: null, header_row: 1 };
  const question = {
    id: randomUUID(),
    disclosure,
    sends: saidToSend("import_matching"),
    files: [
      { ...north, sources: [source] },
      { ...south, sources: [source] },
      { ...register, sources: [{ ...source, kinds: ["asset"] }] },
    ],
  };

  const path = `/api/sites/${site}/imports/proposals`;
  const answer = await on.call(path, question);
  assert.equal(new Answer(answer, path).get("outcome").text(), "proposals");
  const { rows: types } = await h.pool.query<{ name: string; id: string }>(
    `SELECT t.name, t.id FROM asset_type t JOIN site s USING (organisation_id)
     WHERE s.id = $1 AND t.name IN ('Pump', 'Motor')`,
    [site],
  );
  const typeOf = (name: string) => {
    const id = types.find((type) => type.name === name)?.id;
    assert.ok(id, name);
    return id;
  };
  const registerColumns = [null, "name", "location", null, null];
  const first = await on.send(
    {
      files: [
        mapped(
          south,
          [
            { kind: "location", columns: [null, "name", null], identify: null },
            {
              kind: "part",
              columns: [null, "name", "stock_unit"],
              identify: null,
              rules: [{ column: 2, matches: [{ from: "pcs", to: "each" }] }],
            },
          ],
          {
            split: {
              column: 0,
              choices: [
                { value: "Location", kind: "location" },
                { value: "Part", kind: "part" },
              ],
            },
          },
        ),
        mapped(register, [
          {
            kind: "asset",
            columns: registerColumns,
            identify: 0,
            types: {
              rules: [
                { contains: "pump", type: typeOf("Pump"), proposed: "pump" },
                {
                  contains: "drive motor",
                  type: typeOf("Motor"),
                  proposed: "motor",
                },
              ],
            },
            parents: { column: 0 },
          },
        ]),
      ],
    },
    // The page names the copy it sends, since their bytes can't.
    { proposals: question.id, proposal_files: ["f2", "f3"] },
  );
  assert.equal(first.counts.new, 5, JSON.stringify(first.outcomes));
  assert.equal(model.sent.length, 1);
  const sent = model.sent[0] ?? "";
  readClosedBody(sent);
  assert.doesNotMatch(sent, PRIVATE_WORDS);
  async function verify(pool: Pool) {
    const saved = await pool.query(
      `SELECT files,types FROM import_proposal_set WHERE id=$1 AND created_by=$2`,
      [question.id, h.admin],
    );
    assert.equal(saved.rowCount, 1);
    assert.doesNotMatch(JSON.stringify(saved.rows), PRIVATE_WORDS);
    const [one, two] = saved.rows[0].files;
    assert.equal(
      one.sha256,
      createHash("sha256")
        .update(Buffer.from(north.file, "base64"))
        .digest("hex"),
    );
    assert.equal(one.sha256, two.sha256);
    const part = await pool.query(
      `SELECT p.name,p.stock_unit,r.origins
      FROM import_batch_row r JOIN part p ON p.id=r.record_id
      WHERE r.batch_id=$1 AND r.kind='part'`,
      [first.id],
    );
    assert.deepEqual(part.rows, [
      {
        name: "Shuttle tip",
        stock_unit: "each",
        origins: [{ source: south.file_name, row: 3 }],
      },
    ]);
    assert.deepEqual([one.sheets[0].id, two.sheets[0].id], ["f1s1", "f2s1"]);
    const decisions = await pool.query({
      rowMode: "array",
      text: `SELECT d.target,d.about,d.decision,d.used,
        a.after_value->>'target',a.after_value->>'about',a.after_value->>'decision',a.after_value->'used'
      FROM import_proposal_decision d LEFT JOIN audit_entry a
        ON a.table_name='import_proposal_decision' AND a.record_id=d.id AND a.action='create'
      WHERE d.site_id=$1 AND d.batch_id=$2 AND d.set_id=$3 AND d.created_by=$4
      ORDER BY d.target COLLATE "C",d.about COLLATE "C"`,
      values: [site, first.id, question.id, h.admin],
    });
    assert.deepEqual(
      decisions.rows,
      DECISIONS.map((row) => [...row, ...row]),
    );
    const assets = await pool.query({
      rowMode: "array",
      text: `SELECT a.name,t.name,p.name
        FROM asset a LEFT JOIN asset_type t ON t.id=a.asset_type_id
        LEFT JOIN asset p ON p.id=a.parent_id WHERE a.site_id=$1 ORDER BY a.name`,
      values: [site],
    });
    assert.deepEqual(assets.rows, [
      ["Harrowgate beam", null, null],
      ["Harrowgate coolant pump", "Pump", null],
      ["Harrowgate drive motor", "Motor", "Harrowgate coolant pump"],
    ]);
  }
  async function replay(pool: Pool, password: string, ai: HarnessAi) {
    const api = await importsAt(
      pool,
      site,
      password,
      randomUUID(),
      undefined,
      ai,
    );
    assert.deepEqual(await api.call(path, question), answer);
    // A new request must have both today's destination and today's words.
    const fresh = await disclosureAt(pool, ai.config, h.admin, site);
    assert.notEqual(fresh, disclosure);
    for (const consent of [
      { disclosure, sends: question.sends },
      { disclosure: fresh, sends: undefined },
      { disclosure: fresh, sends: question.sends.slice(1) },
    ]) {
      const stale = new Answer(
        await api.call(path, { ...question, id: randomUUID(), ...consent }),
        path,
      );
      assert.deepEqual(
        [
          stale.get("outcome").text(),
          stale.get("why").text(),
          stale.get("proposals").value,
        ],
        ["by_hand", "changed", null],
      );
    }
    await verify(pool);
  }
  return { verify, replay };
}
