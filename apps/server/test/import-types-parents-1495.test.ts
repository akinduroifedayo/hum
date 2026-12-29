import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type ImportMapping,
  type ImportOutcome,
  type ImportProposalsAnswer,
  type ImportUpload,
  importFields,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { importDecisions } from "../src/import-decisions.ts";
import { readClosedBody } from "./import-ai-closed-set.ts";
import { asked, csv, startImportAi } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";

type Column = ImportMapping["columns"][number];
type Extra = Partial<ImportMapping>;

const says = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "Marrowquill says so.",
});
const mapping = (
  kind: ImportMapping["kind"],
  identify: number | null,
  columns: Column[],
  extra: Extra = {},
): ImportMapping => ({ kind, columns, identify, ...extra });
const mapped = (upload: ImportUpload, ...mappings: ImportMapping[]) => ({
  ...upload,
  sources: [{ sheet: null, header_row: 1, mappings }],
});
type Mapped = ReturnType<typeof mapped>;

/** Thirty assets, so that the last ones are past any 20 rows an AI could see. */
const register = csv(
  "Quillbeam register.csv",
  [
    "ID,Asset Name,Area",
    ...Array.from(
      { length: 26 },
      (_, i) => `Q-${i + 1},Brindow line ${i},Coil Bay`,
    ),
    "PMP-204,Brindow coolant pump,Coil Bay",
    "PMP-204-MTR,Brindow drive motor,Coil Bay",
    "PMP-205,Brindow pumps skid,Coil Bay",
    "PMP-206,Brindow pump motor,Coil Bay",
  ].join("\n"),
);

describe("asset types, hierarchy and values in an import (#1495)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;
  let ada: Record<string, string>;
  let types: Map<string, string>;

  const imports = () => `/api/sites/${site}/imports`;
  const { preview: ask, sent } = takingSuggestions((body) => {
    const { at: _, ...send } = body;
    return t.call("POST", `${imports()}/preview`, send, ada);
  });

  async function propose(reply: object[], upload: ImportUpload, id?: string) {
    t.reply({ proposals: reply });
    const { status, body } = await t.ask(site, [await asked(upload)], id);
    assert.equal(status, 200, JSON.stringify(body));
    return body as ImportProposalsAnswer & { proposals: string };
  }
  async function preview(file: Mapped) {
    const res = await ask({ at: site, files: [file] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  }
  /** The digest of the last import, to send it again just as it was. */
  let digest = "";
  async function made(file: Mapped, extra: object = {}, id = randomUUID()) {
    ({ digest } = await preview(file));
    const res = await t.call(
      "POST",
      imports(),
      { files: sent({ files: [file] }).files, id, digest, ...extra },
      ada,
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body).id;
  }
  const row = (outcomes: ImportOutcome[], name: string) => {
    const found = outcomes.find((o) => o.name === name);
    assert.ok(found, name);
    return found;
  };
  const decided = async (batch: string) =>
    (
      await t.h.pool.query(
        `SELECT target, about, decision, used, row_count
         FROM import_proposal_decision WHERE batch_id = $1 ORDER BY sync_seq`,
        [batch],
      )
    ).rows.map((d) => [d.target, d.about, d.decision, d.used, d.row_count]);
  const assets = async () =>
    new Map<string, { type: string | null; parent: string | null; id: string }>(
      (
        await t.h.pool.query(
          `SELECT a.id, a.name, ty.name AS type, p.name AS parent
           FROM asset a LEFT JOIN asset_type ty ON ty.id = a.asset_type_id
           LEFT JOIN asset p ON p.id = a.parent_id
           WHERE a.site_id = $1 AND a.deleted_at IS NULL`,
          [site],
        )
      ).rows.map(({ name, ...rest }) => [name, rest]),
    );
  const pms = async () =>
    (
      await t.h.pool.query(
        `SELECT x.id, x.switched_off FROM pm x JOIN asset a ON a.id = x.asset_id
         WHERE a.site_id = $1 AND x.deleted_at IS NULL`,
        [site],
      )
    ).rows;
  const typeId = (name: string) => {
    const id = types.get(name);
    assert.ok(id, name);
    return id;
  };
  const assetsAs = (extra: Extra = {}) =>
    mapped(register, mapping("asset", 0, [null, "name", "location"], extra));
  const undo = async (batch: string) => {
    const path = `${imports()}/${batch}/undo`;
    const look = await t.call("GET", path, undefined, ada);
    assert.equal(look.status, 200, JSON.stringify(look.body));
    const now = parseImportUndo(look.body);
    assert.equal(now.state, "ready", JSON.stringify(now));
    return t.call(
      "POST",
      path,
      { digest: now.state === "ready" ? now.digest : "" },
      ada,
    );
  };

  before(async () => {
    t = await startImportAi();
    ada = t.h.bearer((await t.h.signIn(t.h.admin)).token);
  });
  after(() => t.close());
  const newPlant = async () => {
    site = await t.newSite();
    const { rows } = await t.h.pool.query(
      `SELECT ty.id, ty.name FROM asset_type ty
       JOIN site s ON s.organisation_id = ty.organisation_id WHERE s.id = $1`,
      [site],
    );
    await withActor(t.h.appPool, t.sam, (tx) =>
      createRecord(tx, "location", { site_id: site, name: "Coil Bay" }),
    );
    types = new Map(rows.map(({ id, name }) => [name, id]));
  };
  beforeEach(newPlant);

  const reply = [
    says("f1s1", "asset"),
    says("word:pump", "asset_type:02"),
    says("word:motor", "asset_type:01"),
    says("word:boiler", "asset_type:10"),
    says("f1s1:parents", "f1s1c1"),
  ];

  it("sends no asset name and keeps none", async () => {
    const id = randomUUID();
    const body = await propose(reply, register, id);
    assert.equal(t.requests.length, 1);
    readClosedBody(t.requests[0] ?? "");
    assert.doesNotMatch(t.requests.join(), /brindow|quillbeam|coolant|204/i);
    assert.deepEqual(
      body.types.map(({ contains, type }) => [contains, type]),
      [
        ["pump", { id: typeId("Pump"), name: "Pump" }],
        ["motor", { id: typeId("Motor"), name: "Motor" }],
        // No name here holds "boiler", so it was never sent.
      ],
    );
    assert.deepEqual(body.files[0]?.sheets[0]?.parents, {
      group: "needs_a_look",
      column: 0,
      reason: "Marrowquill says so.",
    });
    // Asked again it is the stored answer, and nothing goes out.
    assert.deepEqual(await propose(reply, register, id), body);
    assert.equal(t.requests.length, 1);
    const { rows } = await t.h.pool.query(
      "SELECT files, types, sent_digest FROM import_proposal_set WHERE id = $1",
      [body.proposals],
    );
    assert.doesNotMatch(JSON.stringify(rows), /brindow|quillbeam|coolant/i);
    assert.equal(
      rows[0].sent_digest,
      createHash("sha256")
        .update(t.requests[0] ?? "")
        .digest("hex"),
    );
  });

  it("takes from a reply only a listed word, a starter type, a sent value and a column of the sheet", async () => {
    const bad = [
      says("word:pump", "asset_type:99"),
      says("word:brindow", "asset_type:02"),
      says("word:motor", "02 Motor"),
      says("f1s1:parents", "f1s1c9"),
      says("f1s1c1v1", "unit:each"),
    ];
    const body = await propose([says("f1s1", "asset"), ...bad], register);
    assert.deepEqual(body.types, []);
    assert.equal(body.files[0]?.sheets[0]?.parents, null);
  });

  it("never proposes a type the company renamed or archived, fresh or stored", async () => {
    const id = randomUUID();
    assert.equal((await propose(reply, register, id)).types.length, 2);
    const change = (name: string) =>
      withActor(t.h.appPool, t.sam, (tx) =>
        updateRecord(tx, "asset_type", typeId("Pump"), { name }),
      );
    await change("Vexa pumps");
    try {
      for (const again of [id, randomUUID()])
        assert.deepEqual(
          (await propose(reply, register, again)).types.map((r) => r.contains),
          ["motor"],
        );
    } finally {
      await change("Pump");
    }
  });

  it("applies a confirmed rule to every row, unsampled ones too, and stops at two types", async () => {
    const pump = { contains: "pump", type: typeId("Pump"), proposed: "pump" };
    const motor = {
      contains: "motor",
      type: typeId("Motor"),
      proposed: "motor",
    };
    const { outcomes } = await preview(
      assetsAs({ types: { rules: [pump, motor] } }),
    );
    assert.deepEqual(row(outcomes, "Brindow pump motor").reason, {
      code: "type_unclear",
      types: ["Pump", "Motor"],
    });
    assert.equal(outcomes.filter((o) => o.result === "error").length, 1);

    const { proposals } = await propose(reply, register);
    const batch = await made(
      assetsAs({
        types: {
          rules: [pump, { ...motor, contains: "drive motor" }],
          rows: [{ row: 2, type: "left_out" }],
        },
      }),
      { proposals },
    );
    const now = await assets();
    assert.equal(now.get("Brindow coolant pump")?.type, "Pump");
    assert.equal(now.get("Brindow pumps skid")?.type, "Pump");
    assert.equal(now.get("Brindow drive motor")?.type, "Motor");
    assert.equal(now.get("Brindow line 5")?.type, null);
    assert.equal(now.has("Brindow line 0"), false);
    assert.deepEqual(await decided(batch), [
      ["f1s1", "kinds", "accepted", ["asset"], 30],
      ["f1s1:pump", "type", "accepted", { contains: "pump", type: "02" }, 3],
      ["f1s1:motor", "type", "edited", { contains: "other", type: "01" }, 1],
      ["f1s1", "parents", "rejected", null, 1],
    ]);
  });

  it("refuses a type that is unknown or can't be used, without stopping the rest", async () => {
    const { outcomes } = await preview(
      assetsAs({
        types: { rules: [{ contains: "pump", type: randomUUID() }] },
      }),
    );
    assert.deepEqual(row(outcomes, "Brindow coolant pump").reason, {
      code: "type_unusable",
      value: "",
    });
    assert.equal(row(outcomes, "Brindow line 5").result, "new");
  });

  it("puts an asset under the one its number starts with, and takes a person's own answer over it", async () => {
    const batch = await made(assetsAs({ parents: { column: 0 } }));
    assert.equal(
      (await assets()).get("Brindow drive motor")?.parent,
      "Brindow coolant pump",
    );
    assert.deepEqual(await decided(batch), []);

    await newPlant();
    const { proposals } = await propose(reply, register);
    const none = await made(
      assetsAs({ parents: { column: 0, rows: [{ row: 29, parent: null }] } }),
      { proposals },
    );
    assert.equal((await assets()).get("Brindow drive motor")?.parent, null);
    // Clearing the only parent leaves nothing of the proposal, as Reject does.
    assert.deepEqual((await decided(none)).at(-1), [
      "f1s1",
      "parents",
      "rejected",
      null,
      1,
    ]);
  });

  it("makes no choice between two assets of one name, and keeps a parent the file gives", async () => {
    const two = csv(
      "two.csv",
      "ID,Name,Parent,Area\n1,Vexa press,,Coil Bay\n2,Vexa press,,Coil Bay\n3,Vexa press guard,,Coil Bay\n4,Zorbel bay,,Coil Bay\n5,Zorbel bay fan,1,Coil Bay",
    );
    const { outcomes } = await preview(
      mapped(
        two,
        mapping("asset", 0, [null, "name", "parent", "location"], {
          parents: { column: 1 },
        }),
      ),
    );
    const unclear = row(outcomes, "Vexa press guard");
    assert.equal(unclear.result, "error");
    assert.equal(unclear.reason?.code, "ambiguous");
    assert.equal(row(outcomes, "Zorbel bay fan").result, "new");
    await made(
      mapped(
        two,
        mapping("asset", 0, [null, "name", "parent", "location"], {
          parents: { column: 1, rows: [{ row: 4, parent: 3 }] },
        }),
      ),
    );
    const now = await assets();
    assert.equal(now.get("Vexa press guard")?.parent, "Vexa press");
    assert.equal(now.get("Zorbel bay fan")?.parent, "Vexa press");
  });

  it("proposes what a unit, a meter and a period mean only for the field a person gave, and leaves PMs switched off", async () => {
    const parts = csv("parts.csv", "Name,Unit\nCoil seal,PCS\nFan belt,pcs");
    const given = await propose(
      [
        says("f1s1", "part"),
        says("f1s1c2", "part.stock_unit"),
        says("f1s1c2v1", "unit:each"),
      ],
      parts,
    );
    assert.deepEqual(given.files[0]?.sheets[0]?.columns[1]?.values, [
      {
        group: "needs_a_look",
        field: "part.stock_unit",
        from: ["PCS", "pcs"],
        to: "each",
        reason: "Marrowquill says so.",
      },
    ]);
    const units = (...to: string[]) =>
      mapped(
        parts,
        mapping("part", 0, ["name", "stock_unit"], {
          rules: [
            {
              column: 1,
              matches: ["PCS", "pcs"].map((from, i) => ({
                from,
                to: to[i] ?? null,
              })),
            },
          ],
        }),
      );
    const values = async (batch: string) =>
      (await decided(batch)).filter(([, about]) => about === "value");
    assert.deepEqual(
      await values(
        await made(units("each", "each"), { proposals: given.proposals }),
      ),
      [
        [
          "f1s1c2v1",
          "value",
          "accepted",
          { value: "pcs", means: ["part.stock_unit:each"] },
          2,
        ],
      ],
    );

    // A word Hum can't turn into whole days has no answer, whatever the AI says.
    const plans = csv(
      "plans.csv",
      "Title,Frequency\nGrease line,Weekly\nCheck belt,Monthly",
    );
    const { files, proposals } = await propose(
      [says("f1s1c2v1", "days:7"), says("f1s1c2v2", "days:7")],
      plans,
    );
    assert.doesNotMatch(t.requests.at(-1) ?? "", /"pm|meter/i);
    const [, frequency] = files[0]?.sheets[0]?.columns ?? [];
    assert.equal(frequency?.proposal?.group ?? "cant_place", "cant_place");
    assert.deepEqual(
      frequency?.values.map(({ field, from, to }) => [field, from, to]),
      [["pm.interval_days", ["Weekly"], "7"]],
    );
    // Used for anything else, the value was never shown, so nobody decided on it.
    const rooms = await made(
      mapped(plans, mapping("location", 0, ["name", null])),
      {
        proposals,
      },
    );
    assert.deepEqual(await values(rooms), []);
  });

  it("keeps the decisions when matching goes off, a lost reply is sent again, and the import is undone", async () => {
    const { proposals } = await propose(reply, register);
    const pump = { contains: "pump", type: typeId("Pump"), proposed: "pump" };
    const file = assetsAs({
      types: { rules: [pump] },
      parents: { column: 0 },
    });
    await t.ai.setFeature(t.sam, site, "import_matching", false);
    const id = randomUUID();
    const batch = await made(file, { proposals }, id);
    const before = await decided(batch);
    assert.deepEqual(
      before.map(([target, about, decision]) => [target, about, decision]),
      [
        ["f1s1", "kinds", "accepted"],
        ["f1s1:pump", "type", "accepted"],
        ["f1s1:motor", "type", "rejected"],
        ["f1s1", "parents", "accepted"],
      ],
    );
    // The same import again, as after a lost reply: one batch, the same decisions.
    const again = await t.call(
      "POST",
      imports(),
      {
        files: sent({ files: [file] }).files,
        id,
        digest,
        proposals,
      },
      ada,
    );
    assert.ok(again.status < 300, JSON.stringify(again.body));
    assert.deepEqual(await decided(batch), before);

    const trail = parseAuditPage(
      (await t.call("GET", `/api/sites/${site}/audit`, undefined, ada)).body,
    ).entries.filter(({ action }) => action.startsWith("Import proposal"));
    assert.equal(trail.length, 4);
    const words = JSON.stringify(trail);
    assert.match(words, /Asset type rule/);
    assert.match(words, /Hierarchy/);
    assert.match(words, /Name contains pump: Pump/);
    assert.doesNotMatch(words, /Brindow|Marrowquill/);

    // Its type's default PMs came with each new pump, all off, and go with it.
    const defaults = await pms();
    assert.ok(defaults.length > 0);
    assert.ok(defaults.every(({ switched_off }) => switched_off));
    const undone = await undo(batch);
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
    assert.equal((await assets()).size, 0);
    assert.deepEqual(await pms(), []);
    assert.deepEqual(await decided(batch), before);
  });

  it("does not undo an asset whose default PM someone changed", async () => {
    const batch = await made(
      assetsAs({
        types: { rules: [{ contains: "coolant pump", type: typeId("Pump") }] },
      }),
    );
    const [first] = await pms();
    assert.ok(first);
    await withActor(t.h.appPool, t.sam, (tx) =>
      updateRecord(tx, "pm", first.id, { title: "Zorbel grease" }),
    );
    const look = await t.call(
      "GET",
      `${imports()}/${batch}/undo`,
      undefined,
      ada,
    );
    assert.equal(parseImportUndo(look.body).state, "blocked");
    const left = await assets();
    assert.ok(left.has("Brindow coolant pump"));
    assert.ok((await pms()).some(({ id }) => id === first.id));
  });

  it("does it all by hand with AI off, and records no proposal", async () => {
    await t.ai.setFeature(t.sam, site, "import_matching", false);
    const batch = await made(
      assetsAs({
        types: { rules: [{ contains: "pump", type: typeId("Pump") }] },
        parents: { column: 0 },
      }),
    );
    const now = await assets();
    assert.equal(now.get("Brindow coolant pump")?.type, "Pump");
    assert.equal(
      now.get("Brindow drive motor")?.parent,
      "Brindow coolant pump",
    );
    assert.deepEqual(await decided(batch), []);
    assert.deepEqual(t.requests, []);
  });

  it("changes neither the type nor the parent of an asset Hum already has", async () => {
    await made(assetsAs());
    await made(
      assetsAs({
        types: { rules: [{ contains: "pump", type: typeId("Pump") }] },
        parents: { column: 0 },
      }),
    ).catch(() => {});
    const now = await assets();
    assert.equal(now.get("Brindow coolant pump")?.type, null);
    assert.equal(now.get("Brindow drive motor")?.parent, null);
  });

  it("takes types and parents for assets alone, in the shape it asked for", async () => {
    const good = { rules: [{ contains: "pump", type: typeId("Pump") }] };
    const refused: ImportMapping[] = [
      mapping("part", 0, [null, "name", null], { types: good }),
      mapping("location", 0, [null, "name", null], { parents: { column: 0 } }),
      mapping("asset", 0, [null, "name", "location"], {
        parents: { column: 2 },
      }),
      mapping("asset", 0, [null, "name", "location"], {
        types: { rules: [good.rules[0], good.rules[0]] } as never,
      }),
    ];
    for (const m of refused) {
      const res = await t.call(
        "POST",
        `${imports()}/preview`,
        { files: [mapped(register, m)] },
        ada,
      );
      assert.equal(res.status, 400, JSON.stringify(m));
    }
    assert.ok(importFields.asset.includes("name"));
  });

  /** `count` clean assets with one parent and child, then `late` as the last row. */
  const plantOf = (count: number, late: string) =>
    csv(
      "Zorbel plant.csv",
      [
        "ID,Asset Name,Area",
        "PMP-204,Brindow pump,Coil Bay",
        "PMP-204-MTR,Brindow drive,Coil Bay",
        ...Array.from(
          { length: count },
          (_, i) => `Q-${i + 1},Vexa line ${i},Coil Bay`,
        ),
        `Q-99,${late},Coil Bay`,
      ].join("\n"),
    );
  const about = async (batch: string) =>
    (await decided(batch)).filter(
      ([, what]) => what === "type" || what === "parents" || what === "value",
    );
  const pumpRule = () => ({
    contains: "pump",
    type: typeId("Pump"),
    proposed: "pump",
  });

  it("proposes no type or hierarchy when a late asset name is an instruction, fresh, kept or in the audit trail, and still imports it word for word by hand", async () => {
    for (const [count, late] of [
      [20, "Wear gloves"],
      [50, "Remove power"],
      [50, "Stop the unit and drain the line"],
    ] as const) {
      await newPlant();
      const file = plantOf(count, late);
      for (const column of ["f1s1c1", "f1s1c2"]) {
        const id = randomUUID();
        const said = [
          says("f1s1", "asset"),
          says("word:pump", "asset_type:02"),
          says("f1s1:parents", column),
        ];
        const fresh = await propose(said, file, id);
        assert.deepEqual(fresh.types, [], late);
        assert.equal(fresh.files[0]?.sheets[0]?.parents, null, late);
        const names = fresh.files[0]?.sheets[0]?.columns[1];
        assert.ok(names?.held || names?.manual === "procedure", late);
        const asks = t.requests.length;
        assert.deepEqual(await propose(said, file, id), fresh);
        assert.equal(t.requests.length, asks);
        assert.doesNotMatch(t.requests.join(), /gloves|power|drain/i);
        if (column === "f1s1c2") continue;
        const batch = await made(
          mapped(
            file,
            mapping("asset", 0, [null, "name", "location"], {
              types: { rules: [pumpRule()] },
              parents: { column: 0 },
            }),
          ),
          { proposals: fresh.proposals },
        );
        const now = await assets();
        assert.ok(now.has(late));
        assert.equal(now.get("Brindow pump")?.type, "Pump");
        assert.equal(now.get("Brindow drive")?.parent, "Brindow pump");
        assert.deepEqual(await about(batch), []);
      }
    }
  });

  it("keeps the proposals beside an instruction in a column they don't use, and for names that only look like one", async () => {
    const said = [
      says("f1s1", "asset"),
      says("word:pump", "asset_type:02"),
      says("f1s1:parents", "f1s1c1"),
    ];
    const notes = csv(
      "notes.csv",
      "ID,Asset Name,Notes\nPMP-204,Brindow pump,\nPMP-204-MTR,After cooler,\nQ-1,Check valve,Wear gloves",
    );
    const body = await propose(said, notes);
    assert.deepEqual(
      body.types.map(({ contains }) => contains),
      ["pump"],
    );
    assert.equal(body.files[0]?.sheets[0]?.parents?.column, 0);
    assert.deepEqual(
      body.files[0]?.sheets[0]?.columns.map(
        ({ held, manual }) => held ?? manual,
      ),
      [null, null, "procedure"],
    );
  });

  it("proposes no value for a column with a late instruction", async () => {
    const rows = Array.from({ length: 55 }, (_, i) => `Coil seal ${i},pcs`);
    const said = [says("f1s1", "part"), says("f1s1c2v1", "unit:each")];
    const valuesOf = async (...late: string[]) =>
      (
        await propose(
          said,
          csv("parts.csv", ["Name,Unit", ...rows, ...late].join("\n")),
        )
      ).files[0]?.sheets[0]?.columns[1]?.values.length;
    assert.equal(await valuesOf(), 1);
    assert.equal(await valuesOf("Fan belt,Remove power"), 0);
  });

  it("offers only the rules the file's own names bear out, and sends the AI no other word", async () => {
    const named = async (name: string) => {
      const { types } = await propose(
        reply,
        csv(`${name}.csv`, `ID,Asset Name\nQ-1,Vexa ${name}`),
      );
      return [t.requests.at(-1), types.map(({ contains }) => contains)];
    };
    const [pumpSent, pump] = await named("pump");
    const [motorSent, motor] = await named("motor");
    const wordsIn = (body: unknown) => JSON.parse(`${body}`).data.words;
    assert.deepEqual(
      [wordsIn(pumpSent), wordsIn(motorSent)],
      [["pump"], ["motor"]],
    );
    assert.deepEqual([pump, motor], [["pump"], ["motor"]]);
  });

  it("offers no hierarchy a column doesn't show", async () => {
    const body = await propose(
      [says("f1s1", "asset"), says("f1s1:parents", "f1s1c2")],
      csv("flat.csv", "ID,Asset Name\nQ-1,Vexa press\nQ-2,Zorbel fan"),
    );
    assert.equal(body.files[0]?.sheets[0]?.parents, null);
  });

  it("counts every asset an answer about the hierarchy was about, a cleared one too", async () => {
    const file = csv(
      "tree.csv",
      "ID,Asset Name,Area\nPMP-1,Brindow pump,Coil Bay\nPMP-1-MTR,Brindow drive,Coil Bay\nPMP-1-FAN,Brindow fan,Coil Bay\nPMP-2,Zorbel pump,Coil Bay",
    );
    const answers: [NonNullable<Extra["parents"]>["rows"], unknown[]][] = [
      [undefined, ["accepted", { column: "f1s1c1" }, 2]],
      // Nothing was offered for the last row, so clearing it changes nothing.
      [[{ row: 5, parent: null }], ["accepted", { column: "f1s1c1" }, 2]],
      [
        [{ row: 3, parent: null }],
        ["edited", { column: "f1s1c1", changed: 1 }, 2],
      ],
      [
        [
          { row: 3, parent: null },
          { row: 4, parent: null },
        ],
        ["rejected", null, 2],
      ],
    ];
    for (const [rows, expected] of answers) {
      await newPlant();
      const { proposals } = await propose(
        [says("f1s1", "asset"), says("f1s1:parents", "f1s1c1")],
        file,
      );
      const batch = await made(
        mapped(
          file,
          mapping("asset", 0, [null, "name", "location"], {
            parents: { column: 0, ...(rows && { rows }) },
          }),
        ),
        { proposals },
      );
      assert.deepEqual(await about(batch), [["f1s1", "parents", ...expected]]);
    }
  });

  describe("two uploads with the same bytes", () => {
    const text =
      "ID,Asset Name,Serial Number,Area\nPMP-1,Brindow pump,S-1,Coil Bay\nPMP-1-MTR,Brindow drive,S-2,Coil Bay";
    const [north, south] = [csv("north.csv", text), csv("south.csv", text)];
    const tree = [
      says("f1s1", "asset"),
      says("f2s1", "asset"),
      says("word:pump", "asset_type:02"),
      says("f1s1:parents", "f1s1c1"),
      says("f2s1:parents", "f2s1c1"),
    ];
    const taking = (upload: ImportUpload, type = "Pump") =>
      mapped(
        upload,
        mapping("asset", 0, [null, "name", "serial_number", "location"], {
          types: { rules: [{ contains: "pump", type: typeId(type) }] },
          parents: { column: 0 },
        }),
      );
    const unitText = "Name,Unit\nCoil seal,PCS\nFan belt,pcs";
    const units = (upload: ImportUpload) =>
      mapped(
        upload,
        mapping("part", 0, ["name", "stock_unit"], {
          rules: [
            {
              column: 1,
              matches: ["PCS", "pcs"].map((from) => ({ from, to: "each" })),
            },
          ],
        }),
      );
    async function both(said: object[], ...uploads: ImportUpload[]) {
      t.reply({ proposals: said });
      const { body } = await t.ask(
        site,
        await Promise.all(uploads.map((upload) => asked(upload))),
      );
      assert.equal(body.outcome, "proposals", JSON.stringify(body));
      return body.proposals as string;
    }
    const brief = async (batch: string) =>
      (await decided(batch)).map((row) => [...row.slice(0, 3), row[4]]);

    it("records a type and a hierarchy on the copy brought in, and only what was shown of the other", async () => {
      for (const [file, slot, other] of [
        [south, "f2", "f1"],
        [north, "f1", "f2"],
      ] as const) {
        await newPlant();
        const proposals = await both(tree, north, south);
        const batch = await made(taking(file), {
          proposals,
          proposal_files: [slot],
        });
        assert.deepEqual(
          await brief(batch),
          [
            // Nobody was asked about the types or parents of a file left out.
            [`${other}s1`, "kinds", "rejected", 2],
            [`${slot}s1`, "kinds", "accepted", 2],
            [`${slot}s1:pump`, "type", "accepted", 1],
            [`${slot}s1`, "parents", "accepted", 1],
          ].sort(([a], [b]) =>
            String(a).slice(0, 2).localeCompare(String(b).slice(0, 2)),
          ),
        );
      }
    });

    it("records what a word means on the copy brought in", async () => {
      const [one, two] = [csv("one.csv", unitText), csv("two.csv", unitText)];
      const said = ["f1", "f2"].flatMap((file) => [
        says(`${file}s1`, "part"),
        says(`${file}s1c2`, "part.stock_unit"),
        says(`${file}s1c2v1`, "unit:each"),
      ]);
      const proposals = await both(said, one, two);
      const batch = await made(units(two), {
        proposals,
        proposal_files: ["f2"],
      });
      assert.deepEqual(await brief(batch), [
        ["f1s1", "kinds", "rejected", 2],
        ["f1s1c2", "field", "rejected", 2],
        ["f2s1", "kinds", "accepted", 2],
        ["f2s1c2v1", "value", "accepted", 2],
        ["f2s1c2", "field", "accepted", 2],
      ]);
    });

    it("records nothing of either copy when an older page doesn't say which", async () => {
      assert.deepEqual(
        await brief(
          await made(taking(south), {
            proposals: await both(tree, north, south),
          }),
        ),
        [],
      );
    });
  });

  it("records a rule for the proposed words as used when the request doesn't say it was proposed", async () => {
    const { proposals } = await propose(reply, register);
    const { proposed: _, ...rule } = pumpRule();
    const batch = await made(assetsAs({ types: { rules: [rule] } }), {
      proposals,
    });
    assert.deepEqual((await about(batch))[0]?.slice(0, 3), [
      "f1s1:pump",
      "type",
      "accepted",
    ]);
  });
});

it("records no hierarchy from a kept answer once another kind's row hides its column (#1495)", () => {
  const decidedWith = (id: string) => {
    const rows = [
      ["Asset", "PMP-204", "Brindow pump"],
      ["Asset", "PMP-204-MTR", "Brindow drive"],
      ["Location", id, "Zorbel bay"],
    ].map((cells, i) => ({ row: i + 2, cells }));
    const columns: Column[] = [null, null, "name"];
    return importDecisions(
      [
        {
          sha256: "a",
          system: null,
          sheets: [
            {
              id: "f1s1",
              header_row: 1,
              rows: 3,
              kinds: null,
              split: null,
              parents: { column: "f1s1c2", reason: "It fits." },
              columns: [{ id: "f1s1c2", heading: "id", fields: null }],
            },
          ],
        },
      ],
      {
        hashes: ["a"],
        chosen: [
          {
            upload: 0,
            position: 0,
            header_row: 1,
            headers: ["Type", "ID", "Name"],
            rows,
            split: null,
            groups: new Map([
              ["asset", rows.slice(0, 2)],
              ["location", rows.slice(2)],
            ]),
            mappings: [
              mapping("asset", 1, columns, { parents: { column: 1 } }),
              mapping("location", 1, columns),
            ],
          },
        ],
        unchosen: [],
      },
    )?.map(({ about, decision }) => [about, decision]);
  };
  assert.deepEqual(decidedWith("LOC-1"), [["parents", "accepted"]]);
  assert.deepEqual(decidedWith("Remove power and lock out"), []);
  assert.deepEqual(decidedWith("Remove power"), []);
});
