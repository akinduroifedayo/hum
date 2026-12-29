import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { saidToSend } from "@hum/session";
import { createAiService, parseAiConfig } from "../../src/ai.ts";
import { runPmSweep } from "../../src/pms.ts";
import type { HarnessAi, SyncHarness } from "../sync-harness.ts";
import { onlySite } from "./equipment-api.ts";
import { guided, madeFor, mapped, sheet, told } from "./guided.ts";

// Imported meters and PMs (#1484), and what became of the AI's proposals for an
// import's files (#1486, #1495), all through Hum's own routes at an invented
// weaving shed (#1507).

export const SHED = "UP Loom Shed";

/** Safety text with what a careless copy would tidy: spaces, line ends and scripts. */
export const WAITING_TEXT = "  1. Isolate Ω\r\n\t2. 锁定  ";
export const ISSUED_TEXT = "\u00a0- Lock the UP drive\t\r\n- Tag it ";
export const UNDONE_TEXT = " UP Stop the beam.\n";
export const REPLACEMENT = Buffer.from("%PDF-1.7 invented UP lockout sheet");

/** Words of the files that no AI may get, and no stored answer may keep. */
export const PRIVATE_WORDS =
  /harrowgate|vexler|weave bay|shuttle|hg-204|up-north|up-south|up-register|isolate/i;

/** What each file's proposals came to. The first two files are copies of one another. */
export const DECISIONS = [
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

/** The undo each of the shed's imports has before the export, oldest first. */
export const SHED_UNDO = ["later", "later", "later", "undone", "ready"];

const DAY_MS = 86_400_000;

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

/** A provider that answers with those proposals and keeps every request it gets. */
export function mockProvider(): { ai: HarnessAi; sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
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
        { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
      ),
      fetch: async (_url, init) => {
        if (init?.method !== "POST") return new Response();
        sent.push(String(init.body));
        return Response.json({ proposals: PROPOSALS });
      },
    },
  };
}

export async function seedUpkeep(h: SyncHarness) {
  const { id: site } = await h.createSite(SHED, []);
  const { ai, sent } = mockProvider();
  const settings = createAiService({ pool: h.appPool, ...ai });
  const view = await settings.setProvider(h.admin, site, true, {
    version: 0,
    mode: "local",
    profile_id: "up-model",
  });
  assert.ok(!("error" in view), JSON.stringify(view));
  // Import matching is off until an Admin turns it on.
  type Feature = Parameters<typeof settings.setFeature>[2];
  const shown = await settings.setFeature(
    h.admin,
    site,
    "import_matching" as string as Feature,
    true,
  );
  assert.ok("import_disclosure" in shown, JSON.stringify(shown));
  const on = guided(h.appPool, (await h.signIn(h.admin)).token, site, ai);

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
    disclosure: shown.import_disclosure,
    sends: saidToSend("import_matching"),
    files: [
      { ...north, sources: [source] },
      { ...south, sources: [source] },
      { ...register, sources: [{ ...source, kinds: ["asset"] }] },
    ],
  };
  const answer = await on.call(
    "POST",
    `/api/sites/${site}/imports/proposals`,
    question,
  );
  assert.equal(
    answer.get("outcome").value,
    "proposals",
    JSON.stringify(answer),
  );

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
  const first = await on.load(
    [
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
    // The page names the copy it sends, since their bytes can't.
    { proposals: question.id, proposal_files: ["f2", "f3"] },
  );
  assert.deepEqual(told(first), [
    "location Weave bay new",
    "asset HG-204 new",
    "asset HG-204-MTR new",
    "asset HG-300 new",
    "part Shuttle tip new",
  ]);
  assert.equal(sent.length, 1);

  // A request another copy of Hum was still asking when the plant was exported.
  await h.pool.query(
    `INSERT INTO import_proposal_claim (id, request_digest, holder)
     VALUES (gen_random_uuid(), repeat('c', 64), gen_random_uuid())`,
  );

  const metersFile = (meters: string[][]) =>
    mapped(
      sheet("up-meters.csv", [
        ["ID", "Name", "Asset", "Kind", "Unit", "Reading"],
        ...meters,
      ]),
      [
        {
          kind: "meter",
          columns: [
            null,
            "name",
            "asset",
            "meter_kind",
            "unit",
            "latest_reading",
          ],
          identify: 0,
        },
      ],
      { continues: null },
    );
  const plansFile = (plans: string[][]) =>
    mapped(
      sheet("up-plans.csv", [
        [
          "ID",
          "Title",
          "Asset",
          "Every",
          "Last",
          "Meter",
          "Meter every",
          "Last at",
          "Steps",
        ],
        ...plans,
      ]),
      [
        {
          kind: "pm",
          columns: [
            null,
            "title",
            "asset",
            "interval_days",
            "last_done_on",
            "meter",
            "meter_interval",
            "last_done_reading",
            "steps",
          ],
          identify: 0,
        },
      ],
      { continues: null },
    );
  const upkeep = (meters: string[][], plans: string[][]) =>
    on.load([...(meters.length ? [metersFile(meters)] : []), plansFile(plans)]);
  // A file of a new system names a machine already in Hum by its Hum code.
  const { rows: codes } = await h.pool.query<{ code: string }>(
    "SELECT code FROM asset WHERE site_id = $1 ORDER BY name",
    [site],
  );
  const [beam = "", pump = "", motor = ""] = codes.map(({ code }) => code);
  const ago = (days: number) =>
    new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);
  const done = ago(3);
  const plans = await upkeep(
    [["MT-1", "UP Coolant hours", pump, "hours", "h", "40"]],
    [
      ["PL-1", "UP Check seal", pump, "30", done, "", "", "", WAITING_TEXT],
      ["PL-2", "UP Grease motor", motor, "1", ago(1), "", "", "", ISSUED_TEXT],
      ["PL-3", "UP Change coolant", pump, "", "", "MT-1", "250", "30", ""],
    ],
  );
  assert.deepEqual(told(plans), [
    "meter MT-1 new",
    "pm PL-1 new",
    "pm PL-2 new",
    "pm PL-3 new",
  ]);

  // One PM is approved, switched on and raised. Then a person approves a PDF in
  // place of its text, which switches the PM off and leaves the order as issued.
  const issued = madeFor(plans, "PL-2");
  const { rows: texts } = await h.pool.query<{
    id: string;
    document_id: string;
    digest: string;
  }>(
    `SELECT v.id, v.document_id, v.digest FROM document_version v
     JOIN document d ON d.id = v.document_id WHERE d.pm_id = $1`,
    [issued],
  );
  const [text] = texts;
  assert.ok(text && texts.length === 1);
  const approve = (id: string, digest: string) =>
    on.call("POST", `/api/document-versions/${id}/approve`, { digest });
  const pm = `/api/sites/${site}/pms/${issued}`;
  const early = await on.ask("POST", `${pm}/switch-on`, {});
  assert.equal(early.status, 409, JSON.stringify(early.body));
  await approve(text.id, text.digest);
  await on.call("POST", `${pm}/switch-on`, {});
  // The scheduler's next look, at this site alone.
  await runPmSweep(onlySite(h.appPool, site), new Date(Date.now() + DAY_MS));
  const { rows: raised } = await h.pool.query(
    "SELECT id FROM work_order WHERE pm_id = $1",
    [issued],
  );
  assert.equal(raised.length, 1, "the PM that is due is raised");
  await replace(text.document_id);

  // PMs alone, from a file with no meters.
  const alone = await upkeep(
    [],
    [["PL-5", "UP Dust the rafters", beam, "90", done, "", "", "", ""]],
  );
  assert.deepEqual(told(alone), ["pm PL-5 new"]);

  // One more file with a meter and a PM, undone: both go, the text is put away.
  const dropped = await upkeep(
    [["MT-9", "UP Beam turns", beam, "counter", "turns", "5"]],
    [
      // biome-ignore format: one line a row
      ["PL-9", "UP Turn the beam", beam, "30", done, "", "", "", UNDONE_TEXT],
    ],
  );
  await on.undo(dropped.id);

  // A later register: the pump's new name stands as the file gave it, and a
  // person has renamed the motor since.
  const refreshed = await on.load([
    mapped(
      sheet("up-register.csv", [
        ["ID", "Asset Name", "Area", "Vexler tally", "Procedure"],
        ["HG-204", "Harrowgate feed pump", "Weave bay", "4", ""],
        ["HG-204-MTR", "Harrowgate main motor", "Weave bay", "6", ""],
        ["HG-300", "Harrowgate beam", "Weave bay", "", ""],
      ]),
      [{ kind: "asset", columns: registerColumns, identify: 0 }],
      { continues: first.id, continues_file: "up-register.csv" },
    ),
  ]);
  assert.deepEqual(told(refreshed), [
    "asset HG-204 refreshed",
    "asset HG-204-MTR refreshed",
    "asset HG-300 no_change",
  ]);
  const edited = madeFor(first, "HG-204-MTR");
  await on.call("PATCH", `/api/assets/${edited}`, {
    name: "Harrowgate motor by hand",
  });
  assert.equal(sent.length, 1);
  return {
    site,
    ai,
    sent,
    question,
    answer: answer.value,
    waiting: madeFor(plans, "PL-1"),
    issued,
    refreshed: refreshed.id,
  };

  /** Uploads the PDF as the next version of an imported text, and approves it. */
  async function replace(document: string) {
    const part = createHash("sha256").update(REPLACEMENT).digest();
    const digest = createHash("sha256").update(part).digest("hex");
    const version_id = randomUUID();
    await on.call("POST", `/api/documents/${document}/versions`, {
      version_id,
      file_name: "up-lockout.pdf",
      mime_type: "application/pdf",
      byte_size: REPLACEMENT.length,
      part_size: 4_194_304,
      part_count: 1,
      digest,
    });
    await on.call(
      "PUT",
      `/api/document-versions/${version_id}/parts/0`,
      new Uint8Array(REPLACEMENT),
      { "x-hum-part-sha256": part.toString("hex") },
    );
    await approve(version_id, digest);
  }
}
