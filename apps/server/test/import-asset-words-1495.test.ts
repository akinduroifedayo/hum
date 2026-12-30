import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type ImportMapping,
  type ImportProposalsAnswer,
  type ImportUpload,
  parseImportPreview,
  saidToSend,
} from "@hum/session";
import { readClosedBody } from "./import-ai-closed-set.ts";
import { asked, csv, opened, startImportAi } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";

// #1495: of an asset's name the AI gets only a word on Hum's own equipment
// list that Hum finds in it, and a rule a person types that says the same as
// an offered one accepts it (Ife, 2026-12-29). All names are invented.

const says = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "Marrowquill says so.",
});
const pumpSaid = [says("f1s1", "asset"), says("word:pump", "asset_type:02")];
const lines = (...rows: string[]) => rows.join("\n");

describe("the equipment words an import sends (#1495)", () => {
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

  async function propose(uploads: ImportUpload[], id = randomUUID()) {
    const files = await Promise.all(uploads.map((upload) => asked(upload)));
    const { status, body } = await t.ask(site, files, id);
    assert.equal(status, 200, JSON.stringify(body));
    return body as ImportProposalsAnswer;
  }
  /** The words in the bytes the provider got, once nothing else unlisted is in them. */
  const wordsSent = (): string[] => {
    assert.equal(t.requests.length, 1);
    const [body = ""] = t.requests.splice(0);
    readClosedBody(body);
    assert.doesNotMatch(body, /brindow|zorbel|vexa|quillbeam|coolant/i);
    return JSON.parse(body).data.words;
  };
  const sentFor = async (...rows: string[]) => {
    await propose([csv("Quillbeam.csv", lines(...rows))]);
    return wordsSent();
  };

  it("sends each matched word once, in Hum's spelling and order, from any row", async () => {
    const filler = Array.from(
      { length: 60 },
      (_, i) => `V-${i},Vexa line ${i}`,
    );
    assert.deepEqual(
      await sentFor(
        "ID,Asset Name",
        "1,Zorbel MAIN Air  Compressor 7",
        ...filler,
        "2,Brindow coolant PUMPS",
        "3,Brindow Pump 9",
        "4,Zorbel móter",
        "5,Zorbel motor",
      ),
      ["motor", "pump", "air compressor"],
    );
  });

  it("sends the same bytes for other names with the same words", async () => {
    const bodies: string[] = [];
    for (const names of [
      ["Brindow pump", "Zorbel fan"],
      ["Vexa fans", "Vexa line", "Quillbeam coolant pump 12"],
    ]) {
      await propose([
        csv("a.csv", lines("Asset Name,Area", ...names.map((n) => `${n},x`))),
      ]);
      bodies.push(t.requests.splice(0).join());
    }
    assert.equal(bodies[0], bodies[1]);
  });

  it("sends none when no name has a listed word, or only part of one", async () => {
    assert.deepEqual(
      await sentFor(
        "ID,Asset Name",
        "1,Vexa press-fit7",
        "2,Pumphouse Zorbel",
        "3,Brindow line",
      ),
      ["press"],
    );
    assert.deepEqual(
      await sentFor("ID,Asset Name", "2,Pumphouse Zorbel", "3,Brindow line"),
      [],
    );
  });

  it("leaves a name with two different words to a person", async () => {
    assert.deepEqual(
      await sentFor("ID,Asset Name", "1,Brindow pump motor", "2,Vexa fan"),
      ["fan"],
    );
  });

  it("sends none unless the sheet shows that its names are assets'", async () => {
    const cases: [string, string[], string[]][] = [
      ["a bare name", ["ID,Name", "1,Brindow pump"], []],
      [
        "an asset's own column",
        ["Name,Serial Number", "Brindow pump,7"],
        ["pump"],
      ],
      ["a part's name", ["Part Name,Quantity", "Brindow pump,7"], []],
      [
        "a part beside its asset",
        ["Name,Asset Name", "Zorbel seal,Brindow pump"],
        [],
      ],
      [
        "a person's name",
        ["Full Name,Email", "Brindow Van,b@example.test"],
        [],
      ],
      [
        "a heading Hum doesn't list",
        ["Pump register,ID", "Brindow pump,7"],
        [],
      ],
      [
        "a word in another column",
        ["Asset Name,Notes", "Vexa line,Brindow pump"],
        [],
      ],
      [
        "the rows of assets alone",
        [
          "Record Type,Asset Name",
          "Asset,Vexa fan",
          "Location,Brindow pump",
          ",Zorbel motor",
        ],
        ["fan"],
      ],
    ];
    for (const [name, rows, words] of cases)
      assert.deepEqual(await sentFor(...rows), words, name);
  });

  it("goes by the kinds a person confirmed", async () => {
    const list = csv("list.csv", "ID,Name\n1,Brindow pump");
    for (const [kinds, words] of [
      [["asset"], ["pump"]],
      [["part"], []],
      [["asset", "part"], []],
    ] as const) {
      const at = { header_row: 1, kinds: [...kinds] };
      await t.match(site, [await opened(list, at)]);
      assert.deepEqual(wordsSent(), words, kinds.join());
    }
    const parts = csv("parts.csv", "ID,Asset Name\n1,Brindow pump");
    const at = { header_row: 1, kinds: ["part" as const] };
    await t.match(site, [await opened(parts, at)]);
    assert.deepEqual(wordsSent(), []);
  });

  for (const order of [
    "Shut off pump immediately",
    "Stop pump immediately",
    "Cut power to pump",
    "Bleed pressure from pump",
    "Wear gloves near pump",
  ]) {
    it(`holds the equipment word in "${order}"`, async () => {
      assert.deepEqual(await sentFor("ID,Asset Name", `1,${order}`), []);
    });
  }

  it("holds every word and type even for an order past the sample", async () => {
    t.reply({ proposals: pumpSaid });
    const answer = await propose([
      csv(
        "a.csv",
        lines(
          "ID,Asset Name",
          ...Array.from({ length: 25 }, (_, i) => `${i},Blue fan ${i}`),
          "26,Shut off pump immediately",
        ),
      ),
    ]);
    assert.deepEqual(wordsSent(), []);
    assert.deepEqual(answer.types, []);
  });

  it("keeps equipment labels that start with action words", async () => {
    assert.deepEqual(
      await sentFor(
        "ID,Asset Name",
        "1,Blue pump",
        "2,Stop button",
        "3,Check valve",
        "4,Shut off valve",
        "5,Bleed valve",
      ),
      ["pump", "valve"],
    );
  });

  it("sends none from a column with a late instruction, and still those of another sheet", async () => {
    const plant = (late: string) =>
      csv(
        `${late || "clean"}.csv`,
        lines(
          "ID,Asset Name",
          "1,Brindow pump",
          ...Array.from({ length: 60 }, (_, i) => `V-${i},Vexa line ${i}`),
          `9,${late || "Vexa line"}`,
        ),
      );
    await propose([plant("")]);
    assert.deepEqual(wordsSent(), ["pump"]);
    for (const late of [
      "Wear gloves",
      "Remove power",
      "Stop the pump and drain the line",
    ]) {
      await propose([plant(late)]);
      assert.deepEqual(wordsSent(), [], late);
    }
    await propose([
      plant("Wear gloves"),
      csv("fans.csv", "ID,Asset Name\n1,Zorbel fan"),
    ]);
    assert.deepEqual(wordsSent(), ["fan"]);
  });

  it("refuses an answer about a word it didn't send", async () => {
    t.reply({ proposals: [...pumpSaid, says("word:motor", "asset_type:01")] });
    const body = await propose([
      csv("a.csv", "ID,Asset Name\n1,Brindow pump\n2,Zorbel pump motor"),
    ]);
    assert.deepEqual(wordsSent(), ["pump"]);
    assert.deepEqual(
      body.types.map(({ contains }) => contains),
      ["pump"],
    );
  });

  it("sends nothing while matching is off or to a person shown other words", async () => {
    const files = [await asked(csv("a.csv", "ID,Asset Name\n1,Brindow pump"))];
    const stale = await t.call("POST", `/api/sites/${site}/imports/proposals`, {
      id: randomUUID(),
      disclosure: "a".repeat(64),
      sends: saidToSend("import_matching"),
      files,
    });
    assert.deepEqual([stale.status, stale.body.why], [200, "changed"]);
    await t.ai.setFeature(t.sam, site, "import_matching", false);
    assert.equal((await t.ask(site, files)).body.why, "ai_off");
    assert.deepEqual(t.requests, []);
  });

  /** The same question answered by a Hum that sent its whole list, whatever the names' heading. */
  async function keptBefore(uploads: ImportUpload[]) {
    t.reply({
      proposals: uploads.map((_, file) => says(`f${file + 1}s1`, "asset")),
    });
    const { id } = await propose(uploads);
    t.requests.splice(0);
    const kept = randomUUID();
    await withActor(t.h.appPool, t.sam, ({ client }) =>
      client.query(
        `INSERT INTO import_proposal_set (id, site_id, files, request_digest,
           profile_id, profile_label, sent_digest, types)
         SELECT $2, site_id, files, request_digest, profile_id, profile_label,
           $3, $4 FROM import_proposal_set WHERE id = $1`,
        [
          id,
          kept,
          "0".repeat(64),
          JSON.stringify([
            { word: "pump", type: "02", reason: "Kept." },
            { word: "motor", type: "01", reason: "Kept." },
          ]),
        ],
      ),
    );
    return kept;
  }
  const setOf = async (id: string) =>
    (
      await t.h.pool.query("SELECT * FROM import_proposal_set WHERE id = $1", [
        id,
      ])
    ).rows;

  it("shows of an answer kept before only what it would offer now, with no second request and nothing changed in it", async () => {
    const plenty = Array.from({ length: 60 }, (_, i) => `V-${i},Vexa ${i}`);
    for (const [name, rows, offered] of [
      ["names it can use", ["ID,Asset Name", "1,Brindow pump"], ["pump"]],
      ["a bare name", ["ID,Name", "1,Brindow pump"], []],
      ["two words in one name", ["ID,Asset Name", "1,Brindow pump motor"], []],
      [
        "a late instruction",
        ["ID,Asset Name", "1,Brindow pump", ...plenty, "9,Wear gloves"],
        [],
      ],
    ] as const) {
      const files = [csv("a.csv", lines(...rows))];
      const kept = await keptBefore(files);
      const before = await setOf(kept);
      const again = await propose(files, kept);
      assert.deepEqual(
        again.types.map(({ contains }) => contains),
        offered,
        name,
      );
      assert.deepEqual(t.requests, [], name);
      assert.deepEqual(await setOf(kept), before, name);
    }
  });

  describe("a rule a person types", () => {
    const text = lines(
      "ID,Asset Name,Area",
      "1,Brindow coolant pump,Coil Bay",
      "2,Zorbel pumps,Coil Bay",
      "3,Vexa fan,Coil Bay",
    );
    const [north, south] = [csv("north.csv", text), csv("south.csv", text)];
    let types: Map<string, string>;
    beforeEach(async () => {
      const { rows } = await t.h.pool.query(
        `SELECT ty.id, ty.name FROM asset_type ty
         JOIN site s ON s.organisation_id = ty.organisation_id WHERE s.id = $1`,
        [site],
      );
      types = new Map(rows.map(({ id, name }) => [name, id]));
    });

    const newPlant = async () => {
      site = await t.newSite();
      await withActor(t.h.appPool, t.sam, (tx) =>
        createRecord(tx, "location", { site_id: site, name: "Coil Bay" }),
      );
    };
    beforeEach(newPlant);

    /** Imports one copy with these rules, and gives what the audit trail has of them. */
    async function typed(
      set: string,
      rules: { contains: string; type: string; proposed?: string }[],
      { upload = south, slot = "f2" } = {},
    ) {
      const mapping: ImportMapping = {
        kind: "asset",
        columns: [null, "name", "location"],
        identify: 0,
        types: {
          rules: rules.map((r) => ({ ...r, type: types.get(r.type) ?? "" })),
        },
      };
      const file = {
        ...upload,
        sources: [{ sheet: null, header_row: 1, mappings: [mapping] }],
      };
      const post = (path: string, body: unknown) =>
        t.call("POST", `/api/sites/${site}/imports${path}`, body);
      const answers = takingSuggestions((body) => post("/preview", body));
      const seen = await answers.preview({ files: [file] });
      assert.equal(seen.status, 200, JSON.stringify(seen.body));
      const made = await post("", {
        ...answers.sent({ files: [file] }),
        id: randomUUID(),
        digest: parseImportPreview(seen.body).digest,
        proposals: set,
        ...(slot && { proposal_files: [slot] }),
      });
      assert.equal(made.status, 201, JSON.stringify(made.body));
      const { rows } = await t.h.pool.query(
        `SELECT target, decision, used, row_count FROM import_proposal_decision
         WHERE batch_id = $1 AND about = 'type' ORDER BY sync_seq`,
        [made.body.id],
      );
      const trail = await t.call("GET", `/api/sites/${site}/audit`);
      return {
        rows: rows.map((d) => [d.target, d.decision, d.used, d.row_count]),
        trail: JSON.stringify(
          trail.body.entries.filter(({ action }: { action: string }) =>
            action.startsWith("Import proposal"),
          ),
        ),
      };
    }
    const offered = async () => {
      t.reply({
        proposals: [says("f1s1", "asset"), says("f2s1", "asset"), pumpSaid[1]],
      });
      const body = await propose([north, south]);
      assert.deepEqual(
        body.types.map(({ contains }) => contains),
        ["pump"],
      );
      return body.id;
    };
    const used = { contains: "pump", type: "02" };

    it("accepts the offer it says the same as, on the copy brought in", async () => {
      const { rows, trail } = await typed(await offered(), [
        { contains: " PUMP ", type: "Pump" },
      ]);
      assert.deepEqual(rows, [["f2s1:pump", "accepted", used, 2]]);
      assert.match(trail, /Name contains pump: Pump/);
      assert.doesNotMatch(trail, /Brindow|Zorbel|Marrowquill/);
    });

    it("accepts it beside an offer the person took and changed", async () => {
      const { rows } = await typed(await offered(), [
        { contains: "fan", type: "Fan or blower", proposed: "pump" },
        { contains: "pump", type: "Pump" },
      ]);
      assert.deepEqual(rows, [["f2s1:pump", "accepted", used, 2]]);
    });

    it("counts one that says something else as edited or as not used", async () => {
      const other = await typed(await offered(), [
        { contains: "pump", type: "Compressor" },
      ]);
      assert.deepEqual(other.rows, [
        ["f2s1:pump", "edited", { contains: "pump", type: "05" }, 2],
      ]);
      await newPlant();
      const narrower = await typed(await offered(), [
        { contains: "coolant pump", type: "Pump" },
      ]);
      assert.deepEqual(narrower.rows, [["f2s1:pump", "rejected", null, 2]]);
    });

    it("offers and credits a rule only on the file whose names show the word", async () => {
      const bare = csv("bare.csv", text.replace("Asset Name", "Name"));
      const rule = [{ contains: "pump", type: "Pump" }];
      const offer = async () => {
        t.reply({
          proposals: [
            says("f1s1", "asset"),
            says("f2s1", "asset"),
            pumpSaid[1],
          ],
        });
        const { id, types } = await propose([north, bare]);
        assert.deepEqual(
          types.map(({ contains, sheets }) => [contains, sheets]),
          [["pump", ["f1s1"]]],
        );
        return id;
      };
      const there = await typed(await offer(), rule, {
        upload: north,
        slot: "f1",
      });
      assert.deepEqual(there.rows, [["f1s1:pump", "accepted", used, 2]]);
      await newPlant();
      const other = await typed(await offer(), rule, { upload: bare });
      assert.deepEqual(other.rows, []);
      // The person's own rule still counts for the import.
      const { rows } = await t.h.pool.query(
        "SELECT count(*)::int AS n FROM asset WHERE site_id = $1 AND asset_type_id = $2",
        [site, types.get("Pump")],
      );
      assert.deepEqual(rows, [{ n: 2 }]);
    });

    it("keeps a shared word on the clean sheet alone on replay and import", async () => {
      const held = csv(
        "held.csv",
        text.replace("Vexa fan", "Stop pump immediately"),
      );
      const files = [north, held];
      const id = await keptBefore(files);
      const answer = await propose(files, id);
      assert.deepEqual(
        answer.types.map(({ sheets }) => sheets),
        [["f1s1"]],
      );
      assert.deepEqual(t.requests, []);
      const result = await typed(id, [{ contains: "pump", type: "Pump" }], {
        upload: held,
      });
      assert.deepEqual(result.rows, []);
    });

    it("credits a bare name's rule only when a person had confirmed assets", async () => {
      const bare = csv("bare.csv", text.replace("Asset Name", "Name"));
      const at = { header_row: 1, kinds: ["asset" as const] };
      const [, pump] = pumpSaid;
      t.reply({ proposals: [pump] });
      const id = randomUUID();
      const { body } = await t.ask(site, [await asked(bare, at)], id);
      assert.deepEqual(
        body.types.map(({ sheets }: { sheets: string[] }) => sheets),
        [["f1s1"]],
      );
      const { rows } = await typed(
        id,
        [{ contains: "pump", type: "Pump", proposed: "pump" }],
        { upload: bare, slot: "f1" },
      );
      assert.deepEqual(rows, [["f1s1:pump", "accepted", used, 2]]);
    });

    it("credits nothing of an answer kept before that it no longer offers", async () => {
      const rule = [{ contains: "pump", type: "Pump", proposed: "pump" }];
      const bare = csv("bare.csv", text.replace("Asset Name", "Name"));
      const late = csv("late.csv", `${text}\n9,Wear gloves,Coil Bay`);
      for (const [upload, credited] of [
        [north, [["f1s1:pump", "accepted", used, 2]]],
        [bare, []],
        [late, []],
      ] as const) {
        await newPlant();
        const kept = await keptBefore([upload]);
        const { rows } = await typed(kept, rule, { upload, slot: "f1" });
        assert.deepEqual(rows, credited, upload.file_name);
      }
      assert.deepEqual(t.requests, []);
    });

    it("credits no offer that was never made, can't be used any more or isn't known to be this copy's", async () => {
      const rule = [{ contains: "pump", type: "Pump" }];
      t.reply({ proposals: [says("f1s1", "asset"), says("f2s1", "asset")] });
      const none = await propose([north, south]);
      assert.deepEqual((await typed(none.id, rule)).rows, []);

      await newPlant();
      const legacy = await typed(await offered(), rule, {
        upload: south,
        slot: "",
      });
      assert.deepEqual(legacy.rows, []);

      await newPlant();
      const set = await offered();
      const rename = (name: string) =>
        withActor(t.h.appPool, t.sam, ({ client }) =>
          client.query("UPDATE asset_type SET name = $2 WHERE id = $1", [
            types.get("Pump"),
            name,
          ]),
        );
      await rename("Vexa pumps");
      try {
        assert.deepEqual((await typed(set, rule)).rows, []);
      } finally {
        await rename("Pump");
      }
    });
  });
});
