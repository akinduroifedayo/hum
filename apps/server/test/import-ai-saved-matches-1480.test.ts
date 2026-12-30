import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  type ImportUpload,
  parseImportPreview,
  sameHeaders,
} from "@hum/session";
import { csv, opened, startImportAi } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";

const headings = "Type,ID,Name,Area\n";
const layout = headings.trim().split(",");

describe("saved matches on their way past the AI (#1480, #1486)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
    t.reply({ proposals: [] });
  });

  const preview = async (upload: ImportUpload, choices: object) => {
    const files = [
      { ...upload, sources: [{ sheet: null, header_row: 1, ...choices }] },
    ];
    const { body } = await takingSuggestions(async (send) => ({
      status: 200,
      body: await t.imports.preview(t.sam, site, send),
    })).preview({ files });
    return { files, ...parseImportPreview(body) };
  };

  it("uses a saved set as it is and sends nothing for its sheet, with AI on or off", async () => {
    const choices = {
      mappings: [
        {
          kind: "location",
          columns: [null, null, "name", "parent"],
          identify: 1,
          rules: [{ column: 3, matches: [{ from: "Yd", to: "Yard" }] }],
        },
      ],
      split: {
        column: 0,
        choices: [
          { value: "Place", kind: "location" },
          { value: "Note", kind: "left_out" },
        ],
      },
    };
    const first = await preview(
      csv(
        "old.csv",
        `${headings}Place,L1,Yard,\nPlace,L2,Dock,Yd\nNote,N1,Zorbel,`,
      ),
      choices,
    );
    const name = `Yard layout ${site}`;
    const report = await t.imports.run(t.sam, site, {
      files: first.files,
      id: randomUUID(),
      digest: first.digest,
      save: [{ sources: ["old.csv"], name }],
    });
    assert.ok(!("error" in report), JSON.stringify(report));

    const saved = (await t.imports.matches(site)).find(({ headers }) =>
      sameHeaders(headers, layout),
    );
    assert.equal(saved?.name, name);
    assert.ok(saved);
    const next = csv(
      "new.csv",
      `${headings}Place,L3,Gate,Yd\nNote,N2,Quellix,`,
    );
    const uploads = [
      await opened(next, { header_row: 1, mapped: saved }),
      await opened(csv("other.csv", "Name\nZorbel"), { header_row: 1 }),
    ];

    const on = await t.match(site, uploads);
    assert.equal(t.requests.length, 1);
    assert.match(t.requests[0] ?? "", /f2s1c1/);
    assert.doesNotMatch(t.requests[0] ?? "", /f1s1/);
    const alone = await t.match(site, uploads.slice(0, 1));
    await t.ai.setFeature(t.sam, site, "import_matching", false);
    const off = await t.match(site, uploads);
    assert.ok("why" in off && off.why === "ai_off");
    assert.equal(t.requests.length, 1);
    const never = await t.match(await t.newSite({ matching: false }), uploads);
    assert.ok("why" in never && never.why === "ai_off");
    assert.deepEqual(t.requests, []);

    for (const { uploads } of [on, alone, off, never]) {
      const sheet = uploads[0]?.sheets[0];
      assert.ok(sheet?.state === "mapped" && sheet.mapped);
      assert.deepEqual(sheet.mapped, choices);
      const later = await preview(next, sheet.mapped);
      assert.deepEqual(
        later.outcomes.map(({ name, result, parent }) => [
          name,
          result,
          parent,
        ]),
        [
          ["Gate", "new", "Yard"],
          ["Note", "left_out", null],
        ],
      );
    }
  });
});
