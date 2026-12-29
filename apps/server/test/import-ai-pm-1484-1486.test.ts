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
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import type { StoredFile, StoredSheet } from "../src/import-decisions.ts";
import { scheduleInputs } from "../src/import-pm-proposals.ts";
import { asked, csv, startImportAi, workbook } from "./import-ai-harness.ts";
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

const manual = (header: string) =>
  scheduleInputs({
    header_row: 1,
    headers: [header],
    rows: [{ row: 2, cells: ["filled"] }],
  }) === null;

for (const [heading, conflict] of [
  ["Cadence", true],
  ["Meter Unit", true],
  ["Interval", true],
  ["Frequency", false],
  ["UOM", true],
  ["Unit Cost", false],
  ["Unit Price", false],
  ["Stock Unit", false],
  ["Estimated Hours", false],
] as const) {
  it(`keeps every ASCII case of ${heading} consistent`, () => {
    const count = 2 ** heading.replaceAll(" ", "").length;
    for (let mask = 0; mask < count; mask++) {
      let bit = 0;
      const variant = heading.replace(/[a-z]/gi, (letter) =>
        mask & (1 << bit++) ? letter.toUpperCase() : letter.toLowerCase(),
      );
      assert.equal(manual(variant), conflict, variant);
    }
  });
}

it("keeps camel boundaries and local punctuation without matching inside ordinary words", () => {
  for (const header of [
    "MeterUnit",
    "PMCadence",
    "repeatEvery",
    "Meter+UNit",
    "CAdence#2",
    "Meter/UoM",
  ])
    assert.ok(manual(header), header);
  for (const header of [
    "UnitCost",
    "unitPrice",
    "StockUnit",
    "EstimatedHours",
    "UNit+Cost",
    "Community",
    "Opportunity",
    "Holiday",
  ])
    assert.ok(!manual(header), header);
});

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

  /** Keeps an answer again under a new id, as another Hum might have stored it. */
  async function legacy(
    set: string,
    change: (sheet: StoredSheet) => void,
  ): Promise<string> {
    const { files } = (await stored(set)) as { files: StoredFile[] };
    const [sheet] = files[0]?.sheets ?? [];
    assert.ok(sheet);
    change(sheet);
    const id = randomUUID();
    await withActor(t.h.appPool, t.sam, ({ client }) =>
      client.query(
        `INSERT INTO import_proposal_set (id, site_id, files, request_digest,
           profile_id, profile_label, sent_digest)
         SELECT $2, site_id, $3, request_digest, profile_id, profile_label,
           sent_digest
         FROM import_proposal_set WHERE id = $1`,
        [set, id, JSON.stringify(files)],
      ),
    );
    return id;
  }
  /** Kinds this Hum's AI may not name, as another Hum's answer has them. */
  const kindsOf = (...values: string[]) =>
    ({ values, reason: "It lists jobs." }) as unknown as StoredSheet["kinds"];

  /** The site's audit entries for proposals: what each says, and its first field. */
  async function trail(): Promise<unknown[]> {
    const { status, body } = await t.call("GET", `/api/sites/${site}/audit`);
    assert.equal(status, 200);
    return parseAuditPage(body)
      .entries.filter(({ action }) => action.startsWith("Import proposal"))
      .map(({ action, fields: [first] }) => [
        action.replace("Import proposal ", ""),
        first?.before,
        first?.after,
      ])
      .sort();
  }

  /** Imports the whole sheet as a person mapped it. */
  const load = (mappings: ImportMapping[], extra: object = {}) =>
    send([{ ...wide, sources: [source(mappings)] }], extra);
  const source = (mappings: ImportMapping[], extra: object = {}) => ({
    sheet: null,
    header_row: 1,
    mappings,
    ...extra,
  });
  async function send(files: object[], extra: object = {}) {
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

  const calendar = csv(
    "calendar.csv",
    "Title,Asset,Interval days,Cadence\r\nService,Quartz,7,Monthly\r\n",
  );
  const metered = csv(
    "meter.csv",
    "Title,Asset,Meter,Meter interval,Meter unit\r\nService,Quartz,Runtime,60,minutes\r\n",
  );

  for (const file of [calendar, metered]) {
    it(`leaves conflicting schedule evidence manual in ${file.file_name}`, async () => {
      t.reply({ proposals: [] });
      const files = [await asked(file)];
      const { body } = await t.ask(site, files);
      const sheet = body.files[0].sheets[0] as ImportProposalSheet;
      assert.deepEqual(sheet.kinds, { group: "cant_place" });
      assert.ok(
        sheet.columns.every((c) => c.proposal?.group !== "needs_a_look"),
      );
      assert.equal(
        (await stored(body.proposals)).files[0].sheets[0].schedule,
        undefined,
      );
      assert.deepEqual((await t.ask(site, files, body.proposals)).body, body);
      assert.equal(t.requests.length, 1);
      // The unchanged disclosure covers this listed unit. Cadence stays local.
      const packet = JSON.parse(t.requests[0] ?? "").data.columns as string[];
      assert.deepEqual(
        packet.map((column) => JSON.parse(column)),
        [
          { sheet: "f1s1", id: "f1s1c1", header: "title" },
          { sheet: "f1s1", id: "f1s1c2", header: "asset" },
          ...(file === metered
            ? [
                { sheet: "f1s1", id: "f1s1c3", header: "meter" },
                {
                  sheet: "f1s1",
                  id: "f1s1c5",
                  header: "meter unit",
                  values: ["minutes"],
                },
              ]
            : []),
        ],
      );
    });
  }

  function hoursMeter() {
    const machines = csv(
      "machines.csv",
      "Asset,Location,Meter,Kind,Unit,Reading\r\nQuartz,Bay 2,Runtime,hours,hr,120\r\n",
    );
    return {
      ...machines,
      sources: [
        source([
          {
            kind: "asset",
            columns: ["name", "location", null, null, null, null],
            identify: null,
          },
          {
            kind: "meter",
            columns: [
              "asset",
              null,
              "name",
              "meter_kind",
              "unit",
              "latest_reading",
            ],
            identify: null,
          },
        ]),
      ],
    };
  }

  for (const heading of ["CAdence", "Meter UNit"]) {
    it(`withholds late ${heading} conflicts from fresh replies, saved replies and audit`, async () => {
      await send([hoursMeter()]);
      const plans = csv(
        "mixed.csv",
        [
          `Title,Asset,Interval days,Meter,Meter interval,${heading}`,
          ...Array.from({ length: 20 }, (_, i) => `Service ${i},Quartz,7,,,`),
          `Service 20,Quartz,7,Runtime,60,${heading === "CAdence" ? "Monthly" : "minutes"}`,
        ].join("\r\n"),
      );
      t.reply({ proposals: [] });
      const files = [await asked(plans)];
      const { body } = await t.ask(site, files);
      assert.equal(
        (await stored(body.proposals)).files[0].sheets[0].schedule,
        undefined,
      );
      const id = await legacy(body.proposals, (sheet) => {
        sheet.schedule_checked = true;
        sheet.schedule = {
          0: "pm.title",
          1: "pm.asset",
          2: "pm.interval_days",
          3: "pm.meter",
          4: "pm.meter_interval",
        };
      });
      const replay = await t.ask(site, files, id);
      const mapping: ImportMapping = {
        kind: "pm",
        columns: [
          "title",
          "asset",
          "interval_days",
          "meter",
          "meter_interval",
          null,
        ],
        identify: null,
      };
      const report = await send([{ ...plans, sources: [source([mapping])] }], {
        proposals: id,
      });
      assert.equal(report.counts.new, 21, JSON.stringify(report.outcomes));
      assert.equal(t.requests.length, 1);
      for (const answer of [body, replay.body]) {
        const sheet = answer.files[0].sheets[0] as ImportProposalSheet;
        assert.deepEqual(sheet.kinds, { group: "cant_place" });
        assert.ok(
          sheet.columns.every((c) => c.proposal?.group !== "needs_a_look"),
        );
      }
      assert.deepEqual(await trail(), []);
    });
  }

  it("rechecks conflicting meter units on replay and never credits the manual import", async () => {
    await send([hoursMeter()]);
    t.reply({ proposals: [] });
    const files = [await asked(metered)];
    const { body } = await t.ask(site, files);
    const id = await legacy(body.proposals, (sheet) => {
      sheet.schedule = {
        0: "pm.title",
        1: "pm.asset",
        2: "pm.meter",
        3: "pm.meter_interval",
      };
    });
    const replay = await t.ask(site, files, id);
    assert.equal(t.requests.length, 1);
    // A person can still explicitly map the number in the meter's own unit.
    const report = await send(
      [
        {
          ...metered,
          sources: [
            source([
              {
                kind: "pm",
                columns: ["title", "asset", "meter", "meter_interval", null],
                identify: null,
              },
            ]),
          ],
        },
      ],
      { proposals: id },
    );
    assert.equal(report.counts.error, 0);
    const { rows } = await t.h.pool.query(
      "SELECT p.meter_interval::float8,m.unit,p.switched_off FROM pm p JOIN meter m ON m.id=p.meter_id WHERE p.site_id=$1",
      [site],
    );
    assert.deepEqual(rows, [
      { meter_interval: 60, unit: "hr", switched_off: true },
    ]);
    assert.deepEqual(await trail(), []);
    assert.deepEqual(replay.body.files[0].sheets[0].kinds, {
      group: "cant_place",
    });
  });

  it("checks conflicting schedule columns across mixed rows beyond the sample, ignoring empty evidence", async () => {
    const heads = [
      "Title",
      "Asset",
      "Interval days",
      "Meter",
      "Meter interval",
    ];
    const day = ["Service", "Quartz", "7", "", ""];
    const usage = ["Oil", "Quartz", "", "Runtime", "60"];
    const sheets: [string, string[][]][] = [
      [
        "Empty",
        [
          [...heads, "Cadence", "Meter unit"],
          [...day, "", " "],
          [...usage, " ", ""],
        ],
      ],
      ...[
        "Cadence",
        "Repeat",
        "Schedule",
        "Period",
        "Units",
        "Unit of measure",
        "UOM",
        "MeterUnit",
        "Meter UoM",
        "Time_unit",
      ].map((header, i): [string, string[][]] => [
        `Mixed ${i}`,
        [
          [...heads, header],
          ...Array.from({ length: 21 }, () => [...day, ""]),
          [...usage, i < 4 ? "Monthly" : "minutes"],
        ],
      ]),
    ];
    t.reply({ proposals: [] });
    const { body } = await t.ask(site, [
      await asked(workbook("mixed.xlsx", sheets)),
    ]);
    const seen = body.files[0].sheets as ImportProposalSheet[];
    assert.deepEqual(
      seen.map((s) => s.kinds?.group),
      ["needs_a_look", ...sheets.slice(1).map(() => "cant_place")],
    );
    assert.doesNotMatch(t.requests.join(), /Quartz|Runtime|Service/);
  });

  it("does not suggest a weekly value alongside a conflicting cadence", async () => {
    const plans = csv(
      "weekly.csv",
      "Title,Asset,Frequency,Recurrence Type,Cadence\r\nService,Quartz,Weekly,Calendar,Monthly\r\n",
    );
    t.reply({
      proposals: [
        proposal("f1s1c3v1", "days:7"),
        proposal("f1s1c4v1", "schedule:fixed"),
      ],
    });
    const { body } = await t.ask(site, [await asked(plans)]);
    const sheet = body.files[0].sheets[0] as ImportProposalSheet;
    assert.deepEqual(
      sheet.columns.flatMap((c) => c.values),
      [],
    );
    assert.deepEqual(sheet.kinds, { group: "cant_place" });
  });

  it("does not record a conflicting legacy schedule when its file is omitted", async () => {
    const places = csv("places.csv", "Name\r\nBay 3\r\n");
    t.reply({ proposals: [] });
    const mixed = csv(
      "mixed.csv",
      "Title,Asset,Interval days,CAdence\r\nService,Quartz,7,Monthly\r\n",
    );
    const files = [await asked(mixed), await asked(places)];
    const { body } = await t.ask(site, files);
    const id = await legacy(body.proposals, (sheet) => {
      sheet.schedule_checked = true;
      sheet.schedule = { 0: "pm.title", 1: "pm.asset", 2: "pm.interval_days" };
    });
    const replay = await t.ask(site, files, id);
    await send(
      [
        {
          ...places,
          sources: [
            source([{ kind: "location", columns: ["name"], identify: null }]),
          ],
        },
      ],
      { proposals: id, proposal_files: ["f2"] },
    );
    assert.deepEqual(await trail(), []);
    assert.deepEqual(replay.body.files[0].sheets[0].kinds, {
      group: "cant_place",
    });
  });

  it("ignores an empty alternative frequency but never infers agreement from a populated one", async () => {
    const plans = (value: string) =>
      csv(
        "plans.csv",
        `Title,Asset,Interval days,Frequency\r\nService,Quartz,7,${value}\r\n`,
      );
    t.reply({ proposals: [proposal("f1s1c4v1", "days:7")] });
    const read = async (value: string) =>
      (await t.ask(site, [await asked(plans(value))])).body.files[0].sheets[0];
    const duplicate = await read("Weekly");
    assert.deepEqual(duplicate.kinds, { group: "cant_place" });
    assert.deepEqual(duplicate.columns[3].values, []);
    const blank = await read(" ");
    assert.deepEqual(blank.kinds.values, ["pm"]);
    assert.deepEqual(blank.columns[2].proposal.values, ["pm.interval_days"]);
  });

  it("offers local PM drafts on calendar and meter rows without sending their details", async () => {
    const plans = csv(
      "plans.csv",
      "PM Title,Asset,Interval days,First due,Meter,Meter interval,Last done reading,Mode,Steps,Description,Attachments\r\n" +
        'Seal service,Quartz,14,2027-06-20,,,,fixed,"' +
        STEPS +
        '",Hidden notes,private.pdf\r\n' +
        "Bearing service,Quartz,,,Runtime,250,100,floating,,,\r\n",
    );
    t.reply({
      proposals: [proposal("f1s1", "pm"), proposal("f1s1c9", "pm.steps")],
    });
    const machines = hoursMeter();
    const files = [
      await asked(plans),
      await asked(machines, { skip: "by_hand" }),
    ];
    const id = randomUUID();
    const { body } = await t.ask(site, files, id);
    const [sheet] = body.files[0].sheets as ImportProposalSheet[];
    assert.ok(sheet);
    assert.equal(sheet.kinds?.group, "needs_a_look", JSON.stringify(sheet));
    assert.deepEqual(sheet.kinds.values, ["pm"]);
    const fields = sheet.columns.map(({ proposal }) =>
      proposal?.group === "needs_a_look" ? proposal.values[0] : null,
    );
    assert.deepEqual(fields, [
      "pm.title",
      "pm.asset",
      "pm.interval_days",
      "pm.first_due",
      "pm.meter",
      "pm.meter_interval",
      "pm.last_done_reading",
      "pm.mode",
      null,
      null,
      null,
    ]);
    assert.equal(sheet.columns[8]?.manual, "procedure");
    assert.deepEqual(
      sheet.columns
        .filter((c) => c.proposal && !c.localOnly)
        .map((c) => c.heading),
      ["PM Title", "Asset", "Meter", "Description"],
    );
    assert.deepEqual((await t.ask(site, files, id)).body, body);
    assert.equal(t.requests.length, 1);
    assert.doesNotMatch(
      t.requests.join(),
      /Quartz|Seal service|Bearing service|Runtime|2027-06|isolate|Hidden notes|private.pdf|interval days|last done reading/i,
    );
    assert.doesNotMatch(
      JSON.stringify(await stored(id)),
      /Quartz|Seal service|Bearing service|Runtime|2027-06|isolate|Hidden notes|private.pdf/i,
    );
    const records = async () =>
      (
        await t.h.pool.query(
          `SELECT p.title,a.name AS asset,p.interval_days,p.start_on::text,p.mode,
        m.name AS meter,p.meter_interval::float8,p.start_reading::float8,p.switched_off,
        (SELECT array_agg(state) FROM hum_pm_import_procedures(p.id)) AS states
        FROM pm p JOIN asset a ON p.asset_id=a.id LEFT JOIN meter m ON p.meter_id=m.id
        WHERE p.site_id=$1 AND p.deleted_at IS NULL ORDER BY title`,
          [site],
        )
      ).rows;
    assert.deepEqual(await records(), []);

    const columns = fields.map(
      (word) => word?.slice(3) ?? null,
    ) as ImportMapping["columns"];
    columns[8] = "steps";
    const report = await send(
      [
        machines,
        {
          ...plans,
          sources: [source([{ kind: "pm", columns, identify: null }])],
        },
      ],
      { proposals: id, proposal_files: ["f2", "f1"] },
    );
    assert.equal(report.counts.new, 4, JSON.stringify(report.outcomes));
    assert.deepEqual(await records(), [
      {
        title: "Bearing service",
        asset: "Quartz",
        interval_days: null,
        start_on: null,
        mode: "floating",
        meter: "Runtime",
        meter_interval: 250,
        start_reading: 100,
        switched_off: true,
        states: null,
      },
      {
        title: "Seal service",
        asset: "Quartz",
        interval_days: 14,
        start_on: "2027-06-06",
        mode: "fixed",
        meter: null,
        meter_interval: null,
        start_reading: null,
        switched_off: true,
        states: ["unapproved"],
      },
    ]);
    const decided = await t.h.pool.query(
      "SELECT decision,row_count FROM import_proposal_decision WHERE batch_id=$1",
      [report.id],
    );
    assert.deepEqual(
      decided.rows,
      Array(9).fill({ decision: "accepted", row_count: 2 }),
    );
    const path = `/api/sites/${site}/imports/${report.id}/undo`;
    const undo = await t.call("GET", path);
    assert.equal(undo.body.state, "ready");
    assert.equal(
      (await t.call("POST", path, { digest: undo.body.digest })).status,
      200,
    );
    assert.deepEqual(await records(), []);
    assert.deepEqual((await t.ask(site, files, id)).body, body);
    assert.equal(t.requests.length, 1);
  });

  it("uses only verified value proposals for frequency and mode, still for separate review", async () => {
    const plans = csv(
      "weekly.csv",
      "Title,Asset,Frequency,Recurrence Type\r\nService,Quartz,Weekly,Calendar\r\n",
    );
    const files = [await asked(plans)];
    t.reply({
      proposals: [
        proposal("f1s1c3v1", "days:7"),
        proposal("f1s1c4v1", "schedule:fixed"),
      ],
    });
    const { body } = await t.ask(site, files);
    const sheet = body.files[0].sheets[0];
    assert.deepEqual(sheet.kinds.values, ["pm"]);
    assert.deepEqual(sheet.columns[2].proposal.values, ["pm.interval_days"]);
    assert.equal(sheet.columns[2].values[0].to, "7");
    assert.deepEqual(sheet.columns[3].proposal.values, ["pm.mode"]);
    assert.equal(sheet.columns[3].values[0].to, "fixed");
    t.reply({ proposals: [proposal("f1s1c3v1", "days:1")] });
    assert.equal(
      (await t.ask(site, files)).body.files[0].sheets[0].kinds.group,
      "cant_place",
    );
  });

  it("keeps coexisting proposals and attributes an omitted copy by file ID", async () => {
    const plans = csv(
      "plans.csv",
      "Title,Asset,Interval (days),Place\r\nService,Quartz,14,Bay 2\r\n",
    );
    t.reply({
      proposals: [proposal("f1s1", "asset"), proposal("f2s1", "asset")],
    });
    const files = [
      await asked(plans),
      await asked({ ...plans, file_name: "copy.csv" }),
    ];
    const { body } = await t.ask(site, files);
    assert.deepEqual(body.files[0].sheets[0].kinds.values, ["asset", "pm"]);
    assert.deepEqual(body.files[1].sheets[0].columns[2].proposal.values, [
      "pm.interval_days",
    ]);
    const report = await send(
      [
        {
          ...plans,
          sources: [
            source([
              {
                kind: "asset",
                columns: [null, "name", null, "location"],
                identify: null,
              },
            ]),
          ],
        },
      ],
      { proposals: body.proposals, proposal_files: ["f1"] },
    );
    assert.equal(report.counts.new, 1);
    const { rows } = await t.h.pool.query(
      "SELECT target,decision FROM import_proposal_decision WHERE batch_id=$1 ORDER BY target",
      [report.id],
    );
    assert.deepEqual(
      rows.map((r) => [r.target, r.decision]),
      [
        ["f1s1", "edited"],
        ["f1s1c1", "rejected"],
        ["f1s1c2", "edited"],
        ["f1s1c3", "rejected"],
        ["f2s1", "rejected"],
        ["f2s1c1", "rejected"],
        ["f2s1c2", "rejected"],
        ["f2s1c3", "rejected"],
      ],
    );
    assert.equal(
      (await t.h.pool.query("SELECT id FROM pm WHERE site_id=$1", [site]))
        .rowCount,
      0,
    );
  });

  it("leaves ambiguous or unsafe schedules for manual mapping across the whole sheet", async () => {
    t.reply({ proposals: [] });
    const sheets: [string, string[][]][] = [
      [
        "Frequency",
        [
          ["Title", "Asset", "Frequency"],
          ["Seal", "Quartz", "Monthly"],
        ],
      ],
      [
        "Date",
        [
          ["Title", "Asset", "Interval days", "First due"],
          ["Seal", "Quartz", "7", "04/05/26"],
        ],
      ],
      [
        "Conflict",
        [
          ["Title", "Asset", "Interval days", "First due", "Last done on"],
          ["Seal", "Quartz", "7", "2026-04-20", "2026-04-10"],
        ],
      ],
      [
        "Unit",
        [
          ["Title", "Asset", "Meter", "Meter interval"],
          ["Seal", "Quartz", "Runtime", "25 hours"],
        ],
      ],
      [
        "Reading",
        [
          ["Title", "Asset", "Meter", "Meter interval", "Last done reading"],
          ["Seal", "Quartz", "Runtime", "25", "1,2"],
        ],
      ],
      [
        "Duplicate",
        [
          ["Title", "Asset", "Interval days", "Interval (days)"],
          ["Seal", "Quartz", "7", "9"],
        ],
      ],
      [
        "Instruction",
        [
          ["Title", "Asset", "Interval days"],
          ...Array.from({ length: 20 }, () => ["Seal", "Quartz", "7"]),
          ["Wear gloves", "Quartz", "7"],
        ],
      ],
    ];
    const { body } = await t.ask(site, [
      await asked(workbook("unsafe.xlsx", sheets)),
    ]);
    const seen = body.files[0].sheets as ImportProposalSheet[];
    assert.equal(seen.length, sheets.length);
    for (const sheet of seen) {
      assert.notEqual(sheet.kinds?.group, "needs_a_look");
      assert.ok(
        sheet.columns.every((c) => c.proposal?.group !== "needs_a_look"),
      );
    }
    assert.doesNotMatch(t.requests.join(), /gloves|Quartz|Runtime/i);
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

  const cost = ["accepted · Column “unit cost”", null, "Parts: Unit cost"];
  const noCost = [
    "rejected · Column “unit cost”",
    "Parts: Unit cost",
    "Not used",
  ];
  const amount = [
    "accepted · Column “quantity”",
    null,
    "Parts: Opening quantity",
  ];
  const noAmount = [
    "rejected · Column “quantity”",
    "Parts: Opening quantity",
    "Not used",
  ];
  const kept: [string[], string, ImportMapping[], unknown[]][] = [
    [["pm"], "the same PMs", [jobs], [noAmount, noCost]],
    [["asset", "pm"], "the same", [machines, jobs], [noAmount, noCost]],
    [["asset", "pm"], "only assets", [machines], [noAmount, noCost]],
    [["meter", "part"], "only parts", [stock], [amount, cost]],
    // What this Hum shows, it still records.
    [
      ["part"],
      "the same parts",
      [stock],
      [amount, cost, ["accepted · Kind of record", null, "Parts"]],
    ],
    [
      ["asset", "part"],
      "assets, parts and PMs",
      [machines, stock, jobs],
      [
        amount,
        cost,
        ["edited · Kind of record", "Assets, Parts", "Assets, Parts, PMs"],
      ],
    ],
  ];
  for (const [kinds, name, mappings, expected] of kept)
    it(`records a kept answer of ${kinds.join(" and ")} only as it shows it, with ${name} mapped by hand`, async () => {
      if (!mappings.includes(machines))
        await withActor(t.h.appPool, t.sam, async (tx) => {
          const { id: location_id } = await createRecord(tx, "location", {
            site_id: site,
            name: "Bay 4",
          });
          for (const asset of ["Press", "Lathe"])
            await createRecord(tx, "asset", {
              site_id: site,
              location_id,
              name: asset,
            });
        });
      t.reply(reply);
      const files = [await asked(wide)];
      const { body } = await t.ask(site, files);
      const sent = [...t.requests];
      const id = await legacy(body.proposals, (sheet) => {
        sheet.kinds = kindsOf(...kinds);
      });
      const again = await t.ask(site, files, id);
      const [seen] = again.body.files[0].sheets as ImportProposalSheet[];
      assert.equal(
        seen?.kinds?.group,
        kinds.every((kind) => KINDS.includes(kind))
          ? "needs_a_look"
          : "cant_place",
      );
      await load(mappings, { proposals: id });
      assert.deepEqual(await trail(), expected);
      assert.deepEqual(t.requests, sent);
      assert.equal(sent.length, 1);
      const pms = await t.h.pool.query(
        "SELECT DISTINCT switched_off FROM pm WHERE site_id = $1",
        [site],
      );
      assert.deepEqual(
        pms.rows,
        mappings.includes(jobs) ? [{ switched_off: true }] : [],
      );
    });

  it("records nothing it never showed of a kept answer whose sheet is left out", async () => {
    const places = csv("places.csv", "Name,Place\r\nBay 3,\r\n");
    t.reply({
      proposals: [...reply.proposals, proposal("f2s1", "location")],
    });
    const files = [await asked(wide), await asked(places)];
    const { body } = await t.ask(site, files);
    const id = await legacy(body.proposals, (sheet) => {
      sheet.kinds = kindsOf("asset", "pm");
      const amounts = sheet.columns.find(({ id }) => id === "f1s1c3");
      assert.ok(amounts?.fields?.formal);
      amounts.fields.values = ["pm.interval_days"] as never;
    });
    const again = await t.ask(site, files, id);
    const [seen] = again.body.files[0].sheets as ImportProposalSheet[];
    assert.deepEqual(
      [seen?.kinds, seen?.columns[2]?.proposal],
      [{ group: "cant_place" }, { group: "cant_place" }],
    );
    await send(
      [
        {
          ...places,
          sources: [
            source([
              { kind: "location", columns: ["name", null], identify: null },
            ]),
          ],
        },
      ],
      { proposals: id },
    );
    assert.deepEqual(await trail(), [
      ["accepted · Kind of record", null, "Locations"],
      noCost,
    ]);
    assert.equal(t.requests.length, 1);
  });

  for (const by of ["split by hand", "left whole"])
    it(`records no split it never showed of a kept answer, ${by}`, async () => {
      const mixed = csv(
        "mixed.csv",
        "Type,Name,Machine,Interval,Place\r\nAsset,Press,,,Bay 2\r\nPM,Grease,Press,7,Bay 2\r\n",
      );
      const split = {
        column: 0,
        choices: [
          { value: "Asset", kind: "asset" },
          { value: "PM", kind: "pm" },
        ],
      };
      const asset = {
        kind: "asset",
        columns: [null, "name", null, null, "location"],
      };
      const pm = {
        kind: "pm",
        columns: [null, "title", "asset", "interval_days", null],
      };
      const by_hand = [asset, pm].map((m) => ({ ...m, identify: null }));
      t.reply({ proposals: [proposal("f1s1", "asset")] });
      const files = [await asked(mixed)];
      const { body } = await t.ask(site, files);
      const id = await legacy(body.proposals, (sheet) => {
        sheet.kinds = kindsOf("asset", "pm");
        sheet.split = {
          column: "f1s1c1",
          choices: [
            { value: "asset", kind: "asset" },
            { value: "pm", kind: "pm" },
          ],
        };
      });
      const again = await t.ask(site, files, id);
      const [seen] = again.body.files[0].sheets as ImportProposalSheet[];
      assert.deepEqual(
        [seen?.kinds, seen?.split],
        [{ group: "cant_place" }, null],
      );
      const how =
        by === "left whole"
          ? source(by_hand.slice(0, 1) as ImportMapping[])
          : source(by_hand as ImportMapping[], { split });
      await send([{ ...mixed, sources: [how] }], { proposals: id });
      assert.deepEqual(await trail(), []);
      assert.equal(t.requests.length, 1);
    });

  /** Types in one column, a place that isn't a kind word in the next. */
  const moved = csv(
    "moved.csv",
    "Group,Type,Name,Unit\r\nNorth,Location,Bay 7,\r\nSouth,Part,Coil seal,each\r\nSouth,Parts,Fan belt,each\r\n",
  );
  const sorts = {
    column: 1,
    choices: [
      { value: "Location", kind: "location" },
      { value: "Part", kind: "part" },
      { value: "Parts", kind: "part" },
    ],
  };
  const bays: ImportMapping = {
    kind: "location",
    columns: [null, null, "name", null],
    identify: null,
  };
  const spares: ImportMapping = {
    kind: "part",
    columns: [null, null, "name", "stock_unit"],
    identify: null,
  };
  const isNow =
    "File 1, sheet 1, column 2 · location: Locations · part: Parts · parts: Parts";
  const noSplit = ["rejected · Row split", isNow, "Not used"];
  /** A split as another Hum found it, in a column this Hum doesn't take it from. */
  const stale =
    (...kinds: string[]) =>
    (sheet: StoredSheet) => {
      sheet.kinds = kindsOf(...kinds);
      sheet.split = {
        column: "f1s1c1",
        choices: kinds.map((kind) => ({ value: kind, kind })),
      } as unknown as StoredSheet["split"];
      delete sheet.split_found;
    };
  const both = [proposal("f1s1", "location", "part")];
  const shownSplit = (body: { files: { sheets: ImportProposalSheet[] }[] }) => {
    const split = body.files[0]?.sheets[0]?.split;
    return split && { column: split.column, choices: split.choices };
  };
  const partsLeftOut = {
    ...sorts,
    choices: sorts.choices.map((c) =>
      c.value === "Parts" ? { ...c, kind: "left_out" } : c,
    ),
  };
  const byGroup = {
    column: 0,
    choices: [
      { value: "North", kind: "location" },
      { value: "South", kind: "part" },
    ],
  };
  const answers: [string, object, unknown[]][] = [
    [
      "taken as shown",
      source([bays, spares], { split: sorts }),
      ["accepted · Row split", null, isNow],
    ],
    [
      "changed",
      source([bays, spares], { split: partsLeftOut }),
      [
        "edited · Row split",
        isNow,
        isNow.replace("parts: Parts", "parts: Left out"),
      ],
    ],
    [
      "made from another column",
      source([bays, spares], { split: byGroup }),
      ["edited · Row split", isNow, "File 1, sheet 1, column 1"],
    ],
    ["not used", source([spares]), noSplit],
  ];
  for (const kinds of [
    ["location", "pm"],
    ["location", "part"],
  ])
    for (const [name, how, expected] of answers)
      it(`records a kept split of ${kinds.join(" and ")} as the file now shows it, ${name}`, async () => {
        t.reply({ proposals: both });
        const files = [await asked(moved)];
        const { body } = await t.ask(site, files);
        assert.deepEqual(shownSplit(body), sorts);
        const id = await legacy(body.proposals, stale(...kinds));
        const kept = await stored(id);
        const again = await t.ask(site, files, id);
        assert.deepEqual(shownSplit(again.body), sorts);
        await send([{ ...moved, sources: [how] }], { proposals: id });
        const splits = (await trail()).filter((row) =>
          String((row as unknown[])[0]).endsWith("Row split"),
        );
        assert.deepEqual(splits, [expected]);
        // Asked again after the import, it is the same answer, and nothing is sent.
        assert.deepEqual((await t.ask(site, files, id)).body, again.body);
        assert.deepEqual(await stored(id), kept);
        assert.equal(t.requests.length, 1);
        const { rows } = await t.h.pool.query(
          `SELECT
             (SELECT count(*)::int FROM location
              WHERE site_id = $1 AND name = 'Bay 7') AS bays,
             (SELECT count(*)::int FROM part WHERE organisation_id =
                (SELECT organisation_id FROM site WHERE id = $1)
              AND name = 'Coil seal') AS seals`,
          [site],
        );
        assert.equal(rows[0].bays, name === "not used" ? 0 : 1);
        assert.ok(rows[0].seals > 0);
      });

  it("records no kept split where the file now has no such column, or several", async () => {
    for (const text of [
      "Type,Name\r\nBay,Bay 7\r\nSpare,Bay 8\r\n",
      "Type,Name,Kind\r\nLocation,Bay 7,Location\r\nPart,Bay 8,Part\r\n",
    ]) {
      site = await t.newSite();
      const upload = csv("two.csv", text);
      t.reply({ proposals: both });
      const files = [await asked(upload)];
      const { body } = await t.ask(site, files);
      const id = await legacy(body.proposals, stale("location", "part"));
      const again = await t.ask(site, files, id);
      assert.equal(shownSplit(again.body), null);
      const width = text.split("\r\n")[0]?.split(",").length ?? 0;
      const columns = Array.from({ length: width }, (_, i) =>
        i === 1 ? "name" : null,
      ) as ImportMapping["columns"];
      await send(
        [
          {
            ...upload,
            sources: [source([{ kind: "location", columns, identify: null }])],
          },
        ],
        { proposals: id },
      );
      assert.deepEqual(await trail(), [
        ["edited · Kind of record", "Locations, Parts", "Locations"],
      ]);
    }
  });

  it("reads a kept split under the heading row it was asked about, and refuses another", async () => {
    const titled = csv(
      "titled.csv",
      `Stock list,,,\r\n${Buffer.from(moved.file, "base64").toString()}`,
    );
    t.reply({ proposals: both });
    const files = [await asked(titled, { header_row: 2 })];
    const { body } = await t.ask(site, files);
    const id = await legacy(body.proposals, stale("location", "pm"));
    assert.deepEqual(shownSplit((await t.ask(site, files, id)).body), sorts);
    const how = source([bays, spares], { split: sorts, header_row: 2 });
    const other = await legacy(id, (sheet) => {
      sheet.header_row = 1;
    });
    const seen = takingSuggestions((body) => post("/preview", body));
    const send_ = { files: [{ ...titled, sources: [how] }] };
    const preview = await seen.preview(send_);
    const refused = await post("", {
      ...seen.sent(send_),
      id: randomUUID(),
      digest: parseImportPreview(preview.body).digest,
      proposals: other,
    });
    assert.deepEqual(
      [refused.status, refused.body.error],
      [409, "proposals_mismatch"],
    );
    assert.deepEqual(await trail(), []);
    await send(send_.files, { proposals: id });
    assert.deepEqual(await trail(), [["accepted · Row split", null, isNow]]);
  });

  it("rejects the split it showed of a sheet left out, and none of a file left out that it can't check", async () => {
    const yard = csv("yard.csv", "Name\r\nYard 3\r\n");
    const only = source([
      { kind: "location", columns: ["name"], identify: null },
    ]);
    const rows = Buffer.from(moved.file, "base64")
      .toString()
      .trim()
      .split("\r\n")
      .map((row) => row.split(","));
    const book = workbook("book.xlsx", [
      ["Mixed", rows],
      ["Yard", [["Name"], ["Yard 3"]]],
    ]);
    const kindToo = [
      "rejected · Kind of record",
      "Locations, Parts",
      "Not used",
    ];
    const cases: [
      string,
      ImportUpload[],
      object[],
      ((sheet: StoredSheet) => void) | null,
      unknown[],
    ][] = [
      [
        "a sheet",
        [book],
        [{ ...book, sources: [{ ...only, sheet: "Yard" }] }],
        stale("location", "pm"),
        [noSplit],
      ],
      [
        "a file, as Hum found it",
        [moved, yard],
        [{ ...yard, sources: [only] }],
        null,
        [kindToo, noSplit],
      ],
      [
        "a file, with an older answer",
        [moved, yard],
        [{ ...yard, sources: [only] }],
        stale("location", "part"),
        [kindToo],
      ],
      [
        "a file, naming PMs",
        [moved, yard],
        [{ ...yard, sources: [only] }],
        stale("location", "pm"),
        [],
      ],
    ];
    for (const [name, uploads, how, change, expected] of cases) {
      site = await t.newSite();
      t.reply({ proposals: both });
      const files = await Promise.all(uploads.map((upload) => asked(upload)));
      const { body } = await t.ask(site, files);
      const id = change
        ? await legacy(body.proposals, change)
        : (body.proposals as string);
      assert.deepEqual(
        shownSplit((await t.ask(site, files, id)).body),
        sorts,
        name,
      );
      await send(how, { proposals: id });
      assert.deepEqual(await trail(), expected, name);
      assert.equal(t.requests.length, 1);
    }
  });
});
