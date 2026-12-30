import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type ImportMapping,
  type ImportProposalsAnswer,
  type ImportUpload,
  parseImportPreview,
} from "@hum/session";
import { asked, csv, startImportAi } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";

// #1495: a rule for asset types that a person types accepts an offered one
// that says the same, on the copy of the file it came in with. All invented.

const says = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "Marrowquill says so.",
});
const lines = (...rows: string[]) => rows.join("\n");

describe("typed rules beside offered ones (#1495)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());

  async function propose(uploads: ImportUpload[], id = randomUUID()) {
    const files = await Promise.all(uploads.map((upload) => asked(upload)));
    const { status, body } = await t.ask(site, files, id);
    assert.equal(status, 200, JSON.stringify(body));
    return body as ImportProposalsAnswer;
  }
  describe("a rule a person types", () => {
    const text = lines(
      "ID,Asset Name,Area",
      "1,Brindow coolant pump,Coil Bay",
      "2,Zorbel pumps,Coil Bay",
      "3,Vexa fan,Coil Bay",
    );
    const [north, south] = [csv("north.csv", text), csv("south.csv", text)];
    let types: Map<string, string>;

    const newPlant = async () => {
      site = await t.newSite();
      await withActor(t.h.appPool, t.sam, (tx) =>
        createRecord(tx, "location", { site_id: site, name: "Coil Bay" }),
      );
      const { rows } = await t.h.pool.query(
        `SELECT ty.id, ty.name FROM asset_type ty
         JOIN site s ON s.organisation_id = ty.organisation_id WHERE s.id = $1`,
        [site],
      );
      types = new Map(rows.map(({ id, name }) => [name, id]));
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
        proposals: [
          says("f1s1", "asset"),
          says("f2s1", "asset"),
          says("word:pump", "asset_type:02"),
        ],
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

    it("credits no offer once a late asset name is an instruction", async () => {
      t.reply({
        proposals: [
          says("f1s1", "asset"),
          says("f2s1", "asset"),
          says("word:pump", "asset_type:02"),
        ],
      });
      const unsafe = `${text}\n4,Wear gloves,Coil Bay`;
      const [one, two] = [csv("one.csv", unsafe), csv("two.csv", unsafe)];
      const body = await propose([one, two]);
      assert.deepEqual(body.types, []);
      const rule = [{ contains: "pump", type: "Pump" }];
      assert.deepEqual((await typed(body.id, rule, { upload: two })).rows, []);
    });
  });
});
