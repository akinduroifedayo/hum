import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type ImportMapping,
  type ImportProposalSheet,
  type ImportUpload,
  importAiKinds,
  importKinds,
  parseImportPreview,
  parseImportReport,
} from "@hum/session";
import { asked, csv, startImportAi } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";

// #1484 beside #1486: a person can import meters and PMs, and the AI is asked
// and answers exactly as it was before Hum could. All names are invented.

const STEPS = "  1. Isolate at panel Q7.\r\n\t2. Prove dead  ";
const KINDS = ["location", "asset", "part", "person"];
/** What a provider was sent before an import took meters and PMs. */
const FIELDS = [
  "location.name",
  "location.parent",
  "location.attachments",
  "asset.name",
  "asset.parent",
  "asset.location",
  "asset.serial_number",
  "asset.make",
  "asset.model",
  "asset.installed_on",
  "asset.attachments",
  "part.name",
  "part.description",
  "part.manufacturer",
  "part.manufacturer_part_number",
  "part.stock_unit",
  "part.storeroom",
  "part.bin",
  "part.quantity",
  "part.unit_cost",
  "person.name",
  "person.email",
  "person.rate",
];

const proposal = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: `Its heading fits ${target}.`,
});
/** Each row is a stock line, a machine, and a PM on that machine. */
const wide = csv(
  "wide.csv",
  `Machine,Spare,Quantity,Unit,Room,Bin,Unit Cost,Job,Interval,Steps,Place\r\nPress,Coil seal,8,each,Main store,A-01,2.5,Grease,7,"${STEPS}",Bay 2\r\nLathe,Fan belt,3,each,Main store,A-01,4,Check,30,,Bay 2\r\n`,
);
const at = (fields: Record<number, string>) =>
  Array.from(
    { length: 11 },
    (_, i) => fields[i] ?? null,
  ) as ImportMapping["columns"];
const stock: ImportMapping = {
  kind: "part",
  columns: at({
    1: "name",
    2: "quantity",
    3: "stock_unit",
    4: "storeroom",
    5: "bin",
    6: "unit_cost",
  }),
  identify: null,
};
const machines: ImportMapping = {
  kind: "asset",
  columns: at({ 0: "name", 10: "location" }),
  identify: null,
};
const jobs: ImportMapping = {
  kind: "pm",
  columns: at({ 0: "asset", 7: "title", 8: "interval_days", 9: "steps" }),
  identify: null,
};
const reply = {
  proposals: [
    proposal("f1s1", "asset", "part"),
    proposal("f1s1c3", "part.quantity"),
    proposal("f1s1c7", "part.unit_cost"),
  ],
};

describe("meters and PMs beside import proposals (#1484, #1486)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;

  const post = (path: string, body: unknown) =>
    t.call("POST", `/api/sites/${site}/imports${path}`, body);
  const stored = async (id: string) =>
    (
      await t.h.pool.query("SELECT * FROM import_proposal_set WHERE id = $1", [
        id,
      ])
    ).rows[0];

  /** Imports the whole sheet as a person mapped it. */
  async function load(mappings: ImportMapping[], extra: object = {}) {
    const files = [
      { ...wide, sources: [{ sheet: null, header_row: 1, mappings }] },
    ];
    const answers = takingSuggestions((body) => post("/preview", body));
    const seen = await answers.preview({ files });
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    const res = await post("", {
      ...answers.sent({ files }),
      id: randomUUID(),
      digest: parseImportPreview(seen.body).digest,
      ...extra,
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
    await withActor(t.h.appPool, t.sam, async (tx) => {
      const { id: storeroom_id } = await createRecord(tx, "storeroom", {
        site_id: site,
        name: "Main store",
      });
      await createRecord(tx, "storeroom_bin", {
        site_id: site,
        storeroom_id,
        name: "A-01",
      });
      await createRecord(tx, "location", { site_id: site, name: "Bay 2" });
    });
  });

  it("sends the vocabulary it sent before, and refuses any other from the AI", async () => {
    assert.deepEqual(importAiKinds, KINDS);
    assert.ok(importKinds.includes("meter") && importKinds.includes("pm"));
    t.reply({
      proposals: [
        proposal("f1s1", "pm"),
        proposal("f1s1c3", "pm.interval_days"),
        proposal("f1s1c9", "pm.meter_interval"),
        proposal("f1s1c10", "pm.steps"),
      ],
    });
    const { status, body } = await t.ask(site, [await asked(wide)]);
    assert.equal(status, 200);
    assert.equal(t.requests.length, 1);
    const sent = t.requests[0] ?? "";
    const { data } = JSON.parse(sent);
    assert.deepEqual([data.kinds, data.fields], [KINDS, FIELDS]);
    assert.doesNotMatch(sent, /isolate|prove|steps|\bpm\b|meter/i);
    const [sheet] = body.files[0].sheets as ImportProposalSheet[];
    assert.deepEqual(sheet?.kinds, { group: "cant_place" });
    assert.ok(
      sheet?.columns.every((c) => c.proposal?.group !== "needs_a_look"),
    );
    assert.equal(sheet?.columns[9]?.manual, "procedure");
  });

  it("asks nothing about a sheet a person says holds meters or PMs", async () => {
    for (const kinds of [["pm"], ["meter"], ["asset", "pm"]]) {
      const { status, body } = await t.ask(site, [
        { ...wide, sources: [{ sheet: null, header_row: 1, kinds }] } as never,
      ]);
      assert.equal(status, 400, JSON.stringify(body));
      assert.equal(body.error, "bad_request");
      assert.deepEqual(body.offer, { try_again: false, by_hand: true });
    }
    assert.deepEqual(t.requests, []);
  });

  it("keeps a sheet mapped by a saved PM set to itself", async () => {
    await load([machines, jobs], {
      save: [{ sources: ["wide.csv"], name: `Jobs ${site}` }],
    });
    const saved = (await t.imports.matches(site)).find(
      ({ name }) => name === `Jobs ${site}`,
    );
    assert.ok(saved);
    const { body } = await t.ask(site, [
      await asked(wide as ImportUpload, { matches: saved.id }),
    ]);
    assert.deepEqual([body.outcome, body.why], ["by_hand", "nothing_to_send"]);
    const [sheet] = body.files[0].sheets as ImportProposalSheet[];
    assert.equal(sheet?.state, "mapped");
    assert.deepEqual(
      sheet?.mapped?.mappings.map(({ kind }) => kind),
      ["asset", "pm"],
    );
    assert.deepEqual(t.requests, []);
  });

  it("shows no meter, PM or safety proposal from an answer it kept", async () => {
    t.reply(reply);
    const id = randomUUID();
    const files = [await asked(wide)];
    const first = await t.ask(site, files, id);
    const [shown] = first.body.files[0].sheets as ImportProposalSheet[];
    assert.equal(shown?.columns[2]?.proposal?.group, "needs_a_look");
    // As a later Hum might have kept it, before someone went back to this one.
    const kept = structuredClone((await stored(id)).files);
    const [sheet] = kept[0].sheets;
    sheet.kinds = { values: ["pm"], reason: "It lists jobs." };
    sheet.columns.push({
      id: "f1s1c10",
      heading: "steps",
      fields: { values: ["pm.steps"], reason: "It lists steps.", formal: true },
    });
    for (const column of sheet.columns)
      if (column.id === "f1s1c3") column.fields.values = ["pm.interval_days"];
    const client = await t.h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(
        "UPDATE import_proposal_set SET files = $2 WHERE id = $1",
        [id, JSON.stringify(kept)],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    const again = await t.ask(site, files, id);
    assert.equal(again.status, 200);
    assert.equal(t.requests.length, 1);
    const [seen] = again.body.files[0].sheets as ImportProposalSheet[];
    assert.deepEqual(seen?.kinds, { group: "cant_place" });
    assert.deepEqual(seen?.columns[2]?.proposal, { group: "cant_place" });
    assert.deepEqual(
      [seen?.columns[9]?.proposal, seen?.columns[9]?.manual],
      [null, "procedure"],
    );
  });

  it("imports stock it proposed beside PMs a person mapped, exact, off and unapproved", async () => {
    t.reply(reply);
    const { body } = await t.ask(site, [await asked(wide)]);
    const report = await load([machines, stock, jobs], {
      proposals: body.proposals,
    });
    assert.equal(report.counts.new, 6, JSON.stringify(report.outcomes));
    const decided = await t.h.pool.query(
      `SELECT target, about, decision, used FROM import_proposal_decision
       WHERE batch_id = $1 ORDER BY sync_seq`,
      [report.id],
    );
    assert.deepEqual(
      decided.rows.map((r) => [r.target, r.about, r.decision, r.used]),
      [
        ["f1s1", "kinds", "edited", ["asset", "part", "pm"]],
        ["f1s1c3", "field", "accepted", ["part.quantity"]],
        ["f1s1c7", "field", "accepted", ["part.unit_cost"]],
      ],
    );
    const pms = await t.h.pool.query(
      `SELECT p.title, p.switched_off, p.switched_off_reason,
         (SELECT array_agg(state) FROM hum_pm_import_procedures(p.id)) AS states,
         (SELECT array_agg(convert_from(x.data, 'UTF8')) FROM document d
          JOIN document_version v ON v.document_id = d.id
          JOIN document_part x ON x.version_id = v.id WHERE d.pm_id = p.id) AS texts
       FROM pm p WHERE p.site_id = $1 ORDER BY p.title`,
      [site],
    );
    assert.deepEqual(pms.rows, [
      {
        title: "Check",
        switched_off: true,
        switched_off_reason: "import",
        states: null,
        texts: null,
      },
      {
        title: "Grease",
        switched_off: true,
        switched_off_reason: "import",
        states: ["unapproved"],
        texts: [STEPS],
      },
    ]);
    const trail = await t.call("GET", `/api/sites/${site}/audit`);
    assert.match(JSON.stringify(trail.body), /Assets, Parts, PMs/);
    const kept = JSON.stringify([await stored(body.proposals), decided.rows]);
    assert.doesNotMatch(kept, /isolate|prove dead/i);
    assert.doesNotMatch(t.requests.join(), /isolate|prove dead/i);
  });
});
