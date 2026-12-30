import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, type Site, updateRecord, withActor } from "@hum/db";
import {
  type ColumnRule,
  type ImportField,
  type ImportKind,
  type ImportMapping,
  type ImportPeopleChoice,
  type ImportPreview,
  type ImportReport,
  type ImportUndo,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  type Role,
} from "@hum/session";
import { takingSuggestions } from "./import-answers.ts";
import { ImportModel } from "./import-model.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// #1489: work orders in the guided import, with the people, assets and parts
// they name, through its routes, against real PostgreSQL.

type Sent = Record<string, unknown>;
type Answered = { status: number; body: unknown };

const FIELDS: Record<ImportKind, Record<string, ImportField>> = {
  meter: { Name: "name" },
  pm: { Title: "title" },
  location: { Name: "name", Under: "parent" },
  asset: { Name: "name", At: "location" },
  part: {
    Name: "name",
    Unit: "stock_unit",
    Store: "storeroom",
    Bin: "bin",
    Quantity: "quantity",
    Cost: "unit_cost",
  },
  person: { Name: "name", Email: "email" },
  work_order: {
    Title: "name",
    Description: "description",
    Asset: "asset",
    Location: "location",
    Status: "status",
    Priority: "priority",
    Type: "work_type",
    Hours: "estimated_hours",
    Due: "due",
    Done: "completed_on",
    "Assigned to": "assigned_to",
    "Done by": "completed_by",
    Cause: "cause",
  },
};
const WORDS: Record<string, Record<string, string | null>> = {
  Status: {
    Open: "approved",
    Ready: "planned",
    "Signed off": "closed",
    Draft: null,
  },
  Priority: { Red: "high", Routine: "normal" },
  Type: { Fix: "corrective", Walk: "inspection" },
};

/** One CSV as one kind, its columns matched by name and its values as `WORDS` says. */
function file(
  name: string,
  kind: ImportKind,
  csv: string,
  more: Partial<ImportMapping> = {},
) {
  const [heads = [], ...rows] = csv
    .trim()
    .split("\n")
    .map((line) => line.split(","));
  const rules = heads.flatMap((head, column): ColumnRule[] => {
    const words = kind === "work_order" ? WORDS[head] : undefined;
    const used = new Set(rows.map((r) => r[column] ?? ""));
    if (words)
      return [
        {
          column,
          matches: Object.entries(words).flatMap(([from, to]) =>
            used.has(from) ? [{ from, to }] : [],
          ),
        },
      ];
    return kind === "work_order" && head === "Assigned to"
      ? [{ column, separator: ";" }]
      : [];
  });
  const mapping: ImportMapping = {
    kind,
    columns: heads.map((head) => FIELDS[kind][head] ?? null),
    identify: kind === "person" ? null : heads.indexOf("ID"),
    ...(rules.length > 0 && { rules }),
    ...more,
  };
  return {
    file_name: name,
    file: Buffer.from(csv).toString("base64"),
    sources: [{ sheet: null, header_row: 1, mappings: [mapping] }],
  };
}
type File = ReturnType<typeof file>;

const HEADS = "ID,Title,Asset,Status,Priority,Type,Assigned to,Done by";
const orders = (name: string, ...rows: string[]) =>
  file(name, "work_order", [HEADS, ...rows].join("\n"));

/** The Admin's decision about everyone the files name, with the first file that names people. */
function decided(
  files: File[],
  merges: ImportPeopleChoice["merges"] = [],
  confirmed = true,
) {
  const kinds = files.map((f) => f.sources[0]?.mappings[0]?.kind);
  const at = kinds.includes("person")
    ? kinds.indexOf("person")
    : kinds.indexOf("work_order");
  return {
    files: files.map((f, i) => ({
      ...f,
      sources: f.sources.map((source) =>
        i === at ? { ...source, people: { confirmed, merges } } : source,
      ),
    })),
  };
}

const errorOf = ({ body }: Answered) => (body as Sent).error;
const told = (
  { outcomes }: ImportPreview | ImportReport,
  only?: ImportKind | undefined,
) =>
  outcomes
    .filter((o) => !only || o.kind === only)
    .map((o) => [o.kind, o.name, o.reason?.code ?? o.result]);

describe("work orders in the guided import (#1489)", () => {
  let h: SyncHarness;
  let site: Site;
  let ada: Record<string, string>;
  let importer: string;
  let line: string;
  let fan: string;
  let n = 0;

  before(async () => {
    h = await startSyncHarness();
  });
  after(() => h.close());
  beforeEach(async () => {
    importer = await h.person(`Importer ${++n}`);
    site = await h.createSite(`Plant ${n}`, [importer], ["Admin"]);
    ada = h.bearer((await h.signIn(importer)).token);
    [line, fan] = await withActor(h.pool, h.admin, async (tx) => {
      const location = await createRecord(tx, "location", {
        site_id: site.id,
        name: "Coil Bay",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site.id,
        name: "Quench fan",
        location_id: location.id,
      });
      return [location.id, asset.id] as const;
    });
  });

  async function call(
    method: string,
    path: string,
    body?: Sent,
    who = ada,
  ): Promise<Answered> {
    const res = await h.app.request(`http://hum.test/api${path}`, {
      method,
      headers: { "content-type": "application/json", ...who },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return {
      status: res.status,
      body: res.headers.get("content-type")?.includes("json")
        ? JSON.parse(text)
        : text,
    };
  }
  const imports = (id = "") => `/sites/${site.id}/imports${id && `/${id}`}`;
  /** Files that hold what Hum has already are said to go on with those. */
  const answers = takingSuggestions((send) =>
    call("POST", imports("preview"), send),
  );
  async function preview(send: Sent) {
    const res = await answers.preview(send);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  }
  const run = (send: Sent, digest: string, who = ada, id = randomUUID()) =>
    call("POST", imports(), { ...answers.sent(send), id, digest }, who);
  async function load(send: Sent) {
    const res = await run(send, (await preview(send)).digest);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }
  async function look(id: string): Promise<ImportUndo> {
    const res = await call("GET", imports(`${id}/undo`));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportUndo(res.body);
  }
  const sendUndo = (id: string, undo: ImportUndo, who = ada) => {
    assert.equal(undo.state, "ready", JSON.stringify(undo));
    return call(
      "POST",
      imports(`${id}/undo`),
      { digest: undo.state === "ready" ? undo.digest : "" },
      who,
    );
  };
  const rows = async (sql: string, ...params: unknown[]) =>
    (await h.pool.query(sql, params)).rows;
  /** Every live record of the site, and the audit trail's length, so nothing can come in unseen. */
  async function everything() {
    const tables = await rows(
      "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'",
    );
    const found = await rows(
      tables
        .map(
          ({ name }) =>
            `SELECT '${name}' AS name, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS digest FROM ${name} t`,
        )
        .join(" UNION ALL "),
    );
    return Object.fromEntries(found.map(({ name, digest }) => [name, digest]));
  }
  const idOf = (report: ImportReport, name: string) => {
    const id = report.outcomes.find((o) => o.name === name)?.record_id;
    assert.ok(id, name);
    return id;
  };
  const orderOf = async (id: string) => {
    const [order] = await rows(
      `SELECT w.code, w.title, w.status, w.urgency, w.priority, w.work_type,
              w.asset_id, w.location_id, w.assignee_ids, i.people, i.source_id
       FROM work_order w JOIN work_order_import i ON i.work_order_id = w.id
       WHERE w.id = $1`,
      id,
    );
    assert.ok(order, id);
    return order;
  };
  const reasonOf = ({ outcomes }: ImportPreview, name: string) =>
    outcomes.find((o) => o.name === name)?.reason;
  const join = (id: string, roles: Role[]) =>
    withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id,
        roles,
      }),
    );
  /** Someone at the site. Names and emails are one test's own: the company is shared. */
  const worker = async (name: string, roles: Role[]) => {
    const id = await h.person(name);
    await join(id, roles);
    return id;
  };
  const update = (
    table: Parameters<typeof updateRecord>[1],
    id: string,
    to: Sent,
  ) => withActor(h.pool, h.admin, (tx) => updateRecord(tx, table, id, to));
  const cancel = (id: string) =>
    withActor(h.pool, h.admin, async (tx) => {
      await tx.client.query(
        "SELECT set_config('hum.reason', 'Not needed', true)",
      );
      await updateRecord(tx, "work_order", id, { status: "cancelled" });
    });
  const tech = () => `Priya Tech ${n}`;

  /** Every kind in one go: the order's row names a person, and an asset at a location, of the other files. */
  const plant = () => [
    orders(
      "a-orders.csv",
      `W1,Fit seal,Mill,Open,Red,Fix,Moss;${tech()},`,
      "W2,Old check,A1,Signed off,Routine,Walk,,Sage",
    ),
    file("b-assets.csv", "asset", "ID,Name,At\nA1,Mill,L1\n"),
    file("c-places.csv", "location", "ID,Name\nL1,Shed\n"),
    file("d-parts.csv", "part", "ID,Name,Unit\nP1,Belt,each\n"),
    file("e-crew.csv", "person", `Name,Email\nMoss,moss${n}@example.test\n`),
  ];

  it("brings in every kind of record from mixed files together, and takes it all back out", async () => {
    const hand = await worker(tech(), ["Technician"]);
    const files = plant();
    const asked = await preview(decided(files, [], false));
    assert.deepEqual(
      told(asked),
      [
        ["location", "Shed", "new"],
        ["asset", "Mill", "new"],
        ["part", "Belt", "new"],
        ["person", "Moss", "new"],
        ["person", tech(), "no_change"],
        ["person", "Sage", "new"],
        ["work_order", "Fit seal", "new"],
        ["work_order", "Old check", "new"],
      ].sort((a, b) => order(a[0]) - order(b[0])),
    );
    // New people are confirmed first, whichever file names them.
    const blank = await everything();
    const early = await run(decided(files, [], false), asked.digest);
    assert.equal(early.status, 400);
    assert.deepEqual(await everything(), blank);

    const report = await load(decided(files));
    const [shed, mill, belt, moss, sage] = [
      "Shed",
      "Mill",
      "Belt",
      "Moss",
      "Sage",
    ].map((name) => idOf(report, name));
    const seal = await orderOf(idOf(report, "Fit seal"));
    assert.deepEqual(seal, {
      code: seal.code,
      title: "Fit seal",
      status: "approved",
      urgency: "high",
      priority: 2,
      work_type: "corrective",
      asset_id: mill,
      location_id: shed,
      // Moss is Not invited, so only the history names them.
      assignee_ids: [hand],
      source_id: "W1",
      people: [
        {
          origin: { source: "a-orders.csv", row: 2 },
          field: "assigned_to",
          name: "Moss",
          person_id: moss,
        },
        {
          origin: { source: "a-orders.csv", row: 2 },
          field: "assigned_to",
          name: tech(),
          person_id: hand,
        },
      ],
    });
    assert.equal(
      report.outcomes.find((o) => o.name === "Fit seal")?.code,
      seal.code,
    );
    const check = await orderOf(idOf(report, "Old check"));
    assert.equal(check.status, "closed");
    assert.deepEqual(check.assignee_ids, []);
    assert.equal(check.people[0].person_id, sage);

    const again = await preview(decided(files));
    assert.equal(again.counts.new, 0, JSON.stringify(told(again)));
    assert.equal(again.counts.error, 0);
    const plan = await look(report.id);
    assert.ok(plan.state === "ready");
    assert.deepEqual(plan.by_kind, {
      location: 1,
      asset: 1,
      part: 1,
      person: 2,
      work_order: 2,
      kept_locations: 0,
    });
    assert.equal(plan.removed, 7);
    assert.equal((await sendUndo(report.id, plan)).status, 200);
    const live = await rows(
      `SELECT id FROM location WHERE id = $1 AND deleted_at IS NULL
       UNION ALL SELECT id FROM asset WHERE id = $2 AND deleted_at IS NULL
       UNION ALL SELECT id FROM part WHERE id = $3 AND deleted_at IS NULL
       UNION ALL SELECT id FROM work_order WHERE site_id = $4 AND deleted_at IS NULL`,
      shed,
      mill,
      belt,
      site.id,
    );
    assert.deepEqual(live, []);
    // With their work gone, the same files come in again.
    assert.equal((await preview(decided(files))).counts.new, 7);
  });

  it("matches a person by the row that names them, and never guesses between two", async () => {
    const [one, two] = await Promise.all(
      [`reed1.${n}`, `reed2.${n}`].map(async (name) => {
        const id = await worker(name, ["Technician"]);
        await update("person", id, { name: "Moss Reed" });
        return id;
      }),
    );
    const files = [
      orders(
        "orders.csv",
        `W1,By email,Quench fan,Open,Red,Fix,REED2.${n}@example.test,`,
        "W2,By name,Quench fan,Open,Red,Fix,Moss Reed,",
        `W3,Both,Quench fan,Open,Red,Fix,reed1.${n}@example.test;Moss Reed,`,
        "W4,Nobody,Quench fan,Open,Red,Fix,,",
      ),
    ];
    const asked = await preview(decided(files));
    assert.deepEqual(told(asked, "work_order"), [
      ["work_order", "By email", "new"],
      ["work_order", "By name", "person_error"],
      ["work_order", "Both", "person_error"],
      ["work_order", "Nobody", "new"],
    ]);
    assert.deepEqual(reasonOf(asked, "By name"), {
      code: "person_error",
      field: "assigned_to",
    });
    assert.equal(
      asked.outcomes.find((o) => o.reason?.code === "name_ambiguous")?.name,
      "Moss Reed",
    );
    const report = await load(decided(files));
    const { assignee_ids, people } = await orderOf(idOf(report, "By email"));
    assert.deepEqual(assignee_ids, [two]);
    // History shows a name to everyone, and never an email.
    assert.deepEqual(
      people.map((p: Sent) => [p.name, p.person_id]),
      [["Moss Reed", two]],
    );
    const live = await rows(
      "SELECT title, assignee_ids FROM work_order WHERE site_id = $1 ORDER BY title",
      site.id,
    );
    assert.deepEqual(
      live.map((w) => w.title),
      ["By email", "Nobody"],
    );
    assert.ok(!JSON.stringify(live).includes(String(one)));
  });

  it("gives two people of one name their own work, once their emails tell them apart", async () => {
    const crew = file(
      "crew.csv",
      "person",
      "Name,Email\nSage,sage1@example.test\nSage,sage2@example.test\n",
    );
    const work = orders(
      "orders.csv",
      "W1,First,Quench fan,Signed off,Red,Fix,,sage1@example.test",
      "W2,Second,Quench fan,Signed off,Red,Fix,,sage2@example.test",
      "W3,Either,Quench fan,Signed off,Red,Fix,,Sage",
    );
    const report = await load(decided([crew, work]));
    assert.equal(
      report.outcomes.find((o) => o.name === "Either")?.reason?.code,
      "person_error",
    );
    const who = async (title: string) =>
      (await orderOf(idOf(report, title))).people.map((p: Sent) => p.person_id);
    const emails = await rows(
      `SELECT l.person_id AS id, l.email FROM login l WHERE l.email LIKE 'sage_@example.test' ORDER BY l.email`,
    );
    const byEmail = emails.length
      ? emails.map((e) => [e.id])
      : report.outcomes
          .filter((o) => o.kind === "person" && o.record_id)
          .map((o) => [o.record_id]);
    assert.deepEqual([await who("First"), await who("Second")], byEmail);
    assert.notDeepEqual(await who("First"), await who("Second"));
  });

  it("assigns only people who may do work at the site, and keeps the rest as history", async () => {
    const guest = await worker("Gale Guest", ["Requester"]);
    const report = await load(
      decided([
        orders(
          "orders.csv",
          "W1,Swap belt,Quench fan,Open,Red,Fix,Gale Guest;New Hand,",
        ),
      ]),
    );
    const swap = await orderOf(idOf(report, "Swap belt"));
    assert.deepEqual(swap.assignee_ids, []);
    const hand = idOf(report, "New Hand");
    assert.deepEqual(
      swap.people.map((p: Sent) => p.person_id),
      [guest, hand],
    );
    assert.deepEqual(
      await rows("SELECT 1 FROM site_member WHERE person_id = $1", hand),
      [],
    );
    // No role came with the import, and nobody was told.
    assert.deepEqual(
      await rows("SELECT 1 FROM login WHERE person_id = $1", hand),
      [],
    );
  });

  it("holds back only the orders it can't place, each with its reason, and nobody only they name", async () => {
    await withActor(h.pool, h.admin, async (tx) => {
      for (const name of ["Twin", "Twin"])
        await createRecord(tx, "asset", {
          site_id: site.id,
          name,
          location_id: line,
        });
      const gone = await createRecord(tx, "asset", {
        site_id: site.id,
        name: "Old press",
        location_id: line,
      });
      await updateRecord(tx, "asset", gone.id, { state: "retired" });
    });
    const work = orders(
      "orders.csv",
      "W1,Unknown asset,Nowhere,Open,Red,Fix,Lone Name,",
      "W2,Two assets,Twin,Open,Red,Fix,,",
      "W3,Retired asset,Old press,Open,Red,Fix,,",
      "W4,No place,,Open,Red,Fix,,",
      "W5,Own words,Quench fan,Mystery,Red,Fix,,",
      "W6,No status,Quench fan,,Red,Fix,,",
      "W7,Left out,Quench fan,Draft,Red,Fix,Hidden Name,",
      ",No number,Quench fan,Open,Red,Fix,,",
      "W9,Pair,Quench fan,Open,Red,Fix,,",
      "W9,Other pair,Quench fan,Open,Red,Fix,,",
      "W10,Fine,Quench fan,Open,Red,Fix,,",
    );
    const asked = await preview(decided([work]));
    assert.deepEqual(told(asked), [
      ["person", "Lone Name", "person_unused"],
      ["work_order", "Unknown asset", "unknown"],
      ["work_order", "Two assets", "ambiguous"],
      ["work_order", "Retired asset", "asset_retired"],
      ["work_order", "No place", "place_missing"],
      ["work_order", "Own words", "unplaced"],
      ["work_order", "No status", "choice_missing"],
      ["work_order", "Left out", "left_out"],
      ["work_order", "No number", "source_id_missing"],
      ["work_order", "Pair", "rows_differ"],
      ["work_order", "Fine", "new"],
    ]);
    assert.ok(!JSON.stringify(asked).includes("Hidden Name"));
    // Nobody new comes in, so there is nobody to confirm.
    const report = await load(decided([work], [], false));
    assert.equal(report.counts.new, 1);
    assert.deepEqual(
      await rows("SELECT 1 FROM person WHERE name = 'Lone Name'"),
      [],
    );
  });

  it("asks where a cell of several people splits, how its dates read, and what a blank means", async () => {
    const csv = `${HEADS},Due\nW1,Pack gland,Quench fan,Open,,Fix,Moss; Sage,,03/04/2027\n`;
    const mapping = (over: Partial<ImportMapping>) => [
      file("orders.csv", "work_order", csv, over),
    ];
    const base = file("orders.csv", "work_order", csv).sources[0]?.mappings[0];
    const rules = base?.rules ?? [];
    const [split, others] = [
      rules.filter((r) => "separator" in r),
      rules.filter((r) => !("separator" in r)),
    ];
    const code = async (over: Partial<ImportMapping>) =>
      reasonOf(await preview(decided(mapping(over))), "Pack gland");
    assert.deepEqual(await code({ rules: others }), {
      code: "people_unsplit",
      field: "assigned_to",
    });
    assert.deepEqual(await code({}), {
      code: "bad_date",
      value: "03/04/2027",
    });
    const dated = [
      ...others,
      ...split,
      { column: 8, order: "day" as const },
    ].sort((a, b) => a.column - b.column);
    assert.deepEqual(await code({ rules: dated }), {
      code: "choice_missing",
      field: "priority",
    });
    assert.deepEqual(await code({ rules: dated, blanks: { priority: null } }), {
      code: "left_out",
    });
    const report = await load(
      decided(mapping({ rules: dated, blanks: { priority: "normal" } })),
    );
    const id = idOf(report, "Pack gland");
    const [made] = await rows(
      `SELECT w.urgency, i.due::text AS due FROM work_order w
       JOIN work_order_import i ON i.work_order_id = w.id WHERE w.id = $1`,
      id,
    );
    assert.deepEqual(made, { urgency: "normal", due: "2027-04-03" });
    assert.deepEqual(
      (await orderOf(id)).people.map((p: Sent) => p.name),
      ["Moss", "Sage"],
    );
    for (const blanks of [{ priority: "urgent!" }, { title: "x" }]) {
      const bad = await call(
        "POST",
        imports("preview"),
        decided(mapping({ blanks: blanks as ImportMapping["blanks"] })),
      );
      assert.equal(bad.status, 400);
    }
  });

  it("reads the Atlas export as the Admin reviewed it", async () => {
    const bytes = readFileSync(
      new URL("./import-fixtures/atlas-work-order.csv", import.meta.url),
    );
    const heads = bytes.toString("utf8").split(/\r?\n/)[0]?.split(",") ?? [];
    const at = (name: string) => heads.indexOf(name);
    const fields: Record<string, ImportField> = {
      Title: "name",
      Status: "status",
      Priority: "priority",
      Description: "description",
      "Due Date": "due",
      "Estimated Hours": "estimated_hours",
      Category: "work_type",
      "Location Name": "location",
      "Assigned To": "assigned_to",
      "Asset Name": "asset",
      "Completed By": "completed_by",
      "Completed On": "completed_on",
    };
    const matches = (name: string, words: Record<string, string>) => ({
      column: at(name),
      matches: Object.entries(words).map(([from, to]) => ({ from, to })),
    });
    const send = decided([
      {
        file_name: "atlas.csv",
        file: bytes.toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [
              {
                kind: "work_order",
                columns: heads.map((head) => fields[head] ?? null),
                identify: at("ID"),
                rules: [
                  matches("Status", {
                    "Signed off": "closed",
                    Wrenching: "approved",
                  }),
                  matches("Priority", { Red: "high", Routine: "normal" }),
                  matches("Category", {
                    "Break-fix": "corrective",
                    Walkaround: "inspection",
                  }),
                  { column: at("Due Date"), order: "day" },
                  { column: at("Completed On"), order: "day" },
                  { column: at("Assigned To"), separator: ";" },
                ],
              },
            ],
          },
        ],
      },
    ]);
    const report = await load(send);
    assert.deepEqual(told(report), [
      ["person", "Vexa Quillbeam", "new"],
      ["person", "Vexah Quillbeam", "new"],
      ["work_order", "Fit seal", "new"],
      ["work_order", "Inspect fan", "new"],
      ["work_order", "Realign housing", "unplaced"],
      ["work_order", "Inspect clip", "new"],
    ]);
    const made = await rows(
      `SELECT w.title, w.status, i.due::text AS due, i.completed_on::text AS done
       FROM work_order w JOIN work_order_import i ON i.work_order_id = w.id
       WHERE w.site_id = $1 ORDER BY i.source_id`,
      site.id,
    );
    assert.deepEqual(made, [
      {
        title: "Fit seal",
        status: "closed",
        due: "2026-09-29",
        done: "2026-09-30",
      },
      {
        title: "Inspect fan",
        status: "approved",
        due: "2026-05-04",
        done: null,
      },
      {
        title: "Inspect clip",
        status: "approved",
        due: "2026-05-05",
        done: null,
      },
    ]);
  });

  it("shows and saves a day-first due refresh in the site zone", async () => {
    const jobs = (date: string) => {
      const f = file(
        "due.csv",
        "work_order",
        `ID,Title,Asset,Status,Priority,Type,Due\nW1,Inspect,Quench fan,Open,Red,Fix,${date}`,
      );
      const mapping = f.sources[0]?.mappings[0];
      assert.ok(mapping?.rules);
      mapping.rules.push({ column: 6, order: "day" });
      return decided([f]);
    };
    const first = await load(jobs("01/01/2027"));
    const next = jobs("03/04/2027");
    const previewed = await preview(next);
    assert.deepEqual(previewed.outcomes[0]?.reason, {
      code: "refreshed",
      revived: false,
      differences: [{ field: "due", hum: "2027-01-01", file: "2027-04-03" }],
    });
    const second = await load(next);
    assert.equal(second.counts.refreshed, 1);
    const id = idOf(first, "Inspect");
    assert.deepEqual(
      await rows(
        "SELECT to_char(finish_by AT TIME ZONE 'Europe/Berlin','YYYY-MM-DD HH24:MI') AS local FROM work_order WHERE id=$1",
        id,
      ),
      [{ local: "2027-04-03 23:59" }],
    );
    assert.equal((await preview(next)).outcomes[0]?.result, "no_change");
  });

  it("refreshes grouped planning details together while keeping closed history intact", async () => {
    const jobs = (next: boolean) =>
      decided([
        file(
          "jobs.csv",
          "work_order",
          [
            "ID,Title,Asset,Status,Priority,Type,Description,Hours,Due",
            "W1,Oil,Quench fan,Open,Red,Fix,,,",
            next ? "W1,,,,,,Oil twice,2.5," : "W1,,,,,,Oil once,1,",
            next
              ? "W2,Changed,Quench fan,Signed off,Red,Fix,,,2027-01-01"
              : "W2,Old,Quench fan,Signed off,Red,Fix,,,2026-01-01",
          ].join("\n"),
        ),
      ]);
    const first = await load(jobs(false));
    const id = idOf(first, "Oil");
    const details = async () =>
      rows(
        "SELECT description,estimated_hours::float AS hours FROM work_order WHERE id=$1",
        id,
      );
    const closed = async () =>
      rows(
        "SELECT to_jsonb(w) AS work,to_jsonb(i) AS history FROM work_order w JOIN work_order_import i ON i.work_order_id=w.id WHERE w.id=$1",
        idOf(first, "Old"),
      );
    const old = await closed();
    const second = await load(jobs(true));
    assert.deepEqual(
      second.outcomes.map((o) => o.result),
      ["refreshed", "skipped"],
    );
    assert.deepEqual(await details(), [
      { description: "Oil twice", hours: 2.5 },
    ]);
    assert.deepEqual(await closed(), old);
    assert.equal(
      (await sendUndo(second.id, await look(second.id))).status,
      200,
    );
    assert.deepEqual(await details(), [{ description: "Oil once", hours: 1 }]);
  });

  for (const late of [false, true])
    it(`refreshes untouched orders and holds stale edits delivered ${late ? "after" : "before"} Undo`, async () => {
      const sheet = (next: boolean) =>
        decided([
          file(
            "jobs.csv",
            "work_order",
            [
              "ID,Title,Asset,Status,Priority,Type,Due",
              `W2,Inspect fan${next ? " 2" : ""},Quench fan,Open,Red,Fix,2027-01-01`,
              "W5,Edited,Quench fan,Open,Red,Fix,2027-01-01",
              `W6,Due,Quench fan,Ready,Red,Fix,${next ? "2027-02-02" : "2027-01-01"}`,
              `W7,Seal${next ? " 2" : ""},Quench fan,Open,Red,Fix,2027-01-01`,
              next
                ? "W9,New,Quench fan,Open,Red,Fix,2027-01-01"
                : "W8,Absent,Quench fan,Open,Red,Fix,2027-01-01",
            ].join("\n"),
          ),
        ]);
      const model = new ImportModel();
      const modelLoad = (next: boolean) =>
        model.load(
          "jobs",
          true,
          [
            ["W2", next ? "Inspect fan 2" : "Inspect fan"],
            ["W5", "Edited"],
            ["W6", next ? "2027-02-02" : "2027-01-01"],
            ["W7", next ? "Seal 2" : "Seal"],
            next ? ["W9", "New"] : ["W8", "Absent"],
          ].map(([sourceId = "", title = ""]) => ({
            sourceId,
            details: { title, note: "" },
            attributes: { kind: "work order", cancelled: false },
          })),
          importer,
        );
      modelLoad(false);
      const modelId = (key: string) =>
        model.all().find((r) => r.sourceId === key)?.id ?? -1;
      const seen = model.get(modelId("W2")).fieldVersions.title;
      model.edit(modelId("W5"), "person", { title: "Other" });
      model.edit(modelId("W5"), "person", { title: "Edited" });
      const expected = modelLoad(true);
      assert.equal(expected.kind, "imported");
      const first = await load(sheet(false));
      const id = idOf(first, "Inspect fan"),
        edited = idOf(first, "Edited"),
        due = idOf(first, "Due"),
        seal = idOf(first, "Seal");
      await update("work_order", edited, { title: "Other" });
      await update("work_order", edited, { title: "Edited" });
      const phone = await h.device(
        await worker(`Planner ${n}`, ["Planner"]),
        randomUUID(),
      );
      await phone.engine.syncUntilDrained();
      phone.store.update("work_order", id, { title: "Offline" });
      const asked = await preview(sheet(true));
      assert.deepEqual(
        asked.outcomes.map((o) => o.result),
        expected.outcomes.map((o) => o.kind),
      );
      assert.equal(asked.outcomes[1]?.reason?.code, "edited");
      assert.deepEqual(
        asked.missing.map((m) => m.source_id),
        ["W8"],
      );
      const second = await load(sheet(true));
      assert.deepEqual(second.missing, asked.missing);
      assert.equal(idOf(second, "Inspect fan 2"), id);
      assert.equal((await look(first.id)).state, "later");
      const day = async () =>
        (
          await rows(
            "SELECT (finish_by AT TIME ZONE s.time_zone)::date::text AS day FROM work_order w JOIN site s ON s.id=w.site_id WHERE w.id=$1",
            due,
          )
        )[0]?.day;
      assert.equal(await day(), "2027-02-02");
      assert.equal((await orderOf(id)).title, "Inspect fan 2");
      await update("work_order", seal, { title: "Local" });
      model.edit(modelId("W7"), "person", { title: "Local" });
      const deliver = async () => {
        assert.equal(
          model.receivePhoneEdit(modelId("W2"), "title", seen, "Offline"),
          "Conflict Inbox",
        );
        await phone.engine.syncUntilDrained();
        assert.equal(
          (await orderOf(id)).title,
          model.get(modelId("W2")).details.title,
        );
      };
      if (!late) await deliver();
      const result = model.undo(expected.batch, importer);
      assert.equal(result.kind, "undone");
      const undone = await sendUndo(second.id, await look(second.id));
      assert.equal(undone.status, 200, JSON.stringify(undone.body));
      const report = parseImportReport(undone.body);
      assert.equal(report.refreshes?.restored, result.restored.length);
      assert.deepEqual(
        report.refreshes?.edited.map((e) => e.id),
        [seal],
      );
      if (late) await deliver();
      assert.equal((await orderOf(id)).title, "Inspect fan");
      assert.equal((await orderOf(seal)).title, "Local");
      assert.equal(await day(), "2027-01-01");
      assert.deepEqual(
        await rows(
          "SELECT field,client_value,status FROM sync_conflict WHERE record_id=$1 AND route='conflict_inbox'",
          id,
        ),
        [{ field: "title", client_value: "Offline", status: "open" }],
      );
      assert.equal(
        (
          await rows(
            "SELECT id FROM audit_entry WHERE record_id=$1 AND source='import' AND source_id=$2 AND created_by=$3",
            id,
            second.id,
            importer,
          )
        ).length,
        2,
      );
    });

  it("finds an order again by its old number, and leaves what Hum has alone", async () => {
    const first = [orders("one.csv", "W1,Fit seal,Quench fan,Open,Red,Fix,,")];
    const report = await load(decided(first));
    const id = idOf(report, "Fit seal");
    const changed = decided([
      orders("two.csv", "W1,Fit new seal,Quench fan,Ready,Red,Fix,,"),
    ]);
    const asked = await preview(changed);
    assert.deepEqual(asked.outcomes[0]?.reason, {
      code: "differs",
      differences: [
        { field: "name", hum: "Fit seal", file: "Fit new seal" },
        { field: "status", hum: "approved", file: "planned" },
      ],
    });
    const none = await run(changed, asked.digest);
    assert.deepEqual([none.status, errorOf(none)], [409, "nothing_new"]);
    assert.equal((await orderOf(id)).title, "Fit seal");
  });

  it("only a current Admin of the site can preview, run or undo", async () => {
    const send = decided([
      orders("one.csv", "W1,Fit seal,Quench fan,Open,Red,Fix,,"),
    ]);
    const { digest } = await preview(send);
    const before = await everything();
    for (const role of ["Planner", "Technician"] as const) {
      const id = await worker(`Not Admin ${role} ${n}`, [role]);
      const who = h.bearer((await h.signIn(id)).token);
      const start = await everything();
      assert.equal(
        (await call("POST", imports("preview"), send, who)).status,
        403,
      );
      assert.equal((await run(send, digest, who)).status, 403);
      assert.deepEqual(await everything(), start);
    }
    const far = await h.person("Far Admin");
    await h.createSite(`Far ${n}`, [far], ["Admin"]);
    const other = h.bearer((await h.signIn(far)).token);
    assert.ok([403, 404].includes((await run(send, digest, other)).status));
    assert.ok(before);
    const report = await load(send);
    const undo = await look(report.id);
    assert.ok(
      [403, 404].includes((await sendUndo(report.id, undo, other)).status),
    );
    assert.equal((await orderOf(idOf(report, "Fit seal"))).status, "approved");
  });

  it("puts everything back when the last order fails, and runs whole on the next try", async () => {
    const files = plant();
    const send = decided(files);
    const { digest } = await preview(send);
    await h.pool.query(`
      CREATE FUNCTION test_refuse_order() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.title = 'Old check' THEN RAISE EXCEPTION 'test_stop'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER test_refuse_order BEFORE INSERT ON work_order
        FOR EACH ROW EXECUTE FUNCTION test_refuse_order()`);
    const before = await everything();
    try {
      assert.equal((await run(send, digest)).status, 500);
      assert.deepEqual(await everything(), before);
    } finally {
      await h.pool.query(`DROP TRIGGER test_refuse_order ON work_order;
        DROP FUNCTION test_refuse_order()`);
    }
    const res = await run(send, digest);
    assert.equal(res.status, 201, JSON.stringify(res.body));
  });

  it("asks again when an asset's rating changed the priority since the preview", async () => {
    const send = decided([
      orders("one.csv", "W1,Fit seal,Quench fan,Open,Routine,Fix,,"),
    ]);
    const { digest } = await preview(send);
    await update("asset", fan, {
      criticality: JSON.stringify({
        safety: 5,
        quality: 1,
        production: 1,
        repairCost: 1,
      }),
    });
    const before = await everything();
    const res = await run(send, digest);
    assert.deepEqual([res.status, errorOf(res)], [409, "preview_changed"]);
    assert.deepEqual(await everything(), before);
  });

  it("locks the import, then people, then assets, then stock", async () => {
    const email = `lock${n}@example.test`;
    const send = decided([
      orders("a.csv", `W1,Fit seal,Quench fan,Open,Red,Fix,${email},`),
      file("b.csv", "part", "ID,Name,Unit\nP1,Belt,each\n"),
      file("c.csv", "person", `Name,Email\nMoss,${email}\n`),
    ]);
    const { digest } = await preview(send);
    const locks = {
      import: `import:${site.id}`,
      people: `${site.organisation_id}:${email}`,
      assets: `asset:${site.id}`,
      stock: `part-reservations:${site.id}`,
    };
    const LOCK = "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))";
    /** What the run holds of the four while it waits for one of them. */
    const heldAt = (name: keyof typeof locks) =>
      withActor(h.pool, h.admin, async (tx) => {
        await tx.client.query(LOCK, [locks[name]]);
        const running = run(send, digest);
        for (let tries = 0; tries < 2000; tries++) {
          const held = await rows(
            `SELECT l.name FROM pg_locks w
             JOIN pg_locks g ON g.pid = w.pid AND g.locktype = 'advisory' AND g.granted
             JOIN unnest($1::text[], $2::text[]) AS l (name, key)
               ON g.classid::bigint = (hashtextextended(l.key, 0) >> 32) & 4294967295
              AND g.objid::bigint = hashtextextended(l.key, 0) & 4294967295
             WHERE w.locktype = 'advisory' AND NOT w.granted
               AND w.classid::bigint = (hashtextextended($3, 0) >> 32) & 4294967295
               AND w.objid::bigint = hashtextextended($3, 0) & 4294967295`,
            Object.keys(locks),
            Object.values(locks),
            locks[name],
          );
          // It holds the import's own from the start.
          if (held.length > 0) {
            // Stopped here, so each wait starts from nothing.
            await rows(
              `SELECT pg_cancel_backend(pid) FROM pg_locks
               WHERE locktype = 'advisory' AND NOT granted
                 AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
            );
            await running;
            return held.map((l) => l.name).sort();
          }
          await new Promise((done) => setTimeout(done, 5));
        }
        assert.fail(`the run never waited for ${name}`);
      });
    assert.deepEqual(await heldAt("people"), ["import"]);
    assert.deepEqual(await heldAt("assets"), ["import", "people"]);
    assert.deepEqual(await heldAt("stock"), ["assets", "import", "people"]);
    assert.equal((await run(send, digest)).status, 201);
  });

  it("two runs of one import at once bring its work in once", async () => {
    const send = decided([
      orders("one.csv", "W1,Fit seal,Quench fan,Open,Red,Fix,New Hand,"),
    ]);
    const { digest } = await preview(send);
    const both = await Promise.all([run(send, digest), run(send, digest)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
    const [{ count }] = await rows(
      "SELECT count(*)::int AS count FROM work_order WHERE site_id = $1",
      site.id,
    );
    assert.equal(count, 1);
  });

  describe("undoing it", () => {
    it("keeps a Cancelled order with its asset, location and people, and nothing else", async () => {
      const report = await load(decided(plant()));
      const [seal, old] = [idOf(report, "Fit seal"), idOf(report, "Old check")];
      await cancel(seal);
      const undo = await look(report.id);
      assert.ok(undo.state === "ready", JSON.stringify(undo));
      const linked = ["Shed", "Mill", "Moss", tech()].filter((name) =>
        report.outcomes.some((o) => o.name === name && o.result === "new"),
      );
      assert.deepEqual(undo.kept, {
        retired: 0,
        linked: linked.length,
        invited: 0,
        cancelled: 1,
      });
      const res = await sendUndo(report.id, undo);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const done = parseImportReport(res.body);
      assert.deepEqual(
        done.kept.map((k) => [k.kind, k.name, k.reason]).sort(),
        [
          ["work_order", "Fit seal", "cancelled"],
          ...linked.map((name) => [
            report.outcomes.find((o) => o.name === name)?.kind,
            name,
            "linked",
          ]),
        ].sort(),
      );
      const [kept] = await rows(
        "SELECT status, undone_at IS NOT NULL AS undone, deleted_at FROM work_order WHERE id = $1",
        seal,
      );
      assert.deepEqual(kept, {
        status: "cancelled",
        undone: true,
        deleted_at: null,
      });
      const [gone] = await rows(
        "SELECT deleted_at IS NOT NULL AS gone FROM work_order WHERE id = $1",
        old,
      );
      assert.equal(gone.gone, true);
      // The one it kept is still in Hum, so it can't come in twice.
      assert.equal(
        reasonOf(await preview(decided(plant())), "Fit seal")?.code !==
          undefined,
        true,
      );
      // The orders' own undo names one file. The rest of it is told as every file.
      const [{ source_name }] = await rows(
        `SELECT source_name FROM audit_entry WHERE record_id = $1
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        report.id,
      );
      assert.equal(
        source_name,
        "a-orders.csv, b-assets.csv, c-places.csv, d-parts.csv, e-crew.csv",
      );
    });

    it("stops for work recorded since, and names the order", async () => {
      const hand = await worker(tech(), ["Technician"]);
      const report = await load(
        decided([orders("one.csv", "W1,Fit seal,Quench fan,Open,Red,Fix,,")]),
      );
      const ready = await look(report.id);
      const id = idOf(report, "Fit seal");
      const said = await call(
        "POST",
        "/comments",
        {
          table: "work_order",
          record: id,
          id: randomUUID(),
          photos: [],
          body: "Seal is on order",
          mentions: [],
        },
        h.bearer((await h.signIn(hand)).token),
      );
      assert.equal(said.status, 201, JSON.stringify(said.body));
      const undo = await look(report.id);
      assert.ok(undo.state === "blocked", JSON.stringify(undo));
      assert.deepEqual(
        undo.dependents.map((d) => [d.kind, d.count, d.records[0]?.name]),
        [["work_order_use", 1, "Fit seal"]],
      );
      const before = await everything();
      const refused = await sendUndo(report.id, ready);
      assert.deepEqual(
        [refused.status, errorOf(refused)],
        [409, "undo_changed"],
      );
      assert.deepEqual(await everything(), before);
    });

    it("stops for other work on an asset it brought in", async () => {
      const report = await load(decided(plant()));
      const mill = idOf(report, "Mill");
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "work_order", {
          site_id: site.id,
          title: "Later work",
          asset_id: mill,
          location_id: idOf(report, "Shed"),
          status: "approved",
          urgency: "normal",
          priority: 3,
          work_type: "corrective",
          target_from: new Date(),
          finish_by: new Date(),
        }),
      );
      const undo = await look(report.id);
      assert.ok(undo.state === "blocked", JSON.stringify(undo));
      assert.deepEqual(
        undo.dependents.map((d) => [d.kind, d.records.map((r) => r.name)]),
        [["work_order", ["Later work"]]],
      );
    });

    it("puts everything back when it fails after the orders went", async () => {
      const report = await load(decided(plant()));
      await cancel(idOf(report, "Fit seal"));
      const undo = await look(report.id);
      await h.pool.query(`
        CREATE FUNCTION test_refuse_kept() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'test_stop'; END $$;
        CREATE TRIGGER test_refuse_kept BEFORE INSERT ON import_batch_kept
          FOR EACH ROW EXECUTE FUNCTION test_refuse_kept()`);
      const before = await everything();
      try {
        assert.equal((await sendUndo(report.id, undo)).status, 500);
        assert.deepEqual(await everything(), before);
      } finally {
        await h.pool.query(`DROP TRIGGER test_refuse_kept ON import_batch_kept;
          DROP FUNCTION test_refuse_kept()`);
      }
      assert.equal((await sendUndo(report.id, undo)).status, 200);
    });
  });
});

const KIND_ORDER = ["location", "asset", "part", "person", "work_order"];
const order = (kind: string | undefined) => KIND_ORDER.indexOf(kind ?? "");
